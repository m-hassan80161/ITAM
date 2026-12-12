import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import {
  AGE_BUCKETS,
  ageBucketRanges,
  buildAssetSql,
  buildAssetWhere,
  createdAtRange,
  csvCell,
  deriveStatus,
  percent,
  withExtra,
} from "./asset-analytics.utils";
import {
  AssetAnalyticsFilterDto,
  AssetAnalyticsSummaryQueryDto,
  AssetAnalyticsTableQueryDto,
  AssetTableSortField,
} from "./asset-analytics.dto";

const LIST_LIMIT = 10;
const DUPLICATE_GROUP_CAP = 200;
const EXPORT_BATCH = 1000;
const EXPORT_MAX_ROWS = 100_000;

const listSelect = {
  id: true,
  assetCode: true,
  modelName: true,
  branch: true,
  location: true,
  department: true,
  serialNumber: true,
  createdAt: true,
  retiredAt: true,
  retirementReason: true,
  typeOption: { select: { id: true, nameAr: true, nameEn: true, codePrefix: true } },
} satisfies Prisma.TrackedAssetSelect;

const tableSelect = {
  ...listSelect,
  employeeId: true,
  employee: { select: { id: true, name: true, email: true } },
} satisfies Prisma.TrackedAssetSelect;

type TableRow = Prisma.TrackedAssetGetPayload<{ select: typeof tableSelect }>;

@Injectable()
export class AssetAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(query: AssetAnalyticsSummaryQueryDto, now = new Date()) {
    const where = buildAssetWhere(query);
    const countWhere = (extra: Prisma.TrackedAssetWhereInput) =>
      this.prisma.trackedAsset.count({ where: withExtra(where, extra) });
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const ageRanges = ageBucketRanges(now);
    const trendUnit = query.trendGroup === "year" ? Prisma.raw("'year'") : Prisma.raw("'month'");
    const range = createdAtRange(query);

    const [
      total,
      assigned,
      available,
      retired,
      maintainedRecently,
      categoryGroups,
      branchGroups,
      departmentGroups,
      trendRows,
      ageCounts,
      unassignedCount,
      unassignedItems,
      withoutLocationCount,
      withoutLocationItems,
      withoutSerialCount,
      withoutSerialItems,
      duplicateGroups,
      recentlyAdded,
      retiredItems,
      movementCount,
      movements,
      employeeGroups,
      departmentOptions,
    ] = await Promise.all([
      this.prisma.trackedAsset.count({ where }),
      countWhere({ retiredAt: null, employeeId: { not: null } }),
      countWhere({ retiredAt: null, employeeId: null }),
      countWhere({ retiredAt: { not: null } }),
      countWhere({ maintenance: { some: { maintenanceDate: { gte: thirtyDaysAgo } } } }),
      this.prisma.trackedAsset.groupBy({ by: ["type"], where, _count: { _all: true }, orderBy: { _count: { type: "desc" } } }),
      this.prisma.trackedAsset.groupBy({ by: ["branch"], where, _count: { _all: true }, orderBy: { _count: { branch: "desc" } }, take: 50 }),
      this.prisma.trackedAsset.groupBy({ by: ["department"], where, _count: { _all: true }, orderBy: { _count: { department: "desc" } }, take: 50 }),
      this.prisma.$queryRaw<Array<{ period: Date; count: bigint }>>(Prisma.sql`
        SELECT date_trunc(${trendUnit}, "createdAt") AS period, COUNT(*)::bigint AS count
        FROM "TrackedAsset" ${buildAssetSql(query)}
        GROUP BY 1 ORDER BY 1 ASC`),
      Promise.all(AGE_BUCKETS.map((key) => countWhere({ createdAt: ageRanges[key] }))),
      countWhere({ retiredAt: null, employeeId: null }),
      this.prisma.trackedAsset.findMany({ where: withExtra(where, { retiredAt: null, employeeId: null }), orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: listSelect }),
      countWhere({ OR: [{ branch: null }, { location: "" }] }),
      this.prisma.trackedAsset.findMany({ where: withExtra(where, { OR: [{ branch: null }, { location: "" }] }), orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: listSelect }),
      countWhere({ OR: [{ serialNumber: null }, { serialNumber: "" }] }),
      this.prisma.trackedAsset.findMany({ where: withExtra(where, { OR: [{ serialNumber: null }, { serialNumber: "" }] }), orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: listSelect }),
      this.prisma.trackedAsset.groupBy({
        by: ["serialNumber"],
        where: withExtra(where, { AND: [{ serialNumber: { not: null } }, { serialNumber: { not: "" } }] }),
        having: { serialNumber: { _count: { gt: 1 } } },
        _count: { _all: true },
        orderBy: { _count: { serialNumber: "desc" } },
        take: DUPLICATE_GROUP_CAP,
      }),
      this.prisma.trackedAsset.findMany({ where, orderBy: { createdAt: "desc" }, take: LIST_LIMIT, select: listSelect }),
      this.prisma.trackedAsset.findMany({ where: withExtra(where, { retiredAt: { not: null } }), orderBy: { retiredAt: "desc" }, take: LIST_LIMIT, select: listSelect }),
      this.prisma.assetLocationHistory.count({ where: { asset: where, ...(range ? { changedAt: range } : {}) } }),
      this.prisma.assetLocationHistory.findMany({
        where: { asset: where, ...(range ? { changedAt: range } : {}) },
        orderBy: { changedAt: "desc" },
        take: LIST_LIMIT,
        select: {
          id: true, assetId: true, fromLocation: true, toLocation: true, fromDepartment: true, toDepartment: true,
          fromEmployeeName: true, toEmployeeName: true, changedByName: true, changedAt: true,
          asset: { select: { assetCode: true, modelName: true } },
        },
      }),
      this.prisma.trackedAsset.groupBy({
        by: ["employeeId"],
        where: withExtra(where, { employeeId: { not: null } }),
        _count: { _all: true },
        orderBy: { _count: { employeeId: "desc" } },
        take: LIST_LIMIT,
      }),
      this.prisma.trackedAsset.groupBy({ by: ["department"], where: { department: { not: null } }, orderBy: { department: "asc" } }),
    ]);

