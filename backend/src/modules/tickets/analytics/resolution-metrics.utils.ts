import { BadRequestException } from "@nestjs/common";
import { TicketStatus } from "@prisma/client";

// RESOLVED is a legacy alias of CLOSED kept for historical rows.
const TERMINAL_STATUSES = new Set<TicketStatus>([
  TicketStatus.RESOLVED,
  TicketStatus.CLOSED,
]);
const ACTIVE_STATUSES = new Set<TicketStatus>([
  TicketStatus.OPEN,
  TicketStatus.IN_PROGRESS,
]);
const MINUTE_MS = 60_000;

export interface ResolutionStatusEvent {
  toStatus: TicketStatus;
  changedAt: Date;
  isBackfill: boolean;
}

export interface ResolutionTicketRecord {
  id: string;
  status: TicketStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  waitingUserDurationMs: number;
  statusHistory: ResolutionStatusEvent[];
}

export interface TicketResolutionDuration {
  ticketId: string;
  grossDurationMs: number;
  netDurationMs: number;
  historyComplete: boolean;
}

export type ResolutionTicketResult =
  | { kind: "included"; value: TicketResolutionDuration }
  | { kind: "missing-resolution" }
  | { kind: "invalid-timestamps" }
  | { kind: "not-terminal" };

export function calculateTicketResolution(
  ticket: ResolutionTicketRecord,
): ResolutionTicketResult {
  if (!TERMINAL_STATUSES.has(ticket.status)) return { kind: "not-terminal" };
  if (!ticket.resolvedAt) return { kind: "missing-resolution" };

  const createdMs = ticket.createdAt.getTime();
  const resolvedMs = ticket.resolvedAt.getTime();
  if (
    !Number.isFinite(createdMs) ||
    !Number.isFinite(resolvedMs) ||
    resolvedMs < createdMs ||
    !Number.isFinite(ticket.waitingUserDurationMs)
  ) {
    return { kind: "invalid-timestamps" };
  }

  const events = [...ticket.statusHistory].sort(
    (left, right) => left.changedAt.getTime() - right.changedAt.getTime(),
  );
  const hasFinalResolutionEvent = events.some(
    (event) =>
      TERMINAL_STATUSES.has(event.toStatus) &&
      event.changedAt.getTime() === resolvedMs,
  );
  const historyComplete =
    events.length > 0 &&
    hasFinalResolutionEvent &&
    events.every(
      (event) =>
        Number.isFinite(event.changedAt.getTime()) &&
        event.changedAt.getTime() >= createdMs &&
        !event.isBackfill,
    ) &&
    events[0].changedAt.getTime() === createdMs;

  const grossDurationMs = resolvedMs - createdMs;
  let netDurationMs: number;
  if (historyComplete) {
    netDurationMs = events.reduce((duration, event, index) => {
      if (!ACTIVE_STATUSES.has(event.toStatus)) return duration;

      const start = Math.max(createdMs, event.changedAt.getTime());
      const next = events[index + 1]?.changedAt.getTime() ?? resolvedMs;
      const end = Math.min(resolvedMs, next);
      return duration + Math.max(0, end - start);
    }, 0);
  } else {
    netDurationMs = Math.max(
      0,
      grossDurationMs - Math.max(0, ticket.waitingUserDurationMs),
    );
  }

  return {
    kind: "included",
    value: {
      ticketId: ticket.id,
      grossDurationMs,
      netDurationMs,
      historyComplete,
    },
  };
}

export function summarizeResolutionDurations(
  durations: TicketResolutionDuration[],
  excluded: { missingResolvedAt: number; invalidTimestamps: number },
) {
  const average = (values: number[]) =>
    values.length ? values.reduce((sum, value) => sum + value, 0) / values.length / MINUTE_MS : null;
  const median = (values: number[]) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const medianMs =
      sorted.length % 2 === 0
        ? (sorted[middle - 1] + sorted[middle]) / 2
        : sorted[middle];
    return medianMs / MINUTE_MS;
  };

  const gross = durations.map((item) => item.grossDurationMs);
  const net = durations.map((item) => item.netDurationMs);
  return {
    includedCount: durations.length,
    excludedMissingResolvedAtCount: excluded.missingResolvedAt,
    excludedInvalidTimestampCount: excluded.invalidTimestamps,
    historyCompleteCount: durations.filter((item) => item.historyComplete).length,
    historyEstimatedCount: durations.filter((item) => !item.historyComplete).length,
    gross: { averageMinutes: average(gross), medianMinutes: median(gross) },
    net: { averageMinutes: average(net), medianMinutes: median(net) },
  };
}

export function utcDateRange(
  from?: string,
  to?: string,
): { gte?: Date; lt?: Date; lte?: Date } {
  const start = parseDateBound(from);
  const end = parseDateBound(to);
  if ((from && !start) || (to && !end)) {
    throw new BadRequestException("Date range contains an invalid timestamp");
  }
  if (end && /^\d{4}-\d{2}-\d{2}$/.test(to ?? "")) {
    end.setUTCDate(end.getUTCDate() + 1);
    if (start && start.getTime() >= end.getTime()) {
      throw new BadRequestException("Date range start must be before its end");
    }
    return { ...(start ? { gte: start } : {}), lt: end };
  }
  if (start && end && start.getTime() > end.getTime()) {
    throw new BadRequestException("Date range start must not be after its end");
  }
  return {
    ...(start ? { gte: start } : {}),
    ...(end ? { lte: end } : {}),
  };
}

function parseDateBound(value?: string) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}
