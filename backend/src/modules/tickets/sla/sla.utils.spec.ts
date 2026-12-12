import { TicketStatus } from "@prisma/client";
import { addMinutes, computeDueDates, isReopenTransition, metResolutionSla, metResponseSla, overdueMinutes } from "./sla.utils";

describe("ticket SLA utilities", () => {
  const anchor = new Date("2026-12-12T10:00:00.000Z");

  it("adds response and resolution targets plus waiting time", () => {
    const due = computeDueDates(anchor, { responseMinutes: 60, resolutionMinutes: 480 }, 30 * 60_000);
    expect(due.responseDueAt).toEqual(addMinutes(anchor, 60));
    expect(due.resolutionDueAt).toEqual(new Date(addMinutes(anchor, 480).getTime() + 30 * 60_000));
  });

  it("detects reopen transitions and terminal states", () => {
    expect(isReopenTransition(TicketStatus.RESOLVED, TicketStatus.OPEN)).toBe(true);
    expect(isReopenTransition(TicketStatus.CLOSED, TicketStatus.IN_PROGRESS)).toBe(true);
    expect(isReopenTransition(TicketStatus.OPEN, TicketStatus.RESOLVED)).toBe(false);
  });

  it("calculates overdue and SLA compliance", () => {
    const dueAt = new Date(anchor.getTime() + 60_000);
    expect(overdueMinutes({ status: TicketStatus.OPEN, resolutionDueAt: dueAt }, new Date(dueAt.getTime() + 15 * 60_000))).toBe(15);
    expect(overdueMinutes({ status: TicketStatus.RESOLVED, resolutionDueAt: dueAt }, new Date(dueAt.getTime() + 15 * 60_000))).toBeNull();
    expect(metResponseSla(dueAt, dueAt)).toBe(true);
    expect(metResolutionSla(new Date(dueAt.getTime() + 1), dueAt)).toBe(false);
  });
});
