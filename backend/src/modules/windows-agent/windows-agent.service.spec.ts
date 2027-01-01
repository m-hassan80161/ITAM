import { BadRequestException, ConflictException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaService } from "../../common/prisma/prisma.service";
import { WindowsAgentService } from "./windows-agent.service";

describe("WindowsAgentService", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  let releaseDirectory: string;
  let service: WindowsAgentService;
  let createRelease: jest.Mock;
  let findAgents: jest.Mock;
  let countAgents: jest.Mock;
  let groupAgentScans: jest.Mock;
  let createAgent: jest.Mock;
  let updateAgent: jest.Mock;
  let updateAgents: jest.Mock;
  let ingestInventory: jest.Mock;
  let configurationPasswordRecord: Record<string, unknown> | null;
  let configuredPublicKey: string;
  let findAgent: jest.Mock;
  let findFirstAgent: jest.Mock;
  let findTarget: jest.Mock;
  let updateTarget: jest.Mock;
  let createConfigurationPassword: jest.Mock;
  let latestReleaseRecord: Record<string, unknown> | null;
  let findRelease: jest.Mock;
  let findLatestRelease: jest.Mock;
  let deleteReleaseRecord: jest.Mock;
  let agentUpdateEvent: jest.Mock;
  let logsMock: { info: jest.Mock; audit: jest.Mock; agentUpdateEvent: jest.Mock };
  let findEnrollmentPolicy: jest.Mock;
  let upsertEnrollmentPolicy: jest.Mock;
  let transactionClient: Record<string, unknown>;

  beforeEach(async () => {
    releaseDirectory = await mkdtemp(join(tmpdir(), "itam-agent-test-"));
    configuredPublicKey = publicKey;
    configurationPasswordRecord = null;
    latestReleaseRecord = null;
    createAgent = jest.fn(async () => ({ id: "agent-id" }));
    updateAgent = jest.fn(async () => ({ id: "agent-id", lastSeenAt: new Date() }));
    updateAgents = jest.fn(async () => ({ count: 1 }));
    createRelease = jest.fn(async ({ data }) => ({
      version: data.version,
      notes: data.notes,
      sha256: data.sha256,
      publishedAt: new Date(),
      targetAll: data.targetAll,
      targets: [],
    }));
    findRelease = jest.fn(async () => latestReleaseRecord);
    findAgents = jest.fn();
    countAgents = jest.fn();
    groupAgentScans = jest.fn();
    findAgent = jest.fn(async ({ where, select }) => {
      if (where.installId) {
        // Enrollment duplicate-check selects only isDeleted; authorization checks
        // select both enabled/deleted flags and return an active Agent.
        return select?.isDeleted && !select?.isEnabled
          ? null
          : { isEnabled: true, isDeleted: false };
      }
      return {
        id: "agent-id",
        isEnabled: true,
        isDeleted: false,
        computerName: "TEST-PC",
        updateStatus: "IDLE",
        updateTargetVersion: null,
        updateMessage: null,
      };
    });
    findFirstAgent = jest.fn(async () => ({ computerName: "TEST-PC", agentVersion: "1.0.2" }));
    findTarget = jest.fn(async () => null);
    updateTarget = jest.fn(async ({ data }) => ({ approvedAt: data.approvedAt }));
    createConfigurationPassword = jest.fn(async ({ create }) => {
      configurationPasswordRecord = create;
      return { id: create.id };
    });
    ingestInventory = jest.fn(async () => ({ deviceId: "device-id", status: "ok" }));
    agentUpdateEvent = jest.fn(async () => undefined);
    logsMock = {
      agentUpdateEvent,
      info: jest.fn(async () => undefined),
      audit: jest.fn(async () => undefined),
    };
    findLatestRelease = jest.fn(async () => latestReleaseRecord);
    deleteReleaseRecord = jest.fn(async () => ({ id: "release-id" }));
    findEnrollmentPolicy = jest.fn(async () => ({ automaticEnrollmentEnabled: true }));
    upsertEnrollmentPolicy = jest.fn(async ({ create }) => ({ id: create.id }));
    const transaction = {
      $executeRaw: jest.fn(async () => 1),
      windowsAgent: {
        create: createAgent,
        update: updateAgent,
        updateMany: updateAgents,
        findUnique: findAgent,
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
      },
      deviceIdentity: {
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
      },
      device: {
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(async () => null),
        update: jest.fn(async ({ data }) => ({ id: "device-id", ...data })),
      },
      applicationLog: { create: jest.fn(async () => ({ id: "log-id" })) },
      deviceIdentityResolution: { create: jest.fn(async () => ({ id: "resolution-id", resolvedAt: new Date() })) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
      windowsAgent: {
        findMany: findAgents,
        count: countAgents,
        groupBy: groupAgentScans,
        findFirst: findFirstAgent,
        create: createAgent,
        findUnique: findAgent,
        update: updateAgent,
        updateMany: updateAgents,
      },
      windowsAgentConfigurationPassword: {
        findUnique: jest.fn(async () => configurationPasswordRecord),
        upsert: createConfigurationPassword,
      },
      windowsAgentEnrollmentPolicy: {
        findUnique: findEnrollmentPolicy,
        upsert: upsertEnrollmentPolicy,
      },
      windowsAgentRelease: {
        create: createRelease,
        findFirst: findLatestRelease,
        findUnique: findRelease,
        delete: deleteReleaseRecord,
      },
      windowsAgentReleaseTarget: {
        findFirst: findTarget,
        update: updateTarget,
      },
    };
    transactionClient = transaction as unknown as Record<string, unknown>;
    const config = {
      get: jest.fn((key: string) => {
        if (key === "AGENT_UPDATE_PUBLIC_KEY") return configuredPublicKey;
        if (key === "AGENT_RELEASES_DIR") return releaseDirectory;
        return undefined;
      }),
    };
    service = new WindowsAgentService(
      prisma as unknown as PrismaService,
      config as unknown as ConfigService,
      { ingest: ingestInventory, syncDeviceIdentities: jest.fn(async () => undefined) } as never,
      logsMock as never,
    );
  });

  afterEach(async () => {
    await rm(releaseDirectory, { recursive: true, force: true });
  });

  it("uses the five-minute heartbeat window to report online status", async () => {
    const now = new Date();
    findAgents.mockResolvedValue([
      { id: "online", isEnabled: true, lastSeenAt: now },
      { id: "offline", isEnabled: true, lastSeenAt: new Date(now.getTime() - 6 * 60_000) },
      { id: "disabled", isEnabled: false, lastSeenAt: now },
    ]);

    const result = await service.listAgents();

    expect(result.map((agent) => agent.online)).toEqual([true, false, false]);
  });

  it("returns bounded agent inventory and connectivity analytics without loading the full fleet", async () => {
    const now = new Date("2026-03-10T12:00:00.000Z");
    countAgents.mockImplementation(async ({ where }) => {
      if (where.lastSeenAt) return 7;
      if (where.lastInventoryAt === null) return 2;
      if (where.lastInventoryAt) return 11;
      if (where.isEnabled === false) return 3;
      if (where.isEnabled === true) return 12;
      return 15;
    });
    groupAgentScans.mockResolvedValue([
      { scanStatus: "COMPLETED", _count: { _all: 10 } },
      { scanStatus: "FAILED", _count: { _all: 2 } },
    ]);
    findAgents.mockResolvedValue([{
      id: "agent-1",
      computerName: "TEST-PC",
      agentVersion: "1.2.3",
      lastSeenAt: new Date("2026-03-10T11:58:00.000Z"),
      lastInventoryAt: new Date("2026-03-10T11:45:00.000Z"),
      scanStatus: "COMPLETED",
      isEnabled: true,
    }]);

    const result = await service.analytics(now);

    expect(result).toEqual(expect.objectContaining({
      generatedAt: now.toISOString(),
      onlineWindowMinutes: 5,
      inventoryWindowHours: 24,
      total: 15,
      enabled: 12,
      online: 7,
      offline: 5,
      disabled: 3,
      neverSynced: 2,
      syncedWithin24Hours: 11,
      scanStatuses: [
        { status: "COMPLETED", count: 10 },
        { status: "FAILED", count: 2 },
      ],
      recentAgents: [expect.objectContaining({ id: "agent-1", online: true })],
    }));
    expect(findAgents).toHaveBeenCalledWith(expect.objectContaining({
      take: 10,
      select: expect.objectContaining({ lastInventoryAt: true }),
    }));
  });

  it("marks an installation as failed after it has been stuck for more than 15 minutes", async () => {
    const staleInstall = {
      id: "stale-agent",
      computerName: "STALE-PC",
      isEnabled: true,
      lastSeenAt: new Date(),
      updateStatus: "INSTALLING",
      updateTargetVersion: "1.1.5",
      updateMessage: "Windows Installer is starting.",
      updateStatusAt: new Date(Date.now() - 16 * 60_000),
      agentVersion: "1.1.4",
    };
    findAgents.mockResolvedValue([staleInstall]);

    const result = await service.listAgents();

    expect(updateAgents).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: "stale-agent",
        updateStatus: "INSTALLING",
        updateTargetVersion: "1.1.5",
        updateStatusAt: { lt: expect.any(Date) },
      }),
      data: expect.objectContaining({
        updateStatus: "FAILED",
        updateMessage: expect.stringContaining("install-1.1.5.log"),
      }),
    }));
    expect(result[0]).toEqual(expect.objectContaining({
      updateStatus: "FAILED",
      updateTargetVersion: "1.1.5",
      updateMessage: expect.stringContaining("install-1.1.5.log"),
    }));
    expect(agentUpdateEvent).toHaveBeenCalledWith(
      "stale-agent",
      "STALE-PC",
      "FAILED",
      "1.1.5",
      expect.stringContaining("install-1.1.5.log"),
    );
  });

  it("keeps a recent installation in progress", async () => {
    findAgents.mockResolvedValue([{
      id: "recent-agent",
      computerName: "RECENT-PC",
      isEnabled: true,
      lastSeenAt: new Date(),
      updateStatus: "INSTALLING",
      updateTargetVersion: "1.1.5",
      updateMessage: "Windows Installer is starting.",
      updateStatusAt: new Date(Date.now() - 5 * 60_000),
      agentVersion: "1.1.4",
    }]);

    const result = await service.listAgents();

    expect(result[0].updateStatus).toBe("INSTALLING");
    expect(updateAgents).not.toHaveBeenCalled();
    expect(agentUpdateEvent).not.toHaveBeenCalled();
  });

  it("deletes an old release package only after password and active-install checks", async () => {
    const version = "1.0.1";
    const storagePath = join(releaseDirectory, `${version}-package.msi`);
    await writeFile(storagePath, "test MSI package");
    findRelease.mockResolvedValue({ id: "release-id", version, storagePath });
    findLatestRelease.mockResolvedValue({ version: "1.0.2" });
    findFirstAgent.mockResolvedValue(null);
    await service.setConfigurationPassword("agent-password", "agent-password", "admin-id");

    await expect(service.deleteRelease(version, "agent-password")).resolves.toEqual({
      version,
      deleted: true,
      fileRemoved: true,
    });

    expect(deleteReleaseRecord).toHaveBeenCalledWith({ where: { id: "release-id" } });
    await expect(readFile(storagePath)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("protects the latest release from deletion", async () => {
    const version = "1.0.2";
    findRelease.mockResolvedValue({
      id: "latest-release-id",
      version,
      storagePath: join(releaseDirectory, `${version}-package.msi`),
    });
    findLatestRelease.mockResolvedValue({ version });
    findFirstAgent.mockResolvedValue(null);
    await service.setConfigurationPassword("agent-password", "agent-password", "admin-id");

    await expect(service.deleteRelease(version, "agent-password"))
      .rejects.toThrow("The latest Agent release cannot be deleted");
    expect(deleteReleaseRecord).not.toHaveBeenCalled();
  });

  it("persists Agent update failures and records them as system errors", async () => {
    await service.reportUpdateStatus("agent-id", {
      status: "FAILED",
      targetVersion: "1.0.4",
      message: "MSI signature verification failed",
    });

    expect(updateAgent).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "agent-id" },
      data: expect.objectContaining({
        updateStatus: "FAILED",
        updateTargetVersion: "1.0.4",
        updateMessage: "MSI signature verification failed",
      }),
    }));
    expect(agentUpdateEvent).toHaveBeenCalledWith(
      "agent-id",
      "TEST-PC",
      "FAILED",
      "1.0.4",
      "MSI signature verification failed",
    );
  });

  it("automatically enrolls a new installation and returns a per-agent secret", async () => {
    const agent = {
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
      computerName: "WORK\u0000STATION",
      agentVersion: "1.0.0",
      macAddresses: [],
      biosSerial: "WORKSTATION-BIOS-1234",
      ipAddresses: ["10.22.28.223", "fe80::1"],
      snapshot: {
        computerName: "WORKSTATION",
        ipAddresses: ["10.22.28.223", "fe80::1"],
        formFactor: "LAPTOP",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board", serialNumber: "BOARD\u0000123" },
        ramModules: [{ capacityGb: 8, speedMhz: 3200 }],
        disks: [{ type: "SSD", totalSpaceGb: 256, freeSpaceGb: 100 }],
        software: [{ name: "App\u0000Suite", version: "1.0" }],
      },
    };

    const result = await service.enroll({ ...agent });

    expect(result.agentId).toBe("agent-id");
    expect(result.secret).toHaveLength(43);
    expect(createAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          installId: agent.installId,
          computerName: "WORKSTATION",
          secretHash: expect.not.stringMatching(result.secret),
          enrollmentMethod: "AUTOMATIC",
          ipAddresses: agent.ipAddresses,
          snapshot: expect.objectContaining({
            motherboard: expect.objectContaining({ serialNumber: "BOARD123" }),
            software: [expect.objectContaining({ name: "AppSuite" })],
          }),
        }),
      }),
    );
    expect(ingestInventory).toHaveBeenCalledWith(
      expect.objectContaining({
        computerName: "WORKSTATION",
        ipAddresses: agent.ipAddresses,
        formFactor: "LAPTOP",
        disks: [expect.objectContaining({ type: "SSD", totalSpaceGb: 256 })],
        motherboard: expect.objectContaining({ serialNumber: "BOARD123" }),
        software: [expect.objectContaining({ name: "AppSuite", version: "1.0" })],
      }),
      expect.objectContaining({ windowsAgent: expect.any(Object) }),
      expect.objectContaining({ hardwareIdentity: expect.objectContaining({ biosSerial: "WORKSTATION-BIOS-1234" }) }),
    );
  });

  it("normalizes physical storage evidence and volumes from the current Agent", async () => {
    const agent = {
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa11",
      computerName: "STORAGE-PC",
      agentVersion: "1.0.3",
      macAddresses: [],
      biosSerial: "STORAGE-PC-BIOS-1234",
      ipAddresses: ["10.22.28.230"],
      snapshot: {
        computerName: "STORAGE-PC",
        ipAddresses: ["10.22.28.230"],
        formFactor: "PC",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board" },
        ramModules: [],
        disks: [{
          type: "SSD",
          storageInterface: "SATA",
          formFactor: "M.2",
          mediaType: "4",
          busType: "11",
          diskNumber: 0,
          model: "SanDisk SD8SN8U - 256G",
          manufacturer: "SanDisk",
          firmwareRevision: "X41510RL",
          serialNumber: "165005804480",
          physicalCapacityBytes: 256_060_514_304,
          totalSpaceGb: 238.47,
          freeSpaceGb: 132.96,
          volumes: [
            { driveLetter: "C:", fileSystem: "NTFS", capacityBytes: 256_000_000_000, freeBytes: 132_960_000_000 },
          ],
        }],
        software: [],
      },
    };

    await service.enroll({ ...agent });

    expect(ingestInventory).toHaveBeenCalledWith(
      expect.objectContaining({
        disks: [{
          type: "SSD",
          storageInterface: "SATA",
          formFactor: "M.2",
          serialNumber: "165005804480",
          model: "SanDisk SD8SN8U - 256G",
          manufacturer: "SanDisk",
          firmwareRevision: "X41510RL",
          totalSpaceGb: 238.47,
          freeSpaceGb: 132.96,
          physicalCapacityBytes: 256_060_514_304,
          mediaType: "4",
          busType: "11",
          interfaceType: undefined,
          diskNumber: 0,
          volumes: [{
            driveLetter: "C:",
            volumeLabel: undefined,
            fileSystem: "NTFS",
            driveType: undefined,
            capacityBytes: 256_000_000_000,
            freeBytes: 132_960_000_000,
          }],
        }],
      }),
      expect.objectContaining({ windowsAgent: expect.any(Object) }),
      expect.objectContaining({ hardwareIdentity: expect.any(Object) }),
    );
  });

  it("keeps ingesting legacy Agent disk payloads and reinterprets legacy NVME", async () => {
    const agent = {
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa12",
      computerName: "LEGACY-PC",
      agentVersion: "0.9.0",
      macAddresses: [],
      biosSerial: "LEGACY-PC-BIOS-1234",
      ipAddresses: ["10.22.28.231"],
      snapshot: {
        computerName: "LEGACY-PC",
        ipAddresses: ["10.22.28.231"],
        formFactor: "PC",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board" },
        ramModules: [],
        disks: [
          { type: "NVME", totalSpaceGb: 476.94, freeSpaceGb: 200 },
          { type: "HDD", serialNumber: "S1", totalSpaceGb: 931.51, freeSpaceGb: 400 },
        ],
        software: [],
      },
    };

    await service.enroll({ ...agent });

    const disks = ingestInventory.mock.calls[0][0].disks;
    // Legacy "NVME" was a technology value; it becomes SSD technology + NVMe interface.
    expect(disks[0]).toMatchObject({
      type: "SSD",
      storageInterface: "NVME",
      totalSpaceGb: 476.94,
      freeSpaceGb: 200,
    });
    expect(disks[0].formFactor).toBeUndefined();
    expect(disks[0].physicalCapacityBytes).toBeUndefined();
    expect(disks[0].volumes).toBeUndefined();
    expect(disks[1]).toMatchObject({ type: "HDD", totalSpaceGb: 931.51 });
    expect(disks[1].storageInterface).toBeUndefined();
  });

  it("accepts numeric hardware evidence from other Agent builds", async () => {
    await service.enroll({
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa13",
      computerName: "NUMERIC-PC",
      agentVersion: "1.0.3",
      macAddresses: [],
      biosSerial: "NUMERIC-PC-BIOS-1234",
      ipAddresses: ["10.22.28.232"],
      snapshot: {
        computerName: "NUMERIC-PC",
        ipAddresses: ["10.22.28.232"],
        formFactor: "PC",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board" },
        ramModules: [],
        // MediaType/BusType as raw WMI numbers instead of strings.
        disks: [{ type: "UNKNOWN", mediaType: 4, busType: 17, totalSpaceGb: 476.94, freeSpaceGb: 200 }],
        software: [],
      },
    });

    const disks = ingestInventory.mock.calls[0][0].disks;
    expect(disks[0]).toMatchObject({ type: "SSD", storageInterface: "NVME" });
    expect(disks[0].mediaType).toBe("4");
    expect(disks[0].busType).toBe("17");
  });

  it("normalizes storage completeness, capacity provenance and unassociated volumes", async () => {
    await service.enroll({
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa14",
      computerName: "AUDIT-PC",
      agentVersion: "1.0.4",
      macAddresses: [],
      biosSerial: "AUDIT-PC-BIOS-1234",
      ipAddresses: ["10.22.28.233"],
      snapshot: {
        computerName: "AUDIT-PC",
        ipAddresses: ["10.22.28.233"],
        formFactor: "PC",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board" },
        ramModules: [],
        disks: [
          {
            // OS-only capacity: no manufacturer claim must be forwarded.
            type: "UNKNOWN",
            busType: "8",
            capacitySource: "OS_DISK",
            associationStatus: "ASSOCIATED",
            physicalCapacityBytes: 1_000_204_886_016,
            totalSpaceGb: 931.51,
            freeSpaceGb: null,
            diskNumber: 0,
            volumes: [],
          },
          // A physical device the OS does not expose as its own disk.
          {
            type: "SSD",
            busType: "17",
            capacitySource: "PHYSICAL_DEVICE",
            associationStatus: "UNASSOCIATED",
            physicalCapacityBytes: 256_060_514_304,
            totalSpaceGb: 238.47,
            diskNumber: 3,
          },
        ],
        storageVolumes: [
          {
            driveLetter: "E:",
            capacityBytes: 20_000_000_000,
            associationStatus: "AMBIGUOUS",
            associatedDiskNumbers: [0, 1],
          },
        ],
        storageCollectionStatus: "PARTIAL",
        storageCollectionIssues: ["volume-association-failed"],
        software: [],
      },
    });

    const payload = ingestInventory.mock.calls[0][0];
    expect(payload.storageCollectionStatus).toBe("PARTIAL");
    expect(payload.storageCollectionIssues).toEqual(["volume-association-failed"]);
    expect(payload.storageVolumes).toEqual([
      expect.objectContaining({
        driveLetter: "E:",
        associationStatus: "AMBIGUOUS",
        associatedDiskNumbers: [0, 1],
        capacityBytes: 20_000_000_000,
      }),
    ]);
    expect(payload.disks[0]).toMatchObject({
      capacitySource: "OS_DISK",
      associationStatus: "ASSOCIATED",
      freeSpaceGb: undefined,
    });
    expect(payload.disks[1]).toMatchObject({
      type: "SSD",
      storageInterface: "NVME",
      capacitySource: "PHYSICAL_DEVICE",
      associationStatus: "UNASSOCIATED",
      physicalCapacityBytes: 256_060_514_304,
    });
  });

  it("omits completeness fields for a legacy Agent snapshot", async () => {
    await service.enroll({
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa15",
      computerName: "LEGACY-STORAGE-PC",
      agentVersion: "0.9.0",
      macAddresses: [],
      biosSerial: "LEGACY-STORAGE-BIOS-1234",
      ipAddresses: ["10.22.28.234"],
      snapshot: {
        computerName: "LEGACY-STORAGE-PC",
        ipAddresses: ["10.22.28.234"],
        formFactor: "PC",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board" },
        ramModules: [],
        disks: [{ type: "HDD", totalSpaceGb: 931.51, freeSpaceGb: 400 }],
        software: [],
      },
    });

    const payload = ingestInventory.mock.calls[0][0];
    expect(payload.storageCollectionStatus).toBeUndefined();
    expect(payload.storageCollectionIssues).toBeUndefined();
    expect(payload.storageVolumes).toBeUndefined();
    expect(payload.disks[0].capacitySource).toBeUndefined();
    expect(payload.disks[0].associationStatus).toBeUndefined();
  });

  it("ignores inventory snapshots sent with a lightweight heartbeat", async () => {
    await service.heartbeat("agent-id", {
      computerName: "WORKSTATION",
      agentVersion: "1.0.1",
      macAddresses: [],
      ipAddresses: ["10.22.28.224"],
      snapshot: {
        computerName: "WORKSTATION",
        ipAddresses: ["10.22.28.224"],
        formFactor: "PC",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board", serialNumber: null },
        ramModules: [],
        disks: [],
        software: [],
      },
    });

    expect(updateAgent).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ snapshot: expect.anything(), lastInventoryAt: expect.anything() }),
    }));
    expect(ingestInventory).not.toHaveBeenCalled();
  });

  it("ingests an inventory snapshot only for a requested scan", async () => {
    await service.submitInventoryScan("agent-id", {
      computerName: "WORKSTATION",
      agentVersion: "1.0.5",
      macAddresses: [],
      biosSerial: "SCAN-BIOS-5678",
      ipAddresses: ["10.22.28.224"],
      snapshot: {
        computerName: "WORKSTATION",
        ipAddresses: ["10.22.28.224"],
        formFactor: "PC",
        cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
        motherboard: { manufacturer: "Maker", model: "Board", serialNumber: null },
        ramModules: [],
        disks: [],
        software: [],
      },
    });

    expect(findFirstAgent).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ scanStatus: "SCANNING" }),
    }));
    expect(ingestInventory).toHaveBeenCalledWith(expect.objectContaining({
      computerName: "WORKSTATION",
      formFactor: "PC",
    }), expect.objectContaining({ windowsAgent: expect.any(Object) }), expect.objectContaining({
      hardwareIdentity: expect.objectContaining({ biosSerial: "SCAN-BIOS-5678" }),
    }));
    expect(updateAgent).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ scanStatus: "COMPLETED", lastInventoryAt: expect.any(Date) }),
    }));
  });

  it("queues scans for enabled agents and staggers batch requests", async () => {
    findAgents.mockResolvedValue([{ id: "agent-one" }, { id: "agent-two" }]);

    await expect(service.requestInventoryScans()).resolves.toEqual({
      queued: 2,
      skipped: 0,
      staggeredForMinutes: 15,
    });

    expect(updateAgents).toHaveBeenCalled();
    expect(updateAgents).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: expect.any(Array) } }),
      data: expect.objectContaining({
        scanStatus: "QUEUED",
        scanRequestedAt: expect.any(Date),
      }),
    }));
  });

  it("returns a queued scan command on the next heartbeat", async () => {
    findAgent.mockResolvedValue({
      id: "agent-id",
      isEnabled: true,
      isDeleted: false,
      computerName: "TEST-PC",
      updateStatus: "IDLE",
      updateTargetVersion: null,
      updateMessage: null,
      scanStatus: "QUEUED",
      scanStatusAt: new Date(),
      scanRequestedAt: new Date(Date.now() - 1000),
    });

    await expect(service.heartbeat("agent-id", {
      computerName: "TEST-PC",
      agentVersion: "1.0.5",
      macAddresses: [],
    })).resolves.toEqual(expect.objectContaining({ scanRequest: true }));
    expect(updateAgents).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ scanStatus: "QUEUED" }),
      data: expect.objectContaining({ scanStatus: "SCANNING" }),
    }));
  });

  it("starts an immediate inventory scan after an Agent version changes", async () => {
    findAgent.mockResolvedValue({
      id: "agent-id",
      isEnabled: true,
      isDeleted: false,
      computerName: "TEST-PC",
      agentVersion: "1.0.5",
      updateStatus: "INSTALLING",
      updateTargetVersion: "1.0.6",
      updateMessage: null,
      updateStatusAt: new Date(),
      scanStatus: "QUEUED",
      scanStatusAt: new Date(),
      scanRequestedAt: new Date(Date.now() + 10 * 60_000),
    });

    await expect(service.heartbeat("agent-id", {
      computerName: "TEST-PC",
      agentVersion: "1.0.6",
      macAddresses: [],
    })).resolves.toEqual(expect.objectContaining({ scanRequest: true }));

    expect(updateAgents).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        agentVersion: "1.0.6",
        scanStatus: { not: "SCANNING" },
      }),
      data: expect.objectContaining({
        scanStatus: "SCANNING",
        scanRequestedAt: expect.any(Date),
      }),
    }));
  });

  it("reports scan failures without changing Agent update status", async () => {
    await expect(service.reportInventoryScanFailure("agent-id", "Inventory collection failed"))
      .resolves.toEqual({ scanStatus: "FAILED" });

    expect(updateAgents).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        scanStatus: "FAILED",
        scanMessage: "Inventory collection failed",
      }),
    }));
    expect(updateAgent).not.toHaveBeenCalled();
  });

  it("accepts nullable optional identity fields in Agent heartbeats", async () => {
    await service.heartbeat("agent-id", {
      computerName: "WORKSTATION",
      agentVersion: "1.0.5",
      macAddresses: [],
      loggedInUser: null,
      domain: null,
      osName: null,
      osVersion: null,
    });

    expect(updateAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          loggedInUser: null,
          domain: null,
          osName: null,
          osVersion: null,
          agentVersion: "1.0.5",
        }),
      }),
    );
  });

  it("returns an approved targeted update in the next Agent heartbeat", async () => {
    findAgent
      .mockResolvedValueOnce({
        computerName: "TEST-PC",
        updateStatus: "IDLE",
        updateTargetVersion: null,
        updateStatusAt: null,
      })
      .mockResolvedValueOnce({
        updateStatus: "AVAILABLE",
        updateTargetVersion: "1.0.3",
      });
    findTarget.mockResolvedValue({ release: { version: "1.0.3" } });

    await expect(service.heartbeat("agent-id", {
      computerName: "TEST-PC",
      agentVersion: "1.0.2",
      macAddresses: [],
    })).resolves.toEqual(expect.objectContaining({
      updateRequest: { version: "1.0.3" },
    }));
  });

  it("rejects re-enrollment of an existing installation without replacing its secret", async () => {
    createAgent.mockRejectedValueOnce({ code: "P2002" });
    await expect(
      service.enroll({
        installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
        computerName: "WORKSTATION",
        agentVersion: "1.0.0",
        macAddresses: [],
      }),
    ).rejects.toThrow("This agent installation is already enrolled");
  });

  it("tells an operator to reset the local state when the installation belongs to a deleted Agent", async () => {
    findAgent.mockResolvedValueOnce({
      id: "deleted-agent",
      credentialRevokedAt: null,
      deviceId: null,
      isDeleted: true,
    });
    const error = await service
      .enroll({
        installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
        computerName: "WORKSTATION",
        agentVersion: "1.0.0",
        macAddresses: [],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: "AGENT_INSTALLATION_DELETED",
    });
    // Nothing is created or resurrected: deleting an Agent is an administrative act.
    expect(createAgent).not.toHaveBeenCalled();
    expect(updateAgent).not.toHaveBeenCalled();
  });

  it("issues a different credential for every device and stores only its hash", async () => {
    const first = await service.enroll({
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
      computerName: "WORKSTATION-1",
      agentVersion: "1.0.0",
      macAddresses: [],
    });
    const second = await service.enroll({
      installId: "0d1f9c8a-4c1b-4c6f-8a8f-3a5f7a1c2b3d",
      computerName: "WORKSTATION-2",
      agentVersion: "1.0.0",
      macAddresses: [],
    });

    expect(first.secret).toHaveLength(43);
    expect(second.secret).toHaveLength(43);
    expect(first.secret).not.toEqual(second.secret);

    const storedHashes = createAgent.mock.calls.map(([args]) => args.data.secretHash);
    expect(storedHashes).toHaveLength(2);
    expect(storedHashes[0]).not.toEqual(storedHashes[1]);
    // Only the SHA-256 hash of the credential is persisted, never the credential.
    for (const [index, call] of createAgent.mock.calls.entries()) {
      const stored = call[0].data.secretHash as string;
      expect(stored).toMatch(/^[a-f0-9]{64}$/);
      expect(stored).not.toEqual(index === 0 ? first.secret : second.secret);
    }
  });

  it("refuses to enroll when an administrator disabled automatic enrollment", async () => {
    findEnrollmentPolicy.mockResolvedValueOnce({ automaticEnrollmentEnabled: false });

    await expect(
      service.enroll(
        {
          installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
          computerName: "WORKSTATION",
          agentVersion: "1.0.0",
          macAddresses: [],
        },
        { ipAddress: "10.22.28.50" },
      ),
    ).rejects.toMatchObject({ response: { code: "AGENT_ENROLLMENT_DISABLED" } });
    expect(createAgent).not.toHaveBeenCalled();
  });

  it("rate limits automatic enrollment per client address", async () => {
    const payload = {
      installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
      computerName: "WORKSTATION",
      agentVersion: "1.0.0",
      macAddresses: [],
    };
    // Default per-IP limit is 60 enrollments per hour.
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await service.enroll({ ...payload }, { ipAddress: "10.22.28.50" });
    }

    await expect(
      service.enroll({ ...payload }, { ipAddress: "10.22.28.50" }),
    ).rejects.toMatchObject({ status: 429 });
    // A different address is still served: the limiter is per client IP.
    await expect(service.enroll({ ...payload }, { ipAddress: "10.22.28.51" }))
      .resolves.toEqual(expect.objectContaining({ agentId: "agent-id" }));
  });

  it("records an audit entry for every enrollment without the credential", async () => {
    const result = await service.enroll(
      {
        installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
        computerName: "WORKSTATION",
        agentVersion: "1.0.0",
        macAddresses: [],
      },
      { ipAddress: "10.22.28.50" },
    );

    const [message, details] = logsMock.info.mock.calls.at(-1) as [
      string,
      Record<string, unknown>,
    ];
    expect(message).toBe("Agent enrolled automatically");
    expect(details).toEqual(
      expect.objectContaining({
        category: "AGENT_ENROLLMENT",
        method: "AUTOMATIC",
        installId: "e9554ecc-8ea4-4c10-9cba-1690b5acaa10",
        clientIpAddress: "10.22.28.50",
      }),
    );
    // The issued credential must never appear in the audit details.
    expect(JSON.stringify(details)).not.toContain(result.secret);
  });


  it("stores a salted password hash and uses the configured password to authorize server changes", async () => {
    await expect(
      service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id"),
    ).resolves.toEqual({ configured: true });
    expect(configurationPasswordRecord).toEqual(expect.objectContaining({
      id: "global",
      updatedById: "admin-id",
      passwordHash: expect.not.stringContaining("Agent@1234"),
      salt: expect.any(String),
    }));
    await expect(
      service.authorizeServerChange("e9554ecc-8ea4-4c10-9cba-1690b5acaa10", "Agent@1234"),
    ).resolves.toEqual({ authorized: true });
    await expect(
      service.authorizeServerChange("e9554ecc-8ea4-4c10-9cba-1690b5acaa10", "wrong-pass"),
    ).rejects.toThrow("Agent management password is incorrect");
    await expect(
      service.authorizeExit("e9554ecc-8ea4-4c10-9cba-1690b5acaa10", "Agent@1234"),
    ).resolves.toEqual({ authorized: true });
    await expect(
      service.authorizeExit("e9554ecc-8ea4-4c10-9cba-1690b5acaa10", "wrong-pass"),
    ).rejects.toThrow("Agent management password is incorrect");
  });

  it("requires matching password confirmation and prevents using a password for an unknown Agent", async () => {
    await expect(
      service.setConfigurationPassword("Agent@1234", "different", "admin-id"),
    ).rejects.toThrow("Password confirmation does not match");
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    findAgent.mockResolvedValueOnce(null);
    await expect(
      service.authorizeServerChange("unknown-install", "Agent@1234"),
    ).rejects.toThrow("Agent is not registered or enabled");
  });

  it("publishes only an MSI whose detached RSA signature is valid", async () => {
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    const bytes = Buffer.from("signed MSI test fixture");
    const encodedSignature = sign("sha256", bytes, privateKey).toString("base64");
    const signature = `\uFEFF${encodedSignature.slice(0, 32)}\r\n${encodedSignature.slice(32)}\r\n`;
    await service.publishRelease(
      { originalname: "agent.msi", size: bytes.length, buffer: bytes },
      "1.0.0",
      "First release",
      signature,
      "Administrator",
      "Agent@1234",
    );

    const files = await import("node:fs/promises").then((fs) => fs.readdir(releaseDirectory));
    expect(files).toHaveLength(1);
    expect(await readFile(join(releaseDirectory, files[0]))).toEqual(bytes);
    expect(createRelease).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ version: "1.0.0", sha256: expect.any(String) }),
      }),
    );
  });

  it("accepts a base64-encoded RSA SPKI DER public key", async () => {
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    configuredPublicKey = createPublicKey(publicKey)
      .export({ format: "der", type: "spki" })
      .toString("base64");
    const bytes = Buffer.from("signed MSI with DER-configured key");
    const signature = sign("sha256", bytes, privateKey).toString("base64");

    await service.publishRelease(
      { originalname: "agent.msi", size: bytes.length, buffer: bytes },
      "1.0.0",
      "",
      signature,
      "Administrator",
      "Agent@1234",
    );

    expect(createRelease).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ version: "1.0.0", sha256: expect.any(String) }),
      }),
    );
  });

  it("accepts the documented base64-encoded RSA public PEM", async () => {
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    configuredPublicKey = Buffer.from(publicKey).toString("base64");
    const bytes = Buffer.from("signed MSI with base64 PEM-configured key");
    const signature = sign("sha256", bytes, privateKey).toString("base64");

    await service.publishRelease(
      { originalname: "agent.msi", size: bytes.length, buffer: bytes },
      "1.0.0",
      "",
      signature,
      "Administrator",
      "Agent@1234",
    );

    expect(createRelease).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ version: "1.0.0", sha256: expect.any(String) }),
      }),
    );
  });

  it("reports an invalid configured public key separately from a bad signature", async () => {
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    configuredPublicKey = "not-a-public-key";
    const bytes = Buffer.from("invalid configured key");
    const signature = sign("sha256", bytes, privateKey).toString("base64");

    await expect(service.publishRelease(
      { originalname: "agent.msi", size: bytes.length, buffer: bytes },
      "1.0.0",
      "",
      signature,
      "Administrator",
      "Agent@1234",
    )).rejects.toThrow("The configured Agent release public key is invalid");
    expect(createRelease).not.toHaveBeenCalled();
  });

  it("rejects a private key configured for release verification", async () => {
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    configuredPublicKey = privateKey;
    const bytes = Buffer.from("private keys must not be used for verification config");
    const signature = sign("sha256", bytes, privateKey).toString("base64");

    await expect(service.publishRelease(
      { originalname: "agent.msi", size: bytes.length, buffer: bytes },
      "1.0.0",
      "",
      signature,
      "Administrator",
      "Agent@1234",
    )).rejects.toThrow("The configured Agent release public key is invalid");
    expect(createRelease).not.toHaveBeenCalled();
  });

  it("limits a selected release to the enabled Agents selected during publishing", async () => {
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    findAgents.mockResolvedValue([{ id: "target-agent" }]);
    const bytes = Buffer.from("targeted MSI");
    const signature = sign("sha256", bytes, privateKey).toString("base64");

    await service.publishRelease(
      { originalname: "agent.msi", size: bytes.length, buffer: bytes },
      "1.0.2",
      "",
      signature,
      "Administrator",
      "Agent@1234",
      false,
      ["target-agent"],
    );

    expect(createRelease).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        targetAll: false,
        targets: { create: [{ agentId: "target-agent" }] },
      }),
    }));
  });

  it("only starts a targeted update for the selected Agent when the admin requests it", async () => {
    latestReleaseRecord = {
      id: "release-id",
      version: "1.0.3",
      targetAll: false,
      targets: [{ approvedAt: null }],
    };
    findTarget.mockResolvedValue({
      release: { version: "1.0.3" },
    });

    await expect(service.startTargetedUpdate("1.0.3", "target-agent")).resolves.toEqual(
      expect.objectContaining({
        id: "agent-id",
        computerName: "TEST-PC",
      }),
    );

    expect(updateTarget).toHaveBeenCalledWith({
      where: { releaseId_agentId: { releaseId: "release-id", agentId: "target-agent" } },
      data: { approvedAt: expect.any(Date) },
    });
    expect(updateAgent).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "target-agent" },
      data: expect.objectContaining({
        updateStatus: "AVAILABLE",
        updateTargetVersion: "1.0.3",
      }),
    }));
    latestReleaseRecord = {
      ...latestReleaseRecord,
      targets: [{
        agentId: "target-agent",
        approvedAt: new Date(),
        agent: { computerName: "TEST-PC" },
      }],
    };
    findAgent.mockResolvedValueOnce({
      updateStatus: "AVAILABLE",
      updateTargetVersion: "1.0.3",
      computerName: "TEST-PC",
      agentVersion: "1.0.2",
    });
    await expect(service.latestRelease("target-agent")).resolves.toEqual(
      expect.objectContaining({ version: "1.0.3" }),
    );
  });

  it("does not offer or serve a targeted release to other Agents", async () => {
    latestReleaseRecord = {
      id: "release-id",
      version: "1.0.3",
      notes: "",
      sha256: "hash",
      signature: "signature",
      publishedAt: new Date(),
      targetAll: false,
      targets: [{ agentId: "target-agent", approvedAt: new Date(), agent: { computerName: "TARGET-PC" } }],
    };
    findAgent.mockResolvedValueOnce({
      updateStatus: "AVAILABLE",
      updateTargetVersion: "1.0.3",
      computerName: "TARGET-PC",
      agentVersion: "1.0.2",
    });

    await expect(service.latestRelease("target-agent")).resolves.toEqual(expect.objectContaining({
      version: "1.0.3",
      targetAgentIds: ["target-agent"],
    }));
    await expect(service.latestRelease("other-agent")).resolves.toEqual({ version: null });
    await expect(service.releasePackage("1.0.3", "other-agent")).rejects.toThrow("Agent release not found");
  });

  it("does not expose a targeted release to its selected Agent until manually started", async () => {
    latestReleaseRecord = {
      version: "1.0.3",
      notes: "",
      sha256: "hash",
      signature: "signature",
      publishedAt: new Date(),
      targetAll: false,
      targets: [{ agentId: "target-agent", approvedAt: null, agent: { computerName: "TARGET-PC" } }],
    };

    await expect(service.latestRelease("target-agent")).resolves.toEqual({
      version: null,
      updateStatus: "WAITING",
      targetVersion: "1.0.3",
    });
    await expect(service.releasePackage("1.0.3", "target-agent")).rejects.toThrow("Agent release not found");
  });

  it("does not restart an update while the previous install is still in progress", async () => {
    latestReleaseRecord = {
      version: "1.0.3",
      notes: "",
      sha256: "hash",
      signature: "signature",
      publishedAt: new Date(),
      targetAll: true,
      targets: [],
    };
    findAgent.mockResolvedValue({
      computerName: "TEST-PC",
      agentVersion: "1.0.2",
      updateStatus: "INSTALLING",
      updateTargetVersion: "1.0.3",
      updateStatusAt: new Date(),
    });

    await expect(service.latestRelease("agent-id")).resolves.toEqual({
      version: null,
      updateStatus: "INSTALLING",
      targetVersion: "1.0.3",
    });
    expect(updateAgent).not.toHaveBeenCalled();
  });

  it("rejects an MSI with an invalid update signature before storing it", async () => {
    await service.setConfigurationPassword("Agent@1234", "Agent@1234", "admin-id");
    const bytes = Buffer.from("tampered package");
    const signature = sign("sha256", Buffer.from("different package"), privateKey).toString("base64");

    await expect(
      service.publishRelease(
        { originalname: "agent.msi", size: bytes.length, buffer: bytes },
        "1.0.1",
        "",
        signature,
        "Administrator",
        "Agent@1234",
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(createRelease).not.toHaveBeenCalled();
    expect(await import("node:fs/promises").then((fs) => fs.readdir(releaseDirectory))).toEqual([]);
  });
});
