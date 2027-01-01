import { BranchPatternSource, DeviceFormFactor, UserRole } from "@prisma/client";
import { inflateRawSync } from "node:zlib";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { InventoryService } from "./inventory.service";

describe("InventoryService employee equipment", () => {
  const barcodeActor: AuthenticatedUser = {
    id: "actor-1",
    username: "actor@example.com",
    fullName: "Actor",
    phone: null,
    department: null,
    role: UserRole.ADMIN,
    branch: "North",
    managedBranches: [],
    permissions: ["inventory.view", "inventory.devices.view", "inventory.devices.view_all"],
  };

  it("resolves canonical device and linked-asset barcodes", async () => {
    const findUnique = jest.fn().mockResolvedValue({ id: "device-1" });
    const findFirst = jest.fn().mockResolvedValue({ id: "device-2" });
    const trackedAssetFindUnique = jest.fn().mockResolvedValue({ id: "asset-1" });
    const service = new InventoryService({
      device: { findUnique, findFirst },
      trackedAsset: { findUnique: trackedAssetFindUnique },
    } as unknown as PrismaService);
    await expect(service.resolveDeviceBarcode(barcodeActor, "dev-000001")).resolves.toEqual({ id: "device-1" });
    expect(findUnique).toHaveBeenCalledWith({ where: { barcodeNumber: 1 }, select: { id: true } });
    await expect(service.resolveDeviceBarcode(barcodeActor, "pc-000001")).resolves.toEqual({ id: "device-2" });
    expect(trackedAssetFindUnique).toHaveBeenCalledWith({
      where: { assetCode: "PC-000001" },
      select: { id: true },
    });
    expect(findFirst).toHaveBeenCalledWith({
      where: { linkedAssetId: "asset-1" },
      select: { id: true },
    });
    for (const code of ["DEV-000000", "DEV-0000001", "DEV-1", "DEV-2147483648", "bad-code"]) {
      await expect(service.resolveDeviceBarcode(barcodeActor, code)).rejects.toThrow("Invalid device barcode");
    }
    findUnique.mockResolvedValue(null);
    await expect(service.resolveDeviceBarcode(barcodeActor, "DEV-000002")).rejects.toThrow("Device not found");
    trackedAssetFindUnique.mockResolvedValue(null);
    await expect(service.resolveDeviceBarcode(barcodeActor, "PC-000999")).rejects.toThrow("Device not found");
  });

  const employee: AuthenticatedUser = {
    id: "employee-1",
    username: "employee@example.com",
    fullName: "Employee",
    phone: null,
    department: null,
    role: UserRole.EMPLOYEE,
    branch: "North",
    managedBranches: [], permissions: [],
  };

  it("searches imported emails by substring without filtering activity or domain", async () => {
    const queryRaw = jest.fn().mockResolvedValue([
      { username: "inactive@one.example", displayName: null },
      { username: "user@another.example", displayName: "User" },
    ]);
    const service = new InventoryService({ $queryRaw: queryRaw } as unknown as PrismaService);
    await expect(service.searchAssignmentEmails(" ExAmPle ")).resolves.toHaveLength(2);
    const query = queryRaw.mock.calls[0][0];
    expect(query.values).toEqual(["%ExAmPle%"]);
    expect(query.sql).not.toContain("isActive");
    expect(query.sql).not.toContain("domain");
    expect(query.sql).toContain("ILIKE");
    expect(query.sql).toContain("LIMIT 10");
    await service.searchAssignmentEmails("_%\\");
    expect(queryRaw.mock.calls[1][0].values).toEqual(["%\\_\\%\\\\%"]);
  });

  it("returns only the employee's assigned devices and assets without software data", async () => {
    const deviceFindMany = jest.fn().mockResolvedValue([
      { id: "device-1", computerName: "PC-01", formFactor: DeviceFormFactor.PC },
    ]);
    const deviceCount = jest.fn().mockResolvedValue(1);
    const assetFindMany = jest.fn().mockResolvedValue([
      { id: "asset-1", assetCode: "AST-001", type: "OTHER", modelName: "External drive" },
    ]);
    const assetCount = jest.fn().mockResolvedValue(1);
    const prisma = {
      device: { findMany: deviceFindMany, count: deviceCount },
      trackedAsset: { findMany: assetFindMany, count: assetCount },
    } as unknown as PrismaService;
    const service = new InventoryService(prisma);

    const result = await service.myEquipment(employee, {
      deviceSkip: 0,
      deviceTake: 10,
      assetSkip: 0,
      assetTake: 10,
    });

    expect(deviceFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerId: employee.id },
      take: 10,
      select: expect.not.objectContaining({ software: expect.anything() }),
    }));
    expect(assetFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { employee: { is: { email: { equals: employee.username, mode: "insensitive" } } } },
      take: 10,
    }));
    expect(result.devices.data).toHaveLength(1);
    expect(result.assets.data).toHaveLength(1);
    expect(result).not.toHaveProperty("software");
  });

  it("assigns a PC to an employee regardless of branch or active status", async () => {
    const owner = {
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: "South",
    };
    const deviceUpdate = jest.fn().mockResolvedValue({ id: "device-1", owner });
    const ownerDisplayNameUpdate = jest.fn();
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{
        id: "device-1", computerName: "PC-01", formFactor: DeviceFormFactor.PC,
        ownerId: null, assignedEmail: null,
      }]),
      device: { update: deviceUpdate },
      adminAccount: { findFirst: jest.fn().mockResolvedValue(owner) },
      deviceMovement: { create: jest.fn() },
      cpanelAccount: { updateMany: ownerDisplayNameUpdate },
      applicationLog: { create: jest.fn() },
    };
    const findOwner = transaction.adminAccount.findFirst;
    const prisma = {
      device: {
        findUnique: jest.fn().mockResolvedValue({
          id: "device-1",
          computerName: "PC-01",
          formFactor: DeviceFormFactor.PC,
          domain: "north.example",
        }),
        update: deviceUpdate,
      },
      adminAccount: { findFirst: findOwner },
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
      branchPattern: {
        findMany: jest.fn().mockResolvedValue([{
          id: "north-domain",
          source: BranchPatternSource.DOMAIN,
          pattern: "north.example",
          branch: "North",
        }]),
      },
    } as unknown as PrismaService;
    const service = new InventoryService(prisma);
    const admin: AuthenticatedUser = { ...employee, id: "admin-1", role: UserRole.ADMIN };

    await service.assignDeviceOwner(admin, "device-1", employee.id, "Mohamed Employee");

    expect(findOwner).toHaveBeenCalledWith({
      where: { id: employee.id, role: UserRole.EMPLOYEE },
      select: { id: true, username: true, fullName: true, branch: true },
    });
    expect(deviceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "device-1" },
      data: { ownerId: employee.id, assignedEmail: employee.username },
    }));
    expect(ownerDisplayNameUpdate).toHaveBeenCalledWith({
      where: { username: employee.username },
      data: { displayName: "Mohamed Employee" },
    });
  });

  it("searches cPanel emails matching employees in any branch regardless of active status", async () => {
    const queryRaw = jest.fn().mockResolvedValue([{
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: "North",
      displayName: "Mohamed Employee",
    }]);
    const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
    const service = new InventoryService(prisma);
    const admin: AuthenticatedUser = { ...employee, id: "admin-1", role: UserRole.ADMIN };

    await expect(service.listAssignableDeviceOwners(admin, " m ")).resolves.toEqual([{
      id: employee.id,
      username: employee.username,
      fullName: "Mohamed Employee",
      branch: "North",
      displayName: "Mohamed Employee",
    }]);
    const query = queryRaw.mock.calls[0][0];
    expect(query.sql).toContain('INNER JOIN "AdminAccount" AS account ON account."username" = email."username"');
    expect(query.sql).toContain('account."role" = ?::"UserRole"');
    expect(query.sql).not.toContain('account."isActive"');
    expect(query.sql).not.toContain('account."branch" = ?');
    expect(query.sql).toMatch(/ORDER BY email\."username" ASC\s+LIMIT 50/);
    expect(query.values).toEqual(["m%", UserRole.EMPLOYEE]);
  });

  it("escapes wildcard characters and does not apply the branch filter for super admins", async () => {
    const queryRaw = jest.fn().mockResolvedValue([{
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: employee.branch,
      displayName: null,
    }]);
    const service = new InventoryService({ $queryRaw: queryRaw } as unknown as PrismaService);
    const admin: AuthenticatedUser = { ...employee, role: UserRole.SUPER_ADMIN };

    await expect(service.listAssignableDeviceOwners(admin, "a_%\\")).resolves.toEqual([{
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: employee.branch,
      displayName: null,
    }]);
    const query = queryRaw.mock.calls[0][0];
    expect(query.sql).not.toContain('account."branch" = ?');
    expect(query.values).toEqual(["a\\_\\%\\\\%", UserRole.EMPLOYEE]);
  });

  it("does not query for an empty owner search", async () => {
    const queryRaw = jest.fn();
    const service = new InventoryService({ $queryRaw: queryRaw } as unknown as PrismaService);

    await expect(service.listAssignableDeviceOwners(employee, "  ")).resolves.toEqual([]);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  function makeListService() {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const prisma = {
      branchPattern: { findMany: jest.fn().mockResolvedValue([
        { id: "r1", source: BranchPatternSource.DOMAIN, pattern: "north.example", branch: "North" },
        { id: "r2", source: BranchPatternSource.DOMAIN, pattern: "south.example", branch: "South" },
      ]) },
      device: { findMany, count },
    } as unknown as PrismaService;
    return { service: new InventoryService(prisma), findMany, count };
  }

  it("keeps branch admin device list scoped to own branch without view_all even when another branch is requested", async () => {
    const { service, findMany } = makeListService();
    const actor: AuthenticatedUser = {
      ...employee,
      role: UserRole.ADMIN,
      branch: "North",
      permissions: ["inventory.view", "inventory.devices.view"],
    };
    await service.listDevices(actor, { branch: "South", skip: 0, take: 10 });
    const where = findMany.mock.calls[0][0].where;
    const serialized = JSON.stringify(where ?? {});
    expect(serialized).toContain("north.example");
    expect(serialized).not.toContain("south.example");
  });

  it("allows branch admin with inventory.devices.view_all to list another branch", async () => {
    const { service, findMany } = makeListService();
    const actor: AuthenticatedUser = {
      ...employee,
      role: UserRole.ADMIN,
      branch: "North",
      permissions: ["inventory.view", "inventory.devices.view", "inventory.devices.view_all"],
    };
    await service.listDevices(actor, { branch: "South", skip: 0, take: 10 });
    const where = findMany.mock.calls[0][0].where;
    const serialized = JSON.stringify(where ?? {});
    expect(serialized).toContain("south.example");
    expect(serialized).not.toContain("north.example");
  });

  it("allows assigning a device outside the admin's branch", async () => {
    const owner = {
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: "North",
    };
    const deviceUpdate = jest.fn().mockResolvedValue({ id: "device-1", owner });
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([{
        id: "device-1", computerName: "PC-01", formFactor: DeviceFormFactor.PC,
        ownerId: null, assignedEmail: null,
      }]),
      device: { update: deviceUpdate },
      adminAccount: { findFirst: jest.fn().mockResolvedValue(owner) },
      deviceMovement: { create: jest.fn() },
      applicationLog: { create: jest.fn() },
    };
    const prisma = {
      device: {
        findUnique: jest.fn().mockResolvedValue({
          id: "device-1",
          computerName: "PC-01",
          formFactor: DeviceFormFactor.PC,
          domain: "south.example",
        }),
        update: deviceUpdate,
      },
      adminAccount: { findFirst: jest.fn().mockResolvedValue(owner) },
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
      branchPattern: {
        findMany: jest.fn().mockResolvedValue([{
          id: "north-domain",
          source: BranchPatternSource.DOMAIN,
          pattern: "north.example",
          branch: "North",
        }]),
      },
    } as unknown as PrismaService;
    const service = new InventoryService(prisma);
    const admin: AuthenticatedUser = { ...employee, id: "admin-1", role: UserRole.ADMIN };

    await service.assignDeviceOwner(admin, "device-1", employee.id);
    expect(deviceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "device-1" },
      data: { ownerId: employee.id, assignedEmail: employee.username },
    }));
    expect(transaction.applicationLog.create).toHaveBeenCalled();
  });

  it("replaces hardware identifiers safely and preserves historical rows", async () => {
    const findFirst: jest.Mock = jest.fn(async ({ where }: any) => {
      if (where.identifierType === "BIOS_SERIAL") {
        return typeof where.deviceId === "string"
          ? { id: "bios-old", normalizedValue: "SN-OLD" }
          : null;
      }
      return null;
    });
    const findMany: jest.Mock = jest.fn(async () => []);
    const create: jest.Mock = jest.fn(async () => ({ id: "new-identity" }));
    const update: jest.Mock = jest.fn(async () => ({ id: "updated-identity" }));
    findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "mac-old", normalizedValue: "a8:bb:cc:dd:ee:f1" }]);
    const tx = {
      deviceIdentity: { findFirst, findMany, create, update },
    } as never;
    const service = new InventoryService({} as PrismaService);

    await service.syncDeviceIdentities(tx, "device-1", {
      biosSerial: "SN-NEW",
      macAddresses: ["a8:bb:cc:dd:ee:f2"],
    });

    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "bios-old" },
      data: expect.objectContaining({ status: "REPLACED", isPrimary: false }),
    }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        deviceId: "device-1", identifierType: "BIOS_SERIAL",
        normalizedValue: "SN-NEW", status: "ACTIVE",
      }),
    }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "mac-old" },
      data: expect.objectContaining({ status: "REPLACED", isPrimary: false }),
    }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        deviceId: "device-1", identifierType: "MAC",
        normalizedValue: "a8:bb:cc:dd:ee:f2", status: "ACTIVE",
      }),
    }));

    findFirst.mockResolvedValueOnce({ id: "conflict", deviceId: "device-2" });
    await expect(service.syncDeviceIdentities(tx, "device-1", {
      biosSerial: "SN-OTHER", macAddresses: [],
    })).rejects.toThrow("already assigned to another device");
  });

  it("preserves existing Device name on collision and preserves its linked asset", async () => {
    const deviceUpdate = jest.fn(async ({ data }: any) => ({
      id: "device-1", computerName: data.computerName ?? "OLD-PC", domain: null, formFactor: "PC",
    }));
    const trackedAssetUpdate = jest.fn(async () => ({ id: "asset-1" }));
    const transaction = {
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => [{
        id: "device-1", computerName: "OLD-PC", domain: null, formFactor: "PC", linkedAssetId: "asset-1",
      }]),
      device: {
        findUnique: jest.fn().mockResolvedValue({ id: "other-device" }),
        update: deviceUpdate,
        create: jest.fn(),
      },
      branchPattern: { findMany: jest.fn(async () => []) },
      cpuInfo: { upsert: jest.fn(async () => ({})) },
      motherboardInfo: { upsert: jest.fn(async () => ({})) },
      ramModule: { deleteMany: jest.fn(async () => ({})) },
      storageVolume: { findFirst: jest.fn(async () => null), deleteMany: jest.fn(async () => ({})) },
      diskDrive: { findFirst: jest.fn(async () => null), deleteMany: jest.fn(async () => ({})) },
      installedSoftware: { deleteMany: jest.fn(async () => ({})) },
      trackedAsset: {
        findUnique: jest.fn(async () => ({
          id: "asset-1", modelName: "old", manufacturerSerialNumber: "SN-1",
        })),
        findMany: jest.fn(async () => []),
        update: trackedAssetUpdate,
        create: jest.fn(),
      },
    } as never;
    const service = new InventoryService({} as PrismaService);
    const payload = {
      computerName: "NEW-PC",
      loggedInUser: null,
      formFactor: "PC" as const,
      cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
      motherboard: { manufacturer: "M", model: "B" },
      ramModules: [],
      disks: [],
      software: [],
    } as never;

    await service.ingest(payload, transaction, {
      targetDeviceId: "device-1",
      hardwareIdentity: { biosSerial: null, macAddresses: [] },
      assetMode: "preserveOnly",
    });

    // A conflicting computerName owner keeps the existing Device name.
    expect(deviceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "device-1" },
      data: expect.not.objectContaining({ computerName: "NEW-PC" }),
    }));
    expect(trackedAssetUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "asset-1" },
    }));
  });

  const createIngestTransaction = (
    options: { existingDisk?: boolean; existingVolume?: boolean } = {},
  ) => {
    const createdDisks: Array<Record<string, unknown>> = [];
    const createdVolumes: Array<Record<string, unknown>> = [];
    const deviceUpdates: Array<Record<string, unknown>> = [];
    const raw = {
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => [{
        id: "device-1", computerName: "PC-01", domain: null, formFactor: "PC", linkedAssetId: null,
      }]),
      device: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          deviceUpdates.push(data);
          return { id: "device-1", computerName: "PC-01", domain: null, formFactor: "PC", ...data };
        }),
        create: jest.fn(),
      },
      branchPattern: { findMany: jest.fn(async () => []) },
      cpuInfo: { upsert: jest.fn(async () => ({})) },
      motherboardInfo: { upsert: jest.fn(async () => ({})) },
      ramModule: { deleteMany: jest.fn(async () => ({})) },
      storageVolume: {
        findFirst: jest.fn(async () => (options.existingVolume ? { id: "volume-existing" } : null)),
        deleteMany: jest.fn(async () => ({})),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          createdVolumes.push(data);
          return data;
        }),
      },
      diskDrive: {
        findFirst: jest.fn(async () => (options.existingDisk ? { id: "disk-existing" } : null)),
        deleteMany: jest.fn(async () => ({})),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const id = `disk-${createdDisks.length + 1}`;
          createdDisks.push({ id, ...data });
          return { id };
        }),
      },
      installedSoftware: { deleteMany: jest.fn(async () => ({})) },
      trackedAsset: {
        findUnique: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
        update: jest.fn(),
        create: jest.fn(),
      },
    };
    return { transaction: raw as never, raw, createdDisks, createdVolumes, deviceUpdates };
  };

  const ingestPayload = (overrides: Record<string, unknown> = {}) => ({
    computerName: "PC-01",
    loggedInUser: null,
    formFactor: "PC",
    cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
    motherboard: { manufacturer: "M", model: "B" },
    ramModules: [],
    disks: [],
    software: [],
    ...overrides,
  } as never);

  it("persists physical disks and their volumes separately, including legacy payloads", async () => {
    const { transaction, createdDisks, createdVolumes, raw } = createIngestTransaction();
    const service = new InventoryService({} as PrismaService);
    const payload = ingestPayload({
      storageCollectionStatus: "COMPLETE",
      disks: [
        {
          type: "SSD",
          storageInterface: "NVME",
          formFactor: "M.2",
          busType: "17",
          mediaType: "4",
          serialNumber: "165005804480",
          model: "SanDisk SD8SN8U - 256G",
          physicalCapacityBytes: 256_060_514_304,
          capacitySource: "PHYSICAL_DEVICE",
          totalSpaceGb: 238.47,
          freeSpaceGb: 132.96,
          diskNumber: 0,
          volumes: [
            { driveLetter: "C:", fileSystem: "NTFS", capacityBytes: 200_000_000_000, freeBytes: 100_000_000_000 },
            { driveLetter: "D:", fileSystem: "NTFS", capacityBytes: 56_000_000_000, freeBytes: 10_000_000_000 },
          ],
        },
        // Legacy Agent shape: no capacity, no interface, no volumes.
        { type: "HDD", totalSpaceGb: 931.51, freeSpaceGb: 400 },
      ],
    });

    await service.ingest(payload, transaction, {
      targetDeviceId: "device-1",
      assetMode: "preserveOnly",
    });

    expect(createdDisks).toHaveLength(2);
    expect(createdDisks[0]).toMatchObject({
      deviceId: "device-1",
      type: "SSD",
      storageInterface: "NVME",
      formFactor: "M.2",
      physicalCapacityBytes: 256_060_514_304,
      capacitySource: "PHYSICAL_DEVICE",
      model: "SanDisk SD8SN8U - 256G",
      diskNumber: 0,
      totalSpaceGb: 238.47,
      freeSpaceGb: 132.96,
    });
    expect(createdDisks[1]).toMatchObject({
      type: "HDD",
      storageInterface: null,
      formFactor: null,
      physicalCapacityBytes: null,
      diskNumber: null,
    });
    // Both partitions belong to the first physical disk and keep their own size.
    expect(createdVolumes).toEqual([
      expect.objectContaining({ deviceId: "device-1", diskDriveId: "disk-1", driveLetter: "C", capacityBytes: 200_000_000_000 }),
      expect.objectContaining({ deviceId: "device-1", diskDriveId: "disk-1", driveLetter: "D", capacityBytes: 56_000_000_000 }),
    ]);
    // Volumes are removed before their disks so the foreign key never blocks.
    expect(raw.storageVolume.deleteMany.mock.invocationCallOrder[0])
      .toBeLessThan(raw.diskDrive.deleteMany.mock.invocationCallOrder[0]);
  });
});

