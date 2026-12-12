import { TicketStatus } from "@prisma/client";
import {
  calculateTicketResolution,
  ResolutionTicketRecord,
  summarizeResolutionDurations,
  utcDateRange,
} from "./resolution-metrics.utils";

const createdAt = new Date("2026-01-01T00:00:00.000Z");
const at = (hours: number) => new Date(createdAt.getTime() + hours * 60 * 60_000);

function ticket(
  overrides: Partial<ResolutionTicketRecord> = {},
): ResolutionTicketRecord {
  const resolvedAt = overrides.resolvedAt === undefined ? at(1) : overrides.resolvedAt;
  const eventResolvedAt = resolvedAt ?? at(1);
  return {
    id: "ticket-1",
    status: TicketStatus.RESOLVED,
    createdAt,
    resolvedAt,
    waitingUserDurationMs: 0,
    statusHistory: overrides.statusHistory ?? [
      { toStatus: TicketStatus.OPEN, changedAt: createdAt, isBackfill: false },
      { toStatus: TicketStatus.RESOLVED, changedAt: eventResolvedAt, isBackfill: false },
    ],
    ...overrides,
  };
}

describe("ticket resolution metrics", () => {
  it("uses resolvedAt for normal and long-running gross and net durations", () => {
    const normal = calculateTicketResolution(ticket());
    const long = calculateTicketResolution(ticket({ resolvedAt: at(72) }));

    expect(normal).toMatchObject({
      kind: "included",
      value: { grossDurationMs: 60 * 60_000, netDurationMs: 60 * 60_000, historyComplete: true },
    });
    expect(long).toMatchObject({
      kind: "included",
      value: { grossDurationMs: 72 * 60 * 60_000, netDurationMs: 72 * 60 * 60_000 },
    });
  });

  it("subtracts Waiting for User time from active resolution time", () => {
    const result = calculateTicketResolution(ticket({
      resolvedAt: at(3),
      statusHistory: [
        { toStatus: TicketStatus.OPEN, changedAt: createdAt, isBackfill: false },
        { toStatus: TicketStatus.WAITING_USER, changedAt: at(1), isBackfill: false },
        { toStatus: TicketStatus.IN_PROGRESS, changedAt: at(2), isBackfill: false },
        { toStatus: TicketStatus.RESOLVED, changedAt: at(3), isBackfill: false },
      ],
    }));

    expect(result).toMatchObject({
      kind: "included",
      value: { grossDurationMs: 3 * 60 * 60_000, netDurationMs: 2 * 60 * 60_000 },
    });
  });

  it("adds active work across reopened cycles without counting resolved pauses twice", () => {
    const result = calculateTicketResolution(ticket({
      resolvedAt: at(5),
      statusHistory: [
        { toStatus: TicketStatus.OPEN, changedAt: createdAt, isBackfill: false },
        { toStatus: TicketStatus.RESOLVED, changedAt: at(1), isBackfill: false },
        { toStatus: TicketStatus.IN_PROGRESS, changedAt: at(2), isBackfill: false },
        { toStatus: TicketStatus.CLOSED, changedAt: at(3), isBackfill: false },
        { toStatus: TicketStatus.OPEN, changedAt: at(4), isBackfill: false },
        { toStatus: TicketStatus.RESOLVED, changedAt: at(5), isBackfill: false },
      ],
    }));

    expect(result).toMatchObject({
      kind: "included",
      value: { grossDurationMs: 5 * 60 * 60_000, netDurationMs: 3 * 60 * 60_000 },
    });
  });

  it("supports multiple reopenings and transitions between active statuses", () => {
    const result = calculateTicketResolution(ticket({
      resolvedAt: at(8),
      statusHistory: [
        { toStatus: TicketStatus.OPEN, changedAt: createdAt, isBackfill: false },
        { toStatus: TicketStatus.IN_PROGRESS, changedAt: at(1), isBackfill: false },
        { toStatus: TicketStatus.RESOLVED, changedAt: at(2), isBackfill: false },
        { toStatus: TicketStatus.OPEN, changedAt: at(3), isBackfill: false },
        { toStatus: TicketStatus.RESOLVED, changedAt: at(4), isBackfill: false },
        { toStatus: TicketStatus.IN_PROGRESS, changedAt: at(6), isBackfill: false },
        { toStatus: TicketStatus.RESOLVED, changedAt: at(8), isBackfill: false },
      ],
    }));

    expect(result).toMatchObject({
      kind: "included",
      value: { grossDurationMs: 8 * 60 * 60_000, netDurationMs: 5 * 60 * 60_000 },
    });
  });

  it("excludes missing and inconsistent resolution timestamps without substituting updatedAt", () => {
    expect(calculateTicketResolution(ticket({ resolvedAt: null })).kind).toBe("missing-resolution");
    expect(calculateTicketResolution(ticket({ resolvedAt: new Date(createdAt.getTime() - 1) })).kind)
      .toBe("invalid-timestamps");
    expect(calculateTicketResolution(ticket({ status: TicketStatus.OPEN })).kind).toBe("not-terminal");
  });

  it("uses stored waiting duration and marks backfilled history as an estimate", () => {
    const result = calculateTicketResolution(ticket({
      waitingUserDurationMs: 15 * 60_000,
      statusHistory: [
        { toStatus: TicketStatus.OPEN, changedAt: createdAt, isBackfill: true },
        { toStatus: TicketStatus.RESOLVED, changedAt: at(1), isBackfill: true },
      ],
    }));

    expect(result).toMatchObject({
      kind: "included",
      value: { grossDurationMs: 60 * 60_000, netDurationMs: 45 * 60_000, historyComplete: false },
    });
  });

  it("uses the historical estimate when a final resolution transition is missing", () => {
    const result = calculateTicketResolution(ticket({
      waitingUserDurationMs: 10 * 60_000,
      statusHistory: [{ toStatus: TicketStatus.OPEN, changedAt: createdAt, isBackfill: false }],
    }));

    expect(result).toMatchObject({
      kind: "included",
      value: { netDurationMs: 50 * 60_000, historyComplete: false },
    });
  });

  it("calculates precise averages and medians independently for Gross and Net", () => {
    const first = calculateTicketResolution(ticket());
    const second = calculateTicketResolution(ticket({ id: "ticket-2", resolvedAt: at(3) }));
    if (first.kind !== "included" || second.kind !== "included") throw new Error("Fixture should be included");

    const result = summarizeResolutionDurations([first.value, second.value], {
      missingResolvedAt: 1,
      invalidTimestamps: 2,
    });
    expect(result.includedCount).toBe(2);
    expect(result.excludedMissingResolvedAtCount).toBe(1);
    expect(result.excludedInvalidTimestampCount).toBe(2);
    expect(result.gross.averageMinutes).toBe(120);
    expect(result.gross.medianMinutes).toBe(120);
    expect(result.net.averageMinutes).toBe(120);
    expect(result.net.medianMinutes).toBe(120);
  });

  it("normalizes date-only range bounds as UTC and keeps timestamp bounds exact", () => {
    expect(utcDateRange("2026-03-08", "2026-03-08")).toEqual({
      gte: new Date("2026-03-08T00:00:00.000Z"),
      lt: new Date("2026-03-09T00:00:00.000Z"),
    });
    expect(utcDateRange("2026-03-08T10:00:00.000Z", "2026-03-08T12:00:00.000Z")).toEqual({
      gte: new Date("2026-03-08T10:00:00.000Z"),
      lte: new Date("2026-03-08T12:00:00.000Z"),
    });
  });
});
