import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  RemoteSupportType,
  LookupKind,
  TicketPriority,
  TicketStatus,
  UserRole,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { LogsService } from "../logs/logs.service";
import { SlaService } from "./sla/sla.service";
import { isReopenTransition } from "./sla/sla.utils";
import { TicketResolutionMetricsService } from "./analytics/ticket-resolution-metrics.service";
import { calculateTicketResolution, summarizeResolutionDurations } from "./analytics/resolution-metrics.utils";
import { AssignTicketDto } from "./dto/assign-ticket.dto";
import { CommentDto } from "./dto/comment.dto";
import { CreateTicketDto } from "./dto/create-ticket.dto";
import { TicketQueryDto } from "./dto/ticket-query.dto";
import { UpdateTicketDto } from "./dto/update-ticket.dto";
import { RequestTransferDto } from "./dto/request-transfer.dto";
import { TicketProgressQueryDto } from "./dto/ticket-progress-query.dto";
import { TicketProgressUpdateDto } from "./dto/ticket-progress-update.dto";

const ticketInclude = {
  requester: { select: { id: true, username: true, fullName: true } },
  assignedAdmin: { select: { id: true, username: true, fullName: true } },
  manager: { select: { id: true, username: true, fullName: true } },
  attachments: {
    select: { id: true, fileName: true, fileSize: true, createdAt: true },
  },
  comments: {
    include: {
      author: { select: { id: true, username: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  transferRequests: {
    where: { status: "PENDING" as const },
    select: { id: true, targetAdminId: true, targetName: true, createdAt: true },
  },
} satisfies Prisma.TicketInclude;

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logsService: LogsService,
    private readonly sla: SlaService,
    private readonly resolutionMetrics: TicketResolutionMetricsService,
  ) {}

  private markFirstResponse(ticketId: string) {
    return this.prisma.ticket.updateMany({
      where: { id: ticketId, firstRespondedAt: null },
      data: { firstRespondedAt: new Date() },
    });
  }

  private isSupportActor(actor: AuthenticatedUser) {
    return actor.role !== UserRole.EMPLOYEE;
  }

  private resolveRemoteSupport(dto: CreateTicketDto) {
    const methods = dto.remoteSupportMethods ? [...dto.remoteSupportMethods] : [];
    const vncId = dto.vncId?.trim() || undefined;
    const anydeskId = dto.anydeskId?.trim() || undefined;
    if (methods.length === 0) {
      // Legacy single-method payload.
      if (Boolean(dto.remoteSupportType) !== Boolean(dto.remoteSupportId?.trim())) {
        if (dto.remoteSupportType !== RemoteSupportType.ON_LOCATION) {
          throw new BadRequestException("Choose a remote support type and provide its ID together");
        }
      }
      return {
        type: dto.remoteSupportType,
        id: dto.remoteSupportId?.trim(),
        methods: dto.remoteSupportType ? [dto.remoteSupportType] : [],
        vncId: dto.remoteSupportType === RemoteSupportType.VNC ? dto.remoteSupportId?.trim() : undefined,
        anydeskId: dto.remoteSupportType === RemoteSupportType.ANYDESK ? dto.remoteSupportId?.trim() : undefined,
      };
    }
    if (methods.includes(RemoteSupportType.VNC) !== Boolean(vncId)) {
      throw new BadRequestException("Provide the VNC ID when VNC is selected");
    }
    if (methods.includes(RemoteSupportType.ANYDESK) !== Boolean(anydeskId)) {
      throw new BadRequestException("Provide the AnyDesk ID when AnyDesk is selected");
    }
    const primary = methods.includes(RemoteSupportType.VNC)
      ? RemoteSupportType.VNC
      : methods.includes(RemoteSupportType.ANYDESK)
        ? RemoteSupportType.ANYDESK
        : RemoteSupportType.ON_LOCATION;
    return {
      type: primary,
      id: primary === RemoteSupportType.VNC ? vncId : primary === RemoteSupportType.ANYDESK ? anydeskId : undefined,
      methods,
      vncId,
      anydeskId,
    };
  }

  async createTicket(actor: AuthenticatedUser, dto: CreateTicketDto) {
    const branch = this.resolveCreateBranch(actor, dto.branch);
    const branchExists = await this.prisma.branch.findUnique({
      where: { name: branch },
      select: { name: true, isActive: true },
    });
    if (!branchExists?.isActive) throw new BadRequestException("Choose an active branch");
    await this.requireActiveDepartment(dto.departmentId);
    const remote = this.resolveRemoteSupport(dto);
    const supportCallTicket =
      (actor.role === UserRole.ADMIN || actor.role === UserRole.SUPER_ADMIN) &&
      Boolean(dto.requesterName?.trim());
    if (dto.requesterName && !supportCallTicket) {
      throw new ForbiddenException("Only support staff can create a ticket for an unregistered caller");
    }
    if (supportCallTicket && !dto.requesterLocation?.trim()) {
      throw new BadRequestException("The caller's location is required");
    }
    if (dto.createdAt && actor.role === UserRole.EMPLOYEE) {
      throw new ForbiddenException("Only support staff can set the ticket creation date");
    }
    let requesterId: string | null = actor.id;
    let requesterUsername = actor.username;
    let requesterName = actor.fullName;
    let requesterEmail: string | undefined;
    if (supportCallTicket) {
      requesterId = null;
      requesterName = dto.requesterName!.trim();
      requesterEmail = dto.requesterEmail?.trim().toLowerCase();
      requesterUsername = requesterEmail || "phone-call";
    } else if (dto.requesterId || dto.requesterEmail) {
      if (actor.role !== UserRole.EMPLOYEE || dto.requesterId === actor.id) {
        throw new ForbiddenException("Only employees may submit a ticket for a colleague");
      }
      if (dto.requesterId && dto.requesterEmail) {
        throw new BadRequestException("Provide either a colleague ID or email, not both");
      }
      const colleague = await this.prisma.adminAccount.findFirst({
        where: {
          ...(dto.requesterId
            ? { id: dto.requesterId }
            : { username: { equals: dto.requesterEmail?.trim(), mode: "insensitive" } }),
          role: UserRole.EMPLOYEE,
          isActive: true,
          branch,
        },
        select: { id: true, username: true, fullName: true },
      });
      if (!colleague) {
        throw new BadRequestException("Choose an active colleague from your assigned branch");
      }
      if (colleague.id === actor.id) {
        throw new BadRequestException("Enter a colleague's email, not your own");
      }
      requesterId = colleague.id;
      requesterUsername = colleague.username;
      requesterName = colleague.fullName;
      requesterEmail = colleague.username;
    }
    const manager = await this.prisma.adminAccount.findFirst({
      where: { role: UserRole.MANAGER, isActive: true, managedBranches: { has: branch } },
      select: { id: true },
    });
    const createdAtValue = dto.createdAt ? new Date(dto.createdAt) : new Date();
    const slaDates = await this.sla.dueDates(dto.priority ?? TicketPriority.MEDIUM, createdAtValue);
    const ticket = await this.prisma.ticket.create({
      data: {
        ...slaDates,
        statusHistory: { create: { toStatus: TicketStatus.OPEN, changedById: actor.id, changedByName: actor.fullName, changedAt: createdAtValue } },
        title: dto.title.trim(),
        description: dto.description.trim(),
        category: dto.category,
        priority: dto.priority,
        requesterId,
        requesterUsername,
        requesterName,
        requesterEmail,
        requesterPhone: supportCallTicket
          ? dto.requesterPhone?.trim()
          : dto.requesterPhone?.trim() || actor.phone,
        requesterLocation: supportCallTicket ? dto.requesterLocation?.trim() : undefined,
        branch,
        originBranch: branch,
        departmentId: dto.departmentId?.trim(),
        remoteSupportType: remote.type,
        remoteSupportId: remote.id,
        remoteSupportMethods: remote.methods,
        vncId: remote.vncId,
        anydeskId: remote.anydeskId,
        managerId: manager?.id,
        ...(supportCallTicket
          ? {
              assignedAdminId: actor.id,
              assignedAdminName: actor.fullName,
              assignedAdminUsername: actor.username,
              assignedAt: new Date(),
              firstRespondedAt: new Date(),
            }
          : {}),
        ...(dto.createdAt ? { createdAt: createdAtValue } : {}),
      },
      include: ticketInclude,
    });
    await this.recordOperation(actor, "Ticket created", {
      ticketId: ticket.id,
      category: ticket.category,
      branch: ticket.branch,
    });
    return ticket;
  }

  async listTickets(actor: AuthenticatedUser, query: TicketQueryDto) {
    this.assertPersonalHistoryRole(actor, query);
    const scope = query.personalHistory ? {} : this.scopeWhere(actor);
    const where = this.withFilters(scope, query, actor);
    const [data, total] = await this.prisma.$transaction([
      this.prisma.ticket.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy: this.sortOrder(query),
        include: ticketInclude,
      }),
      this.prisma.ticket.count({ where }),
    ]);
    return { data, total, skip: query.skip, take: query.take };
  }

  async listOpenQueue(actor: AuthenticatedUser, query: TicketQueryDto) {
    this.assertSupportRole(actor);
    if (query.branch) {
      const branch = await this.prisma.branch.findUnique({
        where: { name: query.branch },
        select: { name: true },
      });
      if (!branch) throw new BadRequestException("Choose an existing branch");
    }
    const where: Prisma.TicketWhereInput = {
      AND: [
        { status: TicketStatus.OPEN, assignedAdminId: null },
        ...(query.branch ? [{ branch: query.branch }] : []),
        ...(query.priority ? [{ priority: query.priority }] : []),
        ...(query.category ? [{ category: query.category }] : []),
        { NOT: { transferRequests: { some: { status: "PENDING" } } } },
      ],
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.ticket.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy: [{ ticketNumber: "desc" }, { id: "desc" }],
        include: ticketInclude,
      }),
      this.prisma.ticket.count({ where }),
    ]);
    return { data, total, skip: query.skip, take: query.take };
  }

  async listProgressUpdates(
    actor: AuthenticatedUser,
    ticketId: string,
    query: TicketProgressQueryDto,
  ) {
    this.assertSupportRole(actor);
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    const where = { ticketId };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.ticketProgressUpdate.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      this.prisma.ticketProgressUpdate.count({ where }),
    ]);
    return { data, total, skip: query.skip, take: query.take };
  }

  async addProgressUpdate(
    actor: AuthenticatedUser,
    ticketId: string,
    dto: TicketProgressUpdateDto,
  ) {
    this.assertSupportRole(actor);
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    const content = dto.content.trim();
    if (!content) throw new BadRequestException("Progress update cannot be empty");
    const update = await this.prisma.ticketProgressUpdate.create({
      data: {
        ticketId,
        authorId: actor.id,
        authorUsername: actor.username,
        authorName: actor.fullName,
        content,
      },
    });
    await this.markFirstResponse(ticketId);
    await this.recordOperation(actor, "Ticket progress updated", {
      ticketId,
      progressUpdateId: update.id,
    });
    return update;
  }

  async getTicket(actor: AuthenticatedUser, ticketId: string) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: ticketInclude,
    });
    if (!ticket) throw new NotFoundException("Ticket not found");
    this.assertCanAccessTicket(actor, ticket);
    return ticket;
  }

  async listBranchTickets(
    actor: AuthenticatedUser,
    branch: string,
    query: TicketQueryDto,
  ) {
    this.assertPersonalHistoryRole(actor, query);
    this.assertCanAccessBranch(actor, branch);
    const scope: Prisma.TicketWhereInput = query.personalHistory ? {} : { branch };
    const where = this.withFilters(scope, query, actor);
    const [data, total] = await this.prisma.$transaction([
      this.prisma.ticket.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy: this.sortOrder(query),
        include: ticketInclude,
      }),
      this.prisma.ticket.count({ where }),
    ]);
    return { data, total, skip: query.skip, take: query.take };
  }

  async listTicketBranches(actor: AuthenticatedUser) {
    this.assertSupportRole(actor);
    return this.prisma.branch.findMany({
      orderBy: { name: "asc" },
      select: { name: true },
    });
  }

  async getAdminDashboard(actor: AuthenticatedUser, requestedBranch?: string) {
    if (actor.role !== UserRole.ADMIN && actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException("Admin access required");
    }
    const branch = requestedBranch?.trim() || undefined;
    if (branch) {
      const branchExists = await this.prisma.branch.findUnique({
        where: { name: branch },
        select: { name: true },
      });
      if (!branchExists) throw new BadRequestException("Choose an existing branch");
    }
    const where: Prisma.TicketWhereInput = branch ? { branch } : {};
    const [open, inProgress, waitingUser, high, urgent] = await Promise.all([
      this.prisma.ticket.count({ where: { ...where, status: TicketStatus.OPEN } }),
      this.prisma.ticket.count({ where: { ...where, status: TicketStatus.IN_PROGRESS } }),
      this.prisma.ticket.count({ where: { ...where, status: TicketStatus.WAITING_USER } }),
      this.prisma.ticket.count({ where: { ...where, priority: TicketPriority.HIGH } }),
      this.prisma.ticket.count({ where: { ...where, priority: TicketPriority.URGENT } }),
    ]);
    return { branch, open, inProgress, waitingUser, high, urgent };
  }

  async updateTicket(actor: AuthenticatedUser, ticketId: string, dto: UpdateTicketDto) {
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    const remoteSupportType =
      dto.remoteSupportType === undefined ? ticket.remoteSupportType : dto.remoteSupportType;
    const remoteSupportId =
      dto.remoteSupportId === undefined ? ticket.remoteSupportId : dto.remoteSupportId?.trim();
    if (
      remoteSupportType !== RemoteSupportType.ON_LOCATION &&
      Boolean(remoteSupportType) !== Boolean(remoteSupportId)
    ) {
      throw new BadRequestException("Choose a remote support type and provide its ID together");
    }
    const isRequester = actor.role === UserRole.EMPLOYEE && ticket.requesterId === actor.id;
    if (isRequester) {
      if (ticket.status !== TicketStatus.OPEN) {
        throw new ForbiddenException("Only open tickets can be edited by their requester");
      }
      if (dto.status || dto.priority || dto.createdAt) {
        throw new ForbiddenException("Only support staff can change ticket status, priority, or creation date");
      }
    } else {
      this.assertCanManageTicket(actor, ticket);
    }

    const statusChangedAt =
      dto.status && dto.status !== ticket.status ? new Date() : undefined;
    const leavingWaitingUser =
      dto.status !== undefined &&
      ticket.status === TicketStatus.WAITING_USER &&
      dto.status !== TicketStatus.WAITING_USER;
    const reopened = dto.status !== undefined && isReopenTransition(ticket.status, dto.status);
    const waitingDeltaMs =
      leavingWaitingUser && ticket.waitingUserStartedAt
        ? Math.max(0, Date.now() - ticket.waitingUserStartedAt.getTime())
        : 0;
    const nextPriority = dto.priority ?? ticket.priority;
    let slaData: Record<string, unknown> = {};
    if (reopened) {
      const fresh = await this.sla.dueDates(nextPriority, new Date());
      slaData = { slaPolicyId: fresh.slaPolicyId, resolutionDueAt: fresh.resolutionDueAt };
    } else if (dto.priority !== undefined && dto.priority !== ticket.priority || dto.createdAt) {
      const base = dto.createdAt ? new Date(dto.createdAt) : ticket.createdAt;
      const total = ticket.waitingUserDurationMs + waitingDeltaMs;
      const recomputed = await this.sla.dueDates(nextPriority, base, total);
      const reopenWindow = ticket.lastReopenedAt
        ? await this.sla.dueDates(nextPriority, ticket.lastReopenedAt, 0)
        : undefined;
      slaData = { ...recomputed, ...(reopenWindow ? { resolutionDueAt: reopenWindow.resolutionDueAt } : {}) };
    } else if (waitingDeltaMs > 0 && ticket.resolutionDueAt) {
      slaData = { resolutionDueAt: new Date(ticket.resolutionDueAt.getTime() + waitingDeltaMs) };
    }
    const updated = await this.prisma.ticket.update({
      where: { id: ticketId },
      data: {
        ...slaData,
        ...(statusChangedAt
          ? {
              statusHistory: {
                create: {
                  fromStatus: ticket.status,
                  toStatus: dto.status!,
                  changedById: actor.id,
                  changedByName: actor.fullName,
                  changedAt: statusChangedAt,
                  isReopen: reopened,
                },
              },
              ...(this.isSupportActor(actor) && !ticket.firstRespondedAt ? { firstRespondedAt: statusChangedAt } : {}),
            }
          : {}),
        ...(reopened ? { reopenCount: { increment: 1 }, lastReopenedAt: statusChangedAt } : {}),
        title: dto.title?.trim(),
        description: dto.description?.trim(),
        category: dto.category,
        remoteSupportType: dto.remoteSupportType,
        remoteSupportId: dto.remoteSupportId === null ? null : dto.remoteSupportId?.trim(),
        ...(dto.remoteSupportType !== undefined
          ? {
              remoteSupportMethods: dto.remoteSupportType ? [dto.remoteSupportType] : [],
              vncId: dto.remoteSupportType === RemoteSupportType.VNC ? remoteSupportId : null,
              anydeskId: dto.remoteSupportType === RemoteSupportType.ANYDESK ? remoteSupportId : null,
            }
          : {}),
        priority: dto.priority,
        status: dto.status,
        ...(dto.createdAt ? { createdAt: new Date(dto.createdAt) } : {}),
        closedAt:
          dto.status === TicketStatus.CLOSED
            ? ticket.closedAt ?? statusChangedAt
            : dto.status
              ? null
              : undefined,
        waitingUserStartedAt:
          dto.status === TicketStatus.WAITING_USER &&
          ticket.status !== TicketStatus.WAITING_USER
            ? statusChangedAt
            : leavingWaitingUser
              ? null
              : undefined,
        waitingUserDurationMs:
          leavingWaitingUser && ticket.waitingUserStartedAt
            ? ticket.waitingUserDurationMs +
              Math.max(0, Date.now() - ticket.waitingUserStartedAt.getTime())
            : undefined,
        resolvedAt:
          dto.status === TicketStatus.RESOLVED
            ? statusChangedAt ?? new Date()
            : dto.status === TicketStatus.CLOSED
              ? ticket.resolvedAt ?? statusChangedAt ?? new Date()
              : dto.status
              ? null
              : undefined,
        resolvedById:
          dto.status === TicketStatus.RESOLVED
            ? actor.role === UserRole.ADMIN ||
              actor.role === UserRole.MANAGER ||
              actor.role === UserRole.SUPER_ADMIN
              ? actor.id
              : null
            : dto.status === TicketStatus.CLOSED
              ? ticket.resolvedById ?? (
                  actor.role === UserRole.ADMIN ||
                  actor.role === UserRole.MANAGER ||
                  actor.role === UserRole.SUPER_ADMIN
                    ? actor.id
                    : null
                )
              : dto.status
                ? null
                : undefined,
      },
      include: ticketInclude,
    });
    await this.recordOperation(actor, "Ticket updated", {
      ticketId,
      status: updated.status,
      ...(dto.createdAt ? { createdAt: updated.createdAt.toISOString() } : {}),
    });
    return updated;
  }

  async closeTicket(actor: AuthenticatedUser, ticketId: string) {
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    if (
      actor.role === UserRole.EMPLOYEE &&
      (ticket.requesterId !== actor.id || ticket.status !== TicketStatus.RESOLVED)
    ) {
      throw new ForbiddenException("Only the requester can confirm and close a resolved ticket");
    }
    if (actor.role !== UserRole.EMPLOYEE) {
      this.assertCanManageTicket(actor, ticket);
    }
    const closedAt = new Date();
    const closed = await this.prisma.ticket.update({
      where: { id: ticketId },
      data: {
        status: TicketStatus.CLOSED,
        ...(ticket.status !== TicketStatus.CLOSED
          ? {
              statusHistory: {
                create: {
                  fromStatus: ticket.status,
                  toStatus: TicketStatus.CLOSED,
                  changedById: actor.id,
                  changedByName: actor.fullName,
                  changedAt: closedAt,
                },
              },
            }
          : {}),
        closedAt: ticket.closedAt ?? closedAt,
        waitingUserDurationMs:
          ticket.status === TicketStatus.WAITING_USER && ticket.waitingUserStartedAt
            ? ticket.waitingUserDurationMs +
              Math.max(0, closedAt.getTime() - ticket.waitingUserStartedAt.getTime())
            : undefined,
        waitingUserStartedAt:
          ticket.status === TicketStatus.WAITING_USER ? null : undefined,
        resolvedAt: ticket.resolvedAt ?? closedAt,
        resolvedById:
          ticket.resolvedById ??
          (actor.role === UserRole.ADMIN ||
          actor.role === UserRole.MANAGER ||
          actor.role === UserRole.SUPER_ADMIN
            ? actor.id
            : null),
      },
      include: ticketInclude,
    });
    await this.recordOperation(actor, "Ticket closed", { ticketId });
    return closed;
  }

  async assignTicket(
    actor: AuthenticatedUser,
    ticketId: string,
    dto: AssignTicketDto,
  ) {
    const ticket = await this.requireTicket(ticketId);
    if (actor.role === UserRole.ADMIN) {
      if (ticket.assignedAdminId && ticket.assignedAdminId !== actor.id) {
        throw new ForbiddenException("Only the ticket's current assignee or a manager can reassign it");
      }
      if (!ticket.assignedAdminId) {
        const pending = await this.prisma.ticketTransferRequest.findFirst({
          where: { ticketId, status: "PENDING" },
          select: { id: true },
        });
        if (pending) throw new ConflictException("A manager assignment is waiting for acceptance");
      }
    } else {
      this.assertCanManageTicket(actor, ticket);
    }
    const assignee = await this.prisma.adminAccount.findUnique({
      where: { id: dto.assignedAdminId },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        branch: true,
        isActive: true,
      },
    });
    if (
      !assignee ||
      assignee.role !== UserRole.ADMIN ||
      !assignee.branch ||
      !assignee.isActive
    ) {
      throw new BadRequestException(
        "Assignee must be an active admin with an assigned branch",
      );
    }
    if (actor.role !== UserRole.ADMIN) {
      if (ticket.assignedAdminId === assignee.id) {
        const pendingTransfer = await this.prisma.ticketTransferRequest.findFirst({
          where: { ticketId, status: "PENDING" },
          select: { id: true },
        });
        if (pendingTransfer) {
          await this.prisma.ticketTransferRequest.updateMany({
            where: { ticketId, status: "PENDING" },
            data: { status: "REJECTED", respondedAt: new Date() },
          });
          await this.recordOperation(actor, "Pending ticket assignment cancelled", {
            ticketId,
            cancelledTransferRequestId: pendingTransfer.id,
            assignedAdminId: assignee.id,
          });
        }
        return this.prisma.ticket.findUniqueOrThrow({
          where: { id: ticketId },
          include: ticketInclude,
        });
      }
      const requestedAt = new Date();
      const pendingTransfer = await this.prisma.ticketTransferRequest.findFirst({
        where: { ticketId, status: "PENDING" },
        select: { id: true, targetAdminId: true },
      });
      if (pendingTransfer?.targetAdminId === assignee.id) {
        throw new ConflictException("This admin is already waiting to accept the assignment");
      }
      await this.prisma.$transaction(async (transaction) => {
        if (pendingTransfer) {
          await transaction.ticketTransferRequest.updateMany({
            where: { ticketId, status: "PENDING" },
            data: { status: "REJECTED", respondedAt: requestedAt },
          });
        }
        await transaction.ticketTransferRequest.create({
          data: {
            ticketId,
            requestedByAdminId: actor.id,
            requesterName: actor.fullName,
            requesterUsername: actor.username,
            targetAdminId: assignee.id,
            targetName: assignee.fullName,
            targetUsername: assignee.username,
            message: "تم إسناد التيكت بواسطة المدير، بانتظار تأكيد الاستلام.",
          },
        });
      });
      await this.recordOperation(actor, "Ticket assignment awaiting acceptance", {
        ticketId,
        previousAssignedAdminId: ticket.assignedAdminId,
        targetAdminId: assignee.id,
        branch: ticket.branch,
      });
      return this.prisma.ticket.findUniqueOrThrow({
        where: { id: ticketId },
        include: ticketInclude,
      });
    }
    if (actor.role === UserRole.ADMIN && assignee.id !== actor.id) {
      throw new ForbiddenException("Branch admins can claim tickets or request a transfer");
    }
    if (
      actor.role === UserRole.ADMIN &&
      ticket.assignedAdminId === null &&
      ticket.status !== TicketStatus.OPEN
    ) {
      throw new ConflictException("Only unassigned open tickets can be claimed");
    }
    const assignedAt = new Date();
    const assigned = await this.prisma.ticket.update({
      where: { id: ticketId },
      data: {
        assignedAdminId: assignee.id,
        assignedAdminName: assignee.fullName,
        assignedAdminUsername: assignee.username,
        assignedAt: ticket.assignedAt ?? assignedAt,
        ...(actor.role === UserRole.ADMIN
          ? { branch: assignee.branch }
          : {}),
        status: ticket.status === TicketStatus.OPEN ? TicketStatus.IN_PROGRESS : undefined,
        ...(ticket.firstRespondedAt ? {} : { firstRespondedAt: new Date() }),
        ...(ticket.status === TicketStatus.OPEN
          ? {
              statusHistory: {
                create: {
                  fromStatus: TicketStatus.OPEN,
                  toStatus: TicketStatus.IN_PROGRESS,
                  changedById: actor.id,
                  changedByName: actor.fullName,
                  changedAt: assignedAt,
                },
              },
            }
          : {}),
      },
      include: ticketInclude,
    });
    await this.recordOperation(actor, "Ticket assigned", {
      ticketId,
      previousAssignedAdminId: ticket.assignedAdminId,
      assignedAdminId: assignee.id,
      branch: ticket.branch,
    });
    return assigned;
  }

  async getTransferTargets(actor: AuthenticatedUser) {
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only branch admins can request ticket transfers");
    }
    return this.prisma.adminAccount.findMany({
      where: { role: UserRole.ADMIN, isActive: true, id: { not: actor.id } },
      select: { id: true, username: true, fullName: true, branch: true },
      orderBy: [{ branch: "asc" }, { fullName: "asc" }],
    });
  }

  async getTransferInbox(actor: AuthenticatedUser) {
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only branch admins can view transfer requests");
    }
    return this.prisma.ticketTransferRequest.findMany({
      where: { targetAdminId: actor.id, status: "PENDING" },
      include: {
        ticket: {
          select: {
            id: true,
            title: true,
            description: true,
            branch: true,
            status: true,
            priority: true,
            assignedAdminId: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async requestTransfer(
    actor: AuthenticatedUser,
    ticketId: string,
    dto: RequestTransferDto,
  ) {
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only branch admins can request ticket transfers");
    }
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    if (!ticket.assignedAdminId) {
      throw new BadRequestException("Only assigned tickets can be transferred");
    }
    const target = await this.prisma.adminAccount.findUnique({
      where: { id: dto.targetAdminId },
      select: { id: true, username: true, fullName: true, role: true, branch: true, isActive: true },
    });
    if (!target || target.role !== UserRole.ADMIN || !target.isActive) {
      throw new BadRequestException("Transfer recipient must be an active admin");
    }
    if (target.id === actor.id || target.id === ticket.assignedAdminId) {
      throw new BadRequestException("Choose a different admin as transfer recipient");
    }
    const pending = await this.prisma.ticketTransferRequest.findFirst({
      where: { ticketId, targetAdminId: target.id, status: "PENDING" },
    });
    if (pending) throw new ConflictException("A transfer request is already pending");

    const request = await this.prisma.ticketTransferRequest.create({
      data: {
        ticketId,
        requestedByAdminId: actor.id,
        requesterName: actor.fullName,
        requesterUsername: actor.username,
        targetAdminId: target.id,
        targetName: target.fullName,
        targetUsername: target.username,
        message: dto.message?.trim(),
      },
    });
    await this.recordOperation(actor, "Ticket transfer requested", {
      ticketId,
      transferRequestId: request.id,
      fromAdminId: ticket.assignedAdminId,
      requestedByAdminId: actor.id,
      targetAdminId: target.id,
      branch: ticket.branch,
    });
    return request;
  }

  async respondToTransfer(
    actor: AuthenticatedUser,
    requestId: string,
    approve: boolean,
  ) {
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only the receiving admin can respond");
    }
    const transfer = await this.prisma.ticketTransferRequest.findUnique({
      where: { id: requestId },
      include: { ticket: true },
    });
    if (!transfer) throw new NotFoundException("Transfer request not found");
    if (transfer.targetAdminId !== actor.id) {
      throw new ForbiddenException("This transfer request is for another admin");
    }
    if (transfer.status !== "PENDING") {
      throw new ConflictException("Transfer request has already been answered");
    }
    await this.prisma.$transaction(async (transaction) => {
      const respondedAt = new Date();
      const changed = await transaction.ticketTransferRequest.updateMany({
        where: { id: requestId, targetAdminId: actor.id, status: "PENDING" },
        data: {
          status: approve ? "APPROVED" : "REJECTED",
          respondedAt,
        },
      });
      if (!changed.count) throw new ConflictException("Transfer request has already been answered");
      if (approve) {
        if (!actor.branch) throw new BadRequestException("Receiving admin has no assigned branch");
        await transaction.ticket.update({
          where: { id: transfer.ticketId },
          data: {
            assignedAdminId: actor.id,
            assignedAdminName: actor.fullName,
            assignedAdminUsername: actor.username,
            assignedAt: respondedAt,
            branch: actor.branch,
            status:
              transfer.ticket.status === TicketStatus.OPEN
                ? TicketStatus.IN_PROGRESS
                : undefined,
            ...(transfer.ticket.status === TicketStatus.OPEN
              ? {
                  statusHistory: {
                    create: {
                      fromStatus: TicketStatus.OPEN,
                      toStatus: TicketStatus.IN_PROGRESS,
                      changedById: actor.id,
                      changedByName: actor.fullName,
                      changedAt: respondedAt,
                    },
                  },
                }
              : {}),
          },
        });
      }
      await transaction.applicationLog.create({
        data: {
          level: "INFO",
          source: "BACKEND",
          userId: actor.id,
          message: approve ? "Ticket transfer approved" : "Ticket transfer rejected",
          details: {
            ticketId: transfer.ticketId,
            transferRequestId: requestId,
            requestedByAdminId: transfer.requestedByAdminId,
            targetAdminId: actor.id,
            branch: transfer.ticket.branch,
          },
        },
      });
    });
    return { id: requestId, status: approve ? "APPROVED" : "REJECTED" };
  }

  async addComment(actor: AuthenticatedUser, ticketId: string, dto: CommentDto) {
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    const comment = await this.prisma.ticketComment.create({
      data: {
        ticketId,
        authorId: actor.id,
        authorUsername: actor.username,
        authorName: actor.fullName,
        content: dto.content.trim(),
      },
      include: {
        author: { select: { id: true, username: true, fullName: true, role: true } },
      },
    });
    if (this.isSupportActor(actor)) await this.markFirstResponse(ticketId);
    await this.recordOperation(actor, "Ticket comment added", { ticketId });
    return comment;
  }

  async addAttachment(
    actor: AuthenticatedUser,
    ticketId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    if (actor.role !== UserRole.EMPLOYEE) this.assertCanManageTicket(actor, ticket);
    if (file.size < 1 || file.size > 5 * 1024 * 1024) {
      throw new BadRequestException("Attachment must be between 1 byte and 5 MB");
    }
    const signature = file.buffer.subarray(0, 8);
    const isPdf = file.mimetype === "application/pdf" &&
      signature.subarray(0, 5).toString("ascii") === "%PDF-";
    const isPng = file.mimetype === "image/png" &&
      signature.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isJpeg = file.mimetype === "image/jpeg" &&
      signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
    if (!isPdf && !isPng && !isJpeg) {
      throw new BadRequestException("Only valid PDF, PNG, or JPEG attachments are accepted");
    }
    const attachment = await this.prisma.ticketAttachment.create({
      data: {
        ticketId,
        fileName: file.originalname.replace(/[^\w .()-]/g, "_").slice(0, 180) || "attachment",
        fileUrl: `data:${file.mimetype};base64,${file.buffer.toString("base64")}`,
        fileSize: file.size,
      },
      select: { id: true, ticketId: true, fileName: true, fileSize: true, createdAt: true },
    });
    await this.recordOperation(actor, "Ticket attachment uploaded", {
      ticketId,
      attachmentId: attachment.id,
      fileSize: file.size,
    });
    return attachment;
  }

  async getAttachment(
    actor: AuthenticatedUser,
    ticketId: string,
    attachmentId: string,
  ) {
    const ticket = await this.requireTicket(ticketId);
    this.assertCanAccessTicket(actor, ticket);
    const attachment = await this.prisma.ticketAttachment.findFirst({
      where: { id: attachmentId, ticketId },
      select: { fileName: true, fileUrl: true },
    });
    if (!attachment) throw new NotFoundException("Attachment not found");
    return attachment;
  }

  async getManagerDashboard(actor: AuthenticatedUser, query: TicketQueryDto) {
    this.assertManager(actor);
    this.assertPersonalHistoryRole(actor, query);
    const where = this.withFilters(this.managerTicketWhere(), query, actor);
    const resolutionMetricsPromise = this.resolutionMetrics.summarize({
      from: query.from,
      to: query.to,
      ...(!query.personalHistory && query.branch ? { branch: query.branch } : {}),
      assignedAdminId: query.assignedAdminId,
      category: query.category,
      priority: query.priority,
      ...(query.status && query.status !== TicketStatus.CLOSED
        ? { status: query.status }
        : {}),
      closed: query.closed,
      ...(query.personalHistory ? { resolvedById: actor.id } : {}),
    });
    const monthlyConditions: Prisma.Sql[] = [];
    if (query.branch) monthlyConditions.push(Prisma.sql`"branch" = ${query.branch}`);
    if (query.assignedAdminId) {
      monthlyConditions.push(Prisma.sql`"assignedAdminId" = ${query.assignedAdminId}`);
    }
    if (query.category) monthlyConditions.push(Prisma.sql`"category"::text = ${query.category}`);
    if (query.priority) monthlyConditions.push(Prisma.sql`"priority"::text = ${query.priority}`);
    if (query.status === TicketStatus.CLOSED) {
      monthlyConditions.push(Prisma.sql`"status"::text IN ('RESOLVED', 'CLOSED')`);
    } else if (query.status) {
      monthlyConditions.push(Prisma.sql`"status"::text = ${query.status}`);
    }
    if (query.closed !== undefined) {
      monthlyConditions.push(query.closed
        ? Prisma.sql`"status"::text IN ('RESOLVED', 'CLOSED')`
        : Prisma.sql`"status"::text NOT IN ('RESOLVED', 'CLOSED')`);
    }
    if (query.from) monthlyConditions.push(Prisma.sql`"createdAt" >= ${new Date(query.from)}`);
    if (query.to) monthlyConditions.push(Prisma.sql`"createdAt" <= ${new Date(query.to)}`);
    if (!query.from && !query.to) {
      monthlyConditions.push(
        Prisma.sql`"createdAt" >= date_trunc('month', CURRENT_DATE) - INTERVAL '11 months'`,
        Prisma.sql`"createdAt" < date_trunc('month', CURRENT_DATE) + INTERVAL '1 month'`,
      );
    }
    const monthlyWhere = monthlyConditions.length
      ? Prisma.sql`WHERE ${Prisma.join(monthlyConditions, " AND ")}`
      : Prisma.empty;
    const [
      total,
      open,
      inProgress,
      waitingUser,
      closed,
      highPriority,
      urgentPriority,
      byBranch,
      assignedTicketGroups,
      repeatedProblemGroups,
      monthlyTickets,
      admins,
      solvedTickets,
    ] =
      await Promise.all([
        this.prisma.ticket.count({ where }),
        this.prisma.ticket.count({ where: { ...where, status: TicketStatus.OPEN } }),
        this.prisma.ticket.count({ where: { ...where, status: TicketStatus.IN_PROGRESS } }),
        this.prisma.ticket.count({ where: { ...where, status: TicketStatus.WAITING_USER } }),
        this.prisma.ticket.count({
          where: { ...where, status: { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] } },
        }),
        this.prisma.ticket.count({
          where: { ...where, priority: TicketPriority.HIGH },
        }),
        this.prisma.ticket.count({
          where: { ...where, priority: TicketPriority.URGENT },
        }),
        this.prisma.ticket.groupBy({
          by: ["branch"],
          where,
          _count: { _all: true },
          orderBy: { branch: "asc" },
        }),
        this.prisma.ticket.groupBy({
          by: ["assignedAdminId"],
          where: { ...where, assignedAdminId: { not: null } },
          _count: { _all: true },
        }),
        this.prisma.ticket.groupBy({
          by: ["title", "category"],
          where,
          _count: { _all: true },
        }),
        this.prisma.$queryRaw<Array<{ month: string; total: bigint }>>(Prisma.sql`
          SELECT to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month,
            COUNT(*)::bigint AS total
          FROM "Ticket"
          ${monthlyWhere}
          GROUP BY 1
          ORDER BY 1
        `),
        this.prisma.adminAccount.findMany({
          where: {
            role: UserRole.ADMIN,
            isActive: true,
          },
          select: { id: true, username: true, fullName: true, branch: true },
          orderBy: [{ branch: "asc" }, { fullName: "asc" }],
        }),
        this.prisma.ticket.findMany({
          where: {
            ...where,
            status: { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] },
          },
          select: {
            id: true,
            branch: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            resolvedAt: true,
            resolvedById: true,
            assignedAdminId: true,
            waitingUserDurationMs: true,
            statusHistory: {
              select: { toStatus: true, changedAt: true, isBackfill: true },
              orderBy: [{ changedAt: "asc" }, { id: "asc" }],
            },
          },
        }),
      ]);
    const resolutionMetrics = await resolutionMetricsPromise;
    const repeatedProblems = new Map<
      string,
      { title: string; category: string; total: number }
    >();
    for (const problem of repeatedProblemGroups) {
      const title = problem.title.trim().replace(/\s+/g, " ");
      const key = `${problem.category}:${title.toLocaleLowerCase()}`;
      const existing = repeatedProblems.get(key);
      if (existing) existing.total += problem._count._all;
      else repeatedProblems.set(key, {
        title,
        category: problem.category,
        total: problem._count._all,
      });
    }
    const assignedTicketsByAdmin = new Map(
      assignedTicketGroups.flatMap((group) =>
        group.assignedAdminId
          ? [[group.assignedAdminId, group._count._all] as const]
          : [],
      ),
    );
    const activeAdminIds = new Set(admins.map((admin) => admin.id));
    const ticketsNeedingResolutionOwner = solvedTickets.filter(
      (ticket) =>
        !activeAdminIds.has(ticket.resolvedById ?? "") &&
        !activeAdminIds.has(ticket.assignedAdminId ?? ""),
    );
    const ticketIdsNeedingResolutionOwner = new Set(
      ticketsNeedingResolutionOwner.map((ticket) => ticket.id),
    );
    const resolutionAuditLogs = ticketIdsNeedingResolutionOwner.size && admins.length
      ? await this.prisma.applicationLog.findMany({
          where: {
            userId: { in: admins.map((admin) => admin.id) },
            message: "Ticket updated",
            OR: [...ticketIdsNeedingResolutionOwner].map((ticketId) => ({
              details: { path: ["ticketId"], equals: ticketId },
            })),
          },
          select: { userId: true, details: true, timestamp: true },
          orderBy: { timestamp: "desc" },
        })
      : [];
    const auditAuthorByTicket = new Map<string, string>();
    for (const log of resolutionAuditLogs) {
      if (
        !log.userId ||
        !log.details ||
        typeof log.details !== "object" ||
        Array.isArray(log.details)
      ) continue;
      const details = log.details as Record<string, unknown>;
      const ticketId = details.ticketId;
      const status = details.status;
      if (
        typeof ticketId === "string" &&
        ticketIdsNeedingResolutionOwner.has(ticketId) &&
        (status === TicketStatus.RESOLVED || status === TicketStatus.CLOSED) &&
        !auditAuthorByTicket.has(ticketId)
      ) {
        auditAuthorByTicket.set(ticketId, log.userId);
      }
    }
    const resolutionComments = ticketsNeedingResolutionOwner.length && admins.length
      ? await this.prisma.ticketComment.findMany({
          where: {
            ticketId: { in: ticketsNeedingResolutionOwner.map((ticket) => ticket.id) },
            authorId: { in: admins.map((admin) => admin.id) },
          },
          select: { ticketId: true, authorId: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        })
      : [];
    const commentAuthorByTicket = new Map<string, string>();
    for (const comment of resolutionComments) {
      if (comment.authorId && !commentAuthorByTicket.has(comment.ticketId)) {
        commentAuthorByTicket.set(comment.ticketId, comment.authorId);
      }
    }
    const adminsByBranch = new Map<string, typeof admins>();
    for (const admin of admins) {
      if (!admin.branch) continue;
      adminsByBranch.set(admin.branch, [...(adminsByBranch.get(admin.branch) ?? []), admin]);
    }
    const resolutionByTicket = new Map(
      solvedTickets.map((ticket) => [
        ticket.id,
        calculateTicketResolution({
          ...ticket,
          statusHistory: ticket.statusHistory,
        }),
      ]),
    );
    const averageResolutionMinutes = resolutionMetrics.net.averageMinutes;
    const adminPerformance = admins.map((admin) => {
      const resolvedForAdmin = solvedTickets.filter(
        (ticket) => {
          const recordedOwnerId = ticket.resolvedById ?? ticket.assignedAdminId;
          const ownerId = recordedOwnerId && activeAdminIds.has(recordedOwnerId)
            ? recordedOwnerId
            : auditAuthorByTicket.get(ticket.id) ??
              commentAuthorByTicket.get(ticket.id);
          if (ownerId) return ownerId === admin.id;
          const branchAdmins = adminsByBranch.get(ticket.branch) ?? [];
          return branchAdmins.length === 1 && branchAdmins[0].id === admin.id;
        },
      );
      const durationRecords = resolvedForAdmin.flatMap((ticket) => {
        const result = resolutionByTicket.get(ticket.id);
        return result?.kind === "included" ? [result.value] : [];
      });
      const averageResolutionMinutes = summarizeResolutionDurations(
        durationRecords,
        { missingResolvedAt: 0, invalidTimestamps: 0 },
      ).net.averageMinutes;
      const resolvedMetricsCount = durationRecords.length;
      return {
        ...admin,
        assignedTickets: assignedTicketsByAdmin.get(admin.id) ?? 0,
        resolvedTickets: resolvedForAdmin.length,
        averageResolutionMinutes,
        resolutionMetricsCount: resolvedMetricsCount,
      };
    });
    return {
      total,
      open,
      inProgress,
      waitingUser,
      closed,
      highPriority,
      urgentPriority: urgentPriority,
      adminCount: admins.length,
      averageResolutionMinutes,
      resolutionMetrics,
      byBranch: byBranch.map(({ branch, _count }) => ({
        branch,
        total: _count._all,
      })),
      recurrentProblems: [...repeatedProblems.values()]
        .filter((problem) => problem.total > 1)
        .sort((left, right) => right.total - left.total)
        .slice(0, 10),
      monthlyTickets: monthlyTickets.map(({ month, total: monthlyTotal }) => ({
        month,
        total: Number(monthlyTotal),
      })),
      admins: adminPerformance,
    };
  }

  async getManagerStats(actor: AuthenticatedUser) {
    this.assertManager(actor);
    const rows = await this.prisma.ticket.groupBy({
      by: ["branch", "status"],
      where: this.managerTicketWhere(),
      _count: { _all: true },
      orderBy: [{ branch: "asc" }, { status: "asc" }],
    });
    return rows.map(({ branch, status, _count }) => ({
      branch,
      status,
      count: _count._all,
    }));
  }

  private async requireTicket(ticketId: string) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException("Ticket not found");
    return ticket;
  }

  private scopeWhere(actor: AuthenticatedUser): Prisma.TicketWhereInput {
    switch (actor.role) {
      case UserRole.SUPER_ADMIN:
        return {};
      case UserRole.MANAGER:
        return {};
      case UserRole.ADMIN:
        return {};
      case UserRole.EMPLOYEE:
        return { requesterId: actor.id };
    }
  }

  private managerTicketWhere(): Prisma.TicketWhereInput {
    return {};
  }

  private withFilters(
    scope: Prisma.TicketWhereInput,
    query: TicketQueryDto,
    actor: AuthenticatedUser,
  ): Prisma.TicketWhereInput {
    const closedStatuses = { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] };
    const filters: Prisma.TicketWhereInput = {
      ...(!query.personalHistory && query.branch ? { branch: query.branch } : {}),
      ...(query.assignedAdminId ? { assignedAdminId: query.assignedAdminId } : {}),
      ...(!query.personalHistory && query.status
        ? {
            status: query.status === TicketStatus.CLOSED
              ? { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] }
              : query.status,
          }
        : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    return {
      AND: [
        scope,
        filters,
        ...(query.personalHistory
          ? [{ resolvedById: actor.id }, { status: closedStatuses }]
          : query.closed === undefined
          ? []
          : [{
              status: query.closed
                ? { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] }
                : { notIn: [TicketStatus.RESOLVED, TicketStatus.CLOSED] },
            }]),
      ],
    };
  }

  private sortOrder(query: TicketQueryDto): Prisma.TicketOrderByWithRelationInput {
    if (query.sortBy === "priority") {
      return { priority: query.sortOrder === "asc" ? "asc" : "desc" };
    }
    if (query.sortBy === "ticketNumber") {
      return { ticketNumber: query.sortOrder === "asc" ? "asc" : "desc" };
    }
    return { createdAt: query.sortOrder === "asc" ? "asc" : "desc" };
  }

  private async recordOperation(
    actor: AuthenticatedUser,
    message: string,
    details: Prisma.InputJsonObject,
  ) {
    await this.logsService.safeRecord(
      this.logsService.audit(actor.id, message, details),
    );
  }

  private resolveCreateBranch(actor: AuthenticatedUser, requestedBranch?: string) {
    const branch = requestedBranch?.trim();
    if (actor.role === UserRole.EMPLOYEE) {
      if (!actor.branch) throw new ForbiddenException("Account has no assigned branch");
      if (branch && branch !== actor.branch) {
        throw new ForbiddenException("Tickets can only be created for your assigned branch");
      }
      return actor.branch;
    }
    if (actor.role === UserRole.ADMIN) {
      const selectedBranch = branch || actor.branch;
      if (!selectedBranch) throw new BadRequestException("Branch is required");
      return selectedBranch;
    }
    if (!branch) throw new BadRequestException("Branch is required");
    return branch;
  }

  private assertCanAccessTicket(
    actor: AuthenticatedUser,
    ticket: { requesterId: string | null; assignedAdminId?: string | null; branch: string },
  ) {
    if (ticket.requesterId === actor.id) return;
    if (actor.role === UserRole.ADMIN) {
      this.assertCanAccessBranch(actor, ticket.branch);
      return;
    }
    this.assertCanAccessBranch(actor, ticket.branch);
  }

  private assertCanManageTicket(
    actor: AuthenticatedUser,
    ticket: { branch: string; assignedAdminId?: string | null },
  ) {
    if (actor.role === UserRole.ADMIN) {
      if (ticket.assignedAdminId === actor.id) return;
      throw new ForbiddenException("Only the assigned admin can manage this ticket");
    }
    this.assertCanManageBranch(actor, ticket.branch);
  }

  private async requireActiveDepartment(value?: string | null) {
    const name = value?.trim().replace(/\s+/g, " ");
    if (!name) return;
    const option = await this.prisma.lookupOption.findUnique({
      where: {
        kind_normalizedName: {
          kind: LookupKind.DEPARTMENT,
          normalizedName: name.toLocaleLowerCase("en-US"),
        },
      },
      select: { isActive: true },
    });
    if (!option?.isActive) {
      throw new BadRequestException("Select an active department from the configured list");
    }
  }

  private assertCanAccessBranch(actor: AuthenticatedUser, _branch: string) {
    if (actor.role === UserRole.SUPER_ADMIN) return;
    if (actor.role === UserRole.ADMIN || actor.role === UserRole.MANAGER) return;
    throw new ForbiddenException("Ticket is outside your access scope");
  }

  private assertCanManageBranch(actor: AuthenticatedUser, branch: string) {
    if (actor.role === UserRole.EMPLOYEE) {
      throw new ForbiddenException("Support staff access required");
    }
    this.assertCanAccessBranch(actor, branch);
  }

  private assertManager(actor: AuthenticatedUser) {
    if (actor.role !== UserRole.MANAGER && actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException("Manager access required");
    }
  }

  private assertSupportRole(actor: AuthenticatedUser) {
    if (
      actor.role !== UserRole.ADMIN &&
      actor.role !== UserRole.MANAGER &&
      actor.role !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException("Support staff access required");
    }
  }

  private assertPersonalHistoryRole(actor: AuthenticatedUser, query: TicketQueryDto) {
    if (
      query.personalHistory &&
      actor.role !== UserRole.ADMIN &&
      actor.role !== UserRole.MANAGER
    ) {
      throw new ForbiddenException("Personal closed-ticket history is available to administrators and managers");
    }
  }
}
