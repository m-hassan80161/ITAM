import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ConfigService } from "@nestjs/config";
import {
  randomBytes,
  createHash,
  createPublicKey,
  scryptSync,
  timingSafeEqual,
  verify as verifySignature,
} from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { basename, dirname, join, resolve, sep } from "node:path";
import { PrismaService } from "../../common/prisma/prisma.service";
import { InventoryPayloadDto } from "../inventory/dto/inventory-payload.dto";
import { InventoryService } from "../inventory/inventory.service";
import { classifyStorage } from "../inventory/storage-classification.util";
import { LogsService } from "../logs/logs.service";
import { EnrollAgentDto } from "./dto/enroll-agent.dto";
import { AgentHeartbeatDto } from "./dto/agent-heartbeat.dto";
import { AgentUpdateStatusDto } from "./dto/agent-update-status.dto";
import {
  EnrollmentRequestContext,
} from "./dto/agent-enrollment-policy.dto";
import { AGENT_SERVER_URL_PATTERN } from "./dto/agent-credential-lifecycle.dto";
import {
  CONFIG_PASSWORD_FAILURE_LIMIT,
  CONFIG_PASSWORD_FAILURE_WINDOW_MS,
  SlidingWindowRateLimiterService,
} from "../../common/security/sliding-window-rate-limiter.service";
import {
  decideHardwareIdentityMatch,
  extractHardwareIdentity,
  normalizeBiosSerial,
  normalizeMacAddress,
  normalizeMacAddresses,
  type NormalizedHardwareIdentity,
} from "../../common/identity/device-identity.util";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { hasPermission } from "../permissions/permission-checks";
import {
  IdentityCandidateQueryDto,
  IdentityHistoryQueryDto,
  PendingIdentityQueryDto,
  ResolveDeviceIdentityDto,
} from "./dto/identity-resolution.dto";

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const SCAN_RETRY_AFTER_MS = 10 * 60 * 1000;
const UPDATE_INSTALL_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_RELEASE_SIZE = 200 * 1024 * 1024;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
/** How long an administrator-requested credential rotation stays open for the Agent to complete. */
const CREDENTIAL_ROTATION_TTL_MS = 24 * 60 * 60 * 1000;
/** Agent credentials are 32 random bytes encoded as base64url (43 characters). */
const AGENT_SECRET_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
/**
 * Automatic enrollment is intentionally open to any device that can reach the
 * endpoint, so it is rate limited per client IP and globally. A GPO rollout of a
 * whole branch can enroll many devices through one NAT address, therefore the
 * per-IP default is deliberately generous and configurable through
 * `AGENT_ENROLL_IP_HOURLY_LIMIT`.
 */
const ENROLLMENT_WINDOW_MS = 60 * 60 * 1000;
const DEFAULT_ENROLLMENT_IP_LIMIT = 60;
const DEFAULT_ENROLLMENT_GLOBAL_LIMIT = 1200;

type UploadedRelease = {
  originalname: string;
  size: number;
  buffer: Buffer;
};

/** Numeric semver comparison used to block Agent downgrades at publish time. */
function compareReleaseVersions(candidate: string, current: string): number {
  const parse = (value: string) => {
    const [core, prerelease = ""] = value.split("-", 2);
    return {
      parts: core.split(".").map((part) => Number.parseInt(part, 10) || 0),
      prerelease,
    };
  };
  const left = parse(candidate);
  const right = parse(current);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left.parts[index] ?? 0) - (right.parts[index] ?? 0);
    if (difference !== 0) return difference > 0 ? 1 : -1;
  }
  if (left.prerelease === right.prerelease) return 0;
  // A pre-release is always older than the matching plain version.
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  return left.prerelease.localeCompare(right.prerelease);
}

function isJsonObject(
  value: Prisma.InputJsonValue | null | undefined,
): value is Prisma.InputJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeJsonValue(value: Prisma.InputJsonValue | null): Prisma.InputJsonValue | null {
  if (typeof value === "string") return value.replace(/\u0000/g, "");
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeJsonValue(entry)) as Prisma.InputJsonArray;
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key.replace(/\u0000/g, ""),
        sanitizeJsonValue(entry),
      ]),
    ) as Prisma.InputJsonObject;
  }
  return value;
}

