import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BranchPatternSource,
  Prisma,
  SoftwareCriticality,
  SoftwarePolicyChangeAction,
  SoftwareScopeMode,
  SoftwareScopeTargetType,
  UserRole,
} from "@prisma/client";
import { Readable } from "node:stream";
import { PrismaService } from "../../common/prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { hasPermission, hasAllPermissions, assertPermission } from "../permissions/permission-checks";
import { buildSoftwareMatchers, normalizeSoftwareName } from "../../common/software/software-matching";
import { compareVersions, isValidVersion } from "../../common/software/version-compare";
import {
  compliancePercentage,
  emptyComplianceCounts,
  evaluatePolicyForDevice,
  resolveInventoryFreshness,
  resolveStaleAfterMs,
  tallyCompliance,
  type DeviceSoftwareSnapshot,
  type InstalledSoftwareSnapshot,
  type SoftwareComplianceState,
  type SoftwarePolicyRule,
} from "./software-compliance-evaluation";
import { CreateSoftwarePolicyDto, UpdateSoftwarePolicyDto } from "./dto/software-policy.dto";
import {
  SoftwareComplianceHistoryQueryDto,
  SoftwareComplianceOverviewQueryDto,
  SoftwareCompliancePolicyDevicesQueryDto,
  SoftwareComplianceReportQueryDto,
  type SoftwareComplianceFreshnessQuery,
} from "./dto/software-compliance-query.dto";

const policyInclude = {
  aliases: true,
  targets: true,
  exemptions: true,
} satisfies Prisma.MasterSoftwareInclude;

type PolicyWithRelations = Prisma.MasterSoftwareGetPayload<{ include: typeof policyInclude }>;

const deviceSelect = {
  id: true,
  computerName: true,
  domain: true,
  computerSerialNumber: true,
  // Read-only reporting metadata. The assigned user is only copied into the
  // report payload for actors authorized for the device inventory list.
  owner: { select: { fullName: true, username: true } },
  linkedAsset: {
    select: {
      department: true,
      serialNumber: true,
      employee: { select: { name: true } },
    },
  },
  agents: {
    where: { isDeleted: false },
    select: { lastInventoryAt: true },
  },
} satisfies Prisma.DeviceSelect;

interface ScopedDevice extends DeviceSoftwareSnapshot {
  branch: string | null;
  serialNumber: string | null;
  department: string | null;
  /** Owner / asset-register employee; `null` when the actor may not see assignments. */
  assignedUser: string | null;
}

interface EvaluationContext {
  policies: PolicyWithRelations[];
  rules: Map<string, SoftwarePolicyRule>;
  exemptByPolicy: Map<string, ReadonlySet<string>>;
  devices: ScopedDevice[];
}

interface EvaluationRow {
  deviceId: string;
  computerName: string;
  serialNumber: string | null;
  branch: string | null;
  department: string | null;
  assignedUser: string | null;
  policyId: string;
  policyName: string;
  category: string | null;
  criticality: SoftwareCriticality;
  isMandatory: boolean;
  state: SoftwareComplianceState;
  reason: string;
  installedVersion: string | null;
  approvedVersion: string | null;
  requiredVersion: string | null;
  lastInventoryAt: Date | null;
  /**
   * Inventory freshness of the device, derived from `lastInventoryAt` and the
   * existing staleness threshold. Never derived from the compliance state or
   * reason, because an approved exemption takes precedence over the inventory
   * checks during evaluation.
   */
  freshness: SoftwareComplianceFreshnessQuery;
}

const CRITICALITY_ORDER: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

const STATE_ORDER: Record<string, number> = {
  CRITICAL: 0,
  ERROR: 1,
  UNKNOWN: 2,
  COMPLIANT: 3,
  EXEMPT: 4,
};

const CSV_EXPORT_BATCH_SIZE = 500;

/** Same escaping convention as the other CSV exports in this project. */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined
    ? ""
    : value instanceof Date
      ? value.toISOString()
      : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

@Injectable()
export class SoftwareComplianceService {
  constructor(private readonly prisma: PrismaService) {}

  private get staleAfterMs(): number {
    return resolveStaleAfterMs(process.env.SOFTWARE_COMPLIANCE_STALE_HOURS);
  }

  private hasViewAllDevices(actor: AuthenticatedUser) {
    return hasPermission(actor, "inventory.devices.view_all");
  }

  /**
   * Software policies are global. Device-level results follow the same branch
   * scope as the device inventory page: a branch ADMIN without
   * `inventory.devices.view_all` only sees the devices of its own branch.
   */
  private resolveDeviceScope(actor: AuthenticatedUser): { allBranches: boolean; branch: string | null } {
    if (actor.role === UserRole.SUPER_ADMIN || this.hasViewAllDevices(actor)) {
      return { allBranches: true, branch: null };
    }
    if (actor.role === UserRole.ADMIN) {
      if (!actor.branch) throw new BadRequestException("Admin account has no assigned branch");
      return { allBranches: false, branch: actor.branch };
    }
    return { allBranches: false, branch: actor.branch };
  }

  private resolveBranch(
    device: { domain: string | null; computerName: string },
    rules: Array<{ id: string; source: BranchPatternSource; pattern: string; branch: string }>,
  ): string | null {
    const hasDomain = Boolean(device.domain?.trim());
    const source = hasDomain ? BranchPatternSource.DOMAIN : BranchPatternSource.COMPUTER_NAME;
    const value = (hasDomain ? device.domain : device.computerName)?.toLocaleLowerCase() ?? "";
    const match = rules
      .filter((rule) => rule.source === source && value.includes(rule.pattern.toLocaleLowerCase()))
      .sort((a, b) => b.pattern.length - a.pattern.length || a.id.localeCompare(b.id))[0];
    return match?.branch ?? null;
  }

  private toRule(policy: PolicyWithRelations): SoftwarePolicyRule {
    return {
      id: policy.id,
      name: policy.name,
      publisher: policy.publisher,
      approvedVersion: policy.approvedVersion,
      minimumVersion: policy.minRequiredVersion,
      comparisonMode: policy.comparisonMode,
      isMandatory: policy.isMandatory,
      scopeMode: policy.scopeMode,
      targetedBranches: policy.targets
        .filter((target) => target.targetType === SoftwareScopeTargetType.BRANCH)
        .map((target) => target.branchName)
        .filter((value): value is string => Boolean(value)),
      targetedDeviceIds: policy.targets
        .filter((target) => target.targetType === SoftwareScopeTargetType.DEVICE)
        .map((target) => target.deviceId)
        .filter((value): value is string => Boolean(value)),
      matchers: buildSoftwareMatchers(
        policy.name,
        policy.publisher,
        policy.aliases.map((alias) => ({ name: alias.name, publisher: alias.publisher })),
      ),
    };
  }

