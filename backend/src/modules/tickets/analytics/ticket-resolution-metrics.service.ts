import { Injectable } from "@nestjs/common";
import { Prisma, TicketStatus } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { utcDateRange } from "./resolution-metrics.utils";

export interface ResolutionMetricsFilter {
  from?: string;
  to?: string;
  branch?: string;
  assignedAdminId?: string;
  category?: string;
  priority?: string;
  resolvedById?: string;
  status?: TicketStatus;
  closed?: boolean;
}

type AggregateRow = {
  assignedAdminId?: string | null;
  includedCount: bigint;
  excludedMissingResolvedAtCount: bigint;
  excludedInvalidTimestampCount: bigint;
  historyCompleteCount: bigint;
  historyEstimatedCount: bigint;
  grossAverageMinutes: number | null;
  grossMedianMinutes: number | null;
  netAverageMinutes: number | null;
  netMedianMinutes: number | null;
};

@Injectable()
export class TicketResolutionMetricsService {
  constructor(private readonly prisma: PrismaService) {}

  async summarize(filter: ResolutionMetricsFilter) {
    if (excludesAllResolvedTickets(filter)) return emptySummary();
    const result = await this.aggregate(filter, false);
    return result[0] ? mapSummary(result[0]) : emptySummary();
  }

  async summarizeByAssignee(filter: ResolutionMetricsFilter) {
    if (excludesAllResolvedTickets(filter)) return [];
    const rows = await this.aggregate(filter, true);
    return rows.map((row) => ({
      assignedAdminId: row.assignedAdminId ?? null,
      ...mapSummary(row),
    }));
  }