    const [types, employees, duplicateAssets] = await Promise.all([
      this.prisma.assetTypeOption.findMany({
        where: { id: { in: categoryGroups.map((group) => group.type) } },
        select: { id: true, nameAr: true, nameEn: true, codePrefix: true },
      }),
      this.prisma.assetEmployee.findMany({
        where: { id: { in: employeeGroups.map((group) => group.employeeId as string) } },
        select: { id: true, name: true, email: true },
      }),
      duplicateGroups.length
        ? this.prisma.trackedAsset.findMany({
            where: withExtra(where, { serialNumber: { in: duplicateGroups.slice(0, LIST_LIMIT).map((group) => group.serialNumber as string) } }),
            orderBy: { assetCode: "asc" },
            select: { id: true, assetCode: true, modelName: true, serialNumber: true, branch: true },
          })
        : Promise.resolve([] as { id: string; assetCode: string; modelName: string | null; serialNumber: string | null; branch: string | null }[]),
    ]);

    const typeById = new Map(types.map((type) => [type.id, type]));
    const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
    const withPercent = <T extends { count: number }>(items: T[]) =>
      items.map((item) => ({ ...item, percent: percent(item.count, total) }));

    return {
      generatedAt: now.toISOString(),
      kpis: {
        total,
        assigned: { count: assigned, percent: percent(assigned, total) },
        available: { count: available, percent: percent(available, total) },
        retired: { count: retired, percent: percent(retired, total) },
        maintainedLast30Days: { count: maintainedRecently, percent: percent(maintainedRecently, total) },
      },
      byCategory: withPercent(categoryGroups.map((group) => ({
        id: group.type,
        nameAr: typeById.get(group.type)?.nameAr ?? group.type,
        nameEn: typeById.get(group.type)?.nameEn ?? group.type,
        codePrefix: typeById.get(group.type)?.codePrefix ?? "",
        count: group._count._all,
      }))),
      byStatus: withPercent([
        { key: "ASSIGNED", count: assigned },
        { key: "AVAILABLE", count: available },
        { key: "RETIRED", count: retired },
      ]),
      byBranch: withPercent(branchGroups.map((group) => ({ name: group.branch, count: group._count._all }))),
      byDepartment: withPercent(departmentGroups.map((group) => ({ name: group.department, count: group._count._all }))),
      trend: trendRows.map((row) => ({ period: row.period.toISOString(), count: Number(row.count) })),
      trendGroup: query.trendGroup === "year" ? "year" : "month",
      age: {
        basis: "createdAt",
        buckets: withPercent(AGE_BUCKETS.map((key, index) => ({ key, count: ageCounts[index] }))),
      },
      insights: {
        unassigned: { count: unassignedCount, items: unassignedItems },
        withoutLocation: { count: withoutLocationCount, items: withoutLocationItems },
        withoutSerial: { count: withoutSerialCount, items: withoutSerialItems },
        duplicateSerials: {
          groups: duplicateGroups.length,
          capped: duplicateGroups.length >= DUPLICATE_GROUP_CAP,
          items: duplicateGroups.slice(0, LIST_LIMIT).map((group) => ({
            serialNumber: group.serialNumber,
            count: group._count._all,
            assets: duplicateAssets.filter((asset) => asset.serialNumber === group.serialNumber),
          })),
        },
        recentlyAdded: { items: recentlyAdded },
        retired: { count: retired, items: retiredItems },
        movements: { count: movementCount, items: movements },
        byEmployee: employeeGroups.map((group) => ({
          employee: employeeById.get(group.employeeId as string) ?? null,
          count: group._count._all,
        })),
      },
      filterOptions: { departments: departmentOptions.map((row) => row.department as string) },
    };
  }

  private tableWhere(query: AssetAnalyticsFilterDto & { search?: string }): Prisma.TrackedAssetWhereInput {
    const base = buildAssetWhere(query);
    const search = query.search?.trim();
    if (!search) return base;
    const contains = { contains: search, mode: "insensitive" as const };
    return withExtra(base, {
      OR: [
        { assetCode: contains },
        { modelName: contains },
        { serialNumber: contains },
        { manufacturerSerialNumber: contains },
        { location: contains },
        { branch: contains },
        { department: contains },
        { typeOption: { is: { OR: [{ nameAr: contains }, { nameEn: contains }] } } },
        { employee: { is: { OR: [{ name: contains }, { email: contains }] } } },
      ],
    });
  }

  private tableOrder(sortBy: AssetTableSortField | undefined, dir: "asc" | "desc"): Prisma.TrackedAssetOrderByWithRelationInput[] {
    const order: Record<AssetTableSortField, Prisma.TrackedAssetOrderByWithRelationInput> = {
      assetCode: { assetCode: dir },
      modelName: { modelName: dir },
      category: { typeOption: { nameAr: dir } },
      serialNumber: { serialNumber: dir },
      status: { retiredAt: dir },
      employee: { employee: { name: dir } },
      department: { department: dir },
      location: { location: dir },
      createdAt: { createdAt: dir },
    };
    return [order[sortBy ?? "createdAt"], { id: "asc" }];
  }

  private mapRow(row: TableRow) {
    return {
      id: row.id,
      assetCode: row.assetCode,
      name: row.modelName,
      category: row.typeOption,
      modelName: row.modelName,
      serialNumber: row.serialNumber,
      status: deriveStatus(row),
      employee: row.employee,
      department: row.department,
      location: row.branch ?? row.location,
      registeredAt: row.createdAt,
      retiredAt: row.retiredAt,
    };
  }

  async table(query: AssetAnalyticsTableQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const where = this.tableWhere(query);
    const [total, rows] = await Promise.all([
      this.prisma.trackedAsset.count({ where }),
      this.prisma.trackedAsset.findMany({
        where,
        orderBy: this.tableOrder(query.sortBy, query.sortDir ?? "desc"),
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: tableSelect,
      }),
    ]);
    return { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)), items: rows.map((row) => this.mapRow(row)) };
  }

  async exportCsv(query: AssetAnalyticsTableQueryDto): Promise<string> {
    const where = this.tableWhere(query);
    const orderBy = this.tableOrder(query.sortBy, query.sortDir ?? "desc");
    const header = ["Asset Tag", "Asset Name", "Category", "Model", "Serial Number", "Status", "Employee", "Employee Email", "Department", "Location", "Registered At"];
    const lines = [header.map(csvCell).join(",")];
    let cursor: string | undefined;
    let exported = 0;
    while (exported < EXPORT_MAX_ROWS) {
      const rows = await this.prisma.trackedAsset.findMany({
        where,
        orderBy,
        take: EXPORT_BATCH,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: tableSelect,
      });
      if (rows.length === 0) break;
      for (const row of rows) {
        const mapped = this.mapRow(row);
        lines.push([
          mapped.assetCode, mapped.name, mapped.category?.nameEn, mapped.modelName, mapped.serialNumber, mapped.status,
          mapped.employee?.name, mapped.employee?.email, mapped.department, mapped.location, mapped.registeredAt,
        ].map(csvCell).join(","));
      }
      exported += rows.length;
      cursor = rows[rows.length - 1].id;
      if (rows.length < EXPORT_BATCH) break;
    }
    return `\uFEFF${lines.join("\r\n")}`;
  }
}