  private activeExemptionDeviceIds(policy: PolicyWithRelations, now: Date): ReadonlySet<string> {
    return new Set(
      policy.exemptions
        .filter((exemption) => !exemption.expiresAt || exemption.expiresAt.getTime() > now.getTime())
        .map((exemption) => exemption.deviceId),
    );
  }

  private summarizePolicy(policy: PolicyWithRelations) {
    return {
      id: policy.id,
      name: policy.name,
      publisher: policy.publisher,
      category: policy.category,
      approvedVersion: policy.approvedVersion,
      minimumVersion: policy.minRequiredVersion?.trim() ? policy.minRequiredVersion : null,
      comparisonMode: policy.comparisonMode,
      criticality: policy.criticality,
      isMandatory: policy.isMandatory,
      isActive: policy.isActive,
      scopeMode: policy.scopeMode,
      description: policy.description,
      aliasCount: policy.aliases.length,
      targetCount: policy.targets.length,
      exemptionCount: policy.exemptions.length,
      updatedAt: policy.updatedAt,
      createdAt: policy.createdAt,
    };
  }

  private async loadPolicies(options: { includeInactive: boolean; policyIds?: string[] }) {
    return this.prisma.masterSoftware.findMany({
      where: {
        ...(options.includeInactive ? {} : { isActive: true }),
        ...(options.policyIds?.length ? { id: { in: options.policyIds } } : {}),
      },
      include: policyInclude,
      orderBy: { name: "asc" },
    });
  }

  /**
   * Loads the evaluation context with two set-based queries: the devices in the
   * actor's scope and only the installed software rows that match an active
   * policy name or alias (resolved through the `normalizedName` index).
   * Compliance results are derived from the latest inventory and the current
   * policy configuration, so they cannot become stale.
   */
  private async loadEvaluationContext(
    actor: AuthenticatedUser,
    options: { includeInactive: boolean; policyIds?: string[] },
  ): Promise<EvaluationContext> {
    const scope = this.resolveDeviceScope(actor);
    const [branchRules, deviceRecords, policies] = await Promise.all([
      this.prisma.branchPattern.findMany({ orderBy: [{ pattern: "desc" }] }),
      this.prisma.device.findMany({ select: deviceSelect, orderBy: { computerName: "asc" } }),
      this.loadPolicies(options),
    ]);

    const rules = new Map<string, SoftwarePolicyRule>();
    const matcherNames = new Set<string>();
    for (const policy of policies) {
      const rule = this.toRule(policy);
      rules.set(policy.id, rule);
      for (const matcher of rule.matchers) matcherNames.add(matcher.normalizedName);
    }

    // Same authorization as the device inventory list (`inventory.view` +
    // `inventory.devices.view`). Without it the assigned user stays hidden.
    const canViewAssignment = hasAllPermissions(actor, ["inventory.view", "inventory.devices.view"]);

    const devices: ScopedDevice[] = deviceRecords
      .map((device) => {
        const branch = this.resolveBranch(device, branchRules);
        const agentInventoryAt = device.agents
          .map((agent) => agent.lastInventoryAt)
          .filter((value): value is Date => Boolean(value))
          .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
        const assignedUser =
          device.owner?.fullName?.trim() ||
          device.linkedAsset?.employee?.name?.trim() ||
          null;
        return {
          deviceId: device.id,
          computerName: device.computerName,
          branch,
          serialNumber:
            device.computerSerialNumber?.trim() ||
            device.linkedAsset?.serialNumber?.trim() ||
            null,
          department: device.linkedAsset?.department?.trim() || null,
          assignedUser: canViewAssignment ? assignedUser : null,
          lastInventoryAt: agentInventoryAt,
          installations: [] as InstalledSoftwareSnapshot[],
        };
      })
      .filter((device) =>
        scope.allBranches
          ? true
          : Boolean(
              device.branch &&
                scope.branch &&
                device.branch.trim().toLocaleLowerCase("en-US") ===
                  scope.branch.trim().toLocaleLowerCase("en-US"),
            ),
      );

    const scopedDeviceIds = new Set(devices.map((device) => device.deviceId));
    const installationsByDevice = new Map<string, InstalledSoftwareSnapshot[]>();
    if (matcherNames.size && devices.length) {
      const installations = await this.prisma.installedSoftware.findMany({
        where: { normalizedName: { in: [...matcherNames] } },
        select: {
          deviceId: true,
          name: true,
          normalizedName: true,
          version: true,
          publisher: true,
          updatedAt: true,
        },
      });
      for (const installation of installations) {
        if (!scopedDeviceIds.has(installation.deviceId)) continue;
        const list = installationsByDevice.get(installation.deviceId) ?? [];
        list.push({
          name: installation.name,
          normalizedName: installation.normalizedName,
          version: installation.version,
          publisher: installation.publisher,
        });
        installationsByDevice.set(installation.deviceId, list);
      }
    }

    for (const device of devices) {
      device.installations = installationsByDevice.get(device.deviceId) ?? [];
    }

    const devicesMissingTimestamp = devices
      .filter((device) => !device.lastInventoryAt)
      .map((device) => device.deviceId);
    if (devicesMissingTimestamp.length) {
      const grouped = await this.prisma.installedSoftware.groupBy({
        by: ["deviceId"],
        where: { deviceId: { in: devicesMissingTimestamp } },
        _max: { updatedAt: true },
      });
      const timestampByDevice = new Map(
        grouped.map((row) => [row.deviceId, row._max.updatedAt ?? null] as const),
      );
      for (const device of devices) {
        if (!device.lastInventoryAt) {
          device.lastInventoryAt = timestampByDevice.get(device.deviceId) ?? null;
        }
      }
    }

    const exemptByPolicy = new Map<string, ReadonlySet<string>>();
    const now = new Date();
    for (const policy of policies) {
      exemptByPolicy.set(policy.id, this.activeExemptionDeviceIds(policy, now));
    }

    return { policies, rules, exemptByPolicy, devices };
  }

  private evaluatePolicy(
    context: EvaluationContext,
    policyId: string,
    device: ScopedDevice,
    now: Date,
  ) {
    const rule = context.rules.get(policyId);
    if (!rule) throw new NotFoundException("Software policy not found");
    return evaluatePolicyForDevice(rule, device, {
      now,
      staleAfterMs: this.staleAfterMs,
      exemptDeviceIds: context.exemptByPolicy.get(policyId),
    });
  }

  private policyCounts(context: EvaluationContext, policyId: string, now: Date) {
    const counts = emptyComplianceCounts();
    let installedDevices = 0;
    for (const device of context.devices) {
      const result = this.evaluatePolicy(context, policyId, device, now);
      tallyCompliance(counts, result.state);
      if (result.matchedInstallations > 0) installedDevices += 1;
    }
    return { counts, installedDevices };
  }