  private async aggregate(filter: ResolutionMetricsFilter, groupByAssignee: boolean) {
    const range = utcDateRange(filter.from, filter.to);
    const rangeSql = (column: Prisma.Sql) => Prisma.sql`
      ${range.gte ? Prisma.sql`AND ${column} >= ${range.gte}` : Prisma.empty}
      ${range.lt ? Prisma.sql`AND ${column} < ${range.lt}` : Prisma.empty}
      ${range.lte ? Prisma.sql`AND ${column} <= ${range.lte}` : Prisma.empty}
    `;
    const extraFilters = Prisma.sql`
      ${filter.branch ? Prisma.sql`AND t."branch" = ${filter.branch}` : Prisma.empty}
      ${filter.assignedAdminId ? Prisma.sql`AND t."assignedAdminId" = ${filter.assignedAdminId}` : Prisma.empty}
      ${filter.category ? Prisma.sql`AND t."category"::text = ${filter.category}` : Prisma.empty}
      ${filter.priority ? Prisma.sql`AND t."priority"::text = ${filter.priority}` : Prisma.empty}
      ${filter.resolvedById ? Prisma.sql`AND t."resolvedById" = ${filter.resolvedById}` : Prisma.empty}
      ${filter.status ? Prisma.sql`AND t."status" = ${filter.status}::"TicketStatus"` : Prisma.empty}
    `;

    const rows = await this.prisma.$queryRaw<AggregateRow[]>(Prisma.sql`
      WITH terminal AS (
        SELECT t."id", t."status", t."createdAt", t."resolvedAt",
               t."assignedAdminId",
               t."waitingUserDurationMs"
        FROM "Ticket" t
        WHERE t."status" IN (${TicketStatus.RESOLVED}::"TicketStatus", ${TicketStatus.CLOSED}::"TicketStatus")
          ${extraFilters}
      ),
      valid AS (
        SELECT *
        FROM terminal t
        WHERE t."resolvedAt" IS NOT NULL
          AND t."resolvedAt" >= t."createdAt"
          ${rangeSql(Prisma.raw('t."resolvedAt"'))}
      ),
      events AS (
        SELECT h."ticketId", h."toStatus", h."changedAt",
               LEAD(h."changedAt") OVER (PARTITION BY h."ticketId" ORDER BY h."changedAt", h."id") AS next_at
        FROM "TicketStatusHistory" h
        INNER JOIN valid v ON v."id" = h."ticketId"
        WHERE h."isBackfill" = false
      ),
      active_duration AS (
        SELECT e."ticketId",
               SUM(GREATEST(0, EXTRACT(EPOCH FROM (
                 LEAST(COALESCE(e.next_at, v."resolvedAt"), v."resolvedAt")
                 - GREATEST(e."changedAt", v."createdAt")
               )) * 1000)) AS active_ms
        FROM events e
        INNER JOIN valid v ON v."id" = e."ticketId"
        WHERE e."toStatus" IN (${TicketStatus.OPEN}::"TicketStatus", ${TicketStatus.IN_PROGRESS}::"TicketStatus")
        GROUP BY e."ticketId"
      ),
      history_quality AS (
        SELECT v."id",
          EXISTS (
            SELECT 1 FROM "TicketStatusHistory" backfill
            WHERE backfill."ticketId" = v."id" AND backfill."isBackfill" = true
          ) AS has_backfill,
          EXISTS (
            SELECT 1 FROM "TicketStatusHistory" initial_event
            WHERE initial_event."ticketId" = v."id"
              AND initial_event."isBackfill" = false
              AND initial_event."changedAt" = v."createdAt"
          ) AS has_initial_event,
          EXISTS (
            SELECT 1 FROM "TicketStatusHistory" terminal_event
            WHERE terminal_event."ticketId" = v."id"
              AND terminal_event."isBackfill" = false
              AND terminal_event."toStatus" IN (
                ${TicketStatus.RESOLVED}::"TicketStatus",
                ${TicketStatus.CLOSED}::"TicketStatus"
              )
              AND terminal_event."changedAt" = v."resolvedAt"
          ) AS has_final_resolution_event
        FROM valid v
      ),
      ticket_durations AS (
        SELECT v."id", v."assignedAdminId",
          EXTRACT(EPOCH FROM (v."resolvedAt" - v."createdAt")) * 1000 AS gross_ms,
          CASE
            WHEN q.has_backfill OR NOT q.has_initial_event OR NOT q.has_final_resolution_event
            THEN GREATEST(0, EXTRACT(EPOCH FROM (v."resolvedAt" - v."createdAt")) * 1000
              - GREATEST(0, v."waitingUserDurationMs"))
            ELSE COALESCE(a.active_ms, 0)
          END AS net_ms,
          CASE
            WHEN q.has_backfill OR NOT q.has_initial_event OR NOT q.has_final_resolution_event
            THEN false ELSE true
          END AS history_complete
        FROM valid v
        LEFT JOIN active_duration a ON a."ticketId" = v."id"
        INNER JOIN history_quality q ON q."id" = v."id"
      ),
      resolution_stats AS (
        SELECT ${groupByAssignee ? Prisma.sql`"assignedAdminId",` : Prisma.empty}
          COUNT(*)::bigint AS "includedCount",
          COUNT(*) FILTER (WHERE history_complete)::bigint AS "historyCompleteCount",
          COUNT(*) FILTER (WHERE NOT history_complete)::bigint AS "historyEstimatedCount",
          AVG(gross_ms) / 60000.0 AS "grossAverageMinutes",
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY gross_ms) / 60000.0 AS "grossMedianMinutes",
          AVG(net_ms) / 60000.0 AS "netAverageMinutes",
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY net_ms) / 60000.0 AS "netMedianMinutes"
        FROM ticket_durations
        ${groupByAssignee ? Prisma.sql`GROUP BY "assignedAdminId"` : Prisma.empty}
      ),
      exclusions AS (
        SELECT
          (SELECT COUNT(*) FROM terminal t
           WHERE t."resolvedAt" IS NULL ${rangeSql(Prisma.raw('t."createdAt"'))})::bigint AS "excludedMissingResolvedAtCount",
          (SELECT COUNT(*) FROM terminal t
           WHERE t."resolvedAt" IS NOT NULL
             AND t."resolvedAt" < t."createdAt"
             ${rangeSql(Prisma.raw('t."resolvedAt"'))})::bigint AS "excludedInvalidTimestampCount"
      )
      SELECT * FROM resolution_stats CROSS JOIN exclusions
    `);
    return rows;
  }
}

function excludesAllResolvedTickets(filter: ResolutionMetricsFilter) {
  return filter.closed === false ||
    (filter.status !== undefined &&
      filter.status !== TicketStatus.RESOLVED &&
      filter.status !== TicketStatus.CLOSED);
}

function mapSummary(result: AggregateRow) {
  return {
    includedCount: Number(result.includedCount ?? 0),
    excludedMissingResolvedAtCount: Number(result.excludedMissingResolvedAtCount ?? 0),
    excludedInvalidTimestampCount: Number(result.excludedInvalidTimestampCount ?? 0),
    historyCompleteCount: Number(result.historyCompleteCount ?? 0),
    historyEstimatedCount: Number(result.historyEstimatedCount ?? 0),
    gross: {
      averageMinutes: result.grossAverageMinutes == null ? null : Number(result.grossAverageMinutes),
      medianMinutes: result.grossMedianMinutes == null ? null : Number(result.grossMedianMinutes),
    },
    net: {
      averageMinutes: result.netAverageMinutes == null ? null : Number(result.netAverageMinutes),
      medianMinutes: result.netMedianMinutes == null ? null : Number(result.netMedianMinutes),
    },
  };
}

function emptySummary() {
  return {
    includedCount: 0,
    excludedMissingResolvedAtCount: 0,
    excludedInvalidTimestampCount: 0,
    historyCompleteCount: 0,
    historyEstimatedCount: 0,
    gross: { averageMinutes: null, medianMinutes: null },
    net: { averageMinutes: null, medianMinutes: null },
  };
}
