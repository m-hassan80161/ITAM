import { PrismaService } from "../../common/prisma/prisma.service";
import { UserRole } from "@prisma/client";
import { AssetsService } from "./assets.service";

describe("AssetsService.maintenanceReport", () => {
  const data = [
    {
      id: "asset-1",
      assetCode: "PC-000001",
      modelName: "Desktop",
      location: "Main branch",
      branch: "Main branch",
      department: "IT",
      employee: null,
      maintenance: [{ id: "maintenance-1", summary: "Repair", details: null }],
      locationHistory: [{ id: "movement-1", toLocation: "Main branch" }],
    },
  ];
  let findMany: jest.Mock;
  let count: jest.Mock;
  let deleteAsset: jest.Mock;
  let updateAssetCodeCounter: jest.Mock;
  let findMaintenance: jest.Mock;
  let updateMaintenance: jest.Mock;
  let service: AssetsService;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue(data);
    count = jest.fn().mockResolvedValue(101);
    deleteAsset = jest.fn().mockResolvedValue({ id: "asset-1", assetCode: "PC-000001" });
    updateAssetCodeCounter = jest.fn();
    findMaintenance = jest.fn().mockResolvedValue({ id: "maintenance-1" });
    updateMaintenance = jest.fn().mockResolvedValue({ id: "maintenance-1" });
    const prisma = {
      trackedAsset: { findMany, count, delete: deleteAsset },
      assetCodeCounter: { update: updateAssetCodeCounter },
      assetMaintenance: { findFirst: findMaintenance, update: updateMaintenance },
      $transaction: jest.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
    };
    service = new AssetsService(prisma as unknown as PrismaService);
  });

  describe("AssetsService.updateAssignment", () => {
    it("assigns an asset to an email without looking up a user account and records the movement", async () => {
      const employee = { id: "asset-employee-1", name: "Employee", email: "person@example.com" };
      const update = jest.fn().mockResolvedValue({});
      const createHistory = jest.fn().mockResolvedValue({});
      const upsertEmployee = jest.fn().mockResolvedValue(employee);
      const transaction = {
        trackedAsset: {
          findUnique: jest.fn().mockResolvedValue({
            branch: "North", location: "North", department: null, employeeId: null, employee: null,
          }),
          update,
          findUniqueOrThrow: jest.fn().mockResolvedValue({ id: "asset-1", employee }),
        },
        cpanelAccount: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        assetEmployee: { upsert: upsertEmployee },
        assetLocationHistory: { create: createHistory },
      };
      const prisma = {
        branch: { findUnique: jest.fn().mockResolvedValue({ name: "North" }) },
        $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
      };
      const service = new AssetsService(prisma as unknown as PrismaService);
      const actor = {
        id: "admin-1", username: "admin", fullName: "Admin", phone: null, department: null,
        role: UserRole.ADMIN, branch: "North", managedBranches: [],
      };

      await service.updateAssignment("asset-1", actor, {
        branch: "North", employeeName: " Employee ", employeeEmail: " Person@Example.com ",
      });

      expect(upsertEmployee).toHaveBeenCalledWith({
        where: { email: "person@example.com" },
        create: { name: "Employee", email: "person@example.com" },
        update: { name: "Employee", email: "person@example.com" },
      });
      expect(update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ employeeId: employee.id }),
      }));
      expect(createHistory).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          assetId: "asset-1", toEmployeeEmail: employee.email, changedById: actor.id,
        }),
      }));
    });
  });

  it("returns a stable page with complete maintenance and movement history", async () => {
    await expect(service.maintenanceReport("desktop", 100, 25)).resolves.toEqual({
      data,
      total: 101,
      skip: 100,
      take: 25,
    });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ assetCode: "asc" }],
      skip: 100,
      take: 25,
      select: expect.objectContaining({
        maintenance: expect.objectContaining({
          orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
          select: expect.objectContaining({ details: true }),
        }),
        locationHistory: expect.objectContaining({
          orderBy: [{ changedAt: "desc" }, { id: "desc" }],
          select: expect.objectContaining({ toLocation: true }),
        }),
      }),
    }));
    expect(count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        OR: expect.arrayContaining([
          { modelName: { contains: "desktop", mode: "insensitive" } },
        ]),
      }),
    }));
  });

  it("deletes only the selected asset without changing its code counter", async () => {
    await expect(service.delete("asset-1")).resolves.toEqual({
      id: "asset-1",
      assetCode: "PC-000001",
      deleted: true,
    });

    expect(deleteAsset).toHaveBeenCalledWith({
      where: { id: "asset-1" },
      select: { id: true, assetCode: true },
    });
    expect(updateAssetCodeCounter).not.toHaveBeenCalled();
  });

  it("normalizes maintenance edits and scopes them to the requested asset", async () => {
    await service.updateMaintenance("asset-1", "maintenance-1", {
      summary: "  Fixed printer  ",
      details: "  Replaced the roller  ",
    });

    expect(findMaintenance).toHaveBeenCalledWith({
      where: { id: "maintenance-1", assetId: "asset-1" },
      select: { id: true },
    });
    expect(updateMaintenance).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "maintenance-1" },
      data: { summary: "Fixed printer", details: "Replaced the roller" },
    }));
  });
});
