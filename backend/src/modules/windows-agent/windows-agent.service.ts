import {
  BadRequestException,
  ConflictException,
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
import { LogsService } from "../logs/logs.service";
import { EnrollAgentDto } from "./dto/enroll-agent.dto";
import { AgentHeartbeatDto } from "./dto/agent-heartbeat.dto";
import { AgentUpdateStatusDto } from "./dto/agent-update-status.dto";

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const SCAN_RETRY_AFTER_MS = 10 * 60 * 1000;
const UPDATE_INSTALL_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_RELEASE_SIZE = 200 * 1024 * 1024;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

type UploadedRelease = {
  originalname: string;
  size: number;
  buffer: Buffer;
};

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

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly inventory: InventoryService,
    private readonly logs: LogsService,
  ) {}

  async enroll(dto: EnrollAgentDto) {
    const secret = randomBytes(32).toString("base64url");
    const secretHash = this.hash(secret);
    const macAddresses = this.normalizeMacAddresses(dto.macAddresses);
    const snapshot = dto.snapshot
      ? sanitizeJsonValue(dto.snapshot) as Prisma.InputJsonObject
      : undefined;
    const computerName = this.cleanText(dto.computerName);
    const now = new Date();
    const inventoryPayload = snapshot
      ? this.toInventoryPayload(snapshot, dto)
      : undefined;

    const agent = await this.prisma.$transaction(async (transaction) => {
      let createdAgent: { id: string };
      try {
        createdAgent = await transaction.windowsAgent.create({
          data: {
            installId: dto.installId,
            computerName,
            primaryMac: macAddresses[0] ?? null,
            macAddresses,
            ipAddresses: this.normalizeIpAddresses(dto.ipAddresses),
            loggedInUser: this.cleanNullableText(dto.loggedInUser),
            domain: this.cleanNullableText(dto.domain),
            osName: this.cleanNullableText(dto.osName),
            osVersion: this.cleanNullableText(dto.osVersion),
            agentVersion: this.cleanText(dto.agentVersion),
            secretHash,
            lastInventoryAt: snapshot ? now : null,
            ...(snapshot ? { snapshot } : {}),
            lastSeenAt: now,
          },
          select: { id: true },
        });
      } catch (error) {
        if (this.isPrismaUniqueViolation(error)) {
          throw new ConflictException("This agent installation is already enrolled");
        }
        throw error;
      }
      if (inventoryPayload) {
        await this.inventory.ingest(inventoryPayload, transaction);
      }
      return createdAgent;
    });
    return { agentId: agent.id, secret };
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
    await this.verifyConfigurationPassword(password);
    return { authorized: true };
  }

  async authorizeExit(installId: string, password: string) {
    return this.authorizeServerChange(installId, password);
  }

  async heartbeat(agentId: string, dto: AgentHeartbeatDto) {
    const macAddresses = this.normalizeMacAddresses(dto.macAddresses);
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
      },
    });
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
    return {
      ...result,
      updateRequest: await this.getApprovedTargetedUpdate(agentId, heartbeatVersion),
      scanRequest,
    };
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
      select: { id: true },
    });
    if (!agent) throw new ConflictException("No inventory scan is currently requested for this Agent");

    const snapshot = sanitizeJsonValue(dto.snapshot) as Prisma.InputJsonObject;
    const inventoryPayload = this.toInventoryPayload(snapshot, dto);
    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const result = await transaction.windowsAgent.update({
        where: { id: agentId },
        data: {
          snapshot,
          lastInventoryAt: now,
          scanStatus: "COMPLETED",
          scanMessage: null,
          scanStatusAt: now,
        },
        select: { id: true, scanStatus: true, scanStatusAt: true, lastInventoryAt: true },
      });
      await this.inventory.ingest(inventoryPayload, transaction);
      return result;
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
    const diskType = (disk: Prisma.InputJsonObject, index: number): "SSD" | "HDD" | "NVME" | "UNKNOWN" => {
      const value = text(disk.type, `disks[${index}].type`);
      return value === "SSD" || value === "HDD" || value === "NVME" ? value : "UNKNOWN";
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
      disks: array(root, "disks").map((disk, index) => ({
        type: diskType(disk, index),
        serialNumber: text(disk.serialNumber, `disks[${index}].serialNumber`),
        totalSpaceGb: number(disk.totalSpaceGb, `disks[${index}].totalSpaceGb`),
        freeSpaceGb: number(disk.freeSpaceGb, `disks[${index}].freeSpaceGb`),
      })),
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
        },
      });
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
    const publicKeyPem = configuredKey.includes("-----BEGIN")
      ? configuredKey
      : Buffer.from(configuredKey, "base64").toString("utf8");

    const signatureBytes = Buffer.from(detachedSignature, "base64");
    if (!signatureBytes.length || signatureBytes.toString("base64") !== detachedSignature) {
      throw new BadRequestException("The detached signature is not valid base64");
    }
    let validSignature = false;
    try {
      validSignature = verifySignature(
        "sha256",
        file.buffer,
        createPublicKey(publicKeyPem),
        signatureBytes,
      );
    } catch {
      throw new BadRequestException("The configured signing key or detached signature is invalid");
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

  private async verifyConfigurationPassword(password: string) {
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
      throw new BadRequestException("Agent management password is incorrect");
    }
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
