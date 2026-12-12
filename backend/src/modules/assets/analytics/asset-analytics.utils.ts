import { Prisma } from "@prisma/client";
import { AssetAnalyticsFilterDto } from "./asset-analytics.dto";

export type DerivedAssetStatus = "ASSIGNED" | "AVAILABLE" | "RETIRED";

export function deriveStatus(asset: { retiredAt: Date | null; employeeId: string | null }): DerivedAssetStatus {
  if (asset.retiredAt) return "RETIRED";
  return asset.employeeId ? "ASSIGNED" : "AVAILABLE";
}

export function percent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function endOfDay(value: string): Date {
  const date = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) date.setUTCHours(23, 59, 59, 999);
  return date;
}

export function createdAtRange(filters: Pick<AssetAnalyticsFilterDto, "from" | "to">) {
  if (!filters.from && !filters.to) return undefined;
  return {
    ...(filters.from ? { gte: new Date(filters.from) } : {}),
    ...(filters.to ? { lte: endOfDay(filters.to) } : {}),
  };
}

export function buildAssetWhere(filters: AssetAnalyticsFilterDto): Prisma.TrackedAssetWhereInput {
  const and: Prisma.TrackedAssetWhereInput[] = [];
  const range = createdAtRange(filters);
  if (range) and.push({ createdAt: range });
  if (filters.type) and.push({ type: filters.type });
  if (filters.branch) and.push({ branch: filters.branch });
  if (filters.department) and.push({ department: filters.department });
  if (filters.employeeId) and.push({ employeeId: filters.employeeId });
  if (filters.status === "RETIRED") and.push({ retiredAt: { not: null } });
  if (filters.status === "ASSIGNED") and.push({ retiredAt: null, employeeId: { not: null } });
  if (filters.status === "AVAILABLE") and.push({ retiredAt: null, employeeId: null });
  return and.length ? { AND: and } : {};
}

export function withExtra(
  base: Prisma.TrackedAssetWhereInput,
  extra: Prisma.TrackedAssetWhereInput,
): Prisma.TrackedAssetWhereInput {
  return { AND: [base, extra] };
}

export function buildAssetSql(filters: AssetAnalyticsFilterDto): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  const range = createdAtRange(filters);
  if (range?.gte) conditions.push(Prisma.sql`"createdAt" >= ${range.gte}`);
  if (range?.lte) conditions.push(Prisma.sql`"createdAt" <= ${range.lte}`);
  if (filters.type) conditions.push(Prisma.sql`"type" = ${filters.type}`);
  if (filters.branch) conditions.push(Prisma.sql`"branch" = ${filters.branch}`);
  if (filters.department) conditions.push(Prisma.sql`"department" = ${filters.department}`);
  if (filters.employeeId) conditions.push(Prisma.sql`"employeeId" = ${filters.employeeId}`);
  if (filters.status === "RETIRED") conditions.push(Prisma.sql`"retiredAt" IS NOT NULL`);
  if (filters.status === "ASSIGNED") conditions.push(Prisma.sql`"retiredAt" IS NULL AND "employeeId" IS NOT NULL`);
  if (filters.status === "AVAILABLE") conditions.push(Prisma.sql`"retiredAt" IS NULL AND "employeeId" IS NULL`);
  return conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;
}

export const AGE_BUCKETS = ["UNDER_1", "1_TO_3", "3_TO_5", "OVER_5"] as const;
export type AgeBucketKey = (typeof AGE_BUCKETS)[number];

function yearsAgo(now: Date, years: number): Date {
  const date = new Date(now);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date;
}

// Age is measured from the registration date (createdAt); buckets never overlap.
export function ageBucketRanges(now: Date): Record<AgeBucketKey, Prisma.DateTimeFilter> {
  const y1 = yearsAgo(now, 1);
  const y3 = yearsAgo(now, 3);
  const y5 = yearsAgo(now, 5);
  return {
    UNDER_1: { gt: y1 },
    "1_TO_3": { lte: y1, gt: y3 },
    "3_TO_5": { lte: y3, gt: y5 },
    OVER_5: { lte: y5 },
  };
}

export function classifyAge(createdAt: Date, now: Date): AgeBucketKey {
  const ranges = ageBucketRanges(now);
  const time = createdAt.getTime();
  if (time > (ranges.UNDER_1.gt as Date).getTime()) return "UNDER_1";
  if (time > (ranges["1_TO_3"].gt as Date).getTime()) return "1_TO_3";
  if (time > (ranges["3_TO_5"].gt as Date).getTime()) return "3_TO_5";
  return "OVER_5";
}

// Prevents spreadsheet formula injection and handles quoting.
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
