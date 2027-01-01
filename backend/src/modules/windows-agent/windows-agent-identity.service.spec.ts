import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { WindowsAgentService } from "./windows-agent.service";

const PENDING_INSTALL_ID = "e9554ecc-8ea4-4c10-9cba-1690b5acaa10";
const MAC_A = "a8:bb:cc:dd:ee:f1";

function minimalSnapshot(overrides: Record<string, unknown> = {}) {
  return {
    computerName: "NEW-PC",
    ipAddresses: [],
    formFactor: "LAPTOP",
    cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
    motherboard: { manufacturer: "Maker", model: "Board", serialNumber: null },
    ramModules: [],
    disks: [],
    software: [],
    ...overrides,
  };
}

function adminActor(permissions: string[] = ["agents.identity.resolve"]): AuthenticatedUser {
  return {
    id: "admin-1", username: "admin", fullName: "Admin", phone: null, department: null,
    role: UserRole.ADMIN, branch: null, managedBranches: [], permissions,
  };
}

describe("WindowsAgentService hardware identity", () => {
  let tx: Record<string, any>;
  let prisma: Record<string, any>;
  let ingest: jest.Mock;
  let syncDeviceIdentities: jest.Mock;
  let service: WindowsAgentService;

  beforeEach(() => {
    tx = {
      $executeRaw: jest.fn(async () => 1),
      windowsAgent: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: "new-agent-id" })),
        update: jest.fn(async () => ({ id: "new-agent-id" })),
        updateMany: jest.fn(async () => ({ count: 1 })),
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
      },
      deviceIdentity: {
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
      },
      device: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(async () => ({ id: "device-1" })),
      },
      applicationLog: { create: jest.fn(async () => ({ id: "log-id" })) },
      deviceIdentityResolution: {
        create: jest.fn(async () => ({ id: "resolution-1", resolvedAt: new Date("2026-12-31T00:00:00.000Z") })),
      },
    };
    prisma = {
      $transaction: jest.fn(async (arg: unknown) => (
        typeof arg === "function"
          ? (arg as (transaction: typeof tx) => Promise<unknown>)(tx)
          : Promise.all(arg as Promise<unknown>[])
      )),
      windowsAgentEnrollmentPolicy: {
        findUnique: jest.fn(async () => ({ automaticEnrollmentEnabled: true })),
        upsert: jest.fn(async () => ({ id: "global" })),
      },
    };
    ingest = jest.fn(async () => ({ deviceId: "device-1", status: "ok" }));
    syncDeviceIdentities = jest.fn(async () => undefined);
    service = new WindowsAgentService(
      prisma as unknown as PrismaService,
      { get: jest.fn(() => undefined) } as unknown as ConfigService,
      { ingest, syncDeviceIdentities } as never,
      {
        agentUpdateEvent: jest.fn(async () => undefined),
        info: jest.fn(async () => undefined),
        audit: jest.fn(async () => undefined),
      } as never,
    );
  });

  function enrollmentDto(overrides: Record<string, unknown> = {}) {
    return {
      installId: PENDING_INSTALL_ID,
      computerName: "NEW-PC",
      agentVersion: "2.0.0",
      macAddresses: [MAC_A],
      physicalMacAddresses: [MAC_A],
      ipAddresses: [],
      snapshot: minimalSnapshot(),
      ...overrides,
    } as never;
  }

  it("reuses an existing Device on a unique BIOS serial match even with a new installId", async () => {
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "existing-device", identifierType: "BIOS_SERIAL", normalizedValue: "SN-UNIQUE" },
    ]);
    ingest.mockResolvedValue({ deviceId: "existing-device", status: "ok" });

    const result = await service.enroll(enrollmentDto({ biosSerial: "  sn-unique " }));

    expect(result.identityStatus).toBe("ACTIVE");
    expect(tx.windowsAgent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        installId: PENDING_INSTALL_ID,
        biosSerial: "SN-UNIQUE",
        identityStatus: "ACTIVE",
      }),
    }));
    expect(ingest).toHaveBeenCalledWith(
      expect.objectContaining({ computerName: "NEW-PC" }),
      tx,
      expect.objectContaining({
        targetDeviceId: "existing-device",
        hardwareIdentity: { biosSerial: "SN-UNIQUE", macAddresses: [MAC_A] },
      }),
    );
    expect(tx.windowsAgent.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "new-agent-id" },
      data: { deviceId: "existing-device" },
    }));
  });

  it("falls back to a unique physical MAC match when BIOS is unavailable", async () => {
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "mac-device", identifierType: "MAC", normalizedValue: MAC_A },
    ]);
    ingest.mockResolvedValue({ deviceId: "mac-device", status: "ok" });

    const result = await service.enroll(enrollmentDto({
      biosSerial: "To be filled by O.E.M.",
      physicalMacAddresses: ["A8-BB-CC-DD-EE-F1"],
      macAddresses: ["a8:bb:cc:dd:ee:f1"],
    }));

    expect(result.identityStatus).toBe("ACTIVE");
    expect(ingest).toHaveBeenCalledWith(
      expect.anything(), tx,
      expect.objectContaining({ targetDeviceId: "mac-device" }),
    );
  });

  it("enters PENDING_IDENTITY_RESOLUTION when BIOS and MAC point to different Devices", async () => {
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "bios-device", identifierType: "BIOS_SERIAL", normalizedValue: "SN-CONFLICT" },
      { deviceId: "mac-device", identifierType: "MAC", normalizedValue: MAC_A },
    ]);

    const result = await service.enroll(enrollmentDto({ biosSerial: "SN-CONFLICT" }));

    expect(result.identityStatus).toBe("PENDING_IDENTITY_RESOLUTION");
    expect(result.identityConflictReason).toBe("IDENTIFIER_CONFLICT");
    expect(ingest).not.toHaveBeenCalled();
    expect(tx.windowsAgent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        identityStatus: "PENDING_IDENTITY_RESOLUTION",
        identityConflictReason: "IDENTIFIER_CONFLICT",
      }),
    }));
  });

  it("does not auto-link duplicate BIOS serial or duplicate MAC assignments", async () => {
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "device-1", identifierType: "BIOS_SERIAL", normalizedValue: "SN-DUP" },
      { deviceId: "device-2", identifierType: "BIOS_SERIAL", normalizedValue: "SN-DUP" },
    ]);
    const biosResult = await service.enroll(enrollmentDto({
      biosSerial: "SN-DUP", physicalMacAddresses: [], macAddresses: [],
    }));
    expect(biosResult.identityStatus).toBe("PENDING_IDENTITY_RESOLUTION");
    expect(biosResult.identityConflictReason).toBe("BIOS_SERIAL_DUPLICATE");

    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "device-1", identifierType: "MAC", normalizedValue: MAC_A },
      { deviceId: "device-2", identifierType: "MAC", normalizedValue: MAC_A },
    ]);
    const macResult = await service.enroll(enrollmentDto({
      installId: "f9554ecc-8ea4-4c10-9cba-1690b5acaa10",
      biosSerial: "",
    }));
    expect(macResult.identityStatus).toBe("PENDING_IDENTITY_RESOLUTION");
    expect(macResult.identityConflictReason).toBe("MAC_ADDRESS_DUPLICATE");
    expect(ingest).not.toHaveBeenCalled();
  });

  it("requires manual identity resolution when neither identifier is available", async () => {
    const result = await service.enroll(enrollmentDto({
      macAddresses: [],
      physicalMacAddresses: [],
      snapshot: minimalSnapshot({ computerSerialNumber: "Unknown" }),
    }));

    expect(result.identityStatus).toBe("PENDING_IDENTITY_RESOLUTION");
    expect(result.identityConflictReason).toBe("NO_HARDWARE_IDENTIFIER");
    expect(ingest).not.toHaveBeenCalled();
  });

  it("creates a new Device for valid unmatched identifiers and detects computer-name collisions", async () => {
    ingest.mockResolvedValue({ deviceId: "brand-new-device", status: "ok" });
    const created = await service.enroll(enrollmentDto({ biosSerial: "SN-BRAND-NEW" }));
    expect(created.identityStatus).toBe("ACTIVE");
    expect(ingest).toHaveBeenCalledWith(
      expect.anything(), tx,
      expect.objectContaining({ targetDeviceId: undefined }),
    );

    tx.windowsAgent.findUnique.mockResolvedValue(null);
    tx.windowsAgent.create.mockClear();
    tx.windowsAgent.create.mockResolvedValue({ id: "new-agent-id-2" });
    tx.device.findUnique.mockResolvedValue({ id: "name-owner" });
    const collided = await service.enroll(enrollmentDto({
      installId: "a9554ecc-8ea4-4c10-9cba-1690b5acaa10",
      biosSerial: "SN-ANOTHER-NEW",
    }));
    expect(collided.identityStatus).toBe("PENDING_IDENTITY_RESOLUTION");
    expect(collided.identityConflictReason).toBe("COMPUTER_NAME_CONFLICT");
  });

  function pendingAgent(overrides: Record<string, unknown> = {}) {
    return {
      id: "pending-agent", installId: PENDING_INSTALL_ID, computerName: "NEW-PC",
      isEnabled: true, isDeleted: false,
      identityStatus: "PENDING_IDENTITY_RESOLUTION",
      identityProofAt: new Date("2026-12-30T00:00:00.000Z"),
      secretHash: "stored-secret-hash", agentVersion: "2.0.0",
      biosSerial: "SN-NEW", macAddresses: [MAC_A], primaryMac: MAC_A, ipAddresses: [],
      loggedInUser: null, domain: null, osName: "Windows", osVersion: "11",
      snapshot: minimalSnapshot(),
      ...overrides,
    };
  }

  function setupResolve(agentOverrides: Record<string, unknown> = {}) {
    tx.windowsAgent.findUnique.mockResolvedValue(pendingAgent(agentOverrides));
    tx.device.findUnique.mockImplementation(async ({ select }: any) => (
      select && Object.keys(select).length === 1 && "linkedAssetId" in select
        ? { linkedAssetId: "asset-1" }
        : { id: "device-1", computerName: "OLD-PC", linkedAssetId: "asset-1" }
    ));
    tx.windowsAgent.findFirst.mockResolvedValue(null);
    tx.deviceIdentity.findMany.mockImplementation(async ({ where }: any) => (
      where.deviceId === "device-1"
        ? [
            { identifierType: "BIOS_SERIAL", normalizedValue: "SN-OLD" },
            { identifierType: "MAC", normalizedValue: "a8:bb:cc:dd:ee:99" },
          ]
        : []
    ));
    tx.windowsAgent.findMany.mockResolvedValue([{ id: "old-agent-1" }]);
    tx.windowsAgent.updateMany.mockResolvedValue({ count: 1 });
  }

  const resolveDto = {
    deviceId: "device-1",
    installId: PENDING_INSTALL_ID,
    reason: "Reinstalled Windows after formatting",
    confirmed: true,
  };

  it("manually reassociates a pending Agent while preserving Device and TrackedAsset ids", async () => {
    setupResolve();

    const result = await service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto);

    expect(result).toMatchObject({
      status: "LINKED",
      resolutionId: "resolution-1",
      agentId: "pending-agent",
      deviceId: "device-1",
      trackedAssetId: "asset-1",
      previousAgentIds: ["old-agent-1"],
    });
    expect(ingest).toHaveBeenCalledWith(
      expect.objectContaining({ computerName: "NEW-PC" }),
      tx,
      {
        targetDeviceId: "device-1",
        hardwareIdentity: { biosSerial: "SN-NEW", macAddresses: [MAC_A] },
        assetMode: "preserveOnly",
      },
    );
    expect(tx.windowsAgent.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: "pending-agent",
        identityStatus: "PENDING_IDENTITY_RESOLUTION",
      }),
      data: { deviceId: "device-1", identityStatus: "ACTIVE", identityConflictReason: null },
    }));
    expect(tx.deviceIdentityResolution.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        adminId: "admin-1",
        pendingAgentId: "pending-agent",
        selectedDeviceId: "device-1",
        trackedAssetId: "asset-1",
        previousAgentIds: ["old-agent-1"],
        reason: resolveDto.reason,
        resolutionResult: "LINKED",
        hardwareIdentifiers: expect.objectContaining({
          biosSerial: "SN-NEW",
          macAddresses: [MAC_A],
          previousBiosSerial: "SN-OLD",
          previousMacAddresses: ["a8:bb:cc:dd:ee:99"],
        }),
      }),
    }));
    expect(tx.applicationLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId: "admin-1",
        message: "Device identity manually resolved",
        details: expect.objectContaining({
          category: "DEVICE_IDENTITY_RESOLUTION",
          resolutionId: "resolution-1",
          pendingAgentId: "pending-agent",
          selectedDeviceId: "device-1",
          trackedAssetId: "asset-1",
        }),
      }),
    }));
    const logDetails = JSON.stringify(tx.applicationLog.create.mock.calls[0][0].data.details);
    expect(logDetails).not.toContain("stored-secret-hash");
  });

  it("updates identities without creating inventory when the pending Agent has no snapshot", async () => {
    setupResolve({ snapshot: null });

    const result = await service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto);

    expect(result.trackedAssetId).toBe("asset-1");
    expect(ingest).not.toHaveBeenCalled();
    expect(syncDeviceIdentities).toHaveBeenCalledWith(
      tx, "device-1", { biosSerial: "SN-NEW", macAddresses: [MAC_A] },
    );
    expect(tx.windowsAgent.updateMany).toHaveBeenCalled();
  });

  it("rejects unauthorized and unconfirmed resolution attempts", async () => {
    setupResolve();
    await expect(service.resolvePendingIdentity(
      adminActor([]), "pending-agent", resolveDto,
    )).rejects.toThrow("Insufficient permissions");
    expect(prisma.$transaction).not.toHaveBeenCalled();

    await expect(service.resolvePendingIdentity(
      adminActor(), "pending-agent", { ...resolveDto, confirmed: false },
    )).rejects.toThrow("Explicit administrator confirmation is required");
  });

  it("validates pending Agent identity, ownership proof and installId", async () => {
    setupResolve({ identityStatus: "ACTIVE" });
    await expect(service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto))
      .rejects.toThrow("This Agent is not awaiting identity resolution");

    setupResolve({ identityProofAt: null });
    await expect(service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto))
      .rejects.toThrow("authenticated check-in");

    setupResolve({ secretHash: null });
    await expect(service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto))
      .rejects.toThrow("no valid enrollment credential");

    setupResolve();
    await expect(service.resolvePendingIdentity(
      adminActor(), "pending-agent",
      { ...resolveDto, installId: "a9554ecc-8ea4-4c10-9cba-1690b5acaa10" },
    )).rejects.toThrow("installation id does not match");
  });

  it("blocks resolution when the selected Device already has another online active Agent", async () => {
    setupResolve();
    tx.windowsAgent.findFirst.mockResolvedValue({ id: "active-agent", computerName: "OLD-PC" });

    await expect(service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto))
      .rejects.toThrow("already associated with another active Agent");
    expect(tx.windowsAgent.updateMany).not.toHaveBeenCalled();
  });

  it("never silently overwrites identifiers assigned to another Device", async () => {
    setupResolve();
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "other-device", identifierType: "BIOS_SERIAL", normalizedValue: "SN-NEW" },
    ]);

    await expect(service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto))
      .rejects.toThrow("already assigned to another device");
    expect(tx.deviceIdentityResolution.create).not.toHaveBeenCalled();
  });

  it("rejects repeated resolution requests", async () => {
    setupResolve();
    tx.windowsAgent.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto))
      .rejects.toThrow("already been resolved");
    expect(tx.deviceIdentityResolution.create).not.toHaveBeenCalled();
  });

  it("rolls back all earlier work when inventory update fails inside the transaction", async () => {
    setupResolve();
    ingest.mockRejectedValue(new Error("inventory update failed"));

    await expect(service.resolvePendingIdentity(adminActor(), "pending-agent", resolveDto))
      .rejects.toThrow("inventory update failed");
    expect(tx.windowsAgent.updateMany).not.toHaveBeenCalled();
    expect(tx.deviceIdentityResolution.create).not.toHaveBeenCalled();
    expect(tx.applicationLog.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("lists pending identities with their associated existing Devices", async () => {
    const enrolledAt = new Date("2026-12-30T10:00:00.000Z");
    const lastSeenAt = new Date("2026-12-30T12:00:00.000Z");
    prisma.windowsAgent = {
      findMany: jest.fn(async () => [{
        id: "pending-agent", installId: PENDING_INSTALL_ID, computerName: "NEW-PC",
        primaryMac: MAC_A, macAddresses: [MAC_A], biosSerial: "SN-NEW",
        ipAddresses: [], agentVersion: "2.0.0",
        identityStatus: "PENDING_IDENTITY_RESOLUTION",
        identityConflictReason: "IDENTIFIER_CONFLICT",
        identityProofAt: lastSeenAt, enrolledAt, lastSeenAt, scanStatus: "IDLE",
      }]),
      count: jest.fn(async () => 1),
    };
    prisma.deviceIdentity = {
      findMany: jest.fn(async () => [{
        identifierType: "BIOS_SERIAL", normalizedValue: "SN-NEW",
        device: {
          id: "device-1", computerName: "OLD-PC",
          linkedAsset: { id: "asset-1", assetCode: "PC-000001" },
        },
      }]),
    };

    const result = await service.listPendingIdentities({ skip: 0, take: 10 } as never);

    expect(result.total).toBe(1);
    expect(result.data[0]).toMatchObject({
      id: "pending-agent",
      installId: PENDING_INSTALL_ID,
      biosSerial: "SN-NEW",
      physicalMacAddresses: [MAC_A],
      firstSeenAt: enrolledAt,
      lastSeenAt,
      identityConflictReason: "IDENTIFIER_CONFLICT",
      awaitingAgentCheckIn: false,
      associatedDevices: [{
        id: "device-1", computerName: "OLD-PC",
        linkedAsset: { id: "asset-1", assetCode: "PC-000001" },
      }],
    });
  });
});
