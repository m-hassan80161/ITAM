import { ForbiddenException } from "@nestjs/common";
import { TicketStatus, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { TicketsService } from "./tickets.service";
import { TicketQueryDto } from "./dto/ticket-query.dto";
import { LogsService } from "../logs/logs.service";
import { SlaService } from "./sla/sla.service";
import { TicketResolutionMetricsService } from "./analytics/ticket-resolution-metrics.service";
import { UpdateTicketDto } from "./dto/update-ticket.dto";

describe("TicketsService branch-aware ticket flow", () => {
  let service: TicketsService;
  let findMany: jest.Mock;
  let findBranchMany: jest.Mock;
  let findBranch: jest.Mock;
  let findTicket: jest.Mock;
  let updateTicket: jest.Mock;
  let findAdmin: jest.Mock;
  let findPendingTransfer: jest.Mock;
  let findTransfer: jest.Mock;
  let findProgress: jest.Mock;
  let createProgress: jest.Mock;
  let transaction: jest.Mock;

  const manager: AuthenticatedUser = {
    id: "manager-1",
    username: "manager",
    fullName: "Manager",
    phone: null,
    department: null,
    role: UserRole.MANAGER,
    branch: null,
    managedBranches: ["Old branch"],
  };
  const admin: AuthenticatedUser = {
    ...manager,
    id: "admin-1",
    username: "admin",
    fullName: "Admin",
    role: UserRole.ADMIN,
    branch: "Old branch",
    managedBranches: [],
  };

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);
    findBranchMany = jest.fn().mockResolvedValue([{ name: "New branch" }, { name: "Old branch" }]);
    findBranch = jest.fn().mockResolvedValue({ name: "New branch" });
    findTicket = jest.fn();
    updateTicket = jest.fn();
    findAdmin = jest.fn();
    findPendingTransfer = jest.fn().mockResolvedValue(null);
    findTransfer = jest.fn();
    findProgress = jest.fn().mockResolvedValue([]);
    createProgress = jest.fn();
    transaction = jest.fn((operation: unknown) => {
      if (typeof operation === "function") {
        return (operation as (tx: unknown) => Promise<unknown>)({
          ticketTransferRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
          ticket: { update: updateTicket },
          applicationLog: { create: jest.fn().mockResolvedValue({}) },
        });
      }
      return Promise.all(operation as Promise<unknown>[]);
    });
    const prisma = {
      ticket: {
        findUnique: findTicket,
        findMany,
        count: jest.fn().mockResolvedValue(0),
        update: updateTicket,
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      branch: {
        findMany: findBranchMany,
        findUnique: findBranch,
      },
      adminAccount: { findUnique: findAdmin },
      ticketTransferRequest: { findFirst: findPendingTransfer, findUnique: findTransfer },
      ticketProgressUpdate: {
        findMany: findProgress,
        count: jest.fn().mockResolvedValue(0),
        create: createProgress,
      },
      $transaction: transaction,
    };
    service = new TicketsService(
      prisma as unknown as PrismaService,
      {
        audit: jest.fn().mockResolvedValue(undefined),
        safeRecord: jest.fn().mockResolvedValue(undefined),
      } as unknown as LogsService,
      { dueDates: jest.fn().mockResolvedValue({}) } as unknown as SlaService,
      { summarize: jest.fn().mockResolvedValue({ net: { averageMinutes: null } }) } as unknown as TicketResolutionMetricsService,
    );
  });

  it("allows managers to list tickets from a branch outside their assigned list", async () => {
    await service.listBranchTickets(manager, "New branch", {} as TicketQueryDto);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([expect.objectContaining({ branch: "New branch" })]),
      }),
    }));
  });

  it("lets administrators inspect all tickets in the selected branch", async () => {
    await service.listBranchTickets(admin, "New branch", {} as TicketQueryDto);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([expect.objectContaining({ branch: "New branch" })]),
      }),
    }));
  });

  it("lists unassigned open tickets across branches for support staff with branch filtering", async () => {
    await service.listOpenQueue(manager, {
      branch: "New branch",
      skip: 0,
      take: 10,
    } as TicketQueryDto);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([
          { status: TicketStatus.OPEN, assignedAdminId: null },
          { branch: "New branch" },
          { NOT: { transferRequests: { some: { status: "PENDING" } } } },
        ]),
      }),
      skip: 0,
      take: 10,
    }));
  });

  it("does not allow employees to read private progress updates", async () => {
    await expect(service.listProgressUpdates(
      { ...manager, role: UserRole.EMPLOYEE },
      "ticket-1",
      { skip: 0, take: 10 },
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("does not allow employees to add private progress updates", async () => {
    await expect(service.addProgressUpdate(
      { ...manager, role: UserRole.EMPLOYEE },
      "ticket-1",
      { content: "private step" },
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("records progress text and author details for support staff", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      branch: "New branch",
      assignedAdminId: "other-admin",
    });
    createProgress.mockResolvedValue({ id: "progress-1", content: "Step one" });

    await service.addProgressUpdate(manager, "ticket-1", { content: "  Step one  " });

    expect(createProgress).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ticketId: "ticket-1",
        authorId: manager.id,
        authorName: manager.fullName,
        content: "Step one",
      }),
    });
  });

  it("allows another admin to read progress for a ticket assigned in a different branch", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      branch: "New branch",
      assignedAdminId: "other-admin",
    });
    await service.listProgressUpdates(admin, "ticket-1", { skip: 0, take: 10 });
    expect(findProgress).toHaveBeenCalledWith(expect.objectContaining({
      where: { ticketId: "ticket-1" },
      skip: 0,
      take: 10,
    }));
  });

  it("records the actor and each reopen transition without overwriting prior history", async () => {
    const original = {
      id: "ticket-1",
      title: "Test ticket",
      description: "Details",
      category: "OTHER",
      priority: "MEDIUM",
      status: TicketStatus.RESOLVED,
      requesterId: "employee-1",
      branch: "Old branch",
      assignedAdminId: "admin-1",
      remoteSupportType: null,
      remoteSupportId: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      resolvedAt: new Date("2026-01-01T01:00:00.000Z"),
      closedAt: null,
      waitingUserStartedAt: null,
      waitingUserDurationMs: 0,
      resolutionDueAt: new Date("2026-01-01T02:00:00.000Z"),
      firstRespondedAt: new Date("2026-01-01T00:10:00.000Z"),
      lastReopenedAt: null,
    };
    findTicket.mockResolvedValue(original);
    updateTicket.mockResolvedValue({ ...original, status: TicketStatus.OPEN });

    await service.updateTicket(manager, "ticket-1", { status: TicketStatus.OPEN } as UpdateTicketDto);

    const updateData = updateTicket.mock.calls[0][0].data;
    expect(updateData.statusHistory.create).toMatchObject({
      fromStatus: TicketStatus.RESOLVED,
      toStatus: TicketStatus.OPEN,
      changedById: manager.id,
      changedByName: manager.fullName,
      isReopen: true,
    });
    expect(updateData.reopenCount).toEqual({ increment: 1 });
    expect(updateData.lastReopenedAt).toBeInstanceOf(Date);
    expect(updateData.resolvedAt).toBeNull();
  });

  it("uses the final status transition timestamp as the resolution timestamp", async () => {
    const original = {
      id: "ticket-2",
      title: "Test ticket",
      description: "Details",
      category: "OTHER",
      priority: "MEDIUM",
      status: TicketStatus.OPEN,
      requesterId: "employee-1",
      branch: "North",
      assignedAdminId: manager.id,
      remoteSupportType: null,
      remoteSupportId: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      resolvedAt: null,
      closedAt: null,
      waitingUserStartedAt: null,
      waitingUserDurationMs: 0,
      resolutionDueAt: new Date("2026-01-01T02:00:00.000Z"),
      firstRespondedAt: null,
      lastReopenedAt: null,
    };
    findTicket.mockResolvedValue(original);
    updateTicket.mockImplementation(async ({ data }) => ({ ...original, ...data }));

    await service.updateTicket(manager, "ticket-2", { status: TicketStatus.RESOLVED } as UpdateTicketDto);

    const updateData = updateTicket.mock.calls[0][0].data;
    expect(updateData.statusHistory.create.changedById).toBe(manager.id);
    expect(updateData.resolvedAt).toEqual(updateData.statusHistory.create.changedAt);
  });

  it("moves a claimed ticket to the claiming administrator's branch", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      status: TicketStatus.OPEN,
      branch: "New branch",
      assignedAdminId: null,
      assignedAt: null,
    });

    findAdmin.mockResolvedValue({
      id: admin.id,
      username: admin.username,
      fullName: admin.fullName,
      role: UserRole.ADMIN,
      branch: admin.branch,
      isActive: true,
    });
    updateTicket.mockResolvedValue({ id: "ticket-1" });

    await service.assignTicket(admin, "ticket-1", { assignedAdminId: admin.id });

    expect(updateTicket).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        branch: admin.branch,
        assignedAdminId: admin.id,
        status: TicketStatus.IN_PROGRESS,
        statusHistory: {
          create: expect.objectContaining({
            fromStatus: TicketStatus.OPEN,
            toStatus: TicketStatus.IN_PROGRESS,
            changedById: admin.id,
            changedByName: admin.fullName,
          }),
        },
      }),
    }));
  });

  it("moves a manager-assigned ticket when the receiving admin accepts it", async () => {
    const assignedTicketUpdate = jest.fn().mockResolvedValue({});
    updateTicket = assignedTicketUpdate;
    findTransfer.mockResolvedValue({
      id: "transfer-1",
      ticketId: "ticket-1",
      targetAdminId: admin.id,
      status: "PENDING",
      requestedByAdminId: manager.id,
      ticket: {
        id: "ticket-1",
        branch: "New branch",
        status: TicketStatus.OPEN,
      },
    });

    await service.respondToTransfer(admin, "transfer-1", true);

    expect(assignedTicketUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "ticket-1" },
      data: expect.objectContaining({
        branch: admin.branch,
        assignedAdminId: admin.id,
        status: TicketStatus.IN_PROGRESS,
        statusHistory: {
          create: expect.objectContaining({
            fromStatus: TicketStatus.OPEN,
            toStatus: TicketStatus.IN_PROGRESS,
            changedById: admin.id,
            changedByName: admin.fullName,
          }),
        },
      }),
    }));
  });

  it("returns the caller's closed-ticket history across branches", async () => {
    await service.listBranchTickets(admin, "New branch", {
      branch: "New branch",
      closed: true,
      personalHistory: true,
    } as TicketQueryDto);

    const query = findMany.mock.calls[0][0];
    expect(query.where.AND).toEqual(expect.arrayContaining([
      { resolvedById: admin.id },
      { status: { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] } },
    ]));
    expect(query.where.AND).not.toContainEqual({ branch: "New branch" });
  });

  it("provides branch choices to all support roles", async () => {
    await expect(service.listTicketBranches(manager)).resolves.toEqual([
      { name: "New branch" },
      { name: "Old branch" },
    ]);
    await expect(service.listTicketBranches({
      ...manager,
      role: UserRole.SUPER_ADMIN,
    })).resolves.toEqual([
      { name: "New branch" },
      { name: "Old branch" },
    ]);
    await expect(service.listTicketBranches({
      ...manager,
      role: UserRole.EMPLOYEE,
    })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
