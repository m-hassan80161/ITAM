import { Prisma, TicketStatus, UserRole } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../../auth/authenticated-user";
import { TicketAccessService } from "../ticket-access.service";
import { TicketAnalyticsService } from "./ticket-analytics.service";
import { TicketResolutionMetricsService } from "./ticket-resolution-metrics.service";

describe("TicketAnalyticsService", () => {
  it("aggregates SLA compliance in PostgreSQL without truncating large result sets", async () => {
    const rawQuery = jest.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ eligible: 150_001n, compliant: 150_000n }])
      .mockResolvedValueOnce([{ eligible: 200_001n, compliant: 100_000n }]);
    const countTickets = jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
      const parts = Array.isArray(where?.AND) ? (where.AND as Record<string, unknown>[]) : [where];
      const last = (parts[parts.length - 1] ?? {}) as Record<string, unknown>;
      const status = last.status as { in?: unknown[] } | undefined;
      if (status && typeof status === "object" && Array.isArray(status.in) && status.in.length === 0) {
        return 0;
      }
      if (where.resolutionDueAt || last.resolutionDueAt || last.reopenCount) return 0;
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
    const access = {
      visibilityWhere: jest.fn(() => ({})),
      scopePredicate: jest.fn(() => Prisma.sql`TRUE`),
    };
    const service = new TicketAnalyticsService(
      prisma as unknown as PrismaService,
      resolutionMetrics as unknown as TicketResolutionMetricsService,
      access as unknown as TicketAccessService,
    );
    const actor: AuthenticatedUser = {
      id: "super-1",
      username: "super",
      fullName: "Super Admin",
      phone: null,
      department: null,
      role: UserRole.SUPER_ADMIN,
      branch: null,
      managedBranches: [],
      permissions: [],
    };

    const result = await service.summary({ status: TicketStatus.CLOSED }, actor);

    expect(result.performance.sla).toEqual({
      responseCompliant: { compliant: 150_000, total: 150_001, percent: 100 },
      resolutionCompliant: { compliant: 100_000, total: 200_001, percent: 50 },
    });
    expect(result.kpis).toMatchObject({
      total: 150_001,
      open: 0,
      inProgress: 0,
      waitingUser: 0,
      resolved: 0,
      closed: 150_001,
      overdue: 0,
    });
    expect(findMany).not.toHaveBeenCalled();
    expect(countTickets).not.toHaveBeenCalledWith({
      where: expect.objectContaining({ status: TicketStatus.OPEN }),
    });
    expect(rawQuery.mock.calls[1][0].values).toContain(TicketStatus.CLOSED);
    expect(rawQuery.mock.calls[2][0].values).toContain(TicketStatus.CLOSED);
  });
});
