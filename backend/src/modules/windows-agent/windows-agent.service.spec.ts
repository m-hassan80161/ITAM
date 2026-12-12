import { BadRequestException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { generateKeyPairSync, sign } from "node:crypto";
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

  beforeEach(async () => {
    releaseDirectory = await mkdtemp(join(tmpdir(), "itam-agent-test-"));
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
    findAgent = jest.fn(async ({ where }) => (
      where.installId
        ? { isEnabled: true, isDeleted: false }
        : {
            id: "agent-id",
            isEnabled: true,
            isDeleted: false,
            computerName: "TEST-PC",
            updateStatus: "IDLE",
            updateTargetVersion: null,
            updateMessage: null,
          }
    ));
    findFirstAgent = jest.fn(async () => ({ computerName: "TEST-PC", agentVersion: "1.0.2" }));
    findTarget = jest.fn(async () => null);
    updateTarget = jest.fn(async ({ data }) => ({ approvedAt: data.approvedAt }));
    createConfigurationPassword = jest.fn(async ({ create }) => {
      configurationPasswordRecord = create;
      return { id: create.id };
    });
    ingestInventory = jest.fn();
    agentUpdateEvent = jest.fn(async () => undefined);
    findLatestRelease = jest.fn(async () => latestReleaseRecord);
    deleteReleaseRecord = jest.fn(async () => ({ id: "release-id" }));
    const transaction = {
      windowsAgent: { create: createAgent, update: updateAgent, updateMany: updateAgents },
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
    const config = {
      get: jest.fn((key: string) => {
        if (key === "AGENT_UPDATE_PUBLIC_KEY") return publicKey;
        if (key === "AGENT_RELEASES_DIR") return releaseDirectory;
        return undefined;
      }),
    };
    service = new WindowsAgentService(
      prisma as unknown as PrismaService,
      config as unknown as ConfigService,
      { ingest: ingestInventory } as never,
      { agentUpdateEvent } as never,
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

    const result = await service.enroll(agent);

    expect(result.agentId).toBe("agent-id");
    expect(result.secret).toHaveLength(43);
    expect(createAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          installId: agent.installId,
          computerName: "WORKSTATION",
          secretHash: expect.not.stringMatching(result.secret),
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
    );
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
    }), expect.objectContaining({ windowsAgent: expect.any(Object) }));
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
