import { BranchPatternSource, DeviceFormFactor, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { InventoryService } from "./inventory.service";

describe("InventoryService employee equipment", () => {
  it("resolves canonical device and linked-asset barcodes", async () => {
    const findUnique = jest.fn().mockResolvedValue({ id: "device-1" });
    const findFirst = jest.fn().mockResolvedValue({ id: "device-2" });
    const trackedAssetFindUnique = jest.fn().mockResolvedValue({ id: "asset-1" });
    const service = new InventoryService({
      device: { findUnique, findFirst },
      trackedAsset: { findUnique: trackedAssetFindUnique },
    } as unknown as PrismaService);
    await expect(service.resolveDeviceBarcode("dev-000001")).resolves.toEqual({ id: "device-1" });
    expect(findUnique).toHaveBeenCalledWith({ where: { barcodeNumber: 1 }, select: { id: true } });
    await expect(service.resolveDeviceBarcode("pc-000001")).resolves.toEqual({ id: "device-2" });
    expect(trackedAssetFindUnique).toHaveBeenCalledWith({
      where: { assetCode: "PC-000001" },
      select: { id: true },
    });
    expect(findFirst).toHaveBeenCalledWith({
      where: { linkedAssetId: "asset-1" },
      select: { id: true },
    });
    for (const code of ["DEV-000000", "DEV-0000001", "DEV-1", "DEV-2147483648", "bad-code"]) {
      await expect(service.resolveDeviceBarcode(code)).rejects.toThrow("Invalid device barcode");
    }
    findUnique.mockResolvedValue(null);
    await expect(service.resolveDeviceBarcode("DEV-000002")).rejects.toThrow("Device not found");
    trackedAssetFindUnique.mockResolvedValue(null);
    await expect(service.resolveDeviceBarcode("PC-000999")).rejects.toThrow("Device not found");
  });

  const employee: AuthenticatedUser = {
    id: "employee-1",
    username: "employee@example.com",
    fullName: "Employee",
    phone: null,
    department: null,
    role: UserRole.EMPLOYEE,
    branch: "North",
    managedBranches: [],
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
});
