import { TicketStatus } from "@prisma/client";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { TicketResolutionMetricsService } from "./ticket-resolution-metrics.service";

describe("TicketResolutionMetricsService", () => {
  let queryRaw: jest.Mock;
  let service: TicketResolutionMetricsService;

  beforeEach(() => {
    queryRaw = jest.fn().mockResolvedValue([{
      includedCount: 12n,
      excludedMissingResolvedAtCount: 7n,
      excludedInvalidTimestampCount: 0n,
      historyCompleteCount: 0n,
      historyEstimatedCount: 12n,
      grossAverageMinutes: 12_809.379131944444,
      grossMedianMinutes: 18_655,
      netAverageMinutes: 12_808.77484027778,
      netMedianMinutes: 18_654,
    }]);
    service = new TicketResolutionMetricsService({
      $queryRaw: queryRaw,
    } as unknown as PrismaService);
  });

  it("returns precise shared Gross/Net statistics and exclusion counts", async () => {
    const result = await service.summarize({ from: "2026-01-01", to: "2026-01-31" });

    expect(result).toEqual({
      includedCount: 12,
      excludedMissingResolvedAtCount: 7,
      excludedInvalidTimestampCount: 0,
      historyCompleteCount: 0,
      historyEstimatedCount: 12,
      gross: { averageMinutes: 12_809.379131944444, medianMinutes: 18_655 },
      net: { averageMinutes: 12_808.77484027778, medianMinutes: 18_654 },
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
    const query = queryRaw.mock.calls[0][0];
    expect(query.sql).toContain('t."resolvedAt"');
    expect(query.sql).toContain('"isBackfill"');
    expect(query.sql).toContain("has_final_resolution_event");
    expect(query.sql).toContain("PERCENTILE_CONT");
  });

  it("does not include terminal-time metrics when the selected status excludes resolved tickets", async () => {
    const result = await service.summarize({ status: TicketStatus.OPEN });

    expect(result).toEqual({
      includedCount: 0,
      excludedMissingResolvedAtCount: 0,
      excludedInvalidTimestampCount: 0,
      historyCompleteCount: 0,
      historyEstimatedCount: 0,
      gross: { averageMinutes: null, medianMinutes: null },
      net: { averageMinutes: null, medianMinutes: null },
    });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("applies a selected terminal status to resolution statistics", async () => {
    await service.summarize({ status: TicketStatus.CLOSED });

    expect(queryRaw.mock.calls[0][0].sql).toContain('t."status" =');
  });

  it("returns grouped resolution metrics for technicians with a single aggregate query", async () => {
    queryRaw.mockResolvedValueOnce([
      {
        assignedAdminId: "admin-1",
        includedCount: 2n,
        excludedMissingResolvedAtCount: 0n,
        excludedInvalidTimestampCount: 0n,
        historyCompleteCount: 2n,
        historyEstimatedCount: 0n,
        grossAverageMinutes: 60,
        grossMedianMinutes: 60,
        netAverageMinutes: 45,
        netMedianMinutes: 45,
      },
    ]);

    const result = await service.summarizeByAssignee({ branch: "North" });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      assignedAdminId: "admin-1",
      includedCount: 2,
      gross: { averageMinutes: 60, medianMinutes: 60 },
      net: { averageMinutes: 45, medianMinutes: 45 },
    });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });
});
