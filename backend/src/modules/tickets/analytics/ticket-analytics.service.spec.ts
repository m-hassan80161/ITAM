import { TicketStatus } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { TicketAnalyticsService } from "./ticket-analytics.service";
import { TicketResolutionMetricsService } from "./ticket-resolution-metrics.service";

describe("TicketAnalyticsService", () => {
  it("aggregates SLA compliance in PostgreSQL without truncating large result sets", async () => {
    const rawQuery = jest.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ eligible: 150_001n, compliant: 150_000n }])
      .mockResolvedValueOnce([{ eligible: 200_001n, compliant: 100_000n }]);
    const countTickets = jest.fn(async ({ where }: { where: { status?: unknown } }) => {
      if (where.status === TicketStatus.RESOLVED) return 150_001;
      if (
        where.status &&
        typeof where.status === "object" &&
        "in" in where.status &&
        Array.isArray(where.status.in) &&
        where.status.in.length === 0
      ) return 0;
      return 150_001;
    });
    const findMany = jest.fn();
    const prisma = {
      $queryRaw: rawQuery,
      ticket: {
        count: countTickets,
        groupBy: jest.fn(async () => []),
        findMany,
      },
      adminAccount: { findMany: jest.fn(async () => []) },
    };
    const resolutionMetrics = {
      summarize: jest.fn(async () => ({ net: { averageMinutes: null } })),
      summarizeByAssignee: jest.fn(async () => []),
    };
    const service = new TicketAnalyticsService(
      prisma as unknown as PrismaService,
      resolutionMetrics as unknown as TicketResolutionMetricsService,
    );

    const result = await service.summary({ status: TicketStatus.RESOLVED });

    expect(result.performance.sla).toEqual({
      responseCompliant: { compliant: 150_000, total: 150_001, percent: 100 },
      resolutionCompliant: { compliant: 100_000, total: 200_001, percent: 50 },
    });
    expect(result.kpis).toMatchObject({
      total: 150_001,
      open: 0,
      inProgress: 0,
      waitingUser: 0,
      resolved: 150_001,
      closed: 0,
      overdue: 0,
    });
    expect(findMany).not.toHaveBeenCalled();
    expect(countTickets).not.toHaveBeenCalledWith({
      where: expect.objectContaining({ status: TicketStatus.OPEN }),
    });
    expect(rawQuery.mock.calls[1][0].values).toContain(TicketStatus.RESOLVED);
    expect(rawQuery.mock.calls[2][0].values).toContain(TicketStatus.RESOLVED);
  });
});