describe("InventoryService storage collection completeness", () => {
  const buildTransaction = (options: { existingDisk?: boolean; existingVolume?: boolean } = {}) => {
    const createdDisks: Array<Record<string, unknown>> = [];
    const createdVolumes: Array<Record<string, unknown>> = [];
    const deviceUpdates: Array<Record<string, unknown>> = [];
    const raw = {
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => [{
        id: "device-1", computerName: "PC-01", domain: null, formFactor: "PC", linkedAssetId: null,
      }]),
      device: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          deviceUpdates.push(data);
          return { id: "device-1", computerName: "PC-01", domain: null, formFactor: "PC", ...data };
        }),
        create: jest.fn(),
      },
      branchPattern: { findMany: jest.fn(async () => []) },
      cpuInfo: { upsert: jest.fn(async () => ({})) },
      motherboardInfo: { upsert: jest.fn(async () => ({})) },
      ramModule: { deleteMany: jest.fn(async () => ({})) },
      storageVolume: {
        findFirst: jest.fn(async () => (options.existingVolume ? { id: "volume-existing" } : null)),
        deleteMany: jest.fn(async () => ({})),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          createdVolumes.push(data);
          return data;
        }),
      },
      diskDrive: {
        findFirst: jest.fn(async () => (options.existingDisk ? { id: "disk-existing" } : null)),
        deleteMany: jest.fn(async () => ({})),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const id = `disk-${createdDisks.length + 1}`;
          createdDisks.push({ id, ...data });
          return { id };
        }),
      },
      installedSoftware: { deleteMany: jest.fn(async () => ({})) },
      trackedAsset: {
        findUnique: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
        update: jest.fn(),
        create: jest.fn(),
      },
    };
    return { transaction: raw as never, raw, createdDisks, createdVolumes, deviceUpdates };
  };

  const ingest = async (
    options: { existingDisk?: boolean; existingVolume?: boolean },
    overrides: Record<string, unknown>,
  ) => {
    const harness = buildTransaction(options);
    const service = new InventoryService({} as PrismaService);
    const payload = {
      computerName: "PC-01",
      loggedInUser: null,
      formFactor: "PC",
      cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x86_64" },
      motherboard: { manufacturer: "M", model: "B" },
      ramModules: [],
      disks: [],
      software: [],
      ...overrides,
    } as never;
    await service.ingest(payload, harness.transaction, {
      targetDeviceId: "device-1",
      assetMode: "preserveOnly",
    });
    return harness;
  };



  it("replaces stored storage records for a COMPLETE snapshot", async () => {
    const harness = await ingest({ existingDisk: true }, {
      storageCollectionStatus: "COMPLETE",
      disks: [{ type: "SSD", totalSpaceGb: 238.47 }],
    });
    expect(harness.raw.storageVolume.deleteMany).toHaveBeenCalledTimes(1);
    expect(harness.raw.diskDrive.deleteMany).toHaveBeenCalledTimes(1);
    expect(harness.createdDisks).toHaveLength(1);
    expect(harness.deviceUpdates).toContainEqual(expect.objectContaining({
      storageCollectionStatus: "COMPLETE",
      storageCollectionIssues: [],
    }));
  });

  it("keeps stored storage records for a PARTIAL snapshot", async () => {
    const harness = await ingest({ existingDisk: true }, {
      storageCollectionStatus: "PARTIAL",
      storageCollectionIssues: ["volume-association-failed"],
    });
    expect(harness.raw.storageVolume.deleteMany).not.toHaveBeenCalled();
    expect(harness.raw.diskDrive.deleteMany).not.toHaveBeenCalled();
    expect(harness.createdDisks).toHaveLength(0);
    // The incompleteness itself is recorded so the Workspace can say so.
    expect(harness.deviceUpdates).toContainEqual(expect.objectContaining({
      storageCollectionStatus: "PARTIAL",
      storageCollectionIssues: ["volume-association-failed"],
    }));
  });

  it("keeps stored storage records for a FAILED snapshot", async () => {
    const harness = await ingest({ existingVolume: true }, {
      storageCollectionStatus: "FAILED",
      storageCollectionIssues: ["disk-enumeration-failed"],
    });
    expect(harness.raw.storageVolume.deleteMany).not.toHaveBeenCalled();
    expect(harness.raw.diskDrive.deleteMany).not.toHaveBeenCalled();
  });

  it("applies an authoritative empty snapshot", async () => {
    const harness = await ingest({ existingDisk: true }, {
      storageCollectionStatus: "COMPLETE",
      disks: [],
    });
    expect(harness.raw.storageVolume.deleteMany).toHaveBeenCalledTimes(1);
    expect(harness.raw.diskDrive.deleteMany).toHaveBeenCalledTimes(1);
    expect(harness.createdDisks).toHaveLength(0);
  });

  it("does not let a snapshot without a status overwrite stored records", async () => {
    const harness = await ingest({ existingDisk: true }, { disks: [{ type: "HDD", totalSpaceGb: 931.51 }] });
    expect(harness.raw.diskDrive.deleteMany).not.toHaveBeenCalled();
    expect(harness.createdDisks).toHaveLength(0);
    // A legacy Agent cannot attest completeness, so no status is recorded either.
    expect(harness.deviceUpdates.some((data) => "storageCollectionStatus" in data)).toBe(false);
  });

  it("seeds storage from a snapshot without a status when nothing is stored", async () => {
    const harness = await ingest({}, { disks: [{ type: "HDD", totalSpaceGb: 931.51, freeSpaceGb: 400 }] });
    expect(harness.raw.diskDrive.deleteMany).toHaveBeenCalledTimes(1);
    expect(harness.createdDisks).toHaveLength(1);
  });

  it("keeps unassociated volumes and unknown free space", async () => {
    const harness = await ingest({}, {
      storageCollectionStatus: "COMPLETE",
      disks: [{
        type: "SSD",
        totalSpaceGb: 238.47,
        physicalCapacityBytes: 256_060_514_304,
        capacitySource: "PHYSICAL_DEVICE",
        volumes: [{ driveLetter: "C:", capacityBytes: 200_000_000_000 }],
      }],
      storageVolumes: [
        { driveLetter: "E:", capacityBytes: 10_000_000_000, associationStatus: "UNASSOCIATED" },
        { driveLetter: "F:", capacityBytes: 20_000_000_000, associationStatus: "AMBIGUOUS", associatedDiskNumbers: [0, 1] },
      ],
    });
    // Missing free space stays NULL (never 0).
    expect(harness.createdDisks[0].freeSpaceGb).toBeNull();
    expect(harness.createdVolumes[0]).toMatchObject({ diskDriveId: "disk-1", freeBytes: null });
    // Device-level volumes are preserved without inventing a disk link.
    expect(harness.createdVolumes.slice(1)).toEqual([
      expect.objectContaining({
        diskDriveId: null,
        driveLetter: "E",
        associationStatus: "UNASSOCIATED",
        associatedDiskNumbers: [],
      }),
      expect.objectContaining({
        diskDriveId: null,
        driveLetter: "F",
        associationStatus: "AMBIGUOUS",
        associatedDiskNumbers: [0, 1],
      }),
    ]);
  });

  it("never persists ambiguous or malformed nested volumes as linked", async () => {
    const harness = await ingest({}, {
      storageCollectionStatus: "COMPLETE",
      disks: [{
        type: "SSD",
        diskNumber: 0,
        totalSpaceGb: 238.47,
        volumes: [
          { driveLetter: "C:", capacityBytes: 100, associationStatus: "LINKED", associatedDiskNumbers: [0] },
          { driveLetter: "D:", capacityBytes: 100, associationStatus: "AMBIGUOUS", associatedDiskNumbers: [0, 1] },
          { driveLetter: "E:", capacityBytes: 100, associationStatus: "UNASSOCIATED", associatedDiskNumbers: [0] },
          { driveLetter: "F:", capacityBytes: 100, associationStatus: "LINKED", associatedDiskNumbers: [1] },
        ],
      }],
      storageVolumes: [
        { driveLetter: "G:", capacityBytes: 100, associationStatus: "LINKED", associatedDiskNumbers: [0] },
      ],
    });

    expect(harness.createdVolumes).toEqual([
      expect.objectContaining({ driveLetter: "C", diskDriveId: "disk-1", associationStatus: "LINKED" }),
      expect.objectContaining({
        driveLetter: "D",
        diskDriveId: null,
        associationStatus: "AMBIGUOUS",
        associatedDiskNumbers: [0, 1],
      }),
      expect.objectContaining({
        driveLetter: "E",
        diskDriveId: null,
        associationStatus: "UNASSOCIATED",
        associatedDiskNumbers: [],
      }),
      expect.objectContaining({
        driveLetter: "F",
        diskDriveId: null,
        associationStatus: "UNASSOCIATED",
        associatedDiskNumbers: [],
      }),
      expect.objectContaining({
        driveLetter: "G",
        diskDriveId: null,
        associationStatus: "UNASSOCIATED",
        associatedDiskNumbers: [],
      }),
    ]);
  });

  it("replaces the snapshot again on a repeated successful scan", async () => {
    const first = await ingest({}, {
      storageCollectionStatus: "COMPLETE",
      disks: [{ type: "SSD", totalSpaceGb: 238.47 }],
    });
    expect(first.raw.diskDrive.deleteMany).toHaveBeenCalledTimes(1);
    const second = await ingest({ existingDisk: true }, {
      storageCollectionStatus: "COMPLETE",
      disks: [{ type: "HDD", totalSpaceGb: 931.51 }],
    });
    expect(second.raw.diskDrive.deleteMany).toHaveBeenCalledTimes(1);
    expect(second.createdDisks).toHaveLength(1);
  });
});