  // ---------------------------------------------------------------------------
  // Dashboard
  // ---------------------------------------------------------------------------

  async overview(actor: AuthenticatedUser, query: SoftwareComplianceOverviewQueryDto) {
    const context = await this.loadEvaluationContext(actor, { includeInactive: true });
    const now = new Date();
    const summaryCounts = emptyComplianceCounts();
    const rows: Array<{
      policy: ReturnType<SoftwareComplianceService["summarizePolicy"]>;
      counts: ReturnType<typeof emptyComplianceCounts>;
      installedDevices: number;
      compliancePercent: number | null;
      evaluated: boolean;
    }> = [];

    for (const policy of context.policies) {
      // Disabled policies are listed but never evaluated, so they cannot make a
      // device non-compliant. Inventory rows are never touched.
      const { counts, installedDevices } = policy.isActive
        ? this.policyCounts(context, policy.id, now)
        : { counts: emptyComplianceCounts(), installedDevices: 0 };
      if (policy.isActive) {
        summaryCounts.total += counts.total;
        summaryCounts.compliant += counts.compliant;
        summaryCounts.critical += counts.critical;
        summaryCounts.outdated += counts.outdated;
        summaryCounts.unknown += counts.unknown;
        summaryCounts.exempt += counts.exempt;
      }
      rows.push({
        policy: this.summarizePolicy(policy),
        counts,
        installedDevices,
        compliancePercent: policy.isActive ? compliancePercentage(counts) : null,
        evaluated: policy.isActive,
      });
    }

    const categories = [...new Set(
      context.policies
        .map((policy) => policy.category?.trim())
        .filter((value): value is string => Boolean(value)),
    )].sort((a, b) => a.localeCompare(b));

    const status = query.status ?? "ENABLED";
    const search = query.search?.trim().toLocaleLowerCase("en-US");
    const filtered = rows.filter((row) => {
      if (status === "ENABLED" && !row.policy.isActive) return false;
      if (status === "DISABLED" && row.policy.isActive) return false;
      if (query.criticality && row.policy.criticality !== query.criticality) return false;
      if (query.category && (row.policy.category ?? "") !== query.category) return false;
      if (search) {
        const haystack = `${row.policy.name} ${row.policy.publisher ?? ""} ${row.policy.category ?? ""}`
          .toLocaleLowerCase("en-US");
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const sortBy = query.sortBy ?? "name";
    const direction = query.sortDir === "desc" ? -1 : 1;
    const sorted = [...filtered].sort((left, right) => {
      const compare = (() => {
        switch (sortBy) {
          case "category":
            return (left.policy.category ?? "").localeCompare(right.policy.category ?? "");
          case "criticality":
            return (CRITICALITY_ORDER[left.policy.criticality] ?? 9) - (CRITICALITY_ORDER[right.policy.criticality] ?? 9);
          case "installed":
            return left.installedDevices - right.installedDevices;
          case "compliant":
            return left.counts.compliant - right.counts.compliant;
          case "critical":
            return left.counts.critical - right.counts.critical;
          case "outdated":
            return left.counts.outdated - right.counts.outdated;
          case "compliancePercent":
            return (left.compliancePercent ?? -1) - (right.compliancePercent ?? -1);
          default:
            return left.policy.name.localeCompare(right.policy.name, "ar");
        }
      })();
      return compare * direction;
    });

    const pageSize = query.pageSize ?? 10;
    const total = sorted.length;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(query.page ?? 1, pageCount);
    const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);

    return {
      summary: {
        totalPolicies: context.policies.length,
        activePolicies: context.policies.filter((policy) => policy.isActive).length,
        disabledPolicies: context.policies.filter((policy) => !policy.isActive).length,
        scopeDeviceCount: context.devices.length,
        evaluatedResults: summaryCounts.total,
        compliantDevices: summaryCounts.compliant,
        criticalDevices: summaryCounts.critical,
        updateRequiredDevices: summaryCounts.outdated,
        unknownDevices: summaryCounts.unknown,
        exemptDevices: summaryCounts.exempt,
        compliancePercent: compliancePercentage(summaryCounts),
        staleAfterHours: this.staleAfterMs / (60 * 60 * 1000),
        generatedAt: now,
      },
      categories,
      data: pageRows.map((row) => ({
        ...row.policy,
        counts: row.counts,
        installedDevices: row.installedDevices,
        compliancePercent: row.compliancePercent,
        evaluated: row.evaluated,
      })),
      pagination: { page, pageSize, total, pageCount },
    };
  }

  /** Compact policy list used by filters and selectors. */
  listPolicies() {
    return this.prisma.masterSoftware.findMany({
      select: {
        id: true,
        name: true,
        publisher: true,
        category: true,
        approvedVersion: true,
        minRequiredVersion: true,
        criticality: true,
        isActive: true,
        scopeMode: true,
      },
      orderBy: { name: "asc" },
      take: 500,
    });
  }

  // ---------------------------------------------------------------------------
  // Policy management
  // ---------------------------------------------------------------------------

  private optionalText(value: string | null | undefined, max: number): string | null {
    const text = (value ?? "").trim();
    if (!text) return null;
    if (text.length > max) throw new BadRequestException(`Value must not exceed ${max} characters`);
    return text;
  }

  private assertVersionPolicy(approvedVersion: string | null, minimumVersion: string | null) {
    if (approvedVersion && !isValidVersion(approvedVersion)) {
      throw new BadRequestException("Approved version is not a valid version");
    }
    if (minimumVersion && !isValidVersion(minimumVersion)) {
      throw new BadRequestException("Minimum acceptable version is not a valid version");
    }
    if (approvedVersion && minimumVersion && compareVersions(minimumVersion, approvedVersion) === 1) {
      throw new BadRequestException("Minimum acceptable version cannot be greater than the approved version");
    }
  }

  private buildTargets(branchNames: string[], deviceIds: string[]) {
    const targets = new Map<string, {
      targetType: SoftwareScopeTargetType;
      targetKey: string;
      branchName: string | null;
      deviceId: string | null;
    }>();
    for (const raw of branchNames) {
      const branchName = raw.trim();
      if (!branchName) continue;
      const key = `BRANCH:${branchName.toLocaleLowerCase("en-US")}`;
      targets.set(key, {
        targetType: SoftwareScopeTargetType.BRANCH,
        targetKey: key,
        branchName,
        deviceId: null,
      });
    }
    for (const deviceId of deviceIds) {
      const key = `DEVICE:${deviceId}`;
      targets.set(key, {
        targetType: SoftwareScopeTargetType.DEVICE,
        targetKey: key,
        branchName: null,
        deviceId,
      });
    }
    return [...targets.values()];
  }

  private async assertTargetsExist(branchNames: string[], deviceIds: string[]) {
    if (branchNames.length) {
      const known = await this.prisma.branch.findMany({
        where: { name: { in: branchNames } },
        select: { name: true },
      });
      const knownNames = new Set(known.map((branch) => branch.name));
      const missing = branchNames.filter((name) => !knownNames.has(name));
      if (missing.length) throw new BadRequestException(`Unknown branch: ${missing.join(", ")}`);
    }
    if (deviceIds.length) {
      const found = await this.prisma.device.count({ where: { id: { in: deviceIds } } });
      if (found !== new Set(deviceIds).size) {
        throw new BadRequestException("One or more selected devices do not exist");
      }
    }
  }

  private aliasRows(aliases: Array<{ name: string; publisher?: string | null }> | undefined) {
    if (aliases === undefined) return undefined;
    const rows = new Map<string, {
      name: string;
      normalizedName: string;
      publisher: string | null;
      normalizedPublisher: string | null;
    }>();
    for (const alias of aliases) {
      const name = alias.name?.trim();
      if (!name) continue;
      const normalizedName = normalizeSoftwareName(name);
      if (!normalizedName) continue;
      const publisher = alias.publisher?.trim() || null;
      const normalizedPublisher = publisher ? normalizeSoftwareName(publisher) || null : null;
      rows.set(`${normalizedName}\u0000${normalizedPublisher ?? ""}`, {
        name,
        normalizedName,
        publisher,
        normalizedPublisher,
      });
    }
    return [...rows.values()];
  }

  private policySnapshot(policy: PolicyWithRelations) {
    return {
      name: policy.name,
      publisher: policy.publisher,
      category: policy.category,
      approvedVersion: policy.approvedVersion,
      minimumVersion: policy.minRequiredVersion || null,
      comparisonMode: policy.comparisonMode,
      criticality: policy.criticality,
      isMandatory: policy.isMandatory,
      scopeMode: policy.scopeMode,
      isActive: policy.isActive,
      aliases: policy.aliases.map((alias) => alias.name),
      targets: policy.targets.map((target) => target.targetKey),
    };
  }

  async createPolicy(actor: AuthenticatedUser, dto: CreateSoftwarePolicyDto) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException("Software name is required");
    const approvedVersion = this.optionalText(dto.approvedVersion, 80);
    const minimumVersion = this.optionalText(dto.minimumVersion, 80);
    this.assertVersionPolicy(approvedVersion, minimumVersion);

    const scopeMode = dto.scopeMode ?? SoftwareScopeMode.ALL_DEVICES;
    const branchNames = scopeMode === SoftwareScopeMode.SELECTED ? (dto.scopeBranchNames ?? []) : [];
    const deviceIds = scopeMode === SoftwareScopeMode.SELECTED ? (dto.scopeDeviceIds ?? []) : [];
    if (scopeMode === SoftwareScopeMode.SELECTED && !branchNames.length && !deviceIds.length) {
      throw new BadRequestException("Select at least one branch or device for a scoped policy");
    }
    await this.assertTargetsExist(branchNames, deviceIds);
    const targets = this.buildTargets(branchNames, deviceIds);
    const aliases = this.aliasRows(dto.aliases) ?? [];

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const policy = await tx.masterSoftware.create({
          data: {
            name,
            publisher: this.optionalText(dto.publisher, 200),
            category: this.optionalText(dto.category, 120),
            approvedVersion,
            minRequiredVersion: minimumVersion ?? "",
            comparisonMode: dto.comparisonMode ?? "MINIMUM_VERSION",
            criticality: dto.criticality ?? SoftwareCriticality.MEDIUM,
            isMandatory: dto.isMandatory ?? false,
            scopeMode,
            isActive: dto.isActive ?? true,
            description: this.optionalText(dto.description, 2000),
            ...(aliases.length ? { aliases: { create: aliases } } : {}),
            ...(targets.length ? { targets: { create: targets } } : {}),
          },
          include: policyInclude,
        });
        await tx.softwarePolicyHistory.create({
          data: {
            policyId: policy.id,
            actorId: actor.id,
            action: SoftwarePolicyChangeAction.CREATED,
            summary: "Software policy created",
            changes: { created: this.policySnapshot(policy) },
          },
        });
        await tx.applicationLog.create({
          data: {
            userId: actor.id,
            level: "INFO",
            source: "BACKEND",
            message: "Software policy created",
            details: {
              policyId: policy.id,
              name: policy.name,
              approvedVersion,
              minimumVersion,
              criticality: policy.criticality,
              isMandatory: policy.isMandatory,
              scopeMode: policy.scopeMode,
            },
          },
        });
        return policy;
      });
      return this.summarizePolicy(created);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("A software policy with this name already exists");
      }
      throw error;
    }
  }

  async updatePolicy(actor: AuthenticatedUser, id: string, dto: UpdateSoftwarePolicyDto) {
    const existing = await this.prisma.masterSoftware.findUnique({ where: { id }, include: policyInclude });
    if (!existing) throw new NotFoundException("Software policy not found");

    const name = dto.name === undefined ? existing.name : dto.name.trim();
    if (!name) throw new BadRequestException("Software name is required");

    const approvedVersion = dto.approvedVersion === undefined
      ? existing.approvedVersion
      : this.optionalText(dto.approvedVersion, 80);
    const minimumVersion = dto.minimumVersion === undefined
      ? (existing.minRequiredVersion.trim() ? existing.minRequiredVersion : null)
      : this.optionalText(dto.minimumVersion, 80);
    this.assertVersionPolicy(approvedVersion, minimumVersion);

    if (dto.isActive !== undefined && dto.isActive !== existing.isActive) {
      // Enabling or disabling a policy is a separate, sensitive capability.
      assertPermission(actor, "software.policies.disable", "Insufficient permissions to change policy status");
    }

    const scopeMode = dto.scopeMode ?? existing.scopeMode;
    let targetRows: ReturnType<SoftwareComplianceService["buildTargets"]> | undefined;
    if (dto.scopeMode !== undefined || dto.scopeBranchNames !== undefined || dto.scopeDeviceIds !== undefined) {
      const existingBranches = existing.targets
        .filter((target) => target.targetType === SoftwareScopeTargetType.BRANCH)
        .map((target) => target.branchName)
        .filter((value): value is string => Boolean(value));
      const existingDevices = existing.targets
        .filter((target) => target.targetType === SoftwareScopeTargetType.DEVICE)
        .map((target) => target.deviceId)
        .filter((value): value is string => Boolean(value));
      const branchNames = scopeMode === SoftwareScopeMode.SELECTED
        ? (dto.scopeBranchNames ?? existingBranches)
        : [];
      const deviceIds = scopeMode === SoftwareScopeMode.SELECTED
        ? (dto.scopeDeviceIds ?? existingDevices)
        : [];
      if (scopeMode === SoftwareScopeMode.SELECTED && !branchNames.length && !deviceIds.length) {
        throw new BadRequestException("Select at least one branch or device for a scoped policy");
      }
      await this.assertTargetsExist(branchNames, deviceIds);
      targetRows = this.buildTargets(branchNames, deviceIds);
    }

    const aliasRows = this.aliasRows(dto.aliases);

    const nextPublisher = dto.publisher === undefined ? existing.publisher : this.optionalText(dto.publisher, 200);
    const nextCategory = dto.category === undefined ? existing.category : this.optionalText(dto.category, 120);
    const nextDescription = dto.description === undefined
      ? existing.description
      : this.optionalText(dto.description, 2000);
    const nextComparisonMode = dto.comparisonMode ?? existing.comparisonMode;
    const nextCriticality = dto.criticality ?? existing.criticality;
    const nextMandatory = dto.isMandatory ?? existing.isMandatory;
    const nextActive = dto.isActive ?? existing.isActive;

    const changes: Record<string, { previous: unknown; next: unknown }> = {};
    const track = (key: string, previous: unknown, next: unknown) => {
      if (JSON.stringify(previous) !== JSON.stringify(next)) changes[key] = { previous, next };
    };
    track("name", existing.name, name);
    track("publisher", existing.publisher, nextPublisher);
    track("category", existing.category, nextCategory);
    track("approvedVersion", existing.approvedVersion, approvedVersion);
    track("minimumVersion", existing.minRequiredVersion || null, minimumVersion);
    track("comparisonMode", existing.comparisonMode, nextComparisonMode);
    track("criticality", existing.criticality, nextCriticality);
    track("isMandatory", existing.isMandatory, nextMandatory);
    track("scopeMode", existing.scopeMode, scopeMode);
    track("isActive", existing.isActive, nextActive);
    track("description", existing.description, nextDescription);
    if (targetRows) {
      track(
        "targets",
        existing.targets.map((target) => target.targetKey).sort(),
        targetRows.map((target) => target.targetKey).sort(),
      );
    }
    if (aliasRows) {
      track(
        "aliases",
        existing.aliases.map((alias) => alias.normalizedName).sort(),
        aliasRows.map((alias) => alias.normalizedName).sort(),
      );
    }

    if (!Object.keys(changes).length) return this.summarizePolicy(existing);

    const action = (() => {
      if (changes.isActive) {
        return nextActive ? SoftwarePolicyChangeAction.ENABLED : SoftwarePolicyChangeAction.DISABLED;
      }
      if (changes.approvedVersion || changes.minimumVersion || changes.comparisonMode) {
        return SoftwarePolicyChangeAction.VERSION_CHANGED;
      }
      if (changes.scopeMode || changes.targets) return SoftwarePolicyChangeAction.SCOPE_CHANGED;
      if (changes.aliases || changes.name || changes.publisher) {
        return SoftwarePolicyChangeAction.ALIASES_CHANGED;
      }
      return SoftwarePolicyChangeAction.UPDATED;
    })();

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const policy = await tx.masterSoftware.update({
          where: { id },
          data: {
            name,
            publisher: nextPublisher,
            category: nextCategory,
            approvedVersion,
            minRequiredVersion: minimumVersion ?? "",
            comparisonMode: nextComparisonMode,
            criticality: nextCriticality,
            isMandatory: nextMandatory,
            scopeMode,
            isActive: nextActive,
            description: nextDescription,
            ...(aliasRows ? { aliases: { deleteMany: {}, ...(aliasRows.length ? { create: aliasRows } : {}) } } : {}),
            ...(targetRows ? { targets: { deleteMany: {}, ...(targetRows.length ? { create: targetRows } : {}) } } : {}),
          },
          include: policyInclude,
        });
        await tx.softwarePolicyHistory.create({
          data: {
            policyId: id,
            actorId: actor.id,
            action,
            summary: `Software policy ${action.toLowerCase().replace(/_/g, " ")}`,
            changes: changes as Prisma.InputJsonObject,
          },
        });
        await tx.applicationLog.create({
          data: {
            userId: actor.id,
            level: "INFO",
            source: "BACKEND",
            message: "Software policy updated",
            details: { policyId: id, action, changes } as Prisma.InputJsonObject,
          },
        });
        return policy;
      });
      return this.summarizePolicy(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("A software policy with this name already exists");
      }
      throw error;
    }
  }

  /**
   * Enables or disables a policy. Disabling only flips `isActive`: existing
   * software inventory rows are never deleted or modified, and the policy can be
   * re-enabled later with its aliases, scope and history intact.
   */
  async setPolicyStatus(actor: AuthenticatedUser, id: string, isActive: boolean) {
    const existing = await this.prisma.masterSoftware.findUnique({ where: { id }, include: policyInclude });
    if (!existing) throw new NotFoundException("Software policy not found");
    if (existing.isActive === isActive) return this.summarizePolicy(existing);

    const updated = await this.prisma.$transaction(async (tx) => {
      const policy = await tx.masterSoftware.update({
        where: { id },
        data: { isActive },
        include: policyInclude,
      });
      await tx.softwarePolicyHistory.create({
        data: {
          policyId: id,
          actorId: actor.id,
          action: isActive ? SoftwarePolicyChangeAction.ENABLED : SoftwarePolicyChangeAction.DISABLED,
          summary: isActive ? "Software policy enabled" : "Software policy disabled",
          changes: { isActive: { previous: existing.isActive, next: isActive } },
        },
      });
      await tx.applicationLog.create({
        data: {
          userId: actor.id,
          level: "INFO",
          source: "BACKEND",
          message: isActive ? "Software policy enabled" : "Software policy disabled",
          details: { policyId: id, name: existing.name, isActive },
        },
      });
      return policy;
    });
    return this.summarizePolicy(updated);
  }

  private inScopeDeviceCount(policy: PolicyWithRelations, devices: ScopedDevice[]) {
    if (policy.scopeMode === SoftwareScopeMode.ALL_DEVICES) return devices.length;
    const branches = new Set(
      policy.targets
        .filter((target) => target.targetType === SoftwareScopeTargetType.BRANCH)
        .map((target) => target.branchName?.trim().toLocaleLowerCase("en-US"))
        .filter((value): value is string => Boolean(value)),
    );
    const deviceIds = new Set(
      policy.targets
        .filter((target) => target.targetType === SoftwareScopeTargetType.DEVICE)
        .map((target) => target.deviceId)
        .filter((value): value is string => Boolean(value)),
    );
    return devices.filter(
      (device) =>
        deviceIds.has(device.deviceId) ||
        Boolean(device.branch && branches.has(device.branch.trim().toLocaleLowerCase("en-US"))),
    ).length;
  }

  async policyDetail(actor: AuthenticatedUser, id: string) {
    const context = await this.loadEvaluationContext(actor, { includeInactive: true, policyIds: [id] });
    const policy = context.policies[0];
    if (!policy) throw new NotFoundException("Software policy not found");
    const now = new Date();
    const { counts, installedDevices } = policy.isActive
      ? this.policyCounts(context, policy.id, now)
      : { counts: emptyComplianceCounts(), installedDevices: 0 };

    const exemptions = await this.prisma.softwarePolicyExemption.findMany({
      where: { policyId: id },
      include: { device: { select: { id: true, computerName: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    return {
      policy: {
        ...this.summarizePolicy(policy),
        aliases: policy.aliases
          .map((alias) => ({ id: alias.id, name: alias.name, publisher: alias.publisher }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        branches: policy.targets
          .filter((target) => target.targetType === SoftwareScopeTargetType.BRANCH)
          .map((target) => target.branchName)
          .filter((value): value is string => Boolean(value))
          .sort(),
        devices: policy.targets
          .filter((target) => target.targetType === SoftwareScopeTargetType.DEVICE)
          .map((target) => target.deviceId)
          .filter((value): value is string => Boolean(value)),
      },
      counts,
      installedDevices,
      exemptedDevices: exemptions.filter(
        (exemption) => !exemption.expiresAt || exemption.expiresAt.getTime() > now.getTime(),
      ).length,
      scopeDeviceCount: this.inScopeDeviceCount(policy, context.devices),
      evaluated: policy.isActive,
      compliancePercent: policy.isActive ? compliancePercentage(counts) : null,
      exemptions: exemptions.map((exemption) => ({
        id: exemption.id,
        deviceId: exemption.deviceId,
        computerName: exemption.device.computerName,
        reason: exemption.reason,
        expiresAt: exemption.expiresAt,
        createdAt: exemption.createdAt,
      })),
      staleAfterHours: this.staleAfterMs / (60 * 60 * 1000),
      generatedAt: now,
    };
  }

  async policyDevices(
    actor: AuthenticatedUser,
    id: string,
    query: SoftwareCompliancePolicyDevicesQueryDto,
  ) {
    const context = await this.loadEvaluationContext(actor, { includeInactive: true, policyIds: [id] });
    const policy = context.policies[0];
    if (!policy) throw new NotFoundException("Software policy not found");
    const now = new Date();

    const search = query.search?.trim().toLocaleLowerCase("en-US");
    const branchFilter = query.branch?.trim().toLocaleLowerCase("en-US");
    const rows = context.devices
      .map((device) => ({ device, result: this.evaluatePolicy(context, id, device, now) }))
      .filter((entry) => entry.result.reason !== "OUT_OF_SCOPE")
      .map(({ device, result }) => ({
        deviceId: device.deviceId,
        computerName: device.computerName,
        branch: device.branch,
        state: result.state,
        reason: result.reason,
        installedVersion: result.installedVersion,
        approvedVersion: result.approvedVersion,
        requiredVersion: result.requiredVersion,
        lastInventoryAt: result.lastInventoryAt,
      }))
      .filter((row) => {
        if (query.state && row.state !== query.state) return false;
        if (branchFilter && (row.branch ?? "").toLocaleLowerCase("en-US") !== branchFilter) return false;
        if (search && !row.computerName.toLocaleLowerCase("en-US").includes(search)) return false;
        return true;
      })
      .sort(
        (left, right) =>
          (STATE_ORDER[left.state] ?? 9) - (STATE_ORDER[right.state] ?? 9) ||
          left.computerName.localeCompare(right.computerName, "ar"),
      );

    const pageSize = query.pageSize ?? 10;
    const total = rows.length;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(query.page ?? 1, pageCount);

    return {
      policy: this.summarizePolicy(policy),
      data: rows.slice((page - 1) * pageSize, page * pageSize),
      pagination: { page, pageSize, total, pageCount },
      generatedAt: now,
    };
  }

  async policyHistory(actor: AuthenticatedUser, id: string, query: SoftwareComplianceHistoryQueryDto) {
    const policy = await this.prisma.masterSoftware.findUnique({ where: { id }, select: { id: true } });
    if (!policy) throw new NotFoundException("Software policy not found");
    const pageSize = query.pageSize ?? 10;
    const [rows, total] = await Promise.all([
      this.prisma.softwarePolicyHistory.findMany({
        where: { policyId: id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: ((query.page ?? 1) - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          action: true,
          summary: true,
          changes: true,
          actorId: true,
          createdAt: true,
        },
      }),
      this.prisma.softwarePolicyHistory.count({ where: { policyId: id } }),
    ]);

    const actorIds = [...new Set(rows.map((row) => row.actorId).filter((value): value is string => Boolean(value)))];
    const actors = actorIds.length
      ? await this.prisma.adminAccount.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, fullName: true, username: true },
        })
      : [];
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));

    return {
      data: rows.map((row) => ({
        ...row,
        actor: row.actorId ? actorById.get(row.actorId) ?? null : null,
      })),
      pagination: {
        page: query.page ?? 1,
        pageSize,
        total,
        pageCount: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async policyExemptions(
    actor: AuthenticatedUser,
    id: string,
    query: SoftwareComplianceHistoryQueryDto,
  ) {
    const policy = await this.prisma.masterSoftware.findUnique({ where: { id }, select: { id: true } });
    if (!policy) throw new NotFoundException("Software policy not found");
    const pageSize = query.pageSize ?? 10;
    const [rows, total] = await Promise.all([
      this.prisma.softwarePolicyExemption.findMany({
        where: { policyId: id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: ((query.page ?? 1) - 1) * pageSize,
        take: pageSize,
        include: { device: { select: { id: true, computerName: true } } },
      }),
      this.prisma.softwarePolicyExemption.count({ where: { policyId: id } }),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.id,
        deviceId: row.deviceId,
        computerName: row.device.computerName,
        reason: row.reason,
        expiresAt: row.expiresAt,
        createdAt: row.createdAt,
        active: !row.expiresAt || row.expiresAt.getTime() > Date.now(),
      })),
      pagination: {
        page: query.page ?? 1,
        pageSize,
        total,
        pageCount: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  /** Prevents a branch-scoped administrator from acting on foreign devices. */
  private async assertDeviceInScope(actor: AuthenticatedUser, deviceId: string) {
    const scope = this.resolveDeviceScope(actor);
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      select: { id: true, computerName: true, domain: true },
    });
    if (!device) throw new NotFoundException("Device not found");
    if (!scope.allBranches) {
      const rules = await this.prisma.branchPattern.findMany({ orderBy: [{ pattern: "desc" }] });
      const branch = this.resolveBranch(device, rules);
      if (!branch || !scope.branch || branch.toLocaleLowerCase("en-US") !== scope.branch.toLocaleLowerCase("en-US")) {
        throw new NotFoundException("Device not found");
      }
    }
    return device;
  }

  async addExemption(
    actor: AuthenticatedUser,
    policyId: string,
    dto: { deviceId: string; reason: string; expiresAt?: string },
  ) {
    const policy = await this.prisma.masterSoftware.findUnique({
      where: { id: policyId },
      select: { id: true, name: true },
    });
    if (!policy) throw new NotFoundException("Software policy not found");
    const device = await this.assertDeviceInScope(actor, dto.deviceId);

    const reason = dto.reason?.trim();
    if (!reason || reason.length < 3) throw new BadRequestException("An exemption reason is required");
    let expiresAt: Date | null = null;
    if (dto.expiresAt) {
      const parsed = new Date(dto.expiresAt);
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException("Invalid exemption expiry date");
      if (parsed.getTime() <= Date.now()) {
        throw new BadRequestException("Exemption expiry must be in the future");
      }
      expiresAt = parsed;
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const exemption = await tx.softwarePolicyExemption.create({
          data: { policyId, deviceId: dto.deviceId, reason, createdById: actor.id, expiresAt },
        });
        await tx.softwarePolicyHistory.create({
          data: {
            policyId,
            actorId: actor.id,
            action: SoftwarePolicyChangeAction.EXEMPTION_ADDED,
            summary: "Device exemption added",
            changes: { deviceId: dto.deviceId, computerName: device.computerName, reason, expiresAt },
          },
        });
        await tx.applicationLog.create({
          data: {
            userId: actor.id,
            level: "INFO",
            source: "BACKEND",
            message: "Software policy exemption added",
            details: { policyId, policyName: policy.name, deviceId: dto.deviceId },
          },
        });
        return exemption;
      });
      return {
        id: created.id,
        deviceId: created.deviceId,
        computerName: device.computerName,
        reason: created.reason,
        expiresAt: created.expiresAt,
        createdAt: created.createdAt,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("This device already has an exemption for this policy");
      }
      throw error;
    }
  }

  async removeExemption(actor: AuthenticatedUser, policyId: string, exemptionId: string) {
    const exemption = await this.prisma.softwarePolicyExemption.findFirst({
      where: { id: exemptionId, policyId },
      select: { id: true, deviceId: true, reason: true },
    });
    if (!exemption) throw new NotFoundException("Exemption not found");

    await this.prisma.$transaction(async (tx) => {
      await tx.softwarePolicyExemption.delete({ where: { id: exemption.id } });
      await tx.softwarePolicyHistory.create({
        data: {
          policyId,
          actorId: actor.id,
          action: SoftwarePolicyChangeAction.EXEMPTION_REMOVED,
          summary: "Device exemption removed",
          changes: { deviceId: exemption.deviceId, reason: exemption.reason },
        },
      });
      await tx.applicationLog.create({
        data: {
          userId: actor.id,
          level: "INFO",
          source: "BACKEND",
          message: "Software policy exemption removed",
          details: { policyId, deviceId: exemption.deviceId },
        },
      });
    });
    return { id: exemption.id, removed: true };
  }

  // ---------------------------------------------------------------------------
  // Device detail and reporting
  // ---------------------------------------------------------------------------

  async deviceCompliance(actor: AuthenticatedUser, deviceId: string) {
    const device = await this.assertDeviceInScope(actor, deviceId);
    const [branchRules, policies] = await Promise.all([
      this.prisma.branchPattern.findMany({ orderBy: [{ pattern: "desc" }] }),
      this.loadPolicies({ includeInactive: false }),
    ]);
    const branch = this.resolveBranch(device, branchRules);
    const [agent, latest] = await Promise.all([
      this.prisma.windowsAgent.findFirst({
        where: { deviceId, isDeleted: false, lastInventoryAt: { not: null } },
        orderBy: { lastInventoryAt: "desc" },
        select: { lastInventoryAt: true },
      }),
      this.prisma.installedSoftware.aggregate({ where: { deviceId }, _max: { updatedAt: true } }),
    ]);
    const lastInventoryAt = agent?.lastInventoryAt ?? latest._max.updatedAt ?? null;

    const rules = policies.map((policy) => this.toRule(policy));
    const matcherNames = new Set(rules.flatMap((rule) => rule.matchers.map((matcher) => matcher.normalizedName)));
    const installations = matcherNames.size
      ? await this.prisma.installedSoftware.findMany({
          where: { deviceId, normalizedName: { in: [...matcherNames] } },
          select: { name: true, normalizedName: true, version: true, publisher: true },
        })
      : [];

    const snapshot: DeviceSoftwareSnapshot = {
      deviceId,
      computerName: device.computerName,
      branch,
      lastInventoryAt,
      installations,
    };
    const now = new Date();
    const counts = emptyComplianceCounts();
    const results = policies
      .map((policy, index) => {
        const result = evaluatePolicyForDevice(rules[index], snapshot, {
          now,
          staleAfterMs: this.staleAfterMs,
          exemptDeviceIds: this.activeExemptionDeviceIds(policy, now),
        });
        tallyCompliance(counts, result.state);
        return {
          policyId: policy.id,
          softwareName: policy.name,
          category: policy.category,
          criticality: policy.criticality,
          isMandatory: policy.isMandatory,
          comparisonMode: policy.comparisonMode,
          state: result.state,
          reason: result.reason,
          installedVersion: result.installedVersion,
          approvedVersion: result.approvedVersion,
          requiredVersion: result.requiredVersion,
          lastInventoryAt: result.lastInventoryAt,
        };
      })
      .sort(
        (left, right) =>
          (STATE_ORDER[left.state] ?? 9) - (STATE_ORDER[right.state] ?? 9) ||
          (CRITICALITY_ORDER[left.criticality] ?? 9) - (CRITICALITY_ORDER[right.criticality] ?? 9) ||
          left.softwareName.localeCompare(right.softwareName, "ar"),
      );

    return {
      device: { id: deviceId, computerName: device.computerName, branch, lastInventoryAt },
      summary: {
        ...counts,
        policyCount: policies.length,
        compliancePercent: compliancePercentage(counts),
        staleAfterHours: this.staleAfterMs / (60 * 60 * 1000),
      },
      results,
      generatedAt: now,
    };
  }

  private async buildReportRows(
    actor: AuthenticatedUser,
    query: SoftwareComplianceReportQueryDto,
  ): Promise<{ rows: EvaluationRow[]; generatedAt: Date }> {
    const context = await this.loadEvaluationContext(actor, {
      includeInactive: false,
      policyIds: query.policyId ? [query.policyId] : undefined,
    });
    const now = new Date();
    const search = query.search?.trim().toLocaleLowerCase("en-US");
    const branchFilter = query.branch?.trim().toLocaleLowerCase("en-US");
    const departmentFilter = query.department?.trim().toLocaleLowerCase("en-US");
    const deviceFilter = query.device?.trim().toLocaleLowerCase("en-US");
    const rows: EvaluationRow[] = [];

    for (const policy of context.policies) {
      if (query.criticality && policy.criticality !== query.criticality) continue;
      for (const device of context.devices) {
        const result = this.evaluatePolicy(context, policy.id, device, now);
        if (result.reason === "OUT_OF_SCOPE") continue;
        if (query.state && result.state !== query.state) continue;
        if (branchFilter && (device.branch ?? "").toLocaleLowerCase("en-US") !== branchFilter) continue;
        if (departmentFilter && (device.department ?? "").toLocaleLowerCase("en-US") !== departmentFilter) continue;
        const freshness = resolveInventoryFreshness(device.lastInventoryAt, {
          now,
          staleAfterMs: this.staleAfterMs,
        });
        if (query.freshness && freshness !== query.freshness) continue;
        if (deviceFilter) {
          const deviceHaystack = `${device.computerName} ${device.serialNumber ?? ""}`.toLocaleLowerCase("en-US");
          if (!deviceHaystack.includes(deviceFilter)) continue;
        }
        if (search) {
          const haystack = `${device.computerName} ${policy.name}`.toLocaleLowerCase("en-US");
          if (!haystack.includes(search)) continue;
        }
        rows.push({
          deviceId: device.deviceId,
          computerName: device.computerName,
          serialNumber: device.serialNumber,
          branch: device.branch,
          department: device.department,
          assignedUser: device.assignedUser,
          policyId: policy.id,
          policyName: policy.name,
          category: policy.category,
          criticality: policy.criticality,
          isMandatory: policy.isMandatory,
          state: result.state,
          reason: result.reason,
          installedVersion: result.installedVersion,
          approvedVersion: result.approvedVersion,
          requiredVersion: result.requiredVersion,
          lastInventoryAt: result.lastInventoryAt,
          freshness,
        });
      }
    }

    rows.sort(
      (left, right) =>
        (STATE_ORDER[left.state] ?? 9) - (STATE_ORDER[right.state] ?? 9) ||
        (CRITICALITY_ORDER[left.criticality] ?? 9) - (CRITICALITY_ORDER[right.criticality] ?? 9) ||
        left.computerName.localeCompare(right.computerName, "ar") ||
        left.policyName.localeCompare(right.policyName, "ar"),
    );
    return { rows, generatedAt: now };
  }

  /**
   * Per-software rollup of the filtered evaluation rows. Counting happens on
   * the server so the UI never re-derives compliance rules.
   */
  private summarizeSoftwareBreakdown(rows: EvaluationRow[]) {
    const byPolicy = new Map<string, {
      policyId: string;
      name: string;
      approvedVersion: string | null;
      requiredVersion: string | null;
      criticality: SoftwareCriticality;
      isMandatory: boolean;
      compliant: number;
      outdated: number;
      missing: number;
      unknown: number;
      exempt: number;
      total: number;
    }>();

    for (const row of rows) {
      const entry = byPolicy.get(row.policyId) ?? {
        policyId: row.policyId,
        name: row.policyName,
        approvedVersion: row.approvedVersion,
        requiredVersion: row.requiredVersion,
        criticality: row.criticality,
        isMandatory: row.isMandatory,
        compliant: 0,
        outdated: 0,
        missing: 0,
        unknown: 0,
        exempt: 0,
        total: 0,
      };
      entry.total += 1;
      if (row.state === "COMPLIANT") entry.compliant += 1;
      else if (row.state === "ERROR") entry.outdated += 1;
      else if (row.state === "CRITICAL") entry.missing += 1;
      else if (row.state === "UNKNOWN") entry.unknown += 1;
      else entry.exempt += 1;
      byPolicy.set(row.policyId, entry);
    }

    return [...byPolicy.values()].sort(
      (left, right) =>
        (right.missing + right.outdated) - (left.missing + left.outdated) ||
        (CRITICALITY_ORDER[left.criticality] ?? 9) - (CRITICALITY_ORDER[right.criticality] ?? 9) ||
        left.name.localeCompare(right.name, "ar"),
    );
  }

  async report(actor: AuthenticatedUser, query: SoftwareComplianceReportQueryDto) {
    const { rows, generatedAt } = await this.buildReportRows(actor, query);
    const counts = emptyComplianceCounts();
    for (const row of rows) tallyCompliance(counts, row.state);

    const pageSize = query.pageSize ?? 10;
    const total = rows.length;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(query.page ?? 1, pageCount);
    return {
      data: rows.slice((page - 1) * pageSize, page * pageSize),
      software: this.summarizeSoftwareBreakdown(rows),
      summary: {
        ...counts,
        compliancePercent: compliancePercentage(counts),
        staleAfterHours: this.staleAfterMs / (60 * 60 * 1000),
        generatedAt,
      },
      pagination: { page, pageSize, total, pageCount },
    };
  }

  /**
   * CSV export of every filtered row (not only the current page), UTF-8 BOM and
   * CRLF line endings, matching the existing export conventions.
   */
  async exportReport(
    actor: AuthenticatedUser,
    query: SoftwareComplianceReportQueryDto,
  ): Promise<Readable> {
    const { rows } = await this.buildReportRows(actor, query);
    return Readable.from(this.reportCsvRows(rows));
  }

  private async *reportCsvRows(rows: EvaluationRow[]): AsyncGenerator<string> {
    yield "\uFEFF";
    yield [
      "الجهاز",
      "الفرع",
      "البرنامج",
      "الفئة",
      "الأهمية",
      "إلزامي",
      "الحالة",
      "السبب",
      "الإصدار المثبت",
      "الإصدار المعتمد",
      "الإصدار المطلوب",
      "آخر جرد",
    ].map(csvCell).join(",") + "\r\n";

    for (let index = 0; index < rows.length; index += CSV_EXPORT_BATCH_SIZE) {
      const batch = rows.slice(index, index + CSV_EXPORT_BATCH_SIZE);
      yield batch
        .map((row) => [
          row.computerName,
          row.branch ?? "",
          row.policyName,
          row.category ?? "",
          row.criticality,
          row.isMandatory ? "نعم" : "لا",
          row.state,
          row.reason,
          row.installedVersion ?? "",
          row.approvedVersion ?? "",
          row.requiredVersion ?? "",
          row.lastInventoryAt,
        ].map(csvCell).join(","))
        .join("\r\n") + "\r\n";
    }
  }
}
