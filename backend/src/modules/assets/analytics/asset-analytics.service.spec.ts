/* eslint-disable @typescript-eslint/no-explicit-any */
import { Reflector } from "@nestjs/core";
import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { PermissionsGuard } from "../../permissions/permissions.guard";
import { AssetAnalyticsController } from "./asset-analytics.controller";
import { AssetAnalyticsService } from "./asset-analytics.service";

function createPrisma(overrides: Record<string, unknown> = {}) {
  const count = jest.fn().mockResolvedValue(0);
  const groupBy = jest.fn().mockResolvedValue([]);
  const findMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    trackedAsset: { count, groupBy, findMany },
    assetLocationHistory: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    assetTypeOption: { findMany: jest.fn().mockResolvedValue([]) },
    assetEmployee: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    ...overrides,
  };
  return { prisma, count, groupBy, findMany };
}

describe("AssetAnalyticsService", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");

  it("aggregates KPIs, status and category distribution with percentages", async () => {
    const { prisma, count, groupBy } = createPrisma();
    count.mockImplementation(({ where }: { where: unknown }) => {
      const text = JSON.stringify(where);
      if (text === "{}") return Promise.resolve(10);
      if (text.includes('"employeeId":{"not":null}') && text.includes('"retiredAt":null')) return Promise.resolve(4);
      if (text.includes('"employeeId":null')) return Promise.resolve(5);
      if (text.includes('"retiredAt":{"not":null}')) return Promise.resolve(1);
      return Promise.resolve(0);
    });
    groupBy.mockImplementation(({ by }: { by: string[] }) =>
      Promise.resolve(by[0] === "type" ? [{ type: "PC", _count: { _all: 6 } }, { type: "PRN", _count: { _all: 4 } }] : []));
    prisma.assetTypeOption.findMany.mockResolvedValue([
      { id: "PC", nameAr: "كمبيوتر", nameEn: "Computer", codePrefix: "PC" },
      { id: "PRN", nameAr: "طابعة", nameEn: "Printer", codePrefix: "PRN" },
    ]);
    const service = new AssetAnalyticsService(prisma as unknown as PrismaService);

    const result = await service.summary({}, now);

    expect(result.kpis.total).toBe(10);
    expect(result.kpis.assigned).toEqual({ count: 4, percent: 40 });
    expect(result.kpis.available).toEqual({ count: 5, percent: 50 });
    expect(result.kpis.retired).toEqual({ count: 1, percent: 10 });
    expect(result.byStatus.map((s) => s.count)).toEqual([4, 5, 1]);
    expect(result.byCategory).toEqual([
      expect.objectContaining({ id: "PC", nameEn: "Computer", count: 6, percent: 60 }),
      expect.objectContaining({ id: "PRN", count: 4, percent: 40 }),
    ]);
    expect(result.age.buckets).toHaveLength(4);
  });

  it("applies the date range to the trend query and defaults to monthly grouping", async () => {
    const { prisma } = createPrisma();
    prisma.$queryRaw.mockResolvedValue([{ period: new Date("2026-01-01T00:00:00Z"), count: BigInt(3) }]);
    const service = new AssetAnalyticsService(prisma as unknown as PrismaService);

    const result = await service.summary({ from: "2026-01-01", to: "2026-03-31", trendGroup: "year" }, now);

    const sql = prisma.$queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
    expect(sql.sql).toContain('"createdAt" >=');
    expect(sql.sql).toContain('"createdAt" <=');
    expect(result.trend).toEqual([{ period: "2026-01-01T00:00:00.000Z", count: 3 }]);
    expect(result.trendGroup).toBe("year");
  });

  it("detects duplicate serial numbers and reports missing information", async () => {
    const { prisma, count, groupBy, findMany } = createPrisma();
    groupBy.mockImplementation(({ by }: { by: string[] }) =>
      Promise.resolve(by[0] === "serialNumber" ? [{ serialNumber: "SN1", _count: { _all: 2 } }] : []));
    findMany.mockImplementation(({ where }: { where: unknown }) =>
      Promise.resolve(JSON.stringify(where).includes('"in":["SN1"]')
        ? [{ id: "a", assetCode: "PC-1", serialNumber: "SN1" }, { id: "b", assetCode: "PC-2", serialNumber: "SN1" }]
        : []));
    count.mockImplementation(({ where }: { where: unknown }) =>
      Promise.resolve(JSON.stringify(where).includes('"serialNumber":""') ? 3 : JSON.stringify(where).includes('"location":""') ? 2 : 0));
    const service = new AssetAnalyticsService(prisma as unknown as PrismaService);

    const result = await service.summary({}, now);

    expect(result.insights.duplicateSerials.groups).toBe(1);
    expect(result.insights.duplicateSerials.items[0]).toMatchObject({ serialNumber: "SN1", count: 2 });
    expect(result.insights.duplicateSerials.items[0].assets).toHaveLength(2);
    expect(result.insights.withoutSerial.count).toBe(3);
    expect(result.insights.withoutLocation.count).toBe(2);
  });

  it("paginates and sorts on the server and maps derived status", async () => {
    const { prisma, count, findMany } = createPrisma();
    count.mockResolvedValue(51);
    findMany.mockResolvedValue([{
      id: "a", assetCode: "PC-1", modelName: "Dell", serialNumber: "SN", branch: "North", location: "North", department: "IT",
      createdAt: now, retiredAt: null, retirementReason: null, employeeId: "e1", employee: { id: "e1", name: "Ali", email: null },
      typeOption: { id: "PC", nameAr: "كمبيوتر", nameEn: "Computer", codePrefix: "PC" },
    }]);
    const service = new AssetAnalyticsService(prisma as unknown as PrismaService);

    const result = await service.table({ page: 3, pageSize: 20, sortBy: "employee", sortDir: "asc", search: "dell" });

    const args = findMany.mock.calls[0][0];
    expect(args.skip).toBe(40);
    expect(args.take).toBe(20);
    expect(args.orderBy[0]).toEqual({ employee: { name: "asc" } });
    expect(JSON.stringify(args.where)).toContain("dell");
    expect(result).toMatchObject({ page: 3, pageSize: 20, total: 51, pageCount: 3 });
    expect(result.items[0]).toMatchObject({ status: "ASSIGNED", location: "North", name: "Dell" });
  });

  it("exports every matching row in batches as CSV with a BOM", async () => {
    const { prisma, findMany } = createPrisma();
    const row = (id: string) => ({
      id, assetCode: `A-${id}`, modelName: "=cmd", serialNumber: null, branch: null, location: "Store", department: null,
      createdAt: now, retiredAt: now, retirementReason: "BROKEN", employeeId: null, employee: null, typeOption: null,
    });
    findMany
      .mockResolvedValueOnce(Array.from({ length: 1000 }, (_, i) => row(String(i))))
      .mockResolvedValueOnce([row("last")]);
    const service = new AssetAnalyticsService(prisma as unknown as PrismaService);

    const csv = await service.exportCsv({ status: "RETIRED" });

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(1002);
    expect(csv).toContain("\"'=cmd\"");
    expect(csv).toContain("RETIRED");
    expect(findMany.mock.calls[1][0]).toMatchObject({ cursor: { id: "999" }, skip: 1 });
  });
});

describe("AssetAnalyticsController authorization", () => {
  const guard = new PermissionsGuard(new Reflector());
  const contextFor = (user: { role: UserRole; permissions: string[] }, handler: (...args: any[]) => unknown) => ({
    getHandler: () => handler,
    getClass: () => AssetAnalyticsController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

  it("allows permission holders and super admins, rejects others", () => {
    const handler = AssetAnalyticsController.prototype.summary;
    const allowed = { role: UserRole.ADMIN, permissions: ["reports.view", "assets.analytics.view", "reports.assets.view", "assets.export"] };
    const denied = { role: UserRole.EMPLOYEE, permissions: [] };
    expect(guard.canActivate(contextFor(allowed, handler))).toBe(true);
    expect(guard.canActivate(contextFor({ role: UserRole.SUPER_ADMIN, permissions: [] }, handler))).toBe(true);
    expect(() => guard.canActivate(contextFor(denied, handler))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contextFor(denied, AssetAnalyticsController.prototype.export))).toThrow(ForbiddenException);
  });
});
