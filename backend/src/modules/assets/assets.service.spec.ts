import { PrismaService } from "../../common/prisma/prisma.service";
import { UserRole } from "@prisma/client";
import { Prisma } from "@prisma/client";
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
        role: UserRole.ADMIN, branch: "North", managedBranches: [], permissions: [],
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

  it("normalizes catalog names before enforcing the database unique key", async () => {
    const create = jest.fn().mockResolvedValue({
      id: "catalog-1",
      name: "Printer roller",
      unitPrice: new Prisma.Decimal("12.50"),
      updatedAt: new Date("2026-01-01"),
    });
    const catalogService = new AssetsService({
      maintenanceCatalogItem: { create },
    } as unknown as PrismaService);

    await catalogService.createMaintenanceCatalogItem({ name: "  Printer   roller ", unitPrice: 12.5 });

    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        name: "Printer roller",
        normalizedName: "printer roller",
      }),
    }));
    expect(create.mock.calls[0][0].data.unitPrice.toFixed(2)).toBe("12.50");
  });

  it("reactivates a removed catalog item when the same name is added again", async () => {
    const duplicateError = new Prisma.PrismaClientKnownRequestError("Duplicate item", {
      code: "P2002",
      clientVersion: "test",
    });
    const existing = jest.fn().mockResolvedValue({ id: "catalog-1", isActive: false });
    const update = jest.fn().mockResolvedValue({
      id: "catalog-1",
      name: "Printer roller",
      unitPrice: new Prisma.Decimal("0.00"),
      updatedAt: new Date("2026-01-02"),
    });
    const catalogService = new AssetsService({
      maintenanceCatalogItem: {
        create: jest.fn().mockRejectedValue(duplicateError),
        findUnique: existing,
        update,
      },
    } as unknown as PrismaService);

    await expect(catalogService.createMaintenanceCatalogItem({
      name: "Printer roller",
      unitPrice: 0,
    })).resolves.toMatchObject({ id: "catalog-1", name: "Printer roller", unitPrice: "0.00" });

    expect(existing).toHaveBeenCalledWith({
      where: { normalizedName: "printer roller" },
      select: { id: true, isActive: true },
    });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "catalog-1" },
      data: { isActive: true },
    }));
  });

  it("returns filtered cost aggregates and a stable paginated history for one asset", async () => {
    const record = {
      id: "maintenance-1",
      assetId: "asset-1",
      maintenanceDate: new Date("2026-05-01"),
      summary: "Printer service",
      details: null,
      laborCost: new Prisma.Decimal("10.00"),
      totalCost: new Prisma.Decimal("35.00"),
      costRecorded: true,
      createdByName: "Admin",
      createdAt: new Date("2026-05-01"),
      items: [],
      invoices: [],
    };
    const findMany = jest.fn().mockResolvedValue([record]);
    const aggregate = jest.fn().mockResolvedValue({
      _count: { _all: 1 },
      _sum: { totalCost: new Prisma.Decimal("35.00") },
      _avg: { totalCost: new Prisma.Decimal("35.00") },
    });
    const queryRaw = jest.fn().mockResolvedValue([{ period: new Date("2026-05-01"), cost: new Prisma.Decimal("35.00") }]);
    const prisma = {
      trackedAsset: { findUnique: jest.fn().mockResolvedValue({ id: "asset-1" }) },
      assetMaintenance: { count: jest.fn().mockResolvedValue(17), aggregate, findMany },
      $queryRaw: queryRaw,
    };
    const historyService = new AssetsService(prisma as unknown as PrismaService);

    const result = await historyService.maintenanceCostHistory("asset-1", {
      from: "2026-01-01",
      to: "2026-06-30",
      page: 2,
      pageSize: 10,
    });

    expect(result.kpis).toEqual({
      totalCost: "35.00",
      recordCount: 17,
      costedRecordCount: 1,
      averageCost: "35.00",
    });
    expect(result.pagination).toEqual({ page: 2, pageSize: 10, total: 17, pageCount: 2 });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ assetId: "asset-1" }),
      orderBy: [{ maintenanceDate: "desc" }, { id: "desc" }],
      skip: 10,
      take: 10,
      include: expect.objectContaining({ items: { orderBy: { id: "asc" } } }),
    }));
    expect(aggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ assetId: "asset-1", costRecorded: true }),
    }));
    expect(queryRaw.mock.calls[0][0].values).toContain("asset-1");
  });

  describe("AssetsService.addMaintenance cost snapshots", () => {
    const actor = {
      id: "admin-1",
      username: "admin",
      fullName: "Admin",
      phone: null,
      department: null,
      role: UserRole.ADMIN,
      branch: "North",
      managedBranches: [], permissions: [],
    };

    it("calculates precise costs and snapshots the entered catalog unit price", async () => {
      const create = jest.fn().mockImplementation(({ data }) => Promise.resolve(data));
      const transaction = {
        maintenanceCatalogItem: {
          findMany: jest.fn().mockResolvedValue([{
            id: "item-1",
            name: "Toner",
            normalizedName: "toner",
            unitPrice: new Prisma.Decimal("9.99"),
          }]),
        },
        assetMaintenance: { create },
      };
      const prisma = {
        trackedAsset: { findUnique: jest.fn().mockResolvedValue({ id: "asset-1", retiredAt: null }) },
        $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
      };
      const service = new AssetsService(prisma as unknown as PrismaService);

      await service.addMaintenance("asset-1", actor, {
        summary: "Printer service",
        laborCost: 3.25,
        items: [{ catalogItemId: "item-1", quantity: 2, unitPrice: 1.25 }],
      }, []);

      const created = create.mock.calls[0][0].data;
      expect(created.laborCost.toFixed(2)).toBe("3.25");
      expect(created.totalCost.toFixed(2)).toBe("5.75");
      expect(created.costRecorded).toBe(true);
      expect(created.items.create).toEqual([expect.objectContaining({
        catalogItemId: "item-1",
        itemName: "Toner",
        quantity: new Prisma.Decimal("2"),
        unitPrice: new Prisma.Decimal("1.25"),
        totalPrice: new Prisma.Decimal("2.50"),
      })]);
    });

    it("keeps a legacy-style maintenance operation explicitly uncosted", async () => {
      const create = jest.fn().mockImplementation(({ data }) => Promise.resolve(data));
      const transaction = {
        maintenanceCatalogItem: { findMany: jest.fn().mockResolvedValue([]) },
        assetMaintenance: { create },
      };
      const prisma = {
        trackedAsset: { findUnique: jest.fn().mockResolvedValue({ id: "asset-1", retiredAt: null }) },
        $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
      };
      const service = new AssetsService(prisma as unknown as PrismaService);

      await service.addMaintenance("asset-1", actor, { summary: "Old style record" }, []);

      const created = create.mock.calls[0][0].data;
      expect(created.totalCost.toFixed(2)).toBe("0.00");
      expect(created.costRecorded).toBe(false);
    });

    it("rejects duplicate one-time items after normalizing case and whitespace", async () => {
      const transaction = {
        maintenanceCatalogItem: { findMany: jest.fn().mockResolvedValue([]) },
        assetMaintenance: { create: jest.fn() },
      };
      const prisma = {
        trackedAsset: { findUnique: jest.fn().mockResolvedValue({ id: "asset-1", retiredAt: null }) },
        $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) => callback(transaction)),
      };
      const service = new AssetsService(prisma as unknown as PrismaService);

      await expect(service.addMaintenance("asset-1", actor, {
        summary: "Repair",
        items: [
          { itemName: "  Printer   roller ", quantity: 1, unitPrice: 4 },
          { itemName: "printer roller", quantity: 1, unitPrice: 4 },
        ],
      }, [])).rejects.toThrow("Maintenance items must not be repeated");
      expect(transaction.assetMaintenance.create).not.toHaveBeenCalled();
    });

    it("rejects invalid quantities and prices before writing a record", async () => {
      const create = jest.fn();
      const prisma = {
        trackedAsset: { findUnique: jest.fn().mockResolvedValue({ id: "asset-1", retiredAt: null }) },
        $transaction: jest.fn(),
      };
      const service = new AssetsService(prisma as unknown as PrismaService);

      await expect(service.addMaintenance("asset-1", actor, {
        summary: "Repair",
        items: [{ itemName: "Part", quantity: 0, unitPrice: -1 }],
      }, [])).rejects.toThrow("quantity must be positive");
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });
  });
});