@Injectable()
export class WindowsAgentService {
  private readonly logger = new Logger(WindowsAgentService.name);
  /** Prevents one warning per enrollment attempt when the policy table is missing. */
  private warnedMissingEnrollmentPolicy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly inventory: InventoryService,
    private readonly logs: LogsService,
    private readonly configurationRateLimiter: SlidingWindowRateLimiterService = new SlidingWindowRateLimiterService(),
  ) {}

  /**
   * Automatic enrollment: a freshly installed Agent proves nothing but its
   * hardware identity, and the server issues a unique credential for the new
   * Agent row. There is no enrollment token (removed by the 2026-12-31 redesign).
   *
   * Because the endpoint is necessarily unauthenticated, the following controls
   * replace the token:
   *  1. per-IP and global rate limiting (before any database work);
   *  2. an administrator kill switch (`WindowsAgentEnrollmentPolicy`);
   *  3. transactional identity resolution with advisory locks so concurrent
   *     requests cannot create duplicate Agents for one installation or one
   *     hardware identity;
   *  4. a fresh installation may never take over a Device already associated
   *     with any Agent row — that case is routed to manual identity resolution;
   *  5. audit logging of every successful enrollment without any secret value.
   */
  async enroll(dto: EnrollAgentDto, context: EnrollmentRequestContext = {}) {
    const ipAddress = this.cleanNullableText(context.ipAddress) ?? "unknown";
    await this.assertAutomaticEnrollmentAllowed(ipAddress);

    const secret = randomBytes(32).toString("base64url");
    const secretHash = this.hash(secret);
    const macAddresses = this.normalizeMacAddresses(dto.macAddresses);
    const snapshot = dto.snapshot
      ? sanitizeJsonValue(dto.snapshot) as Prisma.InputJsonObject
      : undefined;
    const computerName = this.cleanText(dto.computerName);
    if (!computerName) throw new BadRequestException("computerName is required");
    const snapshotSerial = snapshot && typeof snapshot.computerSerialNumber === "string"
      ? snapshot.computerSerialNumber : undefined;
    const hardware = extractHardwareIdentity({
      biosSerial: dto.biosSerial,
      physicalMacAddresses: dto.physicalMacAddresses,
      macAddresses: dto.macAddresses,
      snapshotSerial,
    });
    const now = new Date();
    const inventoryPayload = snapshot ? this.toInventoryPayload(snapshot, dto) : undefined;

    const agent = await this.prisma.$transaction(async (transaction) => {
      await this.lockIdentityKeys(transaction, [
        `computer:${computerName}`,
        `install:${dto.installId}`,
        ...(hardware.biosSerial ? [`bios:${hardware.biosSerial}`] : []),
        ...hardware.macAddresses.map((mac) => `mac:${mac}`),
      ]);
      const existing = await transaction.windowsAgent.findUnique({
        where: { installId: dto.installId },
        select: { isDeleted: true },
      });
      // A soft-deleted Agent still holds the unique `installId`, so the same
      // installation cannot enroll again until the device's local state is cleared.
      // Say that explicitly: "already enrolled" would be wrong and would send an
      // operator looking for a credential that no longer authorizes anything.
      if (existing?.isDeleted) {
        throw new ConflictException({
          statusCode: 409,
          message:
            "This agent installation was deleted in ITAM. Remove %ProgramData%\\ITAM\\WindowsAgent\\install-id and credential.bin on the device, then restart the service so it enrolls as a new Agent.",
          code: "AGENT_INSTALLATION_DELETED",
        });
      }
      // Automatic enrollment must not change an existing Agent's administrative
      // state. This includes revoked credentials; recovery requires an explicit
      // administrator action rather than possession of the public Install ID.
      if (existing) {
        throw new ConflictException("This agent installation is already enrolled");
      }

      // The token reservation that used to live here is gone: automatic
      // enrollment has no token. Duplicate/concurrent protection now relies on
      // the advisory locks above plus the unique `installId` constraint.
      const decision = await this.resolveHardwareIdentity(transaction, hardware);
      let pendingReason: string | null = null;
      let targetDeviceId: string | undefined;

      if (decision.status === "PENDING") {
        pendingReason = decision.reason;
      } else if (decision.status === "MATCHED") {
        targetDeviceId = decision.deviceId;
      } else {
        const nameOwner = await transaction.device.findUnique({
          where: { computerName }, select: { id: true },
        });
        if (nameOwner) pendingReason = "COMPUTER_NAME_CONFLICT";
      }

      // Hardware identity is not proof of ownership. A fresh installation must
      // not bypass an existing Agent's disabled, deleted, or revoked state.
      if (!pendingReason && targetDeviceId) {
        const occupyingAgent = await transaction.windowsAgent.findFirst({
          where: {
            deviceId: targetDeviceId,
          },
          select: { id: true },
        });
        if (occupyingAgent) {
          pendingReason = "DEVICE_ALREADY_HAS_ACTIVE_AGENT";
          targetDeviceId = undefined;
        }
      }

      const pending = pendingReason !== null;

      const agentRowData = {
        computerName,
        primaryMac: hardware.macAddresses[0] ?? macAddresses[0] ?? null,
        macAddresses: hardware.macAddresses.length ? hardware.macAddresses : macAddresses,
        biosSerial: hardware.biosSerial,
        ipAddresses: this.normalizeIpAddresses(dto.ipAddresses),
        loggedInUser: this.cleanNullableText(dto.loggedInUser),
        domain: this.cleanNullableText(dto.domain),
        osName: this.cleanNullableText(dto.osName),
        osVersion: this.cleanNullableText(dto.osVersion),
        agentVersion: this.cleanText(dto.agentVersion),
        secretHash,
        enrollmentMethod: "AUTOMATIC" as const,
        identityStatus: pending ? ("PENDING_IDENTITY_RESOLUTION" as const) : ("ACTIVE" as const),
        identityConflictReason: pendingReason,
        lastInventoryAt: snapshot && !pending ? now : null,
        ...(snapshot ? { snapshot } : {}),
        lastSeenAt: now,
      };

      let createdAgent: { id: string };
      try {
        createdAgent = await transaction.windowsAgent.create({
          data: { installId: dto.installId, ...agentRowData },
          select: { id: true },
        });
      } catch (error) {
        if (this.isPrismaUniqueViolation(error)) {
          throw new ConflictException("This agent installation is already enrolled");
        }
        throw error;
      }

      if (pending) {
        return {
          agentId: createdAgent.id,
          identityStatus: "PENDING_IDENTITY_RESOLUTION" as const,
          identityConflictReason: pendingReason,
          recovered: false,
        };
      }

      let deviceId: string | undefined = targetDeviceId;
      if (inventoryPayload) {
        const ingested = await this.inventory.ingest(inventoryPayload, transaction, {
          targetDeviceId: deviceId, hardwareIdentity: hardware,
        });
        deviceId = ingested?.deviceId ?? targetDeviceId ?? null;
      } else if (targetDeviceId) {
        await this.inventory.syncDeviceIdentities(transaction, targetDeviceId, hardware);
      }
      if (deviceId) {
        await transaction.windowsAgent.update({
          where: { id: createdAgent.id }, data: { deviceId }, select: { id: true },
        });
      }
      return {
        agentId: createdAgent.id,
        deviceId,
        identityStatus: "ACTIVE" as const,
        identityConflictReason: null,
        recovered: false,
      };
    });

    // Audit trail for an unauthenticated endpoint. The credential is never logged.
    await this.logs.info(
      "Agent enrolled automatically",
      {
        category: "AGENT_ENROLLMENT",
        method: "AUTOMATIC",
        agentId: agent.agentId,
        installId: dto.installId,
        computerName,
        clientIpAddress: ipAddress,
        identityStatus: agent.identityStatus,
        identityConflictReason: agent.identityConflictReason,
      },
    );

    return {
      agentId: agent.agentId,
      secret,
      identityStatus: agent.identityStatus,
      ...(agent.identityConflictReason
        ? { identityConflictReason: agent.identityConflictReason } : {}),
    };
  }

  /**
   * Enforces the global enrollment kill switch and the enrollment rate limits.
   * Runs before any database write so a flood cannot consume resources.
   *
   * The policy row is read defensively: if the additive
   * `20261231140000_automatic_agent_enrollment` migration has not been applied
   * yet, the switch is treated as "enabled" (enrollment is the default state)
   * and a warning is logged once instead of failing every enrollment.
   */
  private async assertAutomaticEnrollmentAllowed(ipAddress: string) {
    const enabled = await this.isAutomaticEnrollmentEnabled();
    if (!enabled) {
      throw new ForbiddenException({
        statusCode: 403,
        message: "Automatic Agent enrollment is disabled by an administrator",
        code: "AGENT_ENROLLMENT_DISABLED",
      });
    }

    const ipLimit = this.positiveIntConfig("AGENT_ENROLL_IP_HOURLY_LIMIT", DEFAULT_ENROLLMENT_IP_LIMIT);
    const globalLimit = this.positiveIntConfig(
      "AGENT_ENROLL_GLOBAL_HOURLY_LIMIT",
      DEFAULT_ENROLLMENT_GLOBAL_LIMIT,
    );
    const limiter = this.configurationRateLimiter;
    const ipKey = `agent-enroll:ip:${ipAddress}`;
    if (limiter.isBlocked(ipKey, ipLimit, ENROLLMENT_WINDOW_MS)) {
      this.logger.warn(
        `Automatic Agent enrollment was rate limited for ${ipAddress} (limit ${ipLimit}/hour).`,
      );
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: "Too many enrollment requests from this address",
          code: "AGENT_ENROLLMENT_RATE_LIMITED",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (limiter.isBlocked("agent-enroll:global", globalLimit, ENROLLMENT_WINDOW_MS)) {
      this.logger.warn(
        `Automatic Agent enrollment was rate limited globally (limit ${globalLimit}/hour).`,
      );
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: "Automatic enrollment capacity reached; retry later",
          code: "AGENT_ENROLLMENT_RATE_LIMITED",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    limiter.recordFailure(ipKey, ENROLLMENT_WINDOW_MS);
    limiter.recordFailure("agent-enroll:global", ENROLLMENT_WINDOW_MS);
  }

  private async isAutomaticEnrollmentEnabled(): Promise<boolean> {
    try {
      const policy = await this.prisma.windowsAgentEnrollmentPolicy.findUnique({
        where: { id: "global" },
        select: { automaticEnrollmentEnabled: true },
      });
      return policy?.automaticEnrollmentEnabled ?? true;
    } catch (error) {
      if (!this.warnedMissingEnrollmentPolicy) {
        this.warnedMissingEnrollmentPolicy = true;
        this.logger.warn(
          `Automatic enrollment policy could not be read (${
            error instanceof Error ? error.message : "unknown error"
          }); treating automatic enrollment as enabled. Apply migration 20261231140000_automatic_agent_enrollment to activate the kill switch.`,
        );
      }
      return true;
    }
  }

  private positiveIntConfig(key: string, fallback: number): number {
    const raw = this.config.get<string | number>(key);
    const parsed = typeof raw === "number" ? raw : Number.parseInt(raw ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  /** Current global automatic-enrollment policy (administrator console). */
  async enrollmentPolicy() {
    return { automaticEnrollmentEnabled: await this.isAutomaticEnrollmentEnabled() };
  }

  /**
   * Enables/disables automatic enrollment for the whole fleet and audits the
   * decision. Reuses the existing `agents.enrollment.manage` permission key.
   */
  async setEnrollmentPolicy(actor: AuthenticatedUser, automaticEnrollmentEnabled: boolean) {
    if (!hasPermission(actor, "agents.enrollment.manage")) {
      throw new ForbiddenException("Insufficient permissions");
    }
    await this.prisma.windowsAgentEnrollmentPolicy.upsert({
      where: { id: "global" },
      create: { id: "global", automaticEnrollmentEnabled, updatedById: actor.id },
      update: { automaticEnrollmentEnabled, updatedById: actor.id },
      select: { id: true },
    });
    await this.logs.audit(actor.id, "Agent automatic enrollment policy updated", {
      category: "AGENT_ENROLLMENT_POLICY",
      automaticEnrollmentEnabled,
    });
    return { automaticEnrollmentEnabled };
  }

  private async lockIdentityKeys(tx: Prisma.TransactionClient, keys: string[]) {
    for (const key of [...new Set(keys)].sort()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    }
  }

  private async resolveHardwareIdentity(
    tx: Prisma.TransactionClient,
    hardware: NormalizedHardwareIdentity,
  ) {
    const filters: Prisma.DeviceIdentityWhereInput[] = [];
    if (hardware.biosSerial) {
      filters.push({ identifierType: "BIOS_SERIAL", normalizedValue: hardware.biosSerial });
    }
    for (const mac of hardware.macAddresses) {
      filters.push({ identifierType: "MAC", normalizedValue: mac });
    }
    const rows = filters.length === 0 ? [] : await tx.deviceIdentity.findMany({
      where: { status: "ACTIVE", OR: filters },
      select: { deviceId: true, identifierType: true, normalizedValue: true },
    });
    const biosMatches: Record<string, string[]> = {};
    const macMatches: Record<string, string[]> = {};
    for (const row of rows) {
      const bucket = row.identifierType === "BIOS_SERIAL" ? biosMatches : macMatches;
      (bucket[row.normalizedValue] ??= []).push(row.deviceId);
    }
    return decideHardwareIdentityMatch({
      biosSerial: hardware.biosSerial,
      macAddresses: hardware.macAddresses,
      biosMatches,
      macMatches,
    });
  }

  async configurationPasswordStatus() {
    const configuration = await this.prisma.windowsAgentConfigurationPassword.findUnique({
      where: { id: "global" },
      select: { id: true },
    });
    return { configured: configuration !== null };
  }

  async setConfigurationPassword(password: string, confirmation: string, updatedById: string) {
    if (password !== confirmation) {
      throw new BadRequestException("Password confirmation does not match");
    }
    this.validateConfigurationPassword(password);
    const salt = randomBytes(16).toString("hex");
    const passwordHash = scryptSync(password, salt, 64).toString("hex");
    await this.prisma.windowsAgentConfigurationPassword.upsert({
      where: { id: "global" },
      create: { id: "global", passwordHash, salt, updatedById },
      update: { passwordHash, salt, updatedById },
      select: { id: true },
    });
    return { configured: true };
  }

  async authorizeServerChange(installId: string, password: string) {
    const agent = await this.prisma.windowsAgent.findUnique({
      where: { installId },
      select: { isEnabled: true, isDeleted: true },
    });
    if (!agent || !agent.isEnabled || agent.isDeleted) {
      throw new BadRequestException("Agent is not registered or enabled");
    }
    await this.verifyConfigurationPassword(
      password,
      `agent-config:${installId}`,
    );
    return { authorized: true };
  }

  async authorizeExit(installId: string, password: string) {
    return this.authorizeServerChange(installId, password);
  }

  async heartbeat(agentId: string, dto: AgentHeartbeatDto) {
    const macAddresses = this.normalizeMacAddresses(
      dto.physicalMacAddresses ?? dto.macAddresses,
    );
    const now = new Date();
    const installedAgent = await this.prisma.windowsAgent.findUnique({
      where: { id: agentId },
      select: {
        updateStatus: true,
        updateTargetVersion: true,
        updateStatusAt: true,
        agentVersion: true,
        computerName: true,
        scanStatus: true,
        scanStatusAt: true,
        scanRequestedAt: true,
        identityStatus: true,
        identityProofAt: true,
        credentialRotationRequestedAt: true,
        credentialRotationExpiresAt: true,
        updateCheckRequestedAt: true,
        pendingServerUrl: true,
      },
    });
    const isPendingIdentity = installedAgent?.identityStatus === "PENDING_IDENTITY_RESOLUTION";
    const heartbeatVersion = this.cleanText(dto.agentVersion);
    const agentVersionChanged = Boolean(
      installedAgent?.agentVersion &&
      installedAgent.agentVersion !== heartbeatVersion,
    );
    const updateSucceeded = installedAgent?.updateStatus === "INSTALLING" &&
      installedAgent.updateTargetVersion === heartbeatVersion;
    const updateFailed = installedAgent?.updateStatus === "INSTALLING" &&
      installedAgent.updateTargetVersion !== heartbeatVersion &&
      installedAgent.updateStatusAt instanceof Date &&
      now.getTime() - installedAgent.updateStatusAt.getTime() > 15 * 60 * 1000;
    const data = {
      computerName: this.cleanText(dto.computerName),
      primaryMac: macAddresses[0] ?? null,
      macAddresses,
      ...(dto.biosSerial !== undefined ? { biosSerial: normalizeBiosSerial(dto.biosSerial) } : {}),
      ...(isPendingIdentity && !installedAgent?.identityProofAt ? { identityProofAt: now } : {}),
      ...(dto.ipAddresses !== undefined
        ? { ipAddresses: this.normalizeIpAddresses(dto.ipAddresses) }
        : {}),
      loggedInUser: this.cleanNullableText(dto.loggedInUser),
      domain: this.cleanNullableText(dto.domain),
      osName: this.cleanNullableText(dto.osName),
      osVersion: this.cleanNullableText(dto.osVersion),
      agentVersion: heartbeatVersion,
      ...(updateSucceeded || updateFailed
        ? {
            updateStatus: updateSucceeded ? "CURRENT" : "FAILED",
            updateMessage: updateSucceeded
              ? `Installed version ${heartbeatVersion}`
              : `Update to ${installedAgent?.updateTargetVersion} did not complete; Agent is still running ${heartbeatVersion}.`,
            updateStatusAt: now,
          }
        : {}),
      lastSeenAt: now,
    };

    const result = await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data,
      select: { id: true, lastSeenAt: true },
    });
    if ((updateSucceeded || updateFailed) && installedAgent) {
      await this.logs.agentUpdateEvent(
        agentId,
        installedAgent.computerName,
        updateSucceeded ? "CURRENT" : "FAILED",
        installedAgent.updateTargetVersion,
        updateSucceeded
          ? "Agent update installed successfully"
          : `Update did not complete; Agent is still running ${heartbeatVersion}.`,
      );
    }
    let scanRequest = false;
    if (!isPendingIdentity) {
      if (agentVersionChanged) {
        const scanStarted = await this.prisma.windowsAgent.updateMany({
          where: {
            id: agentId,
            agentVersion: heartbeatVersion,
            scanStatus: { not: "SCANNING" },
          },
          data: {
            scanStatus: "SCANNING",
            scanMessage: null,
            scanRequestedAt: now,
            scanStatusAt: now,
          },
        });
        scanRequest = scanStarted.count === 1;
      }
      if (!scanRequest) {
        scanRequest = await this.claimInventoryScan(agentId, installedAgent, now);
      }
    }
    return {
      ...result,
      updateRequest: isPendingIdentity
        ? null
        : await this.getApprovedTargetedUpdate(agentId, heartbeatVersion),
      scanRequest,
      ...(await this.buildAgentDirectives(agentId, installedAgent, dto, now)),
    };
  }

  /**
   * Turns administrator-requested directives into heartbeat response fields.
   *
   * Nothing here mutates credentials: a rotation window only tells the Agent to
   * generate a new secret and submit it through `credential/rotate`, and a
   * server-address migration is acknowledged (or reverted) by the Agent on a
   * later heartbeat.
   */
  private async buildAgentDirectives(
    agentId: string,
    agent: {
      updateCheckRequestedAt: Date | null;
      pendingServerUrl: string | null;
      credentialRotationRequestedAt: Date | null;
      credentialRotationExpiresAt: Date | null;
    } | null,
    dto: AgentHeartbeatDto,
    now: Date,
  ) {
    const directives: {
      credentialRotation?: { expiresAt: Date } | null;
      updateCheckRequested?: boolean;
      pendingServerUrl?: string | null;
    } = {};

    if (
      agent?.credentialRotationRequestedAt &&
      agent.credentialRotationExpiresAt &&
      agent.credentialRotationExpiresAt > now
    ) {
      directives.credentialRotation = { expiresAt: agent.credentialRotationExpiresAt };
    }

    if (agent?.updateCheckRequestedAt) {
      const claimed = await this.prisma.windowsAgent.updateMany({
        where: { id: agentId, updateCheckRequestedAt: { not: null } },
        data: { updateCheckRequestedAt: null },
      });
      directives.updateCheckRequested = claimed.count === 1;
    }

    if (agent?.pendingServerUrl) {
      const pending = agent.pendingServerUrl;
      const reported = typeof dto.serverUrl === "string" ? this.normalizeServerOrigin(dto.serverUrl) : null;
      if (reported === pending) {
        await this.prisma.windowsAgent.updateMany({
          where: { id: agentId, pendingServerUrl: pending },
          data: { pendingServerUrl: null, pendingServerUrlSetAt: null },
        });
        await this.logs.info("Agent server address migration applied", {
          category: "AGENT_SERVER_URL_MIGRATION_APPLIED",
          agentId,
          serverUrl: pending,
        });
      } else {
        const rejected = typeof dto.rejectedServerUrl === "string"
          ? this.normalizeServerOrigin(dto.rejectedServerUrl)
          : null;
        if (rejected === pending) {
          await this.prisma.windowsAgent.updateMany({
            where: { id: agentId, pendingServerUrl: pending },
            data: { pendingServerUrl: null, pendingServerUrlSetAt: null },
          });
          await this.logs.warning("Agent reverted an unreachable server address", {
            category: "AGENT_SERVER_URL_MIGRATION_REVERTED",
            agentId,
            serverUrl: pending,
          });
        } else {
          directives.pendingServerUrl = pending;
        }
      }
    }

    return directives;
  }

  private normalizeServerOrigin(value: string) {
    return value.trim().replace(/\/+$/, "");
  }

  private async claimInventoryScan(
    agentId: string,
    agent: { scanStatus: string; scanStatusAt: Date | null; scanRequestedAt: Date | null } | null,
    now: Date,
  ) {
    if (!agent) return false;
    const staleScan = agent.scanStatus === "SCANNING" &&
      agent.scanStatusAt !== null &&
      now.getTime() - agent.scanStatusAt.getTime() >= SCAN_RETRY_AFTER_MS;
    const dueRequest = agent.scanStatus === "QUEUED" &&
      agent.scanRequestedAt !== null &&
      agent.scanRequestedAt <= now;
    if (!staleScan && !dueRequest) return false;

    const claimed = await this.prisma.windowsAgent.updateMany({
      where: {
        id: agentId,
        ...(staleScan
          ? { scanStatus: "SCANNING", scanStatusAt: { lte: new Date(now.getTime() - SCAN_RETRY_AFTER_MS) } }
          : { scanStatus: "QUEUED", scanRequestedAt: { lte: now } }),
      },
      data: { scanStatus: "SCANNING", scanStatusAt: now },
    });
    return claimed.count === 1;
  }

  async submitInventoryScan(agentId: string, dto: AgentHeartbeatDto) {
    if (!dto.snapshot) throw new BadRequestException("Inventory scan snapshot is required");
    const agent = await this.prisma.windowsAgent.findFirst({
      where: { id: agentId, isEnabled: true, isDeleted: false, scanStatus: "SCANNING" },
      select: {
        id: true, computerName: true, deviceId: true, identityStatus: true,
        loggedInUser: true, domain: true, osName: true, osVersion: true,
        ipAddresses: true, macAddresses: true, biosSerial: true,
      },
    });
    if (!agent) throw new ConflictException("No inventory scan is currently requested for this Agent");
    if (agent.identityStatus === "PENDING_IDENTITY_RESOLUTION") {
      throw new ConflictException("Agent identity resolution is pending");
    }

    const snapshot = sanitizeJsonValue(dto.snapshot) as Prisma.InputJsonObject;
    const inventoryPayload = this.toInventoryPayload(snapshot, dto);
    const snapshotSerial = typeof snapshot.computerSerialNumber === "string"
      ? snapshot.computerSerialNumber : undefined;
    const hardware = extractHardwareIdentity({
      biosSerial: dto.biosSerial ?? agent.biosSerial,
      physicalMacAddresses: dto.physicalMacAddresses,
      macAddresses: dto.macAddresses,
      snapshotSerial,
    });
    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      await this.lockIdentityKeys(transaction, [
        `computer:${inventoryPayload.computerName}`,
        ...(agent.deviceId ? [`device:${agent.deviceId}`] : []),
        ...(hardware.biosSerial ? [`bios:${hardware.biosSerial}`] : []),
        ...hardware.macAddresses.map((mac) => `mac:${mac}`),
      ]);
      const decision = await this.resolveHardwareIdentity(transaction, hardware);
      const markPending = async (reason: string, candidateDeviceIds: string[] = []) => {
        await transaction.windowsAgent.update({
          where: { id: agentId },
          data: {
            snapshot, lastInventoryAt: now, scanStatus: "COMPLETED", scanMessage: null,
            scanStatusAt: now, identityStatus: "PENDING_IDENTITY_RESOLUTION",
            identityConflictReason: reason, deviceId: null,
            ...(hardware.biosSerial ? { biosSerial: hardware.biosSerial } : {}),
          },
          select: { id: true, scanStatus: true, scanStatusAt: true, lastInventoryAt: true },
        });
        await transaction.applicationLog.create({
          data: {
            level: "WARNING", source: "BACKEND",
            message: "Agent inventory requires manual identity resolution",
            details: { agentId, computerName: agent.computerName, reason, candidateDeviceIds },
          },
        });
        return {
          id: agentId, scanStatus: "COMPLETED", scanStatusAt: now, lastInventoryAt: now,
          identityStatus: "PENDING_IDENTITY_RESOLUTION", identityConflictReason: reason,
        };
      };

      let targetDeviceId: string | undefined;
      if (agent.deviceId) {
        targetDeviceId = agent.deviceId;
        if (decision.status === "PENDING") {
          return markPending(decision.reason, decision.candidateDeviceIds);
        }
        if (decision.status === "MATCHED" && decision.deviceId !== targetDeviceId) {
          return markPending("IDENTIFIER_CONFLICT", [decision.deviceId, targetDeviceId]);
        }
      } else {
        if (decision.status === "PENDING") {
          return markPending(decision.reason, decision.candidateDeviceIds);
        }
        if (decision.status === "MATCHED") {
          targetDeviceId = decision.deviceId;
        } else {
          // Legacy already-enrolled Agent compatibility: adopt its own existing
          // Device by recorded computerName only after hardware checks found no conflict.
          const legacyDevice = await transaction.device.findUnique({
            where: { computerName: inventoryPayload.computerName }, select: { id: true },
          });
          targetDeviceId = legacyDevice?.id;
        }
      }

      const ingestResult = await this.inventory.ingest(inventoryPayload, transaction, {
        targetDeviceId, hardwareIdentity: hardware,
      });
      return transaction.windowsAgent.update({
        where: { id: agentId },
        data: {
          snapshot, lastInventoryAt: now, scanStatus: "COMPLETED", scanMessage: null,
          scanStatusAt: now, deviceId: ingestResult.deviceId,
          identityStatus: "ACTIVE", identityConflictReason: null,
          ...(hardware.biosSerial ? { biosSerial: hardware.biosSerial } : {}),
        },
        select: { id: true, scanStatus: true, scanStatusAt: true, lastInventoryAt: true },
      });
    });
  }

  async reportInventoryScanFailure(agentId: string, message: string) {
    const result = await this.prisma.windowsAgent.updateMany({
      where: { id: agentId, isEnabled: true, isDeleted: false, scanStatus: "SCANNING" },
      data: {
        scanStatus: "FAILED",
        scanStatusAt: new Date(),
        scanMessage: this.cleanText(message).slice(0, 500),
      },
    });
    if (result.count !== 1) {
      throw new ConflictException("No inventory scan is currently active for this Agent");
    }
    return { scanStatus: "FAILED" };
  }

  async requestInventoryScans(agentIds?: string[]) {
    if (agentIds !== undefined && (!Array.isArray(agentIds) || agentIds.some((id) => typeof id !== "string"))) {
      throw new BadRequestException("Agent IDs must be an array of strings");
    }
    const uniqueIds = agentIds === undefined ? undefined : [...new Set(agentIds)];
    if (uniqueIds && uniqueIds.length === 0) {
      throw new BadRequestException("Select at least one Agent to scan");
    }
    const agents = await this.prisma.windowsAgent.findMany({
      where: {
        isEnabled: true,
        isDeleted: false,
        identityStatus: "ACTIVE",
        ...(uniqueIds ? { id: { in: uniqueIds } } : {}),
      },
      select: { id: true, scanStatus: true },
    });
    if (uniqueIds && agents.length !== uniqueIds.length) {
      throw new BadRequestException("Every selected Agent must be enabled");
    }

    const eligibleAgents = agents.filter((agent) =>
      agent.scanStatus !== "QUEUED" && agent.scanStatus !== "SCANNING",
    );
    const requestedAt = new Date();
    const buckets = new Map<number, string[]>();
    for (const agent of eligibleAgents) {
      const minuteOffset = eligibleAgents.length > 1 ? Math.floor(Math.random() * 15) : 0;
      const group = buckets.get(minuteOffset) ?? [];
      group.push(agent.id);
      buckets.set(minuteOffset, group);
    }
    await Promise.all([...buckets.entries()].map(([minuteOffset, ids]) =>
      this.prisma.windowsAgent.updateMany({
        where: { id: { in: ids }, isEnabled: true, isDeleted: false },
        data: {
          scanStatus: "QUEUED",
          scanMessage: null,
          scanRequestedAt: new Date(requestedAt.getTime() + minuteOffset * 60 * 1000),
          scanStatusAt: requestedAt,
        },
      }),
    ));
    return {
      queued: eligibleAgents.length,
      skipped: agents.length - eligibleAgents.length,
      staggeredForMinutes: eligibleAgents.length > 1 ? 15 : 0,
    };
  }

  private async getApprovedTargetedUpdate(agentId: string, agentVersion: string) {
    const target = await this.prisma.windowsAgentReleaseTarget.findFirst({
      where: {
        agentId,
        approvedAt: { not: null },
        release: { targetAll: false },
      },
      orderBy: { approvedAt: "desc" },
      select: { release: { select: { version: true } } },
    });
    const version = target?.release.version;
    if (!version || version === agentVersion) return null;

    const agent = await this.prisma.windowsAgent.findUnique({
      where: { id: agentId },
      select: { updateStatus: true, updateTargetVersion: true },
    });
    if (agent?.updateStatus !== "AVAILABLE" || agent.updateTargetVersion !== version) {
      return null;
    }
    return { version };
  }

  async reportUpdateStatus(agentId: string, dto: AgentUpdateStatusDto) {
    const agent = await this.prisma.windowsAgent.findUnique({
      where: { id: agentId },
      select: { computerName: true, updateStatus: true, updateTargetVersion: true, updateMessage: true },
    });
    if (!agent) throw new NotFoundException("Windows agent not found");
    const targetVersion = dto.targetVersion?.trim() || null;
    const message = dto.message?.replace(/\u0000/g, "").trim().slice(0, 1000) || null;
    const statusChanged = agent.updateStatus !== dto.status ||
      agent.updateTargetVersion !== targetVersion ||
      (dto.status === "FAILED" && agent.updateMessage !== message);
    const update = await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data: {
        updateStatus: dto.status,
        updateTargetVersion: targetVersion,
        updateMessage: message,
        updateStatusAt: new Date(),
      },
      select: {
        id: true,
        updateStatus: true,
        updateTargetVersion: true,
        updateMessage: true,
        updateStatusAt: true,
      },
    });
    if (statusChanged) {
      await this.logs.agentUpdateEvent(
        agentId,
        agent.computerName,
        dto.status,
        targetVersion,
        message,
      );
    }
    return update;
  }

  async listPendingIdentities(query: PendingIdentityQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.WindowsAgentWhereInput = {
      identityStatus: "PENDING_IDENTITY_RESOLUTION",
      isDeleted: false,
      ...(query.conflictReason ? { identityConflictReason: query.conflictReason } : {}),
      ...(search
        ? {
            OR: [
              { computerName: { contains: search, mode: "insensitive" } },
              { biosSerial: { contains: search, mode: "insensitive" } },
              { installId: { contains: search, mode: "insensitive" } },
              { primaryMac: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.windowsAgent.findMany({
        where,
        orderBy: [{ lastSeenAt: "desc" }, { computerName: "asc" }],
        skip: query.skip,
        take: query.take,
        select: {
          id: true, installId: true, computerName: true, primaryMac: true,
          macAddresses: true, biosSerial: true, ipAddresses: true, agentVersion: true,
          identityStatus: true, identityConflictReason: true, identityProofAt: true,
          enrolledAt: true, lastSeenAt: true, scanStatus: true,
        },
      }),
      this.prisma.windowsAgent.count({ where }),
    ]);

    const valueFilters: Prisma.DeviceIdentityWhereInput[] = [];
    for (const row of rows) {
      if (row.biosSerial) {
        valueFilters.push({ identifierType: "BIOS_SERIAL", normalizedValue: row.biosSerial });
      }
      for (const mac of row.macAddresses) {
        valueFilters.push({ identifierType: "MAC", normalizedValue: mac });
      }
    }
    const identityRows = valueFilters.length === 0 ? [] : await this.prisma.deviceIdentity.findMany({
      where: { status: "ACTIVE", OR: valueFilters },
      select: {
        identifierType: true, normalizedValue: true,
        device: {
          select: {
            id: true, computerName: true,
            linkedAsset: { select: { id: true, assetCode: true } },
          },
        },
      },
    });
    const devicesByKey = new Map<string, Array<{
      id: string; computerName: string; linkedAsset: { id: string; assetCode: string } | null;
    }>>();
    for (const row of identityRows) {
      const key = `${row.identifierType}:${row.normalizedValue}`;
      const list = devicesByKey.get(key) ?? [];
      if (!list.some((device) => device.id === row.device.id)) list.push(row.device);
      devicesByKey.set(key, list);
    }

    return {
      data: rows.map((row) => {
        const associated = new Map<string, {
          id: string; computerName: string;
          linkedAsset: { id: string; assetCode: string } | null;
        }>();
        const keys = [
          ...(row.biosSerial ? [`BIOS_SERIAL:${row.biosSerial}`] : []),
          ...row.macAddresses.map((mac) => `MAC:${mac}`),
        ];
        for (const key of keys) {
          for (const device of devicesByKey.get(key) ?? []) {
            associated.set(device.id, device);
          }
        }
        return {
          ...row,
          firstSeenAt: row.enrolledAt,
          physicalMacAddresses: row.macAddresses,
          awaitingAgentCheckIn: row.identityProofAt === null,
          associatedDevices: [...associated.values()],
        };
      }),
      total,
      skip: query.skip,
      take: query.take,
    };
  }

  async searchIdentityCandidates(query: IdentityCandidateQueryDto) {
    const search = query.search?.trim();
    const normalizedSearchMac = search ? normalizeMacAddress(search) : null;
    const normalizedSearchBios = search ? normalizeBiosSerial(search) : null;
    let where: Prisma.DeviceWhereInput | undefined;
    if (search) {
      where = {
        OR: [
          { id: search },
          { computerName: { contains: search, mode: "insensitive" } },
          { computerSerialNumber: { contains: search, mode: "insensitive" } },
          ...(normalizedSearchMac
            ? [{
                identities: {
                  some: {
                    status: "ACTIVE" as const,
                    identifierType: "MAC" as const,
                    normalizedValue: normalizedSearchMac,
                  },
                },
              }]
            : []),
          ...(normalizedSearchBios
            ? [{
                identities: {
                  some: {
                    status: "ACTIVE" as const,
                    identifierType: "BIOS_SERIAL" as const,
                    normalizedValue: { contains: normalizedSearchBios, mode: "insensitive" as const },
                  },
                },
              }]
            : []),
          { linkedAsset: { is: { assetCode: { contains: search, mode: "insensitive" } } } },
          {
            linkedAsset: {
              is: {
                OR: [
                  { serialNumber: { contains: search, mode: "insensitive" } },
                  { manufacturerSerialNumber: { contains: search, mode: "insensitive" } },
                ],
              },
            },
          },
          {
            identities: {
              some: {
                status: "ACTIVE",
                normalizedValue: { contains: search, mode: "insensitive" },
              },
            },
          },
        ],
      };
    }
    const [devices, total] = await this.prisma.$transaction([
      this.prisma.device.findMany({
        where,
        orderBy: [{ lastSeenAt: "desc" }, { computerName: "asc" }],
        skip: query.skip,
        take: query.take,
        include: {
          identities: {
            where: { status: "ACTIVE" },
            select: {
              identifierType: true, normalizedValue: true, isPrimary: true,
              firstSeenAt: true, lastSeenAt: true,
            },
          },
          linkedAsset: {
            select: {
              id: true, assetCode: true, modelName: true, serialNumber: true,
              manufacturerSerialNumber: true,
            },
          },
          agents: {
            orderBy: { enrolledAt: "desc" },
            take: 20,
            select: {
              id: true, installId: true, computerName: true, agentVersion: true,
              lastSeenAt: true, enrolledAt: true, isEnabled: true, isDeleted: true,
              identityStatus: true,
            },
          },
        },
      }),
      this.prisma.device.count({ where }),
    ]);
    const onlineCutoff = Date.now() - ONLINE_WINDOW_MS;
    return {
      data: devices.map((device) => {
        const activeBios = device.identities.find((item) => item.identifierType === "BIOS_SERIAL");
        const activeMacs = device.identities
          .filter((item) => item.identifierType === "MAC")
          .map((item) => item.normalizedValue);
        const agentHistory = device.agents.map((agent) => ({
          ...agent,
          online: agent.isEnabled && !agent.isDeleted &&
            agent.identityStatus === "ACTIVE" &&
            agent.lastSeenAt.getTime() >= onlineCutoff,
        }));
        return {
          deviceId: device.id,
          deviceName: device.computerName,
          biosSerial: activeBios?.normalizedValue ?? normalizeBiosSerial(device.computerSerialNumber),
          macAddresses: activeMacs,
          linkedAsset: device.linkedAsset,
          assetNumber: device.linkedAsset?.assetCode ?? null,
          currentAgent: agentHistory.find((agent) => agent.online) ?? null,
          agentHistory,
          lastSeenAt: device.lastSeenAt,
        };
      }),
      total,
      skip: query.skip,
      take: query.take,
    };
  }

  async listIdentityResolutionHistory(query: IdentityHistoryQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.DeviceIdentityResolutionWhereInput = search
      ? {
          OR: [
            { reason: { contains: search, mode: "insensitive" } },
            { pendingAgentId: { contains: search, mode: "insensitive" } },
            { selectedDeviceId: { contains: search, mode: "insensitive" } },
          ],
        }
      : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.deviceIdentityResolution.findMany({
        where,
        orderBy: { resolvedAt: "desc" },
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.deviceIdentityResolution.count({ where }),
    ]);
    const adminIds = [...new Set(rows.map((row) => row.adminId))];
    const deviceIds = [...new Set(rows.map((row) => row.selectedDeviceId))];
    const agentIds = [...new Set(rows.map((row) => row.pendingAgentId))];
    const assetIds = [...new Set(rows.flatMap((row) => row.trackedAssetId ? [row.trackedAssetId] : []))];
    const [admins, devices, agents, assets] = await Promise.all([
      adminIds.length ? this.prisma.adminAccount.findMany({
        where: { id: { in: adminIds } },
        select: { id: true, username: true, fullName: true },
      }) : Promise.resolve([]),
      deviceIds.length ? this.prisma.device.findMany({
        where: { id: { in: deviceIds } },
        select: { id: true, computerName: true },
      }) : Promise.resolve([]),
      agentIds.length ? this.prisma.windowsAgent.findMany({
        where: { id: { in: agentIds } },
        select: { id: true, installId: true, computerName: true, agentVersion: true },
      }) : Promise.resolve([]),
      assetIds.length ? this.prisma.trackedAsset.findMany({
        where: { id: { in: assetIds } },
        select: { id: true, assetCode: true },
      }) : Promise.resolve([]),
    ]);
    const adminMap = new Map(
      admins.map((item) => [item.id, item] as [string, (typeof admins)[number]]),
    );
    const deviceMap = new Map(
      devices.map((item) => [item.id, item] as [string, (typeof devices)[number]]),
    );
    const agentMap = new Map(
      agents.map((item) => [item.id, item] as [string, (typeof agents)[number]]),
    );
    const assetMap = new Map(
      assets.map((item) => [item.id, item] as [string, (typeof assets)[number]]),
    );
    return {
      data: rows.map((row) => ({
        id: row.id,
        admin: adminMap.get(row.adminId) ?? null,
        pendingAgent: agentMap.get(row.pendingAgentId) ?? null,
        selectedDevice: deviceMap.get(row.selectedDeviceId) ?? null,
        trackedAsset: row.trackedAssetId ? assetMap.get(row.trackedAssetId) ?? null : null,
        trackedAssetId: row.trackedAssetId,
        previousAgentIds: row.previousAgentIds,
        hardwareIdentifiers: row.hardwareIdentifiers,
        reason: row.reason,
        resolutionResult: row.resolutionResult,
        resolvedAt: row.resolvedAt,
      })),
      total,
      skip: query.skip,
      take: query.take,
    };
  }

  async resolvePendingIdentity(
    actor: AuthenticatedUser,
    agentId: string,
    dto: ResolveDeviceIdentityDto,
  ) {
    if (!hasPermission(actor, "agents.identity.resolve")) {
      throw new ForbiddenException("Insufficient permissions");
    }
    if (!dto.confirmed) {
      throw new BadRequestException("Explicit administrator confirmation is required");
    }
    const reason = dto.reason.trim();
    if (reason.length < 3) throw new BadRequestException("Resolution reason is required");
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const agent = await tx.windowsAgent.findUnique({
        where: { id: agentId },
        select: {
          id: true, installId: true, computerName: true, isEnabled: true, isDeleted: true,
          identityStatus: true, identityProofAt: true, secretHash: true, agentVersion: true,
          biosSerial: true, macAddresses: true, primaryMac: true, ipAddresses: true,
          loggedInUser: true, domain: true, osName: true, osVersion: true, snapshot: true,
        },
      });
      if (!agent || agent.isDeleted || !agent.isEnabled) {
        throw new NotFoundException("Pending Agent enrollment not found");
      }
      const snapshotObject = isJsonObject(agent.snapshot) ? agent.snapshot : null;
      const snapshotSerial = snapshotObject && typeof snapshotObject.computerSerialNumber === "string"
        ? snapshotObject.computerSerialNumber : undefined;
      const hardware = extractHardwareIdentity({
        biosSerial: agent.biosSerial,
        physicalMacAddresses: agent.macAddresses,
        snapshotSerial,
      });
      await this.lockIdentityKeys(tx, [
        `agent:${agentId}`,
        `device:${dto.deviceId}`,
        ...(hardware.biosSerial ? [`bios:${hardware.biosSerial}`] : []),
        ...hardware.macAddresses.map((mac) => `mac:${mac}`),
      ]);

      if (agent.identityStatus !== "PENDING_IDENTITY_RESOLUTION") {
        throw new ConflictException("This Agent is not awaiting identity resolution");
      }
      if (agent.installId !== dto.installId) {
        throw new BadRequestException("Agent installation id does not match the pending enrollment");
      }
      if (!agent.secretHash) {
        throw new ConflictException("Pending Agent has no valid enrollment credential");
      }
      if (!agent.identityProofAt) {
        throw new ConflictException(
          "Pending Agent has not completed an authenticated check-in yet; retry after its next heartbeat",
        );
      }

      const device = await tx.device.findUnique({
        where: { id: dto.deviceId },
        select: { id: true, computerName: true, linkedAssetId: true },
      });
      if (!device) throw new NotFoundException("Selected device not found");

      const activeOther = await tx.windowsAgent.findFirst({
        where: {
          deviceId: device.id,
          id: { not: agentId },
          isEnabled: true,
          isDeleted: false,
          identityStatus: "ACTIVE",
          lastSeenAt: { gte: new Date(now.getTime() - ONLINE_WINDOW_MS) },
        },
        select: { id: true, computerName: true },
      });
      if (activeOther) {
        throw new ConflictException(
          "The selected device is already associated with another active Agent",
        );
      }

      const identityFilters: Prisma.DeviceIdentityWhereInput[] = [];
      if (hardware.biosSerial) {
        identityFilters.push({ identifierType: "BIOS_SERIAL", normalizedValue: hardware.biosSerial });
      }
      for (const mac of hardware.macAddresses) {
        identityFilters.push({ identifierType: "MAC", normalizedValue: mac });
      }
      if (identityFilters.length > 0) {
        const conflicts = await tx.deviceIdentity.findMany({
          where: { status: "ACTIVE", deviceId: { not: device.id }, OR: identityFilters },
          select: { deviceId: true, identifierType: true, normalizedValue: true },
        });
        if (conflicts.length > 0) {
          throw new ConflictException(
            "One or more reported hardware identifiers are already assigned to another device",
          );
        }
      }

      const previousAgents = await tx.windowsAgent.findMany({
        where: { deviceId: device.id },
        select: { id: true },
      });
      const previousAgentIds = previousAgents.map((item) => item.id);
      const previousIdentities = await tx.deviceIdentity.findMany({
        where: { deviceId: device.id, status: "ACTIVE" },
        select: { identifierType: true, normalizedValue: true },
      });


      if (snapshotObject) {
        const payload = this.toInventoryPayload(snapshotObject, {
          computerName: agent.computerName,
          loggedInUser: agent.loggedInUser,
          domain: agent.domain,
          osName: agent.osName,
          osVersion: agent.osVersion,
          ipAddresses: agent.ipAddresses,
        });
        await this.inventory.ingest(payload, tx, {
          targetDeviceId: device.id,
          hardwareIdentity: hardware,
          assetMode: "preserveOnly",
        });
      } else {
        await this.inventory.syncDeviceIdentities(tx, device.id, hardware);
        await tx.device.update({
          where: { id: device.id }, data: { lastSeenAt: now }, select: { id: true },
        });
      }

      const resolved = await tx.windowsAgent.updateMany({
        where: {
          id: agentId,
          identityStatus: "PENDING_IDENTITY_RESOLUTION",
          isDeleted: false,
          isEnabled: true,
        },
        data: {
          deviceId: device.id,
          identityStatus: "ACTIVE",
          identityConflictReason: null,
        },
      });
      if (resolved.count !== 1) {
        throw new ConflictException("This Agent identity has already been resolved");
      }

      const updatedDevice = await tx.device.findUnique({
        where: { id: device.id }, select: { linkedAssetId: true },
      });
      const trackedAssetId = updatedDevice?.linkedAssetId ?? device.linkedAssetId ?? null;
      const hardwareIdentifiers: Prisma.InputJsonObject = {
        biosSerial: hardware.biosSerial,
        macAddresses: hardware.macAddresses,
        previousBiosSerial:
          previousIdentities.find((item) => item.identifierType === "BIOS_SERIAL")?.normalizedValue ?? null,
        previousMacAddresses: previousIdentities
          .filter((item) => item.identifierType === "MAC")
          .map((item) => item.normalizedValue),
        agentComputerName: agent.computerName,
        deviceComputerName: device.computerName,
      };
      const resolution = await tx.deviceIdentityResolution.create({
        data: {
          adminId: actor.id,
          pendingAgentId: agentId,
          selectedDeviceId: device.id,
          trackedAssetId,
          previousAgentIds,
          hardwareIdentifiers,
          reason,
          resolutionResult: "LINKED",
        },
        select: { id: true, resolvedAt: true },
      });
      await tx.applicationLog.create({
        data: {
          userId: actor.id,
          level: "INFO",
          source: "BACKEND",
          message: "Device identity manually resolved",
          details: {
            category: "DEVICE_IDENTITY_RESOLUTION",
            resolutionId: resolution.id,
            adminId: actor.id,
            adminUsername: actor.username,
            pendingAgentId: agentId,
            pendingAgentInstallId: agent.installId,
            agentComputerName: agent.computerName,
            selectedDeviceId: device.id,
            deviceComputerName: device.computerName,
            trackedAssetId,
            previousAgentIds,
            hardwareIdentifiers,
            reason,
            resolutionResult: "LINKED",
          },
        },
      });
      return {
        status: "LINKED" as const,
        resolutionId: resolution.id,
        resolvedAt: resolution.resolvedAt,
        agentId,
        deviceId: device.id,
        trackedAssetId,
        previousAgentIds,
      };
    });
  }

  private toInventoryPayload(
    snapshot: Prisma.InputJsonObject,
    identity: Pick<AgentHeartbeatDto, "computerName" | "loggedInUser" | "domain" | "osName" | "osVersion" | "ipAddresses">,
  ): InventoryPayloadDto {
    const object = (
      value: Prisma.InputJsonValue | null | undefined,
      field: string,
    ): Prisma.InputJsonObject => {
      if (!isJsonObject(value)) {
        throw new BadRequestException(`Agent inventory field "${field}" must be an object`);
      }
      return value;
    };
    const text = (
      value: Prisma.InputJsonValue | null | undefined,
      field: string,
      required = false,
    ): string | undefined => {
      if (value === undefined || value === null) {
        if (required) throw new BadRequestException(`Agent inventory field "${field}" is required`);
        return undefined;
      }
      if (typeof value !== "string") {
        throw new BadRequestException(`Agent inventory field "${field}" must be a string`);
      }
      return this.cleanText(value);
    };
    const number = (value: Prisma.InputJsonValue | null | undefined, field: string): number => {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new BadRequestException(`Agent inventory field "${field}" must be a non-negative finite number`);
      }
      return value;
    };
    const integer = (value: Prisma.InputJsonValue | null | undefined, field: string): number => {
      const result = number(value, field);
      if (!Number.isInteger(result)) {
        throw new BadRequestException(`Agent inventory field "${field}" must be an integer`);
      }
      return result;
    };
    const requiredText = (value: Prisma.InputJsonValue | null | undefined, field: string): string => {
      const result = text(value, field, true);
      if (result === undefined) throw new BadRequestException(`Agent inventory field "${field}" is required`);
      return result;
    };
    const array = (parent: Prisma.InputJsonObject, key: string): Prisma.InputJsonObject[] => {
      const value = parent[key];
      if (!Array.isArray(value)) {
        throw new BadRequestException(`Agent inventory field "${key}" must be an array`);
      }
      return value.map((entry, index) => object(entry, `${key}[${index}]`));
    };
    const stringArray = (value: Prisma.InputJsonValue | null, field: string): string[] => {
      if (!Array.isArray(value)) {
        throw new BadRequestException(`Agent inventory field "${field}" must be an array of strings`);
      }
      const entries = value.map((entry, index) => {
        if (typeof entry !== "string") {
          throw new BadRequestException(`Agent inventory field "${field}[${index}]" must be a string`);
        }
        return entry;
      });
      return this.normalizeIpAddresses(entries);
    };
    const root = object(snapshot, "snapshot");
    const cpu = object(root.cpu, "cpu");
    const motherboard = object(root.motherboard, "motherboard");
    const formFactor = text(root.formFactor, "formFactor");
    const optionalNumber = (
      value: Prisma.InputJsonValue | null | undefined,
      field: string,
    ): number | undefined => (value === undefined || value === null ? undefined : number(value, field));
    // Hardware/volume code fields are strings in the protocol, but a numeric WMI
    // value must not fail an entire scan: coerce it instead of rejecting it.
    const scalarText = (
      value: Prisma.InputJsonValue | null | undefined,
      field: string,
    ): string | undefined => {
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
      return text(value, field);
    };
    const optionalInteger = (
      value: Prisma.InputJsonValue | null | undefined,
      field: string,
    ): number | undefined => {
      if (value === undefined || value === null) return undefined;
      return integer(value, field);
    };
    // Logical volumes belong to a physical disk (or to the device when the Agent
    // could not link them to exactly one disk); a missing list simply means the
    // Agent does not report volumes (older build).
    const parseVolume = (entry: Prisma.InputJsonValue, field: string) => {
      const volume = object(entry, field);
      const associatedDiskNumbers = Array.isArray(volume.associatedDiskNumbers)
        ? volume.associatedDiskNumbers.map((value, numberIndex) =>
            integer(value, `${field}.associatedDiskNumbers[${numberIndex}]`))
        : undefined;
      return {
        driveLetter: scalarText(volume.driveLetter, `${field}.driveLetter`),
        volumeLabel: text(volume.volumeLabel, `${field}.volumeLabel`),
        fileSystem: text(volume.fileSystem, `${field}.fileSystem`),
        driveType: scalarText(volume.driveType, `${field}.driveType`),
        associationStatus: scalarText(volume.associationStatus, `${field}.associationStatus`),
        associatedDiskNumbers,
        capacityBytes: optionalNumber(volume.capacityBytes, `${field}.capacityBytes`),
        freeBytes: optionalNumber(volume.freeBytes, `${field}.freeBytes`),
      };
    };
    const parseVolumeList = (
      value: Prisma.InputJsonValue | null | undefined,
      field: string,
    ) => {
      if (value === undefined || value === null) return undefined;
      if (!Array.isArray(value)) {
        throw new BadRequestException(`Agent inventory field "${field}" must be an array`);
      }
      return value.map((entry, index) => parseVolume(entry, `${field}[${index}]`));
    };

    return {
      computerName: text(root.computerName, "computerName") || this.cleanText(identity.computerName),
      computerManufacturer: text(root.computerManufacturer, "computerManufacturer"),
      computerModel: text(root.computerModel, "computerModel"),
      computerSerialNumber: text(root.computerSerialNumber, "computerSerialNumber"),
      loggedInUser: text(root.loggedInUser, "loggedInUser") ?? this.cleanNullableText(identity.loggedInUser) ?? undefined,
      osName: text(root.osName, "osName") ?? this.cleanNullableText(identity.osName) ?? undefined,
      osVersion: text(root.osVersion, "osVersion") ?? this.cleanNullableText(identity.osVersion) ?? undefined,
      osBuild: text(root.osBuild, "osBuild"),
      domain: text(root.domain, "domain") ?? this.cleanNullableText(identity.domain) ?? undefined,
      ipAddresses: root.ipAddresses == null
        ? this.normalizeIpAddresses(identity.ipAddresses)
        : stringArray(root.ipAddresses, "ipAddresses"),
      formFactor: formFactor === "LAPTOP" || formFactor === "PC" ? formFactor : "UNKNOWN",
      cpu: {
        model: requiredText(cpu.model, "cpu.model"),
        cores: integer(cpu.cores, "cpu.cores"),
        threads: integer(cpu.threads, "cpu.threads"),
        clockSpeedMhz: integer(cpu.clockSpeedMhz, "cpu.clockSpeedMhz"),
        architecture: requiredText(cpu.architecture, "cpu.architecture"),
      },
      motherboard: {
        manufacturer: requiredText(motherboard.manufacturer, "motherboard.manufacturer"),
        model: requiredText(motherboard.model, "motherboard.model"),
        serialNumber: text(motherboard.serialNumber, "motherboard.serialNumber"),
      },
      ramModules: array(root, "ramModules").map((module, index) => ({
        capacityGb: number(module.capacityGb, `ramModules[${index}].capacityGb`),
        speedMhz: integer(module.speedMhz, `ramModules[${index}].speedMhz`),
        serialNumber: text(module.serialNumber, `ramModules[${index}].serialNumber`),
        slot: text(module.slot, `ramModules[${index}].slot`),
      })),
      disks: array(root, "disks").map((disk, index) => {
        const field = `disks[${index}]`;
        const rawType = text(disk.type, `${field}.type`);
        const rawInterface = text(disk.storageInterface, `${field}.storageInterface`);
        const rawFormFactor = text(disk.formFactor, `${field}.formFactor`);
        const busType = scalarText(disk.busType, `${field}.busType`);
        const interfaceType = scalarText(disk.interfaceType, `${field}.interfaceType`);
        const mediaType = scalarText(disk.mediaType, `${field}.mediaType`);
        // The Agent classifies from real hardware evidence (MSFT_PhysicalDisk
        // media/bus type). Re-applying the shared rules here keeps older Agents
        // correct too: a legacy "NVME" value becomes SSD technology + NVME
        // interface instead of a third technology value.
        const classification = classifyStorage({
          type: rawType,
          storageInterface: rawInterface,
          formFactor: rawFormFactor,
          mediaType,
          busType,
          interfaceType,
        });
        const interfaceReported = Boolean(
          rawInterface || busType || interfaceType || rawType?.toUpperCase() === "NVME",
        );
        return {
          type: classification.type,
          ...(interfaceReported ? { storageInterface: classification.storageInterface } : {}),
          ...(rawFormFactor ? { formFactor: classification.formFactor } : {}),
          serialNumber: text(disk.serialNumber, `${field}.serialNumber`),
          model: text(disk.model, `${field}.model`),
          manufacturer: text(disk.manufacturer, `${field}.manufacturer`),
          firmwareRevision: text(disk.firmwareRevision, `${field}.firmwareRevision`),
          totalSpaceGb: number(disk.totalSpaceGb, `${field}.totalSpaceGb`),
          freeSpaceGb: optionalNumber(disk.freeSpaceGb, `${field}.freeSpaceGb`),
          physicalCapacityBytes: optionalNumber(disk.physicalCapacityBytes, `${field}.physicalCapacityBytes`),
          capacitySource: scalarText(disk.capacitySource, `${field}.capacitySource`),
          associationStatus: scalarText(disk.associationStatus, `${field}.associationStatus`),
          mediaType,
          busType,
          interfaceType,
          diskNumber: optionalInteger(disk.diskNumber, `${field}.diskNumber`),
          volumes: parseVolumeList(disk.volumes, `${field}.volumes`),
        };
      }),
      storageVolumes: parseVolumeList(root.storageVolumes, "storageVolumes"),
      storageCollectionStatus: scalarText(root.storageCollectionStatus, "storageCollectionStatus"),
      storageCollectionIssues: Array.isArray(root.storageCollectionIssues)
        ? root.storageCollectionIssues
          .filter((value): value is string => typeof value === "string")
          .map((value) => this.cleanText(value))
        : undefined,
      software: array(root, "software").map((item, index) => ({
        name: requiredText(item.name, `software[${index}].name`),
        version: text(item.version, `software[${index}].version`) ?? "",
        publisher: text(item.publisher, `software[${index}].publisher`),
        installDate: text(item.installDate, `software[${index}].installDate`),
      })),
    };
  }

  async listAgents() {
    const agents = await this.prisma.windowsAgent.findMany({
      where: { isDeleted: false },
      orderBy: [{ lastSeenAt: "desc" }, { computerName: "asc" }],
      select: {
        id: true,
        computerName: true,
        primaryMac: true,
        ipAddresses: true,
        updateStatus: true,
        updateTargetVersion: true,
        updateMessage: true,
        updateStatusAt: true,
        scanStatus: true,
        scanMessage: true,
        scanStatusAt: true,
        scanRequestedAt: true,
        loggedInUser: true,
        domain: true,
        osName: true,
        osVersion: true,
        agentVersion: true,
        lastSeenAt: true,
        lastInventoryAt: true,
        isEnabled: true,
        enrolledAt: true,
        enrollmentMethod: true,
        identityStatus: true,
        identityConflictReason: true,
        deviceId: true,
        credentialRevokedAt: true,
        credentialRotatedAt: true,
        credentialRotationRequestedAt: true,
        credentialRotationExpiresAt: true,
        updatePaused: true,
        pendingServerUrl: true,
      },
    });
    const now = new Date();
    const staleInstallCutoff = new Date(now.getTime() - UPDATE_INSTALL_TIMEOUT_MS);
    for (const agent of agents) {
      if (
        agent.updateStatus !== "INSTALLING" ||
        !agent.updateTargetVersion ||
        agent.agentVersion === agent.updateTargetVersion ||
        !agent.updateStatusAt ||
        agent.updateStatusAt >= staleInstallCutoff
      ) {
        continue;
      }

      const message = `Installation of ${agent.updateTargetVersion} did not complete within 15 minutes; Agent is still running ${agent.agentVersion}. Check C:\\ProgramData\\ITAM\\WindowsAgent\\updates\\install-${agent.updateTargetVersion}.log on the device.`;
      const expired = await this.prisma.windowsAgent.updateMany({
        where: {
          id: agent.id,
          updateStatus: "INSTALLING",
          updateTargetVersion: agent.updateTargetVersion,
          updateStatusAt: { lt: staleInstallCutoff },
        },
        data: {
          updateStatus: "FAILED",
          updateMessage: message,
          updateStatusAt: now,
        },
      });
      if (expired.count === 0) continue;

      agent.updateStatus = "FAILED";
      agent.updateMessage = message;
      agent.updateStatusAt = now;
      await this.logs.agentUpdateEvent(
        agent.id,
        agent.computerName,
        "FAILED",
        agent.updateTargetVersion,
        message,
      );
    }

    const onlineCutoff = Date.now() - ONLINE_WINDOW_MS;
    return agents.map((agent) => ({
      ...agent,
      online: agent.isEnabled && agent.lastSeenAt.getTime() >= onlineCutoff,
    }));
  }

  async analytics(now = new Date()) {
    const onlineCutoff = new Date(now.getTime() - ONLINE_WINDOW_MS);
    const inventoryCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const where = { isDeleted: false };
    const [
      total,
      enabled,
      online,
      disabled,
      neverSynced,
      syncedWithin24Hours,
      scanStatuses,
      recentAgents,
    ] = await Promise.all([
      this.prisma.windowsAgent.count({ where }),
      this.prisma.windowsAgent.count({ where: { ...where, isEnabled: true } }),
      this.prisma.windowsAgent.count({
        where: { ...where, isEnabled: true, lastSeenAt: { gte: onlineCutoff } },
      }),
      this.prisma.windowsAgent.count({ where: { ...where, isEnabled: false } }),
      this.prisma.windowsAgent.count({ where: { ...where, lastInventoryAt: null } }),
      this.prisma.windowsAgent.count({
        where: { ...where, lastInventoryAt: { gte: inventoryCutoff } },
      }),
      this.prisma.windowsAgent.groupBy({
        by: ["scanStatus"],
        where,
        _count: { _all: true },
      }),
      this.prisma.windowsAgent.findMany({
        where,
        orderBy: [{ lastSeenAt: "desc" }, { computerName: "asc" }],
        take: 10,
        select: {
          id: true,
          computerName: true,
          agentVersion: true,
          lastSeenAt: true,
          lastInventoryAt: true,
          scanStatus: true,
          isEnabled: true,
        },
      }),
    ]);

    return {
      generatedAt: now.toISOString(),
      onlineWindowMinutes: ONLINE_WINDOW_MS / 60_000,
      inventoryWindowHours: 24,
      total,
      enabled,
      online,
      offline: enabled - online,
      disabled,
      neverSynced,
      syncedWithin24Hours,
      scanStatuses: scanStatuses.map(({ scanStatus, _count }) => ({
        status: scanStatus,
        count: _count._all,
      })),
      recentAgents: recentAgents.map((agent) => ({
        ...agent,
        online: agent.isEnabled && agent.lastSeenAt >= onlineCutoff,
      })),
    };
  }

  async setAgentEnabled(id: string, isEnabled: boolean, password: string) {
    await this.verifyConfigurationPassword(password);
    try {
      return await this.prisma.windowsAgent.update({
        where: { id, isDeleted: false },
        data: { isEnabled },
        select: { id: true, isEnabled: true },
      });
    } catch (error) {
      if (this.isPrismaNotFound(error)) throw new NotFoundException("Windows agent not found");
      throw error;
    }
  }

  async deleteAgent(id: string, password: string) {
    await this.verifyConfigurationPassword(password);
    try {
      return await this.prisma.windowsAgent.update({
        where: { id, isDeleted: false },
        data: { isDeleted: true, isEnabled: false },
        select: { id: true, isDeleted: true },
      });
    } catch (error) {
      if (this.isPrismaNotFound(error)) throw new NotFoundException("Windows agent not found");
      throw error;
    }
  }

  // ---------------------------------------------------------- credential lifecycle

  /**
   * Opens a one-time credential rotation window for a single Agent.
   *
   * The new credential is generated **on the device** and never stored by the
   * server in clear text: the Agent proves possession of its current credential,
   * submits the new one, and the server keeps only its SHA-256 hash. This makes
   * rotation possible without reinstalling the MSI and without any server-side
   * plaintext secret store.
   */
  async requestCredentialRotation(
    actor: AuthenticatedUser,
    agentId: string,
    password: string,
    reason?: string,
  ) {
    if (!hasPermission(actor, "agents.manage")) {
      throw new ForbiddenException("Insufficient permissions");
    }
    await this.verifyConfigurationPassword(password);
    const agent = await this.prisma.windowsAgent.findFirst({
      where: { id: agentId, isDeleted: false },
      select: {
        id: true,
        computerName: true,
        isEnabled: true,
        credentialRevokedAt: true,
      },
    });
    if (!agent) throw new NotFoundException("Windows agent not found");
    if (agent.credentialRevokedAt) {
      throw new ConflictException(
        "This Agent credential is revoked; reinstall the Agent on the device (its install id is preserved) instead of rotating the credential",
      );
    }
    if (!agent.isEnabled) {
      throw new ConflictException(
        "Enable the Agent before rotating its credential; a disabled Agent cannot adopt a new credential",
      );
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + CREDENTIAL_ROTATION_TTL_MS);
    await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data: {
        credentialRotationRequestedAt: now,
        credentialRotationExpiresAt: expiresAt,
      },
      select: { id: true },
    });
    await this.logs.audit(actor.id, "Agent credential rotation requested", {
      category: "AGENT_CREDENTIAL_ROTATE_REQUEST",
      agentId,
      computerName: agent.computerName,
      reason: reason?.trim() ? reason.trim().slice(0, 500) : null,
      expiresAt: expiresAt.toISOString(),
    });
    return {
      id: agentId,
      computerName: agent.computerName,
      rotationRequestedAt: now,
      rotationExpiresAt: expiresAt,
      delivery: "AGENT_INITIATED",
    };
  }

  /**
   * Completes a requested rotation. Authenticated with the Agent's current
   * credential; the submitted secret replaces it atomically (compare-and-swap on
   * the current hash) so two concurrent submitters cannot both win and the old
   * credential stops working immediately.
   */
  async rotateAgentCredential(agentId: string, newSecret: unknown) {
    if (typeof newSecret !== "string" || !AGENT_SECRET_PATTERN.test(newSecret)) {
      throw new BadRequestException(
        "newSecret must be a 32-byte base64url credential (43 to 128 characters)",
      );
    }
    const agent = await this.prisma.windowsAgent.findUnique({
      where: { id: agentId },
      select: {
        id: true,
        computerName: true,
        isDeleted: true,
        credentialRevokedAt: true,
        credentialRotationExpiresAt: true,
        secretHash: true,
      },
    });
    if (!agent || agent.isDeleted) throw new NotFoundException("Windows agent not found");
    if (agent.credentialRevokedAt) {
      throw new ConflictException("This Agent credential is revoked and cannot be rotated");
    }
    const now = new Date();
    if (!agent.credentialRotationExpiresAt || agent.credentialRotationExpiresAt <= now) {
      throw new ConflictException(
        "No credential rotation is pending for this Agent; request a rotation from the ITAM console first",
      );
    }
    const newSecretHash = this.hash(newSecret);
    if (newSecretHash === agent.secretHash) {
      throw new BadRequestException("The new credential must differ from the current credential");
    }

    const swapped = await this.prisma.windowsAgent.updateMany({
      where: { id: agentId, secretHash: agent.secretHash, credentialRevokedAt: null },
      data: {
        secretHash: newSecretHash,
        credentialRotationRequestedAt: null,
        credentialRotationExpiresAt: null,
        credentialRotatedAt: now,
      },
    });
    if (swapped.count !== 1) {
      throw new ConflictException("The Agent credential changed during rotation; retry the operation");
    }
    await this.logs.info("Agent credential rotated", {
      category: "AGENT_CREDENTIAL_ROTATE",
      agentId,
      computerName: agent.computerName,
      rotatedAt: now.toISOString(),
    });
    return { id: agentId, rotatedAt: now, previousCredentialInvalidated: true };
  }

  /** Credential state for the authenticated Agent. Never returns credential material. */
  async credentialStatus(agentId: string) {
    const agent = await this.prisma.windowsAgent.findUnique({
      where: { id: agentId },
      select: {
        computerName: true,
        enrollmentMethod: true,
        credentialRotatedAt: true,
        credentialRotationExpiresAt: true,
      },
    });
    if (!agent) throw new NotFoundException("Windows agent not found");
    return {
      authenticated: true,
      computerName: agent.computerName,
      enrollmentMethod: agent.enrollmentMethod,
      credentialRotatedAt: agent.credentialRotatedAt,
      rotationPending: Boolean(
        agent.credentialRotationExpiresAt && agent.credentialRotationExpiresAt > new Date(),
      ),
    };
  }

  /** Revokes an Agent credential without deleting the Agent, its Device link or its history. */
  async revokeAgentCredential(
    actor: AuthenticatedUser,
    agentId: string,
    password: string,
    reason?: string,
  ) {
    if (!hasPermission(actor, "agents.manage")) {
      throw new ForbiddenException("Insufficient permissions");
    }
    await this.verifyConfigurationPassword(password);
    const agent = await this.prisma.windowsAgent.findFirst({
      where: { id: agentId, isDeleted: false },
      select: { id: true, computerName: true, credentialRevokedAt: true },
    });
    if (!agent) throw new NotFoundException("Windows agent not found");
    if (agent.credentialRevokedAt) {
      throw new ConflictException("This Agent credential is already revoked");
    }
    const now = new Date();
    await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data: {
        credentialRevokedAt: now,
        credentialRotationRequestedAt: null,
        credentialRotationExpiresAt: null,
        pendingServerUrl: null,
        pendingServerUrlSetAt: null,
      },
      select: { id: true },
    });
    await this.logs.audit(actor.id, "Agent credential revoked", {
      category: "AGENT_CREDENTIAL_REVOKE",
      agentId,
      computerName: agent.computerName,
      reason: reason?.trim() ? reason.trim().slice(0, 500) : null,
    });
    return {
      id: agentId,
      computerName: agent.computerName,
      credentialRevokedAt: now,
      recovery: "REINSTALL_AGENT",
    };
  }

  // ------------------------------------------------------------- rollout control

  /** Pauses or resumes Agent software rollout for a single Agent (deployment ring). */
  async setUpdatePaused(
    actor: AuthenticatedUser,
    agentId: string,
    paused: boolean,
    password: string,
  ) {
    if (!hasPermission(actor, "agents.manage")) {
      throw new ForbiddenException("Insufficient permissions");
    }
    await this.verifyConfigurationPassword(password);
    const agent = await this.prisma.windowsAgent.findFirst({
      where: { id: agentId, isDeleted: false },
      select: { id: true, computerName: true },
    });
    if (!agent) throw new NotFoundException("Windows agent not found");
    await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data: { updatePaused: paused },
      select: { id: true },
    });
    await this.logs.audit(
      actor.id,
      paused ? "Agent update rollout paused" : "Agent update rollout resumed",
      {
        category: paused ? "AGENT_ROLLOUT_PAUSE" : "AGENT_ROLLOUT_RESUME",
        agentId,
        computerName: agent.computerName,
      },
    );
    return { id: agentId, updatePaused: paused };
  }

  /** Asks one Agent to check for updates on its next heartbeat instead of waiting for the hourly poll. */
  async requestUpdateCheck(actor: AuthenticatedUser, agentId: string, password: string) {
    if (!hasPermission(actor, "agents.manage")) {
      throw new ForbiddenException("Insufficient permissions");
    }
    await this.verifyConfigurationPassword(password);
    const agent = await this.prisma.windowsAgent.findFirst({
      where: { id: agentId, isDeleted: false, isEnabled: true },
      select: { id: true, computerName: true },
    });
    if (!agent) throw new NotFoundException("Enabled Windows Agent not found");
    const now = new Date();
    await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data: { updateCheckRequestedAt: now },
      select: { id: true },
    });
    await this.logs.audit(actor.id, "Agent update check requested", {
      category: "AGENT_UPDATE_CHECK_REQUEST",
      agentId,
      computerName: agent.computerName,
    });
    return { id: agentId, updateCheckRequestedAt: now };
  }

  /**
   * Queues a server-address migration for one Agent. The Agent applies it on its
   * next heartbeat and keeps the previous origin so a wrong address can be
   * reverted automatically without reinstalling anything.
   */
  async setAgentServerUrl(
    actor: AuthenticatedUser,
    agentId: string,
    serverUrl: string,
    password: string,
  ) {
    if (!hasPermission(actor, "agents.manage")) {
      throw new ForbiddenException("Insufficient permissions");
    }
    await this.verifyConfigurationPassword(password);
    const normalized = serverUrl.trim().replace(/\/+$/, "");
    if (!AGENT_SERVER_URL_PATTERN.test(`${normalized}/`)) {
      throw new BadRequestException(
        "serverUrl must be an HTTPS origin without a path, query, or fragment",
      );
    }
    const agent = await this.prisma.windowsAgent.findFirst({
      where: { id: agentId, isDeleted: false },
      select: { id: true, computerName: true },
    });
    if (!agent) throw new NotFoundException("Windows agent not found");
    const now = new Date();
    await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data: { pendingServerUrl: normalized, pendingServerUrlSetAt: now },
      select: { id: true },
    });
    await this.logs.audit(actor.id, "Agent server address migration queued", {
      category: "AGENT_SERVER_URL_MIGRATION_REQUEST",
      agentId,
      computerName: agent.computerName,
      serverUrl: normalized,
    });
    return { id: agentId, pendingServerUrl: normalized, pendingServerUrlSetAt: now };
  }

  async startTargetedUpdate(version: string, agentId: string) {
    const release = await this.prisma.windowsAgentRelease.findUnique({
      where: { version },
      select: {
        id: true,
        targetAll: true,
        targets: { where: { agentId }, select: { approvedAt: true } },
      },
    });
    if (!release || release.targetAll || release.targets.length === 0) {
      throw new NotFoundException("Targeted Agent release not found");
    }

    const agent = await this.prisma.windowsAgent.findFirst({
      where: { id: agentId, isEnabled: true, isDeleted: false },
      select: { computerName: true, agentVersion: true },
    });
    if (!agent) throw new NotFoundException("Enabled Windows Agent not found");
    if (agent.agentVersion === version) {
      throw new ConflictException("This Agent already runs the selected release");
    }

    const approvedAt = release.targets[0].approvedAt ?? new Date();
    if (!release.targets[0].approvedAt) {
      await this.prisma.windowsAgentReleaseTarget.update({
        where: { releaseId_agentId: { releaseId: release.id, agentId } },
        data: { approvedAt },
      });
    }
    const updatedAgent = await this.prisma.windowsAgent.update({
      where: { id: agentId },
      data: {
        updateStatus: "AVAILABLE",
        updateTargetVersion: version,
        updateMessage: "Update authorized by administrator; waiting for Agent check-in.",
        updateStatusAt: approvedAt,
      },
      select: { id: true, updateStatus: true, updateTargetVersion: true, updateStatusAt: true },
    });
    return { ...updatedAgent, computerName: agent.computerName };
  }

  async latestRelease(agentId?: string) {
    const release = await this.prisma.windowsAgentRelease.findFirst({
      orderBy: { publishedAt: "desc" },
      select: {
        version: true,
        notes: true,
        sha256: true,
        signature: true,
        publishedAt: true,
        targetAll: true,
        targets: { select: { agentId: true, approvedAt: true, agent: { select: { computerName: true } } } },
      },
    });
    if (!release) return { version: null };
    const targetAgentIds = release.targets.map((target) => target.agentId);
    if (agentId && !release.targetAll) {
      const target = release.targets.find(({ agentId: targetId }) => targetId === agentId);
      if (!target) return { version: null };
      const agent = await this.prisma.windowsAgent.findUnique({
        where: { id: agentId },
        select: { updateStatus: true, updateTargetVersion: true },
      });
      const updateWasStarted = agent?.updateTargetVersion === release.version &&
        ["AVAILABLE", "DOWNLOADING", "VERIFYING", "INSTALLING"].includes(agent.updateStatus);
      if (!target.approvedAt || !updateWasStarted) {
        return { version: null, updateStatus: "WAITING", targetVersion: release.version };
      }
    }
    if (agentId) {
      const agent = await this.prisma.windowsAgent.findUnique({
        where: { id: agentId },
        select: {
          computerName: true,
          agentVersion: true,
          updateStatus: true,
          updateTargetVersion: true,
          updateStatusAt: true,
          updatePaused: true,
        },
      });
      // A paused Agent (deployment ring) never receives a new release; resuming
      // rollout is an explicit administrator action, never an Agent decision.
      if (agent?.updatePaused) {
        return { version: null, updateStatus: "PAUSED" };
      }
      if (
        agent?.updateStatus === "INSTALLING" &&
        agent.updateTargetVersion !== null &&
        agent.agentVersion !== agent.updateTargetVersion
      ) {
        const statusIsRecent = agent.updateStatusAt !== null &&
          Date.now() - agent.updateStatusAt.getTime() <= UPDATE_INSTALL_TIMEOUT_MS;
        if (statusIsRecent) {
          return {
            version: null,
            updateStatus: "INSTALLING",
            targetVersion: agent.updateTargetVersion,
          };
        }
        const attemptedVersion = agent.updateTargetVersion;
        const message = `Installation of ${attemptedVersion} did not complete; Agent is still running ${agent.agentVersion}.`;
        await this.prisma.windowsAgent.update({
          where: { id: agentId },
          data: { updateStatus: "FAILED", updateMessage: message, updateStatusAt: new Date() },
        });
        await this.logs.agentUpdateEvent(
          agentId,
          agent.computerName,
          "FAILED",
          attemptedVersion,
          message,
        );
      }
    }
    return {
      ...release,
      targetAgentIds,
      targets: release.targets.map(({ agentId: targetId, approvedAt, agent }) => ({
        id: targetId,
        computerName: agent.computerName,
        approvedAt,
      })),
    };
  }

  async listReleases(skip = 0, take = 25) {
    const [releases, total, latest] = await this.prisma.$transaction([
      this.prisma.windowsAgentRelease.findMany({
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        skip,
        take,
        select: {
          id: true,
          version: true,
          notes: true,
          fileName: true,
          storagePath: true,
          publishedAt: true,
          sha256: true,
        },
      }),
      this.prisma.windowsAgentRelease.count(),
      this.prisma.windowsAgentRelease.findFirst({
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        select: { version: true },
      }),
    ]);

    const data = await Promise.all(releases.map(async (release) => {
      try {
        const file = await stat(release.storagePath);
        return {
          id: release.id,
          version: release.version,
          notes: release.notes,
          fileName: release.fileName,
          publishedAt: release.publishedAt,
          sizeBytes: file.size,
          fileAvailable: file.isFile(),
          sha256: release.sha256,
          isLatest: release.version === latest?.version,
        };
      } catch (error) {
        if (!this.isFileNotFound(error)) throw error;
        return {
          id: release.id,
          version: release.version,
          notes: release.notes,
          fileName: release.fileName,
          publishedAt: release.publishedAt,
          sizeBytes: 0,
          fileAvailable: false,
          sha256: release.sha256,
          isLatest: release.version === latest?.version,
        };
      }
    }));

    return { data, total, skip, take };
  }

  async deleteRelease(version: string, password: string) {
    await this.verifyConfigurationPassword(password);
    const release = await this.prisma.windowsAgentRelease.findUnique({
      where: { version },
      select: { id: true, version: true, storagePath: true },
    });
    if (!release) throw new NotFoundException("Agent release not found");

    const [latest, activeAgent] = await Promise.all([
      this.prisma.windowsAgentRelease.findFirst({
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        select: { version: true },
      }),
      this.prisma.windowsAgent.findFirst({
        where: {
          updateTargetVersion: version,
          updateStatus: { in: ["AVAILABLE", "DOWNLOADING", "VERIFYING", "INSTALLING"] },
        },
        select: { id: true },
      }),
    ]);
    if (latest?.version === version) {
      throw new ConflictException("The latest Agent release cannot be deleted");
    }
    if (activeAgent) {
      throw new ConflictException("This release is currently being installed by an Agent");
    }

    const releaseRoot = resolve(this.releaseDirectory());
    const storagePath = resolve(release.storagePath);
    if (!storagePath.startsWith(`${releaseRoot}${sep}`)) {
      throw new BadRequestException("Release storage path is outside the configured release directory");
    }

    const stagedPath = join(
      dirname(storagePath),
      `.${basename(storagePath)}.deleting-${randomBytes(8).toString("hex")}`,
    );
    let staged = false;
    try {
      await rename(storagePath, stagedPath);
      staged = true;
    } catch (error) {
      if (!this.isFileNotFound(error)) throw error;
    }

    try {
      await this.prisma.windowsAgentRelease.delete({ where: { id: release.id } });
    } catch (error) {
      if (staged) {
        try {
          await rename(stagedPath, storagePath);
        } catch (restoreError) {
          this.logger.error(
            `Failed to restore Agent release ${version} after database deletion failed: ${
              restoreError instanceof Error ? restoreError.message : String(restoreError)
            }`,
          );
          throw new ServiceUnavailableException(
            "Release deletion failed and its MSI could not be restored; contact the administrator",
          );
        }
      }
      throw error;
    }

    if (staged) {
      try {
        await unlink(stagedPath);
      } catch (error) {
        this.logger.error(
          `Agent release ${version} metadata was deleted, but its staged MSI could not be removed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        throw new ServiceUnavailableException(
          "Release metadata was deleted, but its MSI could not be removed from disk",
        );
      }
    }

    return { version, deleted: true, fileRemoved: staged };
  }

  async publishRelease(
    file: UploadedRelease,
    version: string,
    notes: string | undefined,
    signature: string,
    publishedBy: string,
    password: string,
    targetAll = true,
    targetAgentIds: string[] = [],
  ) {
    await this.verifyConfigurationPassword(password);
    if (typeof targetAll !== "boolean") {
      throw new BadRequestException("targetAll must be a boolean");
    }
    if (!Array.isArray(targetAgentIds) || targetAgentIds.some((id) => typeof id !== "string")) {
      throw new BadRequestException("Target Agent IDs must be an array of strings");
    }
    const uniqueTargetAgentIds = [...new Set(targetAgentIds)];
    if (!targetAll && uniqueTargetAgentIds.length === 0) {
      throw new BadRequestException("Select at least one enabled Agent for a targeted release");
    }
    if (!targetAll) {
      const eligibleAgents = await this.prisma.windowsAgent.findMany({
        where: { id: { in: uniqueTargetAgentIds }, isEnabled: true, isDeleted: false },
        select: { id: true },
      });
      if (eligibleAgents.length !== uniqueTargetAgentIds.length) {
        throw new BadRequestException("Every selected target must be an enabled Agent");
      }
    }
    if (typeof version !== "string" || !VERSION_PATTERN.test(version)) {
      throw new BadRequestException("Version must use x.y.z or x.y.z-prerelease format");
    }
    const latestPublished = await this.prisma.windowsAgentRelease.findFirst({
      orderBy: { publishedAt: "desc" },
      select: { version: true },
    });
    if (latestPublished && compareReleaseVersions(version, latestPublished.version) <= 0) {
      throw new BadRequestException(
        `Version ${version} is not newer than the latest published release ${latestPublished.version}. ` +
          "Agent downgrades are not permitted: publish the rollback build under a higher version number instead.",
      );
    }
    if (!file || file.size < 1 || file.size > MAX_RELEASE_SIZE) {
      throw new BadRequestException("The MSI package must be between 1 byte and 200 MB");
    }
    if (!basename(file.originalname).toLowerCase().endsWith(".msi")) {
      throw new BadRequestException("Only MSI packages are accepted");
    }
    const detachedSignature = typeof signature === "string"
      ? signature.replace(/^\uFEFF/, "").replace(/\s/g, "")
      : "";
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(detachedSignature)) {
      throw new BadRequestException("A base64 detached RSA signature is required");
    }
    const configuredKey = this.config.get<string>("AGENT_UPDATE_PUBLIC_KEY");
    if (!configuredKey?.trim()) {
      throw new ServiceUnavailableException("Agent release signing is not configured");
    }
    let publicKey: ReturnType<typeof createPublicKey>;
    try {
      const trimmedKey = configuredKey.trim();
      if (/-----BEGIN [^-]*PRIVATE KEY-----/.test(trimmedKey)) {
        throw new Error("Private keys are not accepted");
      }

      if (trimmedKey.includes("-----BEGIN")) {
        publicKey = createPublicKey(trimmedKey);
      } else {
        const encodedKey = trimmedKey.replace(/\s/g, "");
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encodedKey)) {
          throw new Error("Signing key is not valid base64");
        }
        const keyBytes = Buffer.from(encodedKey, "base64");
        if (!keyBytes.length || keyBytes.toString("base64") !== encodedKey) {
          throw new Error("Signing key is not canonical base64");
        }

        const decodedText = keyBytes.toString("utf8");
        if (decodedText.includes("-----BEGIN")) {
          if (/-----BEGIN [^-]*PRIVATE KEY-----/.test(decodedText)) {
            throw new Error("Private keys are not accepted");
          }
          publicKey = createPublicKey(decodedText);
        } else {
          // Accept base64-encoded SubjectPublicKeyInfo DER as well as the
          // documented base64-encoded PEM representation.
          publicKey = createPublicKey({ key: keyBytes, format: "der", type: "spki" });
        }
      }
      if (publicKey.asymmetricKeyType !== "rsa") {
        throw new Error("Agent release signing requires an RSA public key");
      }
    } catch {
      throw new BadRequestException("The configured Agent release public key is invalid");
    }

    const signatureBytes = Buffer.from(detachedSignature, "base64");
    if (!signatureBytes.length || signatureBytes.toString("base64") !== detachedSignature) {
      throw new BadRequestException("The detached signature is not valid base64");
    }
    let validSignature = false;
    try {
      validSignature = verifySignature(
        "sha256",
        file.buffer,
        publicKey,
        signatureBytes,
      );
    } catch {
      throw new BadRequestException("The detached signature is invalid for this MSI");
    }
    if (!validSignature) throw new BadRequestException("The MSI signature verification failed");

    const sha256 = createHash("sha256").update(file.buffer).digest("hex");
    const directory = this.releaseDirectory();
    await mkdir(directory, { recursive: true, mode: 0o750 });
    const storageName = `${version}-${randomBytes(8).toString("hex")}.msi`;
    const storagePath = join(directory, storageName);
    await writeFile(storagePath, file.buffer, { flag: "wx", mode: 0o640 });

    try {
      const release = await this.prisma.windowsAgentRelease.create({
        data: {
          version,
          notes: typeof notes === "string" ? notes.trim().slice(0, 2000) : "",
          fileName: basename(file.originalname).slice(0, 180),
          storagePath,
          sha256,
          signature: signatureBytes.toString("base64"),
          publishedBy,
          targetAll,
          ...(targetAll ? {} : {
            targets: { create: uniqueTargetAgentIds.map((agentId) => ({ agentId })) },
          }),
        },
        select: {
          version: true,
          notes: true,
          sha256: true,
          publishedAt: true,
          targetAll: true,
          targets: { select: { agentId: true, approvedAt: true, agent: { select: { computerName: true } } } },
        },
      });
      return {
        ...release,
        targetAgentIds: release.targets.map((target) => target.agentId),
        targets: release.targets.map(({ agentId, approvedAt, agent }) => ({
          id: agentId,
          computerName: agent.computerName,
          approvedAt,
        })),
      };
    } catch (error) {
      await unlink(storagePath);
      if (this.isPrismaUniqueViolation(error)) {
        throw new ConflictException("This agent version has already been published");
      }
      throw error;
    }
  }

  async releasePackage(version: string, agentId: string) {
    const release = await this.prisma.windowsAgentRelease.findUnique({
      where: { version },
      include: { targets: { select: { agentId: true, approvedAt: true } } },
    });
    if (!release) throw new NotFoundException("Agent release not found");
    if (!release.targetAll && !release.targets.some(
      (target) => target.agentId === agentId && target.approvedAt !== null,
    )) {
      throw new NotFoundException("Agent release not found");
    }
    return {
      stream: createReadStream(release.storagePath),
      fileName: release.fileName,
      sha256: release.sha256,
      signature: release.signature,
    };
  }

  private normalizeMacAddresses(values: string[]) {
    return [...new Set(values.map((value) => value.toLowerCase().replace(/-/g, ":")))];
  }

  private cleanText(value: string | null | undefined) {
    return typeof value === "string" ? value.replace(/\u0000/g, "").trim() : "";
  }

  private cleanNullableText(value: string | null | undefined) {
    const cleaned = this.cleanText(value);
    return cleaned || null;
  }

  private normalizeIpAddresses(values: string[] | undefined) {
    if (!values) return [];
    const normalized = values.map((value) => value.trim());
    if (normalized.some((value) => !isIP(value))) {
      throw new BadRequestException("Agent IP addresses must be valid IPv4 or IPv6 addresses");
    }
    return [...new Set(normalized)];
  }

  private hash(value: string) {
    return createHash("sha256").update(value).digest("hex");
  }

  private validateConfigurationPassword(password: string) {
    if (
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128 ||
      password.includes("\u0000")
    ) {
      throw new BadRequestException("Password must be 8 to 128 characters and cannot contain NUL");
    }
  }

  private async verifyConfigurationPassword(password: string, failureKey = "agent-configuration") {
    if (
      this.configurationRateLimiter.isBlocked(
        failureKey,
        CONFIG_PASSWORD_FAILURE_LIMIT,
        CONFIG_PASSWORD_FAILURE_WINDOW_MS,
      )
    ) {
      throw new HttpException(
        "Too many failed Agent management password attempts. Try again later.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.validateConfigurationPassword(password);
    const configuration = await this.prisma.windowsAgentConfigurationPassword.findUnique({
      where: { id: "global" },
    });
    if (!configuration) {
      throw new ServiceUnavailableException("Set the Agent management password before continuing");
    }
    const providedHash = scryptSync(password, configuration.salt, 64);
    const storedHash = Buffer.from(configuration.passwordHash, "hex");
    if (storedHash.length !== providedHash.length || !timingSafeEqual(storedHash, providedHash)) {
      this.configurationRateLimiter.recordFailure(
        failureKey,
        CONFIG_PASSWORD_FAILURE_WINDOW_MS,
      );
      throw new BadRequestException("Agent management password is incorrect");
    }
    this.configurationRateLimiter.reset(failureKey);
  }

  private releaseDirectory() {
    return this.config.get<string>("AGENT_RELEASES_DIR") || "/data/agent-releases";
  }

  private isPrismaUniqueViolation(error: unknown): boolean {
    return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
  }

  private isPrismaNotFound(error: unknown): boolean {
    return typeof error === "object" && error !== null && "code" in error && error.code === "P2025";
  }

  private isFileNotFound(error: unknown): boolean {
    return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
  }
}