describe("InventoryService device scope authorization", () => {
  const rules = [
    { id: "rule-north", source: BranchPatternSource.DOMAIN, pattern: "north.local", branch: "North" },
    { id: "rule-south", source: BranchPatternSource.DOMAIN, pattern: "south.local", branch: "South" },
  ];

  const deviceIn = (branch: "North" | "South", ownerId: string | null = null) => ({
    id: "device-1",
    computerName: branch === "North" ? "PC-NORTH" : "PC-SOUTH",
    domain: branch === "North" ? "north.local" : "south.local",
    ownerId,
    disks: [{ id: "disk-1", serialNumber: "SN-1", volumes: [{ id: "volume-1", driveLetter: "C" }] }],
    storageVolumes: [],
  });

  const actorWith = (overrides: Record<string, unknown>) => ({
    id: "actor-1",
    username: "actor@example.com",
    fullName: "Actor",
    phone: null,
    department: null,
    role: UserRole.EMPLOYEE,
    branch: "North",
    managedBranches: [] as string[],
    permissions: ["inventory.view", "inventory.devices.view"],
    ...overrides,
  }) as AuthenticatedUser;

  const detailService = (device: Record<string, unknown>) => new InventoryService({
    device: { findUnique: jest.fn(async () => device) },
    branchPattern: { findMany: jest.fn(async () => rules) },
    cpanelAccount: { findUnique: jest.fn(async () => null) },
  } as unknown as PrismaService);

  it("denies a non-admin user without view_all an out-of-scope device", async () => {
    const service = detailService(deviceIn("South", "someone-else"));
    await expect(service.getDeviceDetail(actorWith({}), "device-1"))
      .rejects.toThrow("Device not found");
  });

  it("allows an employee to read the device assigned to their own account", async () => {
    const service = detailService(deviceIn("South", "actor-1"));
    const detail = await service.getDeviceDetail(actorWith({}), "device-1") as {
      disks?: unknown[];
    } | null;
    expect(detail?.disks).toHaveLength(1);
  });

  it("denies an employee the device assigned to another employee", async () => {
    const service = detailService(deviceIn("North", "another-employee"));
    await expect(service.getDeviceDetail(actorWith({}), "device-1"))
      .rejects.toThrow("Device not found");
  });

  it("lets inventory.devices.view_all bypass the scope explicitly", async () => {
    const service = detailService(deviceIn("South", "someone-else"));
    const viewAll = actorWith({ permissions: ["inventory.view", "inventory.devices.view", "inventory.devices.view_all"] });
    const detail = await service.getDeviceDetail(viewAll, "device-1") as {
      storageVolumes?: unknown[];
    } | null;
    expect(detail?.storageVolumes).toEqual([]);
  });

  it("scopes a MANAGER to its own and managed branches", async () => {
    const inScope = detailService(deviceIn("South"));
    const manager = actorWith({ role: UserRole.MANAGER, managedBranches: ["South"] });
    await expect(inScope.getDeviceDetail(manager, "device-1")).resolves.toBeTruthy();

    const outOfScope = detailService(deviceIn("South"));
    const narrowManager = actorWith({ role: UserRole.MANAGER, managedBranches: [] });
    await expect(outOfScope.getDeviceDetail(narrowManager, "device-1"))
      .rejects.toThrow("Device not found");
  });

  it("keeps an ADMIN scoped to its own branch", async () => {
    const ownBranch = detailService(deviceIn("North"));
    const admin = actorWith({ role: UserRole.ADMIN });
    await expect(ownBranch.getDeviceDetail(admin, "device-1")).resolves.toBeTruthy();

    const otherBranch = detailService(deviceIn("South"));
    await expect(otherBranch.getDeviceDetail(admin, "device-1"))
      .rejects.toThrow("Device not found");
  });

  it("rejects an ADMIN without an assigned branch", async () => {
    const service = detailService(deviceIn("North"));
    await expect(service.getDeviceDetail(actorWith({ role: UserRole.ADMIN, branch: null }), "device-1"))
      .rejects.toThrow("Admin account has no assigned branch");
  });

  it("filters the device list to the scope of the actor", async () => {
    const listService = () => {
      const findMany = jest.fn(async () => []);
      const count = jest.fn(async () => 0);
      return {
        findMany,
        service: new InventoryService({
          device: { findMany, count },
          branchPattern: { findMany: jest.fn(async () => rules) },
          cpanelAccount: { findMany: jest.fn(async () => []) },
        } as unknown as PrismaService),
      };
    };

    const employee = listService();
    await employee.service.listDevices(actorWith({}), {});
    expect((employee.findMany as unknown as jest.Mock).mock.calls[0][0].where).toEqual({
      AND: [expect.objectContaining({ ownerId: "actor-1" })],
    });

    const manager = listService();
    await manager.service.listDevices(
      actorWith({ role: UserRole.MANAGER, managedBranches: ["South"] }),
      {},
    );
    const managerWhere = (manager.findMany as unknown as jest.Mock).mock.calls[0][0].where as { AND: unknown[] };
    const branchFilter = JSON.stringify(managerWhere.AND);
    expect(branchFilter).toContain("north.local");
    expect(branchFilter).toContain("south.local");

    const viewAll = listService();
    await viewAll.service.listDevices(
      actorWith({ permissions: ["inventory.view", "inventory.devices.view", "inventory.devices.view_all"] }),
      {},
    );
    expect((viewAll.findMany as unknown as jest.Mock).mock.calls[0][0].where).toBeUndefined();

    const admin = listService();
    await admin.service.listDevices(actorWith({ role: UserRole.ADMIN }), {});
    const adminFilter = JSON.stringify((admin.findMany as unknown as jest.Mock).mock.calls[0][0].where);
    expect(adminFilter).toContain("north.local");
    expect(adminFilter).not.toContain("south.local");
  });

  it("uses the authoritative branch resolver before paging or loading storage fields", async () => {
    const overlappingRules = [
      { id: "north-short", source: BranchPatternSource.DOMAIN, pattern: "corp", branch: "North" },
      { id: "south-long", source: BranchPatternSource.DOMAIN, pattern: "corp.local", branch: "South" },
      { id: "a-north-tie", source: BranchPatternSource.DOMAIN, pattern: "tie.local", branch: "North" },
      { id: "z-south-tie", source: BranchPatternSource.DOMAIN, pattern: "tie.local", branch: "South" },
      { id: "north-computer", source: BranchPatternSource.COMPUTER_NAME, pattern: "pc-north", branch: "North" },
    ];
    const candidates = [
      { id: "overlap-device", computerName: "PC-OVERLAP", domain: "corp.local", lastSeenAt: new Date("2027-01-01") },
      { id: "tie-device", computerName: "PC-TIE", domain: "tie.local", lastSeenAt: new Date("2026-12-31") },
      { id: "computer-fallback", computerName: "PC-NORTH-04", domain: "   ", lastSeenAt: new Date("2026-12-30") },
    ];
    const pageDevices = [
      {
        ...candidates[1],
        disks: [{ id: "disk-authorized", serialNumber: "AUTHORIZED-SERIAL" }],
        software: [],
        owner: null,
        linkedAsset: null,
        cpu: null,
      },
      {
        ...candidates[2],
        disks: [],
        software: [],
        owner: null,
        linkedAsset: null,
        cpu: null,
      },
    ];
    const findMany = jest.fn()
      .mockResolvedValueOnce(candidates)
      .mockResolvedValueOnce(pageDevices);
    const service = new InventoryService({
      device: { findMany },
      branchPattern: { findMany: jest.fn(async () => overlappingRules) },
      cpanelAccount: { findMany: jest.fn(async () => []) },
    } as unknown as PrismaService);
    const manager = actorWith({ role: UserRole.MANAGER, branch: "North" });

    const result = await service.listDevices(manager, { skip: 0, take: 10 }) as {
      data: Array<{ id: string; branch: string; disks: Array<{ serialNumber: string }> }>;
      total: number;
    };

    expect(result.total).toBe(2);
    expect(result.data.map(({ id }) => id)).toEqual(["tie-device", "computer-fallback"]);
    expect(result.data[0]).toEqual(
      expect.objectContaining({
        id: "tie-device",
        branch: "North",
        disks: [expect.objectContaining({ serialNumber: "AUTHORIZED-SERIAL" })],
      }),
    );
    expect(result.data[1]).toEqual(expect.objectContaining({
      id: "computer-fallback",
      branch: "North",
    }));
    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      select: { id: true, computerName: true, domain: true, lastSeenAt: true },
    }));
    expect(findMany.mock.calls[0][0]).not.toHaveProperty("include");
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { id: { in: ["tie-device", "computer-fallback"] } },
      include: expect.objectContaining({ disks: true }),
    }));
  });
});

