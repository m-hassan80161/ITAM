import { Injectable } from "@nestjs/common";
import { Prisma, TicketStatus } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../../auth/authenticated-user";
import { TicketAccessService } from "../ticket-access.service";
import { TicketAnalyticsSummaryDto, TicketAnalyticsTableDto } from "./ticket-analytics.dto";
import { TicketResolutionMetricsService } from "./ticket-resolution-metrics.service";
import { utcDateRange } from "./resolution-metrics.utils";

const EXPORT_LIMIT = 100_000;

function normalizeStatus(status?: TicketStatus): TicketStatus | undefined {
  if (!status) return undefined;
  if (status === TicketStatus.WAITING_USER) return TicketStatus.IN_PROGRESS;
  if (status === TicketStatus.RESOLVED) return TicketStatus.CLOSED;
  return status;
}

function visibleStatus(status: TicketStatus): TicketStatus {
  return normalizeStatus(status) ?? TicketStatus.OPEN;
}

@Injectable()
export class TicketAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolutionMetrics: TicketResolutionMetricsService,
    private readonly access: TicketAccessService,
  ) {}

  private where(query: TicketAnalyticsSummaryDto, actor: AuthenticatedUser): Prisma.TicketWhereInput {
    const dateRange = utcDateRange(query.from, query.to);
    const range = Object.keys(dateRange).length ? { createdAt: dateRange } : {};
    const status = normalizeStatus(query.status);
    const filters: Prisma.TicketWhereInput = {
      ...range,
      ...(status ? { status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.branch ? { branch: query.branch } : {}),
      ...(query.assignedAdminId ? { assignedAdminId: query.assignedAdminId } : {}),
    };
    return { AND: [this.access.visibilityWhere(actor), filters] };
  }

  async summary(query: TicketAnalyticsSummaryDto, actor: AuthenticatedUser, now = new Date()) {
    const statusFilter = normalizeStatus(query.status);
    const where = this.where(query, actor);
    const scopeSql = this.access.scopePredicate(actor, "t");
    const resolutionMetricsPromise = this.resolutionMetrics.summarize({
      from: query.from,
      to: query.to,
      branch: query.branch,
      assignedAdminId: query.assignedAdminId,
      category: query.category,
      priority: query.priority,
      status: statusFilter,
      scopeSql,
    });
    const technicianMetricsPromise = this.resolutionMetrics.summarizeByAssignee({
      from: query.from,
      to: query.to,
      branch: query.branch,
      assignedAdminId: query.assignedAdminId,
      category: query.category,
      priority: query.priority,
      status: statusFilter,
      scopeSql,
    });
    const activeStatuses: TicketStatus[] = [TicketStatus.OPEN, TicketStatus.IN_PROGRESS];
    const terminalStatuses: TicketStatus[] = [TicketStatus.CLOSED];
    const activeStatusFilter = statusFilter
      ? activeStatuses.includes(statusFilter) ? statusFilter : { in: [] as TicketStatus[] }
      : { in: activeStatuses };
    const terminalStatusFilter = statusFilter
      ? terminalStatuses.includes(statusFilter) ? statusFilter : { in: [] as TicketStatus[] }
      : { in: terminalStatuses };
    const activeWhere = { ...where, status: activeStatusFilter };
    const terminalWhere = { ...where, status: terminalStatusFilter };
    const overdueWhere = {
      ...activeWhere,
      resolutionDueAt: { lt: now },
    };
    const countStatus = (status: TicketStatus) =>
      statusFilter && statusFilter !== status
        ? Promise.resolve(0)
        : this.prisma.ticket.count({ where: { AND: [where, { status }] } });

    const [
      total, openCount, inProgressCount, closedCount, overdue,
      reopened, statusGroups, priorityGroups, categoryGroups, branchGroups,       technicianGroups,
      resolvedTechnicianGroups,
    ] = await Promise.all([
      this.prisma.ticket.count({ where }),
      countStatus(TicketStatus.OPEN),
      countStatus(TicketStatus.IN_PROGRESS),
      countStatus(TicketStatus.CLOSED),
      this.prisma.ticket.count({ where: overdueWhere }),
      this.prisma.ticket.count({ where: { AND: [where, { reopenCount: { gt: 0 } }] } }),
      this.prisma.ticket.groupBy({ by: ["status"], where, _count: { _all: true } }),
      this.prisma.ticket.groupBy({ by: ["priority"], where, _count: { _all: true } }),
      this.prisma.ticket.groupBy({ by: ["category"], where, _count: { _all: true } }),
      this.prisma.ticket.groupBy({ by: ["branch"], where, _count: { _all: true }, orderBy: { _count: { branch: "desc" } }, take: 50 }),
      this.prisma.ticket.groupBy({ by: ["assignedAdminId"], where: { AND: [where, { assignedAdminId: { not: null } }] }, _count: { _all: true }, orderBy: { _count: { assignedAdminId: "desc" } }, take: 50 }),
      this.prisma.ticket.groupBy({
        by: ["assignedAdminId"],
        where: {
          AND: [
            where,
            { assignedAdminId: { not: null } },
            { status: TicketStatus.CLOSED },
          ],
        },
        _count: { _all: true },
      }),
    ]);
    const [resolutionMetrics, technicianResolutionMetrics] = await Promise.all([
      resolutionMetricsPromise,
      technicianMetricsPromise,
    ]);
    const averageResolutionMinutes = resolutionMetrics.net.averageMinutes;

    const trendUnit = query.trendGroup === "week" ? Prisma.sql`'week'` : query.trendGroup === "month" ? Prisma.sql`'month'` : Prisma.sql`'day'`;
    const trend = await this.prisma.$queryRaw<Array<{ period: Date; created: bigint; resolved: bigint }>>(Prisma.sql`
      SELECT date_trunc(${trendUnit}, created_at) AS period,
             COUNT(*) FILTER (WHERE created_at IS NOT NULL)::bigint AS created,
             COUNT(*) FILTER (WHERE resolved_at IS NOT NULL)::bigint AS resolved
      FROM (
        SELECT "createdAt" AS created_at, "resolvedAt" AS resolved_at
        FROM "Ticket"
        WHERE 1=1
          AND ${this.access.scopePredicate(actor)}
          ${query.from ? Prisma.sql`AND "createdAt" >= ${new Date(query.from)}::timestamp` : Prisma.sql``}
          ${utcDateRange(query.from, query.to).lt ? Prisma.sql`AND "createdAt" < ${utcDateRange(query.from, query.to).lt}` : Prisma.empty}
          ${utcDateRange(query.from, query.to).lte ? Prisma.sql`AND "createdAt" <= ${utcDateRange(query.from, query.to).lte}` : Prisma.empty}
          ${statusFilter ? Prisma.sql`AND "status"::text = ${statusFilter}` : Prisma.sql``}
          ${query.priority ? Prisma.sql`AND "priority"::text = ${query.priority}` : Prisma.sql``}
          ${query.category ? Prisma.sql`AND "category"::text = ${query.category}` : Prisma.sql``}
          ${query.branch ? Prisma.sql`AND "branch" = ${query.branch}` : Prisma.sql``}
          ${query.assignedAdminId ? Prisma.sql`AND "assignedAdminId" = ${query.assignedAdminId}` : Prisma.sql``}
      ) ticket_times
      GROUP BY 1 ORDER BY 1 ASC`);

    const technicianIds = technicianGroups.map((g) => g.assignedAdminId).filter((id): id is string => !!id);
    const technicians = technicianIds.length
      ? await this.prisma.adminAccount.findMany({ where: { id: { in: technicianIds } }, select: { id: true, fullName: true } })
      : [];
    const technicianName = new Map(technicians.map((t) => [t.id, t.fullName]));
    const resolvedByAssignee = new Map(
      resolvedTechnicianGroups.flatMap((group) =>
        group.assignedAdminId ? [[group.assignedAdminId, group._count._all] as const] : [],
      ),
    );
    const resolutionByAssignee = new Map(
      technicianResolutionMetrics.flatMap((metrics) =>
        metrics.assignedAdminId
          ? [[metrics.assignedAdminId, metrics.net.averageMinutes] as const]
          : [],
      ),
    );

    const dateRange = utcDateRange(query.from, query.to);
    const reportFilters = Prisma.sql`
      AND ${this.access.scopePredicate(actor, "t")}
      ${dateRange.gte ? Prisma.sql`AND t."createdAt" >= ${dateRange.gte}` : Prisma.empty}
      ${dateRange.lt ? Prisma.sql`AND t."createdAt" < ${dateRange.lt}` : Prisma.empty}
      ${dateRange.lte ? Prisma.sql`AND t."createdAt" <= ${dateRange.lte}` : Prisma.empty}
      ${statusFilter ? Prisma.sql`AND t."status"::text = ${statusFilter}` : Prisma.empty}
      ${query.priority ? Prisma.sql`AND t."priority"::text = ${query.priority}` : Prisma.empty}
      ${query.category ? Prisma.sql`AND t."category"::text = ${query.category}` : Prisma.empty}
      ${query.branch ? Prisma.sql`AND t."branch" = ${query.branch}` : Prisma.empty}
      ${query.assignedAdminId ? Prisma.sql`AND t."assignedAdminId" = ${query.assignedAdminId}` : Prisma.empty}
    `;
    const [responseSla, resolutionSla] = await Promise.all([
      this.prisma.$queryRaw<Array<{ eligible: bigint; compliant: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS eligible,
               COUNT(*) FILTER (WHERE t."firstRespondedAt" <= t."responseDueAt")::bigint AS compliant
        FROM "Ticket" t
        WHERE t."firstRespondedAt" IS NOT NULL
          AND t."responseDueAt" IS NOT NULL
          ${reportFilters}
      `),
      this.prisma.$queryRaw<Array<{ eligible: bigint; compliant: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS eligible,
               COUNT(*) FILTER (WHERE t."resolvedAt" <= t."resolutionDueAt")::bigint AS compliant
        FROM "Ticket" t
        WHERE t."resolvedAt" IS NOT NULL
          AND t."resolutionDueAt" IS NOT NULL
          AND t."status"::text = 'CLOSED'
          ${reportFilters}
      `),
    ]);
    const responseEligible = Number(responseSla[0]?.eligible ?? 0n);
    const responseCompliant = Number(responseSla[0]?.compliant ?? 0n);
    const resolutionEligible = Number(resolutionSla[0]?.eligible ?? 0n);
    const resolutionCompliant = Number(resolutionSla[0]?.compliant ?? 0n);
    const percent = (count: number) => total ? Math.round(count * 1000 / total) / 10 : 0;
    const statusTotals = new Map<TicketStatus, number>();
    for (const group of statusGroups) {
      const key = visibleStatus(group.status);
      statusTotals.set(key, (statusTotals.get(key) ?? 0) + group._count._all);
    }
    const closedTotal = statusTotals.get(TicketStatus.CLOSED) ?? closedCount;
    return {
      generatedAt: now.toISOString(),
      kpis: {
        total,
        open: openCount,
        inProgress: inProgressCount,
        waitingUser: 0,
        resolved: 0,
        closed: closedTotal,
        overdue,
        reopened,
      },
      byStatus: [...statusTotals.entries()].map(([key, count]) => ({ key, count, percent: percent(count) })),
      byPriority: priorityGroups.map((g) => ({ key: g.priority, count: g._count._all, percent: percent(g._count._all) })),
      byCategory: categoryGroups.map((g) => ({ key: g.category, count: g._count._all, percent: percent(g._count._all) })),
      byBranch: branchGroups.map((g) => ({ name: g.branch, count: g._count._all, percent: percent(g._count._all) })),
      trend: trend.map((row) => ({ period: row.period.toISOString(), created: Number(row.created), resolved: Number(row.resolved) })),
      technicians: technicianGroups.flatMap((g) => {
        const id = g.assignedAdminId;
        if (!id) return [];
        return [{
          id,
          name: technicianName.get(id) ?? id,
          assigned: g._count._all,
          resolved: resolvedByAssignee.get(id) ?? 0,
          averageResolutionMinutes: resolutionByAssignee.get(id) ?? null,
        }];
      }),
      performance: {
        averageResolutionMinutes,
        resolutionMetrics,
        openBacklog: openCount + inProgressCount,
        overdue,
        reopened,
        sla: {
          responseCompliant: { compliant: responseCompliant, total: responseEligible, percent: responseEligible ? Math.round(responseCompliant * 1000 / responseEligible) / 10 : null },
          resolutionCompliant: { compliant: resolutionCompliant, total: resolutionEligible, percent: resolutionEligible ? Math.round(resolutionCompliant * 1000 / resolutionEligible) / 10 : null },
        },
      },
    };
  }

  async table(query: TicketAnalyticsTableDto, actor: AuthenticatedUser) {
    const baseWhere = this.where(query, actor);
    const search = query.search?.trim();
    const where: Prisma.TicketWhereInput = search
      ? {
          AND: [
            baseWhere,
            {
              OR: [
                { title: { contains: search, mode: "insensitive" } },
                { requesterName: { contains: search, mode: "insensitive" } },
                { assignedAdminName: { contains: search, mode: "insensitive" } },
              ],
            },
          ],
        }
      : baseWhere;
    const skip = (query.page - 1) * query.pageSize;
    const [total, items] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        skip,
        take: query.pageSize,
        orderBy: { [query.sortBy]: query.sortOrder },
        select: {
          id: true, ticketNumber: true, title: true, status: true, priority: true, category: true,
          branch: true, assignedAdminName: true, createdAt: true, resolvedAt: true,
          waitingUserDurationMs: true, resolutionDueAt: true, reopenCount: true,
        },
      }),
    ]);
    return {
      items: items.map((item) => ({ ...item, status: visibleStatus(item.status) })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async exportCsv(query: TicketAnalyticsTableDto, actor: AuthenticatedUser) {
    const tableQuery = { ...query, page: 1, pageSize: EXPORT_LIMIT };
    const result = await this.table(tableQuery, actor);
    const escape = (value: unknown) => {
      let text = value == null ? "" : String(value);
      if (/^[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const header = ["رقم التذكرة", "الموضوع", "الحالة", "الأولوية", "الفئة", "الفرع", "الفني", "تاريخ الإنشاء"];
    const rows = result.items.map((t) => [t.ticketNumber, t.title, t.status, t.priority, t.category, t.branch, t.assignedAdminName ?? "", t.createdAt.toISOString()]);
    return "\ufeff" + [header, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
  }
}
