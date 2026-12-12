import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { buildAssetSql, createdAtRange, percent } from "./asset-analytics.utils";
import { AssetAnalyticsSummaryQueryDto } from "./asset-analytics.dto";
import { MaintenanceCostTableQueryDto } from "../dto/maintenance-cost-table-query.dto";

const LIST_LIMIT = 10;
const FREQUENT_THRESHOLD = 3;

@Injectable()
export class AssetMaintenanceAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  private conditions(query: AssetAnalyticsSummaryQueryDto, dateRange = createdAtRange(query)): Prisma.Sql {
    const { from: _from, to: _to, ...assetFilters } = query;
    const parts: Prisma.Sql[] = [
      Prisma.sql`m."assetId" IN (SELECT "id" FROM "TrackedAsset" ${buildAssetSql(assetFilters)})`,
    ];
    if (dateRange?.gte) parts.push(Prisma.sql`m."maintenanceDate" >= ${dateRange.gte}`);
    if (dateRange?.lte) parts.push(Prisma.sql`m."maintenanceDate" <= ${dateRange.lte}`);
    return Prisma.sql`WHERE ${Prisma.join(parts, " AND ")}`;
  }

  async summary(query: AssetAnalyticsSummaryQueryDto) {
    const where = this.conditions(query);
    const unit = query.trendGroup === "year" ? Prisma.raw("'year'") : Prisma.raw("'month'");

    const [totals, costs, trend, categories, branches, issues, topAssets, topCostAssets, recent, frequent, itemCosts, previousCosts] = await Promise.all([
      this.prisma.$queryRaw<Array<{ records: bigint; assets: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS records, COUNT(DISTINCT m."assetId")::bigint AS assets
        FROM "AssetMaintenance" m ${where}`),
      this.prisma.$queryRaw<Array<{ cost: Prisma.Decimal; costedRecords: bigint }>>(Prisma.sql`
        SELECT COALESCE(SUM(m."totalCost") FILTER (WHERE m."costRecorded"), 0)::numeric AS cost,
          COUNT(*) FILTER (WHERE m."costRecorded")::bigint AS "costedRecords"
        FROM "AssetMaintenance" m ${where}`),
      this.prisma.$queryRaw<Array<{ period: Date; count: bigint; cost: Prisma.Decimal }>>(Prisma.sql`
        SELECT date_trunc(${unit}, m."maintenanceDate") AS period, COUNT(*)::bigint AS count,
          COALESCE(SUM(m."totalCost") FILTER (WHERE m."costRecorded"), 0)::numeric AS cost
        FROM "AssetMaintenance" m ${where} GROUP BY 1 ORDER BY 1 ASC`),
      this.prisma.$queryRaw<Array<{ type: string; count: bigint; cost: Prisma.Decimal }>>(Prisma.sql`
        SELECT t."type" AS type, COUNT(*)::bigint AS count,
          COALESCE(SUM(m."totalCost") FILTER (WHERE m."costRecorded"), 0)::numeric AS cost
        FROM "AssetMaintenance" m JOIN "TrackedAsset" t ON t."id" = m."assetId" ${where}
        GROUP BY t."type" ORDER BY count DESC LIMIT 50`),
      this.prisma.$queryRaw<Array<{ name: string | null; count: bigint; cost: Prisma.Decimal }>>(Prisma.sql`
        SELECT t."branch" AS name, COUNT(*)::bigint AS count,
          COALESCE(SUM(m."totalCost") FILTER (WHERE m."costRecorded"), 0)::numeric AS cost
        FROM "AssetMaintenance" m JOIN "TrackedAsset" t ON t."id" = m."assetId" ${where}
        GROUP BY t."branch" ORDER BY count DESC LIMIT 50`),
      this.prisma.$queryRaw<Array<{ summary: string; count: bigint; assets: bigint }>>(Prisma.sql`
        SELECT MIN(btrim(m."summary")) AS summary, COUNT(*)::bigint AS count, COUNT(DISTINCT m."assetId")::bigint AS assets
        FROM "AssetMaintenance" m ${where} AND btrim(m."summary") <> ''
        GROUP BY lower(regexp_replace(btrim(m."summary"), '\\s+', ' ', 'g'))
        ORDER BY count DESC LIMIT ${LIST_LIMIT}`),
      this.prisma.$queryRaw<Array<{ assetId: string; count: bigint; last: Date }>>(Prisma.sql`
        SELECT m."assetId" AS "assetId", COUNT(*)::bigint AS count, MAX(m."maintenanceDate") AS last
        FROM "AssetMaintenance" m ${where}
        GROUP BY m."assetId" ORDER BY count DESC, last DESC LIMIT ${LIST_LIMIT}`),
      this.prisma.$queryRaw<Array<{ assetId: string; count: bigint; cost: Prisma.Decimal; last: Date }>>(Prisma.sql`
        SELECT m."assetId" AS "assetId", COUNT(*)::bigint AS count,
          COALESCE(SUM(m."totalCost"), 0)::numeric AS cost, MAX(m."maintenanceDate") AS last
        FROM "AssetMaintenance" m ${where} AND m."costRecorded" = true
        GROUP BY m."assetId" ORDER BY cost DESC, last DESC, "assetId" ASC LIMIT ${LIST_LIMIT}`),
      this.prisma.$queryRaw<Array<{ id: string; assetId: string; summary: string; maintenanceDate: Date; createdByName: string }>>(Prisma.sql`
        SELECT m."id", m."assetId", m."summary", m."maintenanceDate", m."createdByName"
        FROM "AssetMaintenance" m ${where} ORDER BY m."maintenanceDate" DESC LIMIT ${LIST_LIMIT}`),
      this.prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS count FROM (
          SELECT m."assetId" FROM "AssetMaintenance" m ${where}
          GROUP BY m."assetId" HAVING COUNT(*) >= ${FREQUENT_THRESHOLD}) f`),
      this.prisma.$queryRaw<Array<{ itemName: string; occurrences: bigint; quantity: Prisma.Decimal; cost: Prisma.Decimal }>>(Prisma.sql`
        SELECT MIN(btrim(i."itemName")) AS "itemName", COUNT(*)::bigint AS occurrences,
          COALESCE(SUM(i."quantity"), 0)::numeric AS quantity,
          COALESCE(SUM(i."totalPrice"), 0)::numeric AS cost
        FROM "AssetMaintenanceItem" i
        JOIN "AssetMaintenance" m ON m."id" = i."maintenanceId"
        ${where} AND m."costRecorded" = true
        GROUP BY lower(regexp_replace(btrim(i."itemName"), '[[:space:]]+', ' ', 'g'))
        ORDER BY occurrences DESC, cost DESC, "itemName" ASC LIMIT ${LIST_LIMIT}`),
      this.previousPeriodCost(query),
    ]);

    const assetIds = [...new Set([
      ...topAssets.map((row) => row.assetId),
      ...topCostAssets.map((row) => row.assetId),
      ...recent.map((row) => row.assetId),
    ])];
    const [assets, types, totalAssets] = await Promise.all([
      assetIds.length
        ? this.prisma.trackedAsset.findMany({
            where: { id: { in: assetIds } },
            select: { id: true, assetCode: true, modelName: true, branch: true, typeOption: { select: { nameAr: true, nameEn: true } } },
          })
        : Promise.resolve([] as Array<{ id: string; assetCode: string; modelName: string | null; branch: string | null; typeOption: { nameAr: string; nameEn: string } | null }>),
      this.prisma.assetTypeOption.findMany({
        where: { id: { in: categories.map((row) => row.type) } },
        select: { id: true, nameAr: true, nameEn: true },
      }),
      this.prisma.trackedAsset.count(),
    ]);
    const assetById = new Map(assets.map((asset) => [asset.id, asset]));
    const typeById = new Map(types.map((type) => [type.id, type]));

    const records = Number(totals[0]?.records ?? 0);
    const maintainedAssets = Number(totals[0]?.assets ?? 0);
    const currentCost = costs[0]?.cost ?? new Prisma.Decimal(0);
    const previousCost = previousCosts;
    const withPercent = <T extends { count: number }>(items: T[]) =>
      items.map((item) => ({ ...item, percent: percent(item.count, records) }));

    return {
      generatedAt: new Date().toISOString(),
      frequentThreshold: FREQUENT_THRESHOLD,
      kpis: {
        records,
        maintainedAssets,
        totalAssets,
        maintainedAssetsPercent: percent(maintainedAssets, totalAssets),
        averagePerAsset: maintainedAssets ? Math.round((records / maintainedAssets) * 10) / 10 : 0,
        frequentAssets: Number(frequent[0]?.count ?? 0),
        totalCost: currentCost.toFixed(2),
        averageCost: Number(costs[0]?.costedRecords ?? 0)
          ? currentCost.div(Number(costs[0]?.costedRecords ?? 0)).toFixed(2)
          : "0.00",
        costedRecords: Number(costs[0]?.costedRecords ?? 0),
      },
      trend: trend.map((row) => ({ period: row.period.toISOString(), count: Number(row.count), cost: row.cost.toFixed(2) })),
      trendGroup: query.trendGroup === "year" ? "year" : "month",
      byCategory: withPercent(categories.map((row) => ({
        id: row.type,
        nameAr: typeById.get(row.type)?.nameAr ?? row.type,
        nameEn: typeById.get(row.type)?.nameEn ?? row.type,
        count: Number(row.count),
        cost: row.cost.toFixed(2),
      }))),
      byBranch: withPercent(branches.map((row) => ({ name: row.name, count: Number(row.count), cost: row.cost.toFixed(2) }))),
      recurringIssues: issues.map((row) => ({ summary: row.summary, count: Number(row.count), assetCount: Number(row.assets) })),
      topAssets: topAssets.map((row) => ({
        asset: assetById.get(row.assetId) ?? null,
        assetId: row.assetId,
        count: Number(row.count),
        lastMaintenanceDate: row.last.toISOString(),
      })),
      topCostAssets: topCostAssets.map((row) => ({
        asset: assetById.get(row.assetId) ?? null,
        assetId: row.assetId,
        count: Number(row.count),
        totalCost: row.cost.toFixed(2),
        lastMaintenanceDate: row.last.toISOString(),
      })),
      byItem: itemCosts.map((row) => ({
        itemName: row.itemName,
        occurrences: Number(row.occurrences),
        quantity: row.quantity.toString(),
        totalCost: row.cost.toFixed(2),
      })),
      periodComparison: previousCost === null ? null : {
        currentCost: currentCost.toFixed(2),
        previousCost: previousCost.toFixed(2),
        changeAmount: currentCost.minus(previousCost).toFixed(2),
        changePercent: previousCost.isZero()
          ? null
          : currentCost.minus(previousCost).div(previousCost).mul(100).toDecimalPlaces(1).toFixed(1),
      },
      recent: recent.map((row) => ({
        id: row.id,
        assetId: row.assetId,
        summary: row.summary,
        maintenanceDate: row.maintenanceDate.toISOString(),
        createdByName: row.createdByName,
        asset: assetById.get(row.assetId) ?? null,
      })),
    };
  }

  async items(query: MaintenanceCostTableQueryDto) {
    const where = this.conditions(query);
    const search = query.search?.trim();
    const itemFilter = search ? Prisma.sql`AND i."itemName" ILIKE ${`%${search}%`}` : Prisma.empty;
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(10, query.pageSize || 25));
    const groupQuery = Prisma.sql`
      SELECT MIN(btrim(i."itemName")) AS "itemName", COUNT(*)::bigint AS occurrences,
        COALESCE(SUM(i."quantity"), 0)::numeric AS quantity,
        COALESCE(SUM(i."totalPrice"), 0)::numeric AS "totalCost"
      FROM "AssetMaintenanceItem" i
      JOIN "AssetMaintenance" m ON m."id" = i."maintenanceId"
      ${where} AND m."costRecorded" = true ${itemFilter}
      GROUP BY lower(regexp_replace(btrim(i."itemName"), '[[:space:]]+', ' ', 'g'))
    `;
    const [rows, count] = await Promise.all([
      this.prisma.$queryRaw<Array<{ itemName: string; occurrences: bigint; quantity: Prisma.Decimal; totalCost: Prisma.Decimal }>>(Prisma.sql`
        SELECT grouped.*
        FROM (${groupQuery}) grouped
        ORDER BY "totalCost" DESC, occurrences DESC, "itemName" ASC
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
      `),
      this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS total FROM (${groupQuery}) grouped
      `),
    ]);
    const total = Number(count[0]?.total ?? 0);
    return {
      items: rows.map((row) => ({
        itemName: row.itemName,
        occurrences: Number(row.occurrences),
        quantity: row.quantity.toString(),
        totalCost: row.totalCost.toFixed(2),
      })),
      page,
      pageSize,
      total,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async assets(query: MaintenanceCostTableQueryDto) {
    const where = this.conditions(query);
    const search = query.search?.trim();
    const assetSearch = search
      ? Prisma.sql`AND (t."assetCode" ILIKE ${`%${search}%`} OR COALESCE(t."modelName", '') ILIKE ${`%${search}%`})`
      : Prisma.empty;
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(10, query.pageSize || 25));
    const groupQuery = Prisma.sql`
      SELECT t."id" AS "assetId", t."assetCode", t."modelName", t."branch",
        typ."nameAr" AS "typeNameAr", typ."nameEn" AS "typeNameEn",
        COUNT(m."id")::bigint AS records,
        COALESCE(SUM(m."totalCost"), 0)::numeric AS "totalCost",
        MAX(m."maintenanceDate") AS "lastMaintenanceDate"
      FROM "AssetMaintenance" m
      JOIN "TrackedAsset" t ON t."id" = m."assetId"
      LEFT JOIN "AssetTypeOption" typ ON typ."id" = t."type"
      ${where} AND m."costRecorded" = true ${assetSearch}
      GROUP BY t."id", t."assetCode", t."modelName", t."branch", typ."nameAr", typ."nameEn"
    `;
    const [rows, count] = await Promise.all([
      this.prisma.$queryRaw<Array<{
        assetId: string;
        assetCode: string;
        modelName: string | null;
        branch: string | null;
        typeNameAr: string | null;
        typeNameEn: string | null;
        records: bigint;
        totalCost: Prisma.Decimal;
        lastMaintenanceDate: Date;
      }>>(Prisma.sql`
        SELECT grouped.*
        FROM (${groupQuery}) grouped
        ORDER BY "totalCost" DESC, "assetCode" ASC, "assetId" ASC
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
      `),
      this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS total FROM (${groupQuery}) grouped
      `),
    ]);
    const total = Number(count[0]?.total ?? 0);
    return {
      items: rows.map((row) => ({
        ...row,
        records: Number(row.records),
        totalCost: row.totalCost.toFixed(2),
        lastMaintenanceDate: row.lastMaintenanceDate.toISOString(),
      })),
      page,
      pageSize,
      total,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  private async previousPeriodCost(query: AssetAnalyticsSummaryQueryDto) {
    if (!query.from || !query.to) return null;
    const currentRange = createdAtRange(query);
    const start = currentRange?.gte;
    const end = currentRange?.lte;
    if (!start || !end) return null;
    const duration = end.getTime() - start.getTime() + 1;
    const previousRange = {
      gte: new Date(start.getTime() - duration),
      lte: new Date(start.getTime() - 1),
    };
    const where = this.conditions(query, previousRange);
    const result = await this.prisma.$queryRaw<Array<{ cost: Prisma.Decimal }>>(Prisma.sql`
      SELECT COALESCE(SUM(m."totalCost") FILTER (WHERE m."costRecorded"), 0)::numeric AS cost
      FROM "AssetMaintenance" m ${where}
    `);
    return result[0]?.cost ?? new Prisma.Decimal(0);
  }
}