describe("InventoryService hardware inventory XLSX export", () => {
  const rules = [
    { id: "rule-north", source: BranchPatternSource.DOMAIN, pattern: "north.local", branch: "North" },
    { id: "rule-south", source: BranchPatternSource.DOMAIN, pattern: "south.local", branch: "South" },
  ];

  const actor = (overrides: Record<string, unknown> = {}) => ({
    id: "actor-1",
    username: "actor@example.com",
    fullName: "Actor",
    phone: null,
    department: null,
    role: UserRole.ADMIN,
    branch: "North",
    managedBranches: [] as string[],
    permissions: ["inventory.view", "inventory.devices.view", "inventory.export"],
    ...overrides,
  }) as AuthenticatedUser;

  const device = (index: number, overrides: Record<string, unknown> = {}) => ({
    id: `device-${index}`,
    computerName: `PC-${String(index).padStart(4, "0")}`,
    domain: "north.local",
    ownerId: null,
    cpu: { model: "Intel Core i5-8265U", clockSpeedMhz: 1600, cores: 4, threads: 8, architecture: "x64" },
    motherboard: { manufacturer: "Dell Inc.", model: "0K5F5P", serialNumber: "MB-1" },
    ramModules: [{ capacityGb: 4, speedMhz: 2400, slot: "DIMM_A1" }, { capacityGb: 4, speedMhz: 2400, slot: "DIMM_B1" }],
    disks: [
      {
        id: `ssd-${index}`,
        type: "SSD",
        serialNumber: `SSD-SN-${index}`,
        diskNumber: 0,
        physicalCapacityBytes: 256_060_514_304,
        capacitySource: "PHYSICAL_DEVICE",
        associationStatus: "ASSOCIATED",
        totalSpaceGb: 238.47,
        volumes: [{ id: `vol-${index}`, driveLetter: "C", capacityBytes: 255_000_000_000 }],
      },
      {
        id: `os-${index}`,
        type: "SSD",
        serialNumber: `ssd-sn-${index}`,
        diskNumber: 0,
        physicalCapacityBytes: null,
        capacitySource: "OS_DISK",
        associationStatus: "ASSOCIATED",
        totalSpaceGb: 238.47,
        volumes: [],
      },
    ],
    storageVolumes: [],
    components: [{ category: "MONITOR", name: "Dell P2419H", manufacturer: "Dell", model: "P2419H", sizeInches: 24 }],
    software: [],
    ...overrides,
  });

  const readEntry = (buffer: Buffer, name: string): string | null => {
    let offset = 0;
    while (offset + 30 <= buffer.length) {
      if (buffer.readUInt32LE(offset) !== 0x04034b50) return null;
      const method = buffer.readUInt16LE(offset + 8);
      const compressedSize = buffer.readUInt32LE(offset + 18);
      const nameLength = buffer.readUInt16LE(offset + 26);
      const extraLength = buffer.readUInt16LE(offset + 28);
      const entryName = buffer.subarray(offset + 30, offset + 30 + nameLength).toString("utf8");
      const dataStart = offset + 30 + nameLength + extraLength;
      const data = buffer.subarray(dataStart, dataStart + compressedSize);
      if (entryName === name) {
        return method === 0 ? data.toString("utf8") : inflateRawSync(data).toString("utf8");
      }
      offset = dataStart + compressedSize;
    }
    return null;
  };

  const buildService = (findMany: jest.Mock) => new InventoryService({
    device: { findMany },
    branchPattern: { findMany: jest.fn(async () => rules) },
  } as unknown as PrismaService);

  it("builds a real XLSX file with the seven columns and one row per device", async () => {
    const findMany = jest.fn(async () => [device(1), device(2)]);
    const service = buildService(findMany);

    const result = await service.exportHardwareInventoryXlsx(actor(), {});

    expect(result.fileName).toMatch(/^Hardware_Inventory_\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(result.deviceCount).toBe(2);
    expect(result.buffer.subarray(0, 2).toString("latin1")).toBe("PK");
    const sheet = readEntry(result.buffer, "xl/worksheets/sheet1.xml") as string;
    for (const header of ["اسم الجهاز", "الشاشة", "SSD", "HDD", "RAM", "Motherboard", "Processor"]) {
      expect(sheet).toContain(header);
    }
    expect(sheet).toContain("IT Asset Inventory Report");
    expect(sheet).toContain("PC-0001");
    expect(sheet).toContain("PC-0002");
    // One capacity per physical disk, never the OS-disk duplicate row.
    expect(sheet).toContain("256 GB");
    expect(sheet).not.toContain("238.47");
    expect(sheet).toContain("8 GB");
    expect(sheet).toContain("Dell Inc. 0K5F5P");
    expect(sheet).toContain("Intel Core i5-8265U, 1.60 GHz");
    expect(sheet).toContain("Dell P2419H 24&quot;");
    // Sortable header row, frozen panes, autofilter and a landscape print setup.
    expect(sheet).toContain("<autoFilter");
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('orientation="landscape"');
    expect(sheet).toContain('rightToLeft="1"');
  });

  it("exports every matching device, not only the first page (batched)", async () => {
    const firstBatch = Array.from({ length: 1000 }, (_, index) => device(index));
    const secondBatch = [device(1000), device(1001), device(1002)];
    const findMany = jest.fn()
      .mockResolvedValueOnce(firstBatch)
      .mockResolvedValueOnce(secondBatch);
    const service = buildService(findMany);

    const result = await service.exportHardwareInventoryXlsx(
      actor({ permissions: ["inventory.devices.view_all"] }),
      {},
    );

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[1][0]).toEqual(expect.objectContaining({ skip: 1000, take: 1000 }));
    expect(result.deviceCount).toBe(1003);
    const sheet = readEntry(result.buffer, "xl/worksheets/sheet1.xml") as string;
    expect(sheet).toContain("PC-1000");
    expect(sheet).toContain("PC-1002");
  });

  it("applies the existing device filters and the branch scope to the query", async () => {
    const findMany = jest.fn(async () => [device(1)]);
    const service = buildService(findMany);

    await service.exportHardwareInventoryXlsx(
      actor({ permissions: ["inventory.devices.view_all", "inventory.export"] }),
      { branch: "North", computerName: " PC-0 ", softwareName: " Chrome " },
    );

    const calls = findMany.mock.calls as unknown as Array<[{ where: { AND: unknown[] } }]>;
    expect(calls[0][0].where.AND).toEqual([
      { computerName: { contains: "PC-0", mode: "insensitive" } },
      { software: { some: { name: { contains: "Chrome", mode: "insensitive" } } } },
      { OR: [{ domain: { contains: "north.local", mode: "insensitive" } }] },
    ]);
  });

  it("refuses a branch outside the actor scope (RBAC unchanged)", async () => {
    const service = buildService(jest.fn(async () => []));
    await expect(service.exportHardwareInventoryXlsx(actor(), { branch: "South" }))
      .rejects.toThrow("Admins can only export devices from their assigned branch");
  });

  it("keeps an employee export limited to their own devices", async () => {
    const findMany = jest.fn(async () => [device(1, { ownerId: "actor-1" })]);
    const service = buildService(findMany);

    await service.exportHardwareInventoryXlsx(
      actor({ role: UserRole.EMPLOYEE, permissions: ["inventory.view", "inventory.devices.view", "inventory.export"] }),
      {},
    );

    const calls = findMany.mock.calls as unknown as Array<[{ where: unknown }]>;
    expect(calls[0][0].where).toEqual({
      AND: [expect.objectContaining({ ownerId: "actor-1" })],
    });
  });

  it("labels the branch and company in the report header when available", async () => {
    const service = buildService(jest.fn(async () => [device(1)]));
    const result = await service.exportHardwareInventoryXlsx(
      actor(),
      { branch: "North" },
      { companyName: "Example Company", isEnglish: false },
    );
    const sheet = readEntry(result.buffer, "xl/worksheets/sheet1.xml") as string;
    expect(sheet).toContain("اسم الشركة: Example Company");
    expect(sheet).toContain("الفرع: North");
    expect(sheet).toContain("إجمالي الأجهزة: 1");
  });
});

