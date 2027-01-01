import { TicketStatus } from "@prisma/client";

// RESOLVED is a legacy alias of CLOSED kept for historical rows.
const TERMINAL: TicketStatus[] = [TicketStatus.RESOLVED, TicketStatus.CLOSED];
const MINUTE_MS = 60_000;

export const isTerminalStatus = (status: TicketStatus) => TERMINAL.includes(status);

// A reopen is a move from a terminal status back to an active one.
export const isReopenTransition = (from: TicketStatus, to: TicketStatus) =>
  isTerminalStatus(from) && !isTerminalStatus(to);

export const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE_MS);

export interface SlaTargetMinutes {
  responseMinutes: number;
  resolutionMinutes: number;
}

// anchor is createdAt, or lastReopenedAt for a reopened ticket; waitingMs extends only the resolution deadline.
export function computeDueDates(anchor: Date, target: SlaTargetMinutes, waitingMs = 0) {
  return {
    responseDueAt: addMinutes(anchor, target.responseMinutes),
    resolutionDueAt: new Date(addMinutes(anchor, target.resolutionMinutes).getTime() + Math.max(0, waitingMs)),
  };
}

export function overdueMinutes(
  ticket: { status: TicketStatus; resolutionDueAt: Date | null },
  now: Date,
): number | null {
  if (isTerminalStatus(ticket.status) || !ticket.resolutionDueAt) return null;
  const diff = now.getTime() - ticket.resolutionDueAt.getTime();
  return diff > 0 ? Math.floor(diff / MINUTE_MS) : null;
}

export const metResolutionSla = (resolvedAt: Date, dueAt: Date) => resolvedAt.getTime() <= dueAt.getTime();
export const metResponseSla = (respondedAt: Date, dueAt: Date) => respondedAt.getTime() <= dueAt.getTime();
