import { PrismaService } from "../../../common/prisma/prisma.service";
import { Prisma } from "@prisma/client";
import { AssetMaintenanceAnalyticsService } from "./asset-maintenance-analytics.service";

describe("AssetMaintenanceAnalyticsService", () => {
  it("aggregates counts and costs with parameterised, date-filtered SQL", async () => {
    const queryRaw = jest.fn().mockImplementation((sql: { sql: string }) => {
      if (sql.sql.includes("COUNT(DISTINCT m.\"assetId\")::bigint AS assets") && sql.sql.includes("AS records")) return Promise.resolve([{ records: BigInt(8), assets: BigInt(4) }]);
      if (sql.sql.includes("COUNT(*) FILTER (WHERE m.\"costRecorded\")")) return Promise.resolve([{ cost: new Prisma.Decimal("120.50"), costedRecords: BigInt(6) }]);
      if (sql.sql.includes("SUM(m.\"totalCost\")") && sql.sql.includes("GROUP BY m.\"assetId\"")) {
        return Promise.resolve([{ assetId: "a1", count: BigInt(3), cost: new Prisma.Decimal("100.25"), last: new Date("2026-05-01") }]);
      }
      if (sql.sql.includes('FROM "AssetMaintenanceItem"')) {
        return Promise.resolve([{ itemName: "Toner", occurrences: BigInt(4), quantity: new Prisma.Decimal("5"), cost: new Prisma.Decimal("80.00") }]);
      }
      if (sql.sql.includes("HAVING")) return Promise.resolve([{ count: BigInt(1) }]);
      if (sql.sql.includes("GROUP BY t.\"type\"")) return Promise.resolve([{ type: "PC", count: BigInt(8), cost: new Prisma.Decimal("120.50") }]);
      if (sql.sql.includes("GROUP BY m.\"assetId\"")) return Promise.resolve([{ assetId: "a1", count: BigInt(5), last: new Date("2026-05-01") }]);
      return Promise.resolve([]);
    });
    const prisma = {
      $queryRaw: queryRaw,
      trackedAsset: { findMany: jest.fn().mockResolvedValue([{ id: "a1", assetCode: "PC-1", modelName: "Dell", branch: "N", typeOption: null }]), count: jest.fn().mockResolvedValue(20) },
      assetTypeOption: { findMany: jest.fn().mockResolvedValue([{ id: "PC", nameAr: "كمبيوتر", nameEn: "Computer" }]) },
    };
    const service = new AssetMaintenanceAnalyticsService(prisma as unknown as PrismaService);

    const result = await service.summary({ from: "2026-01-01", to: "2026-06-30", branch: "x'; DROP TABLE y;--" });

    expect(result.kpis).toMatchObject({
      records: 8,
      maintainedAssets: 4,
      totalAssets: 20,
      maintainedAssetsPercent: 20,
      averagePerAsset: 2,
      averageCost: "20.08",
      frequentAssets: 1,
      totalCost: "120.50",
      costedRecords: 6,
    });
    expect(result.byCategory[0]).toMatchObject({ nameEn: "Computer", count: 8, percent: 100, cost: "120.50" });
    expect(result.topAssets[0]).toMatchObject({ count: 5, asset: { assetCode: "PC-1" } });
    expect(result.topCostAssets[0]).toMatchObject({ totalCost: "100.25", asset: { assetCode: "PC-1" } });
    expect(result.byItem[0]).toMatchObject({ itemName: "Toner", occurrences: 4, totalCost: "80.00" });
    const first = queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
    expect(first.sql).toContain('m."maintenanceDate" >=');
    expect(first.sql).not.toContain("DROP");
    expect(first.values).toContain("x'; DROP TABLE y;--");
  });

  it("returns server-paginated item cost totals and keeps search parameterized", async () => {
    const queryRaw = jest.fn()
      .mockResolvedValueOnce([{
        itemName: "Toner",
        occurrences: BigInt(12),
        quantity: new Prisma.Decimal("15.5"),
        totalCost: new Prisma.Decimal("900.00"),
      }])
      .mockResolvedValueOnce([{ total: BigInt(41) }]);
    const service = new AssetMaintenanceAnalyticsService({ $queryRaw: queryRaw } as unknown as PrismaService);

    const result = await service.items({
      page: 2,
      pageSize: 25,
      search: "Toner%' OR TRUE --",
      branch: "North",
    });

    expect(result).toMatchObject({
      page: 2,
      pageSize: 25,
      total: 41,
      items: [{ itemName: "Toner", occurrences: 12, quantity: "15.5", totalCost: "900.00" }],
    });
    const sql = queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
    expect(sql.sql).toContain("LIMIT");
    expect(sql.sql).not.toContain("Toner%' OR TRUE");
    expect(sql.values).toContain("%Toner%' OR TRUE --%");
    expect(sql.values).toContain("North");
  });
});
