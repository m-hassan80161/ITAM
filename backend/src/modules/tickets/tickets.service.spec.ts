import { ForbiddenException } from "@nestjs/common";
import {
  NotificationType,
  TicketAssignmentAction,
  TicketStatus,
  TicketTransferRequestStatus,
  UserRole,
} from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { TicketsService } from "./tickets.service";
import { TicketQueryDto } from "./dto/ticket-query.dto";
import { LogsService } from "../logs/logs.service";
import { SlaService } from "./sla/sla.service";
import { TicketResolutionMetricsService } from "./analytics/ticket-resolution-metrics.service";
import { UpdateTicketDto } from "./dto/update-ticket.dto";
import { TicketAccessService } from "./ticket-access.service";
import { NotificationsService } from "../notifications/notifications.service";

describe("TicketsService ownership and visibility flow", () => {
  let service: TicketsService;
  let findMany: jest.Mock;
  let findBranchMany: jest.Mock;
  let findBranch: jest.Mock;
  let findTicket: jest.Mock;
  let findTicketOrThrow: jest.Mock;
  let updateTicket: jest.Mock;
  let updateManyTickets: jest.Mock;
  let findAdmin: jest.Mock;
  let findAdminMany: jest.Mock;
  let findPendingTransfer: jest.Mock;
  let findManyTransfers: jest.Mock;
  let findTransfer: jest.Mock;
  let createAssignmentHistory: jest.Mock;
  let findProgress: jest.Mock;
  let createProgress: jest.Mock;
  let transaction: jest.Mock;
  let txTicketUpdateMany: jest.Mock;
  let txTicketOrThrow: jest.Mock;
  let txTransferUpdateMany: jest.Mock;
  let txHistoryCreate: jest.Mock;
  let notifications: { create: jest.Mock; createMany: jest.Mock };

  const manager: AuthenticatedUser = {
    id: "manager-1",
    username: "manager",
    fullName: "Manager",
    phone: null,
    department: null,
    role: UserRole.MANAGER,
    branch: null,
    managedBranches: ["Old branch"],
    permissions: [
      "dashboard.view", "tickets.view", "tickets.view_all", "tickets.view_assigned",
      "tickets.create", "tickets.edit", "tickets.assign", "tickets.approve",
      "tickets.comment", "tickets.progress", "tickets.export",
      "tickets.analytics.view", "tickets.analytics.export", "tickets.sla.manage",
    ],
  };
  const admin: AuthenticatedUser = {
    ...manager,
    id: "admin-1",
    username: "admin",
    fullName: "Admin",
    role: UserRole.ADMIN,
    branch: "Old branch",
    managedBranches: [],
    permissions: [
      "dashboard.view", "tickets.view", "tickets.view_assigned", "tickets.create",
      "tickets.edit", "tickets.assign", "tickets.approve", "tickets.comment",
      "tickets.progress", "tickets.export",
    ],
  };

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);
    findBranchMany = jest.fn().mockResolvedValue([{ name: "New branch" }, { name: "Old branch" }]);
    findBranch = jest.fn().mockResolvedValue({ name: "New branch" });
    findTicket = jest.fn();
    findTicketOrThrow = jest.fn().mockResolvedValue({
      id: "ticket-1",
      status: TicketStatus.OPEN,
      branch: "Old branch",
    });
    updateTicket = jest.fn();
    updateManyTickets = jest.fn().mockResolvedValue({ count: 1 });
    findAdmin = jest.fn();
    findAdminMany = jest.fn().mockResolvedValue([]);
    findPendingTransfer = jest.fn().mockResolvedValue(null);
    findManyTransfers = jest.fn().mockResolvedValue([]);
    findTransfer = jest.fn();
    createAssignmentHistory = jest.fn().mockResolvedValue({});
    findProgress = jest.fn().mockResolvedValue([]);
    createProgress = jest.fn();
    txTicketUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    txTicketOrThrow = jest.fn().mockResolvedValue({
      id: "ticket-1",
      status: TicketStatus.OPEN,
      branch: "Old branch",
    });
    txTransferUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    txHistoryCreate = jest.fn().mockResolvedValue({});
    notifications = {
      create: jest.fn().mockResolvedValue({}),
      createMany: jest.fn().mockResolvedValue(undefined),
    };
    transaction = jest.fn((operation: unknown) => {
      if (typeof operation === "function") {
        return (operation as (tx: unknown) => Promise<unknown>)({
          ticketTransferRequest: { updateMany: txTransferUpdateMany },
          ticket: {
            update: updateTicket,
            updateMany: txTicketUpdateMany,
            findUniqueOrThrow: txTicketOrThrow,
          },
          ticketAssignmentHistory: { create: txHistoryCreate },
          applicationLog: { create: jest.fn().mockResolvedValue({}) },
        });
      }
      return Promise.all(operation as Promise<unknown>[]);
    });
    const prisma = {
      ticket: {
        findUnique: findTicket,
        findUniqueOrThrow: findTicketOrThrow,
        findMany,
        count: jest.fn().mockResolvedValue(0),
        update: updateTicket,
        updateMany: updateManyTickets,
      },
      branch: {
        findMany: findBranchMany,
        findUnique: findBranch,
      },
      adminAccount: { findUnique: findAdmin, findMany: findAdminMany },
      ticketTransferRequest: {
        findFirst: findPendingTransfer,
        findMany: findManyTransfers,
        findUnique: findTransfer,
        count: jest.fn().mockResolvedValue(0),
      },
      ticketAssignmentHistory: {
        create: createAssignmentHistory,
        count: jest.fn().mockResolvedValue(0),
      },
      ticketProgressUpdate: {
        findMany: findProgress,
        count: jest.fn().mockResolvedValue(0),
        create: createProgress,
      },
      $transaction: transaction,
    };
    const prismaService = prisma as unknown as PrismaService;
    service = new TicketsService(
      prismaService,
      {
        audit: jest.fn().mockResolvedValue(undefined),
        safeRecord: jest.fn().mockResolvedValue(undefined),
      } as unknown as LogsService,
      { dueDates: jest.fn().mockResolvedValue({}) } as unknown as SlaService,
      {
        summarize: jest.fn().mockResolvedValue({ net: { averageMinutes: null } }),
        summarizeByAssignee: jest.fn().mockResolvedValue([]),
      } as unknown as TicketResolutionMetricsService,
      new TicketAccessService(prismaService),
      notifications as unknown as NotificationsService,
    );
  });

  it("rejects managers listing tickets from a branch outside their scope", async () => {
    await expect(
      service.listBranchTickets(manager, "New branch", {} as TicketQueryDto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("lets administrators inspect all tickets in the selected branch", async () => {
    await service.listBranchTickets(admin, "New branch", {} as TicketQueryDto);

    const query = findMany.mock.calls[0][0];
    expect(query.where.AND).toEqual(expect.arrayContaining([
      expect.objectContaining({ branch: "New branch" }),
      expect.objectContaining({ OR: expect.any(Array) }),
    ]));
  });

  it("scopes the open queue to unassigned employee-created tickets in the manager's branches", async () => {
    await service.listOpenQueue(manager, {
      branch: "New branch",
      skip: 0,
      take: 10,
    } as TicketQueryDto);

    const query = findMany.mock.calls[0][0];
    expect(query).toEqual(expect.objectContaining({ skip: 0, take: 10 }));
    expect(query.where.AND).toEqual(expect.arrayContaining([
      { branch: { in: ["Old branch"] } },
      expect.objectContaining({
        AND: expect.arrayContaining([
          { assignedAdminId: null },
          { status: { not: TicketStatus.CLOSED } },
          { branch: { in: ["Old branch"] } },
        ]),
      }),
      { status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] } },
      { branch: "New branch" },
      { NOT: { transferRequests: { some: { status: TicketTransferRequestStatus.PENDING } } } },
    ]));
  });

  it("does not allow employees to read private progress updates", async () => {
    await expect(service.listProgressUpdates(
      { ...manager, role: UserRole.EMPLOYEE, permissions: ["tickets.view", "tickets.view_assigned", "tickets.create", "tickets.comment"] },
      "ticket-1",
      { skip: 0, take: 10 },
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("does not allow employees to add private progress updates", async () => {
    await expect(service.addProgressUpdate(
      { ...manager, role: UserRole.EMPLOYEE, permissions: ["tickets.view", "tickets.view_assigned", "tickets.create", "tickets.comment"] },
      "ticket-1",
      { content: "private step" },
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("records progress text and author details for support staff in scope", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      branch: "Old branch",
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

  it("does not allow an administrator to read progress for another admin's ticket", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      branch: "Old branch",
      assignedAdminId: "other-admin",
    });
    await expect(
      service.listProgressUpdates(admin, "ticket-1", { skip: 0, take: 10 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findProgress).not.toHaveBeenCalled();
  });

  it("allows managers to read progress for tickets in their branches", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      branch: "Old branch",
      assignedAdminId: "other-admin",
    });
    await service.listProgressUpdates(manager, "ticket-1", { skip: 0, take: 10 });
    expect(findProgress).toHaveBeenCalledWith(expect.objectContaining({
      where: { ticketId: "ticket-1" },
      skip: 0,
      take: 10,
    }));
  });

  it("records the actor and each reopen transition without overwriting prior history", async () => {
    const original = {
      id: "ticket-1",
      ticketNumber: 55,
      title: "Test ticket",
      description: "Details",
      category: "OTHER",
      priority: "MEDIUM",
      status: TicketStatus.CLOSED,
      requesterId: "employee-1",
      branch: "Old branch",
      assignedAdminId: "admin-2",
      assignedAdminName: "Other Admin",
      remoteSupportType: null,
      remoteSupportId: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      resolvedAt: new Date("2026-01-01T01:00:00.000Z"),
      closedAt: new Date("2026-01-01T01:00:00.000Z"),
      resolvedById: "admin-2",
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
      fromStatus: TicketStatus.CLOSED,
      toStatus: TicketStatus.OPEN,
      changedById: manager.id,
      changedByName: manager.fullName,
      isReopen: true,
    });
    expect(updateData.assignmentHistory.create).toMatchObject({
      action: TicketAssignmentAction.REOPENED,
    });
    expect(updateData.reopenCount).toEqual({ increment: 1 });
    expect(updateData.lastReopenedAt).toBeInstanceOf(Date);
    expect(updateData.resolvedAt).toBeNull();
    expect(updateData.closedAt).toBeNull();
  });

  it("does not allow administrators to reopen closed tickets", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      status: TicketStatus.CLOSED,
      branch: "Old branch",
      assignedAdminId: admin.id,
      assignedAdminName: admin.fullName,
    });

    await expect(
      service.updateTicket(admin, "ticket-1", { status: TicketStatus.OPEN } as UpdateTicketDto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(updateTicket).not.toHaveBeenCalled();
  });

  it("uses the final status transition timestamp as the closure timestamp", async () => {
    const original = {
      id: "ticket-2",
      ticketNumber: 56,
      title: "Test ticket",
      description: "Details",
      category: "OTHER",
      priority: "MEDIUM",
      status: TicketStatus.OPEN,
      requesterId: "employee-1",
      branch: "Old branch",
      assignedAdminId: "admin-2",
      assignedAdminName: "Other Admin",
      remoteSupportType: null,
      remoteSupportId: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      resolvedAt: null,
      closedAt: null,
      resolvedById: null,
      waitingUserStartedAt: null,
      waitingUserDurationMs: 0,
      resolutionDueAt: new Date("2026-01-01T02:00:00.000Z"),
      firstRespondedAt: null,
      lastReopenedAt: null,
    };
    findTicket.mockResolvedValue(original);
    updateTicket.mockImplementation(async ({ data }) => ({ ...original, status: data.status }));

    await service.updateTicket(manager, "ticket-2", { status: TicketStatus.CLOSED } as UpdateTicketDto);

    const updateData = updateTicket.mock.calls[0][0].data;
    expect(updateData.statusHistory.create.changedById).toBe(manager.id);
    expect(updateData.assignmentHistory.create.action).toBe(TicketAssignmentAction.CLOSED);
    expect(updateData.resolvedAt).toEqual(updateData.statusHistory.create.changedAt);
    expect(updateData.closedAt).toEqual(updateData.statusHistory.create.changedAt);
    expect(updateData.resolvedById).toBe(manager.id);
  });


  it("lets an administrator claim an unassigned employee-created ticket without changing its branch or status", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      ticketNumber: 60,
      title: "Printer issue",
      status: TicketStatus.OPEN,
      branch: "New branch",
      assignedAdminId: null,
      assignedAdminName: null,
      assignedAdminUsername: null,
      assignedAt: null,
      assignedById: null,
      requesterId: "employee-1",
      createdById: null,
      createdBy: { role: UserRole.EMPLOYEE },
      firstRespondedAt: null,
    });

    findAdmin.mockResolvedValue({
      id: admin.id,
      username: admin.username,
      fullName: admin.fullName,
      role: UserRole.ADMIN,
      branch: admin.branch,
      isActive: true,
      managedBranches: [],
    });

    await service.assignTicket(admin, "ticket-1", { assignedAdminId: admin.id });

    expect(updateManyTickets).toHaveBeenCalledWith({
      where: { id: "ticket-1", assignedAdminId: null, status: { not: TicketStatus.CLOSED } },
      data: expect.objectContaining({
        assignedAdminId: admin.id,
        assignedAdminName: admin.fullName,
      }),
    });
    const claimData = updateManyTickets.mock.calls[0][0].data;
    expect(claimData).not.toHaveProperty("branch");
    expect(claimData).not.toHaveProperty("status");
    expect(createAssignmentHistory).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: TicketAssignmentAction.CLAIMED,
        previousOwnerId: null,
        newOwnerId: admin.id,
      }),
    });
  });

  it("does not allow administrators to assign tickets to another admin", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      status: TicketStatus.OPEN,
      branch: "Old branch",
      assignedAdminId: null,
    });
    findAdmin.mockResolvedValue({
      id: "admin-2",
      username: "other",
      fullName: "Other Admin",
      role: UserRole.ADMIN,
      branch: "Old branch",
      isActive: true,
      managedBranches: [],
    });

    await expect(
      service.assignTicket(admin, "ticket-1", { assignedAdminId: "admin-2" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(updateManyTickets).not.toHaveBeenCalled();
  });

  it("lets managers assign a ticket to an admin in their branch immediately", async () => {
    findTicket.mockResolvedValue({
      id: "ticket-1",
      ticketNumber: 61,
      title: "VPN issue",
      status: TicketStatus.OPEN,
      branch: "Old branch",
      assignedAdminId: "admin-2",
      assignedAdminName: "Other Admin",
      assignedAdminUsername: "other",
      assignedAt: new Date("2026-01-01T00:00:00.000Z"),
      assignedById: "manager-1",
      firstRespondedAt: null,
    });
    findAdmin.mockResolvedValue({
      id: admin.id,
      username: admin.username,
      fullName: admin.fullName,
      role: UserRole.ADMIN,
      branch: "Old branch",
      isActive: true,
      managedBranches: [],
    });

    await service.assignTicket(manager, "ticket-1", {
      assignedAdminId: admin.id,
      reason: "Load balancing",
    });

    expect(txTicketUpdateMany).toHaveBeenCalledWith({
      where: { id: "ticket-1", assignedAdminId: "admin-2" },
      data: expect.objectContaining({
        assignedAdminId: admin.id,
        assignedAdminName: admin.fullName,
      }),
    });
    const assignData = txTicketUpdateMany.mock.calls[0][0].data;
    expect(assignData).not.toHaveProperty("branch");
    expect(assignData).not.toHaveProperty("status");
    expect(txHistoryCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: TicketAssignmentAction.REASSIGNED,
        previousOwnerId: "admin-2",
        newOwnerId: admin.id,
        reason: "Load balancing",
      }),
    });
    expect(notifications.createMany).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          userId: admin.id,
          type: NotificationType.TICKET_REASSIGNED,
        }),
        expect.objectContaining({
          userId: "admin-2",
          type: NotificationType.TICKET_REASSIGNED,
        }),
      ]),
      expect.anything(),
    );
  });


  it("accepts a transfer request, transfers ownership, records history and notifies the requester", async () => {
    findTransfer.mockResolvedValue({
      id: "transfer-1",
      ticketId: "ticket-1",
      targetAdminId: admin.id,
      targetName: admin.fullName,
      status: TicketTransferRequestStatus.PENDING,
      requestedByAdminId: "admin-2",
      message: "Please take over",
      ticket: {
        id: "ticket-1",
        ticketNumber: 62,
        title: "Laptop issue",
        branch: "Old branch",
        status: TicketStatus.IN_PROGRESS,
        assignedAdminId: "admin-2",
        assignedAdminName: "Other Admin",
      },
    });

    await service.respondToTransfer(admin, "transfer-1", true);

    expect(txTransferUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "transfer-1",
          targetAdminId: admin.id,
          status: TicketTransferRequestStatus.PENDING,
        },
        data: expect.objectContaining({ status: TicketTransferRequestStatus.ACCEPTED }),
      }),
    );
    expect(txTicketUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "ticket-1", assignedAdminId: "admin-2" },
        data: expect.objectContaining({ assignedAdminId: admin.id }),
      }),
    );
    const ownershipData = txTicketUpdateMany.mock.calls[0][0].data;
    expect(ownershipData).not.toHaveProperty("branch");
    expect(ownershipData).not.toHaveProperty("status");
    expect(txHistoryCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: TicketAssignmentAction.TRANSFER_ACCEPTED,
        previousOwnerId: "admin-2",
        newOwnerId: admin.id,
      }),
    });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-2",
        type: NotificationType.TRANSFER_ACCEPTED,
      }),
      expect.anything(),
    );
  });

  it("rejects a transfer request without changing ownership and notifies the requester", async () => {
    findTransfer.mockResolvedValue({
      id: "transfer-2",
      ticketId: "ticket-1",
      targetAdminId: admin.id,
      targetName: admin.fullName,
      status: TicketTransferRequestStatus.PENDING,
      requestedByAdminId: "admin-2",
      message: "Please take over",
      ticket: {
        id: "ticket-1",
        ticketNumber: 63,
        title: "Laptop issue",
        branch: "Old branch",
        status: TicketStatus.IN_PROGRESS,
        assignedAdminId: "admin-2",
        assignedAdminName: "Other Admin",
      },
    });

    await service.respondToTransfer(admin, "transfer-2", false);

    expect(txTicketUpdateMany).not.toHaveBeenCalled();
    expect(txHistoryCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: TicketAssignmentAction.TRANSFER_REJECTED,
      }),
    });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-2",
        type: NotificationType.TRANSFER_REJECTED,
      }),
      expect.anything(),
    );
  });

  it("scopes transfer targets for managers to their own branches", async () => {
    await service.getTransferTargets(manager).catch(() => undefined);

    expect(findAdminMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          role: UserRole.ADMIN,
          isActive: true,
          id: { not: manager.id },
          branch: { in: ["Old branch"] },
        }),
      }),
    );
  });

  it("filters branch tickets by closed status within the visibility scope", async () => {
    await service.listBranchTickets(admin, "New branch", {
      branch: "New branch",
      closed: true,
    } as TicketQueryDto);

    const query = findMany.mock.calls[0][0];
    expect(query.where.AND).toEqual(expect.arrayContaining([
      expect.objectContaining({ OR: expect.any(Array) }),
      expect.objectContaining({ branch: "New branch", status: TicketStatus.CLOSED }),
    ]));
  });

  it("provides branch choices scoped to the manager's branches", async () => {
    await expect(service.listTicketBranches(manager)).resolves.toEqual([
      { name: "New branch" },
      { name: "Old branch" },
    ]);
    expect(findBranchMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: { in: ["Old branch"] } } }),
    );
    await expect(service.listTicketBranches({
      ...manager,
      role: UserRole.SUPER_ADMIN,
    })).resolves.toEqual([
      { name: "New branch" },
      { name: "Old branch" },
    ]);
    expect(findBranchMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: undefined }),
    );
    await expect(service.listTicketBranches({
      ...manager,
      role: UserRole.EMPLOYEE,
      permissions: ["tickets.view", "tickets.view_assigned", "tickets.create", "tickets.comment"],
    })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

