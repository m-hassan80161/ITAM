import { BadRequestException } from "@nestjs/common";
import { BranchPatternSource, DeviceFormFactor, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { InventoryService } from "./inventory.service";

describe("InventoryService employee equipment", () => {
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

  it("assigns a PC only to an active employee in the admin's branch", async () => {
    const owner = {
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: "North",
    };
    const deviceUpdate = jest.fn().mockResolvedValue({ id: "device-1", owner });
    const ownerDisplayNameUpdate = jest.fn();
    const transaction = {
      device: { update: deviceUpdate },
      cpanelAccount: { updateMany: ownerDisplayNameUpdate },
    };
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

    await service.assignDeviceOwner(admin, "device-1", employee.id, "Mohamed Employee");

    expect(deviceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "device-1" },
      data: { ownerId: employee.id },
    }));
    expect(ownerDisplayNameUpdate).toHaveBeenCalledWith({
      where: { username: employee.username },
      data: { displayName: "Mohamed Employee" },
    });
  });

  it("searches only cPanel emails that match active employees in the admin branch", async () => {
    const findManyCpanel = jest.fn().mockResolvedValue([
      { username: employee.username, displayName: "Mohamed Employee" },
    ]);
    const findManyAccounts = jest.fn().mockResolvedValue([{
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: "North",
    }]);
    const prisma = {
      cpanelAccount: { findMany: findManyCpanel },
      adminAccount: { findMany: findManyAccounts },
    } as unknown as PrismaService;
    const service = new InventoryService(prisma);
    const admin: AuthenticatedUser = { ...employee, id: "admin-1", role: UserRole.ADMIN };

    await expect(service.listAssignableDeviceOwners(admin, "m")).resolves.toEqual([{
      id: employee.id,
      username: employee.username,
      fullName: "Mohamed Employee",
      branch: "North",
      displayName: "Mohamed Employee",
    }]);
    expect(findManyCpanel).toHaveBeenCalledWith(expect.objectContaining({
      where: { username: { startsWith: "m", mode: "insensitive" } },
      take: 50,
    }));
    expect(findManyAccounts).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ role: UserRole.EMPLOYEE, isActive: true, branch: "North" }),
    }));
  });

  it("rejects assigning a device outside the admin's branch", async () => {
    const owner = {
      id: employee.id,
      username: employee.username,
      fullName: employee.fullName,
      branch: "North",
    };
    const deviceUpdate = jest.fn();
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

    await expect(service.assignDeviceOwner(admin, "device-1", employee.id))
      .rejects.toThrow(BadRequestException);
    expect(deviceUpdate).not.toHaveBeenCalled();
  });
});
