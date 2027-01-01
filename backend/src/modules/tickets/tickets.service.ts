import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  LookupKind,
  NotificationType,
  Prisma,
  RemoteSupportType,
  TicketAssignmentAction,
  TicketPriority,
  TicketStatus,
  TicketTransferRequestStatus,
  UserRole,
} from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";
import { LogsService } from "../logs/logs.service";
import {
  CreateNotificationInput,
  NotificationsService,
} from "../notifications/notifications.service";
import { SlaService } from "./sla/sla.service";
import { isReopenTransition } from "./sla/sla.utils";
import { TicketResolutionMetricsService } from "./analytics/ticket-resolution-metrics.service";
import { calculateTicketResolution, summarizeResolutionDurations } from "./analytics/resolution-metrics.utils";
import { AssignTicketDto } from "./dto/assign-ticket.dto";
import { CancelTransferDto } from "./dto/cancel-transfer.dto";
import { CommentDto } from "./dto/comment.dto";
import { CreateTicketDto } from "./dto/create-ticket.dto";
import { EmployeeLookupQueryDto } from "./dto/employee-lookup.dto";
import { TicketQueryDto } from "./dto/ticket-query.dto";
import { UpdateTicketDto } from "./dto/update-ticket.dto";
import { RequestTransferDto } from "./dto/request-transfer.dto";
import { TicketProgressQueryDto } from "./dto/ticket-progress-query.dto";
import { TicketProgressUpdateDto } from "./dto/ticket-progress-update.dto";
import { TicketAccessService } from "./ticket-access.service";
import { hasPermission as hasPerm } from "../permissions/permission-checks";

// The API and UI expose only these three statuses. Legacy enum values are
// normalized on read and on input for backward compatibility with old clients.
function normalizeStatusInput(status?: TicketStatus | null): TicketStatus | undefined {
  if (!status) return undefined;
  if (status === TicketStatus.WAITING_USER) return TicketStatus.IN_PROGRESS;
  if (status === TicketStatus.RESOLVED) return TicketStatus.CLOSED;
  return status;
}

function visibleStatus(status: TicketStatus): TicketStatus {
  return normalizeStatusInput(status) ?? TicketStatus.OPEN;
}

const ticketInclude = {
  requester: { select: { id: true, username: true, fullName: true } },
  assignedAdmin: { select: { id: true, username: true, fullName: true } },
  manager: { select: { id: true, username: true, fullName: true } },
  createdBy: { select: { id: true, username: true, fullName: true, role: true } },
  assignedBy: { select: { id: true, username: true, fullName: true } },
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
  assignmentHistory: {
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: 50,
  },
  statusHistory: {
    orderBy: [{ changedAt: "asc" as const }, { id: "asc" as const }],
    take: 100,
  },
} satisfies Prisma.TicketInclude;

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logsService: LogsService,
    private readonly sla: SlaService,
    private readonly resolutionMetrics: TicketResolutionMetricsService,
    private readonly access: TicketAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  private markFirstResponse(ticketId: string) {
    return this.prisma.ticket.updateMany({
      where: { id: ticketId, firstRespondedAt: null },
      data: { firstRespondedAt: new Date() },
    });
  }

  private isSupportActor(actor: AuthenticatedUser) {
    return hasPerm(actor, "tickets.progress");
  }

  private isSelfServiceActor(actor: AuthenticatedUser) {
    return this.access.isSelfServiceActor(actor);
  }

  private presentTicket<
    T extends {
      status: TicketStatus;
      statusHistory?: Array<{ fromStatus: TicketStatus | null; toStatus: TicketStatus }>;
      assignmentHistory?: Array<{
        previousStatus: TicketStatus | null;
        newStatus: TicketStatus | null;
      }>;
    },
  >(ticket: T): T {
    return {
      ...ticket,
      status: visibleStatus(ticket.status),
      ...(Array.isArray(ticket.statusHistory)
        ? {
            statusHistory: ticket.statusHistory.map((entry) => ({
              ...entry,
              fromStatus: entry.fromStatus ? visibleStatus(entry.fromStatus) : entry.fromStatus,
              toStatus: visibleStatus(entry.toStatus),
            })),
          }
        : {}),
      ...(Array.isArray(ticket.assignmentHistory)
        ? {
            assignmentHistory: ticket.assignmentHistory.map((entry) => ({
              ...entry,
              previousStatus: entry.previousStatus
                ? visibleStatus(entry.previousStatus)
                : entry.previousStatus,
              newStatus: entry.newStatus ? visibleStatus(entry.newStatus) : entry.newStatus,
            })),
          }
        : {}),
    } as T;
  }

  private presentTickets<T extends Parameters<TicketsService["presentTicket"]>[0]>(
    tickets: T[],
  ): T[] {
    return tickets.map((ticket) => this.presentTicket(ticket));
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
    const affectedEmployeeId = dto.affectedEmployeeId?.trim();
    if (affectedEmployeeId && !hasPerm(actor, "tickets.progress")) {
      throw new ForbiddenException("Only support staff can create a ticket for another employee");
    }
    const affectedEmployee = affectedEmployeeId
      ? await this.prisma.adminAccount.findFirst({
          where: {
            id: affectedEmployeeId,
            role: UserRole.EMPLOYEE,
            isActive: true,
          },
          select: {
            id: true,
            username: true,
            fullName: true,
            verifiedEmail: true,
            phone: true,
            department: true,
            branch: true,
          },
        })
      : null;
    if (affectedEmployeeId && !affectedEmployee) {
      throw new BadRequestException(
        "Choose an active employee from the registered employees",
      );
    }
    if (affectedEmployee) {
      this.assertAffectedEmployeeInScope(actor, affectedEmployee.branch);
    }
    const requestedBranch = dto.branch?.trim();
    const employeeBranch = affectedEmployee?.branch?.trim();
    // Registered-employee tickets derive their branch from the employee record;
    // only a super admin may explicitly direct the ticket to another branch.
    const branchInput = affectedEmployee
      ? (actor.role === UserRole.SUPER_ADMIN ? requestedBranch || employeeBranch : employeeBranch)
      : requestedBranch;
    const branch = this.resolveCreateBranch(actor, branchInput);
    const branchExists = await this.prisma.branch.findUnique({
      where: { name: branch },
      select: { name: true, isActive: true },
    });
    if (!branchExists?.isActive) throw new BadRequestException("Choose an active branch");
    const departmentId =
      dto.departmentId?.trim() || affectedEmployee?.department?.trim() || undefined;
    await this.requireActiveDepartment(departmentId);
    const reportedById = dto.reportedBy?.trim();
    if (reportedById && !hasPerm(actor, "tickets.progress")) {
      throw new ForbiddenException("Only support staff can set the ticket reporter");
    }
    if (reportedById) {
      const reportedByActor = await this.prisma.adminAccount.findFirst({
        where: {
          id: reportedById,
          isActive: true,
        },
        select: { id: true },
      });
      if (!reportedByActor) {
        throw new BadRequestException("Choose a valid reporter");
      }
    }
    const remote = this.resolveRemoteSupport(dto);
    const supportCallTicket =
      hasPerm(actor, "tickets.progress") &&
      (Boolean(affectedEmployee) || Boolean(dto.requesterName?.trim()));
    if (dto.requesterName && !supportCallTicket) {
      throw new ForbiddenException("Only support staff can create a ticket for an unregistered caller");
    }
    if (supportCallTicket && !affectedEmployee && !dto.requesterLocation?.trim()) {
      throw new BadRequestException("The caller's location is required");
    }
    if (dto.createdAt && !hasPerm(actor, "tickets.progress")) {
      throw new ForbiddenException("Only support staff can set the ticket creation date");
    }
    // Server always generates createdAt unless support staff explicitly provides it
    const createdAtValue = dto.createdAt && hasPerm(actor, "tickets.progress")
      ? new Date(dto.createdAt)
      : new Date();
    const phoneProvided = dto.requesterPhone !== undefined;
    const phoneOverride = dto.requesterPhone?.trim() || undefined;
    const emailProvided = dto.requesterEmail !== undefined;
    const emailOverride = dto.requesterEmail?.trim().toLowerCase() || undefined;
    let requesterId: string | null = actor.id;
    let requesterUsername = actor.username;
    let requesterName = actor.fullName;
    let requesterEmail: string | undefined;
    let requesterLocation: string | undefined;
    if (affectedEmployee) {
      requesterId = null;
      requesterName = affectedEmployee.fullName;
      requesterUsername = affectedEmployee.username;
      const employeeEmail = [affectedEmployee.verifiedEmail, affectedEmployee.username]
        .find((value) => Boolean(value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)));
      requesterEmail = emailProvided ? emailOverride : employeeEmail || undefined;
      requesterLocation =
        dto.requesterLocation?.trim() || affectedEmployee.branch?.trim() || branch;
    } else if (supportCallTicket) {
      requesterId = null;
      requesterName = dto.requesterName!.trim();
      requesterEmail = emailOverride;
      requesterUsername = requesterEmail || "phone-call";
      requesterLocation = dto.requesterLocation?.trim();
    } else if (dto.requesterId || dto.requesterEmail) {
      if (hasPerm(actor, "tickets.progress") || dto.requesterId === actor.id) {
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
        createdById: actor.id,
        requesterPhone: affectedEmployee
          ? (phoneProvided ? phoneOverride : affectedEmployee.phone?.trim() || undefined)
          : supportCallTicket
            ? phoneOverride
            : phoneOverride || actor.phone,
        requesterLocation,
        branch,
        originBranch: branch,
        departmentId,
        affectedEmployeeId: affectedEmployee?.id ?? null,
        reportedBy: reportedById || affectedEmployee?.id || actor.username,
        reportedVia: dto.reportedVia ?? (supportCallTicket ? "Phone" : dto.requesterLocation ? "Walk-in" : "Other"),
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
              assignedById: actor.id,
              assignedAt: new Date(),
              firstRespondedAt: new Date(),
              assignmentHistory: {
                create: {
                  action: TicketAssignmentAction.CLAIMED,
                  actorId: actor.id,
                  actorName: actor.fullName,
                  newOwnerId: actor.id,
                  newOwnerName: actor.fullName,
                  previousStatus: TicketStatus.OPEN,
                  newStatus: TicketStatus.OPEN,
                  reason: "Ticket created and assigned to support staff",
                },
              },
            }
          : {}),
        ...(dto.createdAt && hasPerm(actor, "tickets.progress") ? { createdAt: createdAtValue } : {}),
      },
      include: ticketInclude,
    });
    await this.recordOperation(actor, "Ticket created", {
      ticketId: ticket.id,
      category: ticket.category,
      branch: ticket.branch,
    });
    return this.presentTicket(ticket);
  }

  async listTickets(actor: AuthenticatedUser, query: TicketQueryDto) {
    this.assertPersonalHistoryRole(actor, query);
    const scope = this.access.visibilityWhere(actor);
    const view = this.access.viewWhere(actor, query.view);
    const where = this.withFilters(scope, view, query);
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
    return { data: this.presentTickets(data), total, skip: query.skip, take: query.take };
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
        this.access.visibilityWhere(actor),
        this.access.availableWhere(actor),
        { status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] } },
        ...(query.branch ? [{ branch: query.branch }] : []),
        ...(query.priority ? [{ priority: query.priority }] : []),
        ...(query.category ? [{ category: query.category }] : []),
        { NOT: { transferRequests: { some: { status: TicketTransferRequestStatus.PENDING } } } },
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
    return { data: this.presentTickets(data), total, skip: query.skip, take: query.take };
  }

  async listProgressUpdates(
    actor: AuthenticatedUser,
    ticketId: string,
    query: TicketProgressQueryDto,
  ) {
    this.assertSupportRole(actor);
    const ticket = await this.requireTicket(ticketId);
    this.access.assertCanManageTicket(actor, ticket);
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
    this.access.assertCanManageTicket(actor, ticket);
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
    await this.assertCanViewTicket(actor, ticket);
    return this.presentTicket(ticket);
  }

  async listBranchTickets(
    actor: AuthenticatedUser,
    branch: string,
    query: TicketQueryDto,
  ) {
    this.assertPersonalHistoryRole(actor, query);
    this.access.assertCanAccessBranch(actor, branch);
    const scope = this.access.visibilityWhere(actor);
    const view = this.access.viewWhere(actor, query.view);
    const where = this.withFilters(scope, view, query, branch);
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
    return { data: this.presentTickets(data), total, skip: query.skip, take: query.take };
  }

  async listTicketBranches(actor: AuthenticatedUser) {
    this.assertSupportRole(actor);
    const branches = this.access.managerBranches(actor);
    return this.prisma.branch.findMany({
      where:
        actor.role === UserRole.MANAGER
          ? { name: { in: branches } }
          : undefined,
      orderBy: { name: "asc" },
      select: { name: true },
    });
  }

  async listEmployees(actor: AuthenticatedUser, query: EmployeeLookupQueryDto) {
    if (!hasPerm(actor, "tickets.create") || !hasPerm(actor, "tickets.progress")) {
      throw new ForbiddenException("Support staff ticket creation access required");
    }
    const search = query.search?.trim();
    const requestedBranch = query.branch?.trim();
    const allowedBranches = this.employeeBranchScope(actor);
    let branchWhere: Prisma.AdminAccountWhereInput["branch"];
    if (allowedBranches !== null) {
      const scopedBranches = requestedBranch
        ? allowedBranches.filter((branch) => branch === requestedBranch)
        : allowedBranches;
      if (scopedBranches.length === 0) {
        return { data: [], total: 0, skip: query.skip ?? 0, take: query.take ?? 50 };
      }
      branchWhere = scopedBranches.length === 1 ? scopedBranches[0] : { in: scopedBranches };
    } else if (requestedBranch) {
      branchWhere = requestedBranch;
    }
    const where: Prisma.AdminAccountWhereInput = {
      role: UserRole.EMPLOYEE,
      isActive: true,
      ...(branchWhere !== undefined ? { branch: branchWhere } : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: "insensitive" } },
              { username: { contains: search, mode: "insensitive" } },
              { verifiedEmail: { contains: search, mode: "insensitive" } },
              { id: { equals: search } },
            ],
          }
        : {}),
    };
    const skip = query.skip ?? 0;
    const take = query.take ?? 50;
    const [data, total] = await this.prisma.$transaction([
      this.prisma.adminAccount.findMany({
        where,
        skip,
        take,
        orderBy: [{ fullName: "asc" }, { username: "asc" }],
        select: {
          id: true,
          username: true,
          fullName: true,
          verifiedEmail: true,
          phone: true,
          department: true,
          branch: true,
          role: true,
        },
      }),
      this.prisma.adminAccount.count({ where }),
    ]);
    return { data, total, skip, take };
  }

  async getAdminDashboard(actor: AuthenticatedUser, requestedBranch?: string) {
    if (!hasPerm(actor, "dashboard.view") || !hasPerm(actor, "tickets.assign")) {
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
    const where: Prisma.TicketWhereInput = {
      AND: [
        this.access.visibilityWhere(actor),
        ...(branch ? [{ branch }] : []),
      ],
    };
    const [open, inProgress, closed, high, urgent] = await Promise.all([
      this.prisma.ticket.count({ where: { AND: [where, { status: TicketStatus.OPEN }] } }),
      this.prisma.ticket.count({ where: { AND: [where, { status: TicketStatus.IN_PROGRESS }] } }),
      this.prisma.ticket.count({ where: { AND: [where, { status: TicketStatus.CLOSED }] } }),
      this.prisma.ticket.count({ where: { AND: [where, { priority: TicketPriority.HIGH }] } }),
      this.prisma.ticket.count({ where: { AND: [where, { priority: TicketPriority.URGENT }] } }),
    ]);
    // `waitingUser` is kept for API compatibility and is always 0 in the 3-status model.
    return { branch, open, inProgress, closed, waitingUser: 0, high, urgent };
  }

  async updateTicket(actor: AuthenticatedUser, ticketId: string, dto: UpdateTicketDto) {
    const ticket = await this.requireTicket(ticketId);
    if (this.isSelfServiceActor(actor)) {
      const isRequester = ticket.requesterId === actor.id || ticket.createdById === actor.id;
      if (!isRequester) {
        throw new ForbiddenException("Ticket is outside your access scope");
      }
      if (ticket.status !== TicketStatus.OPEN) {
        throw new ForbiddenException("Only open tickets can be edited by their requester");
      }
      if (dto.status !== undefined || dto.priority !== undefined || dto.createdAt !== undefined) {
        throw new ForbiddenException(
          "Only support staff can change ticket status, priority, or creation date",
        );
      }
    } else {
      this.access.assertCanManageTicket(actor, ticket);
    }
    const requestedStatus =
      dto.status === undefined ? undefined : normalizeStatusInput(dto.status);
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
    const statusChangedAt =
      requestedStatus && requestedStatus !== ticket.status ? new Date() : undefined;
    const statusChanged = Boolean(requestedStatus && requestedStatus !== ticket.status);
    const reopened = Boolean(
      statusChanged && requestedStatus && isReopenTransition(ticket.status, requestedStatus),
    );
    if (reopened && actor.role === UserRole.ADMIN) {
      throw new ForbiddenException("Only managers or super administrators can reopen closed tickets");
    }
    const nextPriority = dto.priority ?? ticket.priority;
    let slaData: Record<string, unknown> = {};
    if (reopened) {
      const fresh = await this.sla.dueDates(nextPriority, statusChangedAt ?? new Date());
      slaData = { slaPolicyId: fresh.slaPolicyId, resolutionDueAt: fresh.resolutionDueAt };
    } else if (
      (dto.priority !== undefined && dto.priority !== ticket.priority) ||
      dto.createdAt
    ) {
      const base = dto.createdAt ? new Date(dto.createdAt) : ticket.createdAt;
      const recomputed = await this.sla.dueDates(nextPriority, base, ticket.waitingUserDurationMs);
      slaData = { ...recomputed };
    }
    const closing = statusChanged && requestedStatus === TicketStatus.CLOSED;
    const leavingClosed =
      statusChanged &&
      ticket.status === TicketStatus.CLOSED &&
      requestedStatus !== TicketStatus.CLOSED;
    const updated = await this.prisma.ticket.update({
      where: { id: ticketId },
      data: {
        ...slaData,
        ...(statusChanged && requestedStatus && statusChangedAt
          ? {
              statusHistory: {
                create: {
                  fromStatus: ticket.status,
                  toStatus: requestedStatus,
                  changedById: actor.id,
                  changedByName: actor.fullName,
                  changedAt: statusChangedAt,
                  isReopen: reopened,
                },
              },
              assignmentHistory: {
                create: {
                  action: closing
                    ? TicketAssignmentAction.CLOSED
                    : reopened
                      ? TicketAssignmentAction.REOPENED
                      : TicketAssignmentAction.STATUS_CHANGED,
                  actorId: actor.id,
                  actorName: actor.fullName,
                  previousOwnerId: ticket.assignedAdminId,
                  previousOwnerName: ticket.assignedAdminName,
                  newOwnerId: ticket.assignedAdminId,
                  newOwnerName: ticket.assignedAdminName,
                  previousStatus: ticket.status,
                  newStatus: requestedStatus,
                },
              },
              ...(this.isSupportActor(actor) && !ticket.firstRespondedAt
                ? { firstRespondedAt: statusChangedAt }
                : {}),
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
        status: requestedStatus,
        ...(dto.createdAt ? { createdAt: new Date(dto.createdAt) } : {}),
        closedAt: closing ? ticket.closedAt ?? statusChangedAt : leavingClosed ? null : undefined,
        resolvedAt: closing ? ticket.resolvedAt ?? statusChangedAt : leavingClosed ? null : undefined,
        resolvedById: closing
          ? ticket.resolvedById ?? (this.isSupportActor(actor) ? actor.id : null)
          : leavingClosed
            ? null
            : undefined,
      },
      include: ticketInclude,
    });
    if (statusChanged && requestedStatus) {
      await this.notifyStatusChange(actor, ticket, ticketId, requestedStatus, reopened);
    }
    await this.recordOperation(actor, "Ticket updated", {
      ticketId,
      status: visibleStatus(updated.status),
      ...(dto.createdAt ? { createdAt: updated.createdAt.toISOString() } : {}),
    });
    return this.presentTicket(updated);
  }

  async closeTicket(actor: AuthenticatedUser, ticketId: string) {
    const ticket = await this.requireTicket(ticketId);
    if (this.isSelfServiceActor(actor)) {
      throw new ForbiddenException("Support staff access required");
    }
    this.access.assertCanManageTicket(actor, ticket);
    if (ticket.status === TicketStatus.CLOSED) {
      const existing = await this.prisma.ticket.findUniqueOrThrow({
        where: { id: ticketId },
        include: ticketInclude,
      });
      return this.presentTicket(existing);
    }
    const closedAt = new Date();
    const closed = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.ticket.update({
        where: { id: ticketId },
        data: {
          status: TicketStatus.CLOSED,
          statusHistory: {
            create: {
              fromStatus: ticket.status,
              toStatus: TicketStatus.CLOSED,
              changedById: actor.id,
              changedByName: actor.fullName,
              changedAt: closedAt,
            },
          },
          assignmentHistory: {
            create: {
              action: TicketAssignmentAction.CLOSED,
              actorId: actor.id,
              actorName: actor.fullName,
              previousOwnerId: ticket.assignedAdminId,
              previousOwnerName: ticket.assignedAdminName,
              newOwnerId: ticket.assignedAdminId,
              newOwnerName: ticket.assignedAdminName,
              previousStatus: ticket.status,
              newStatus: TicketStatus.CLOSED,
            },
          },
          closedAt: ticket.closedAt ?? closedAt,
          resolvedAt: ticket.resolvedAt ?? closedAt,
          resolvedById: ticket.resolvedById ?? actor.id,
        },
        include: ticketInclude,
      });
      await this.notifyStatusChange(actor, ticket, ticketId, TicketStatus.CLOSED, false, transaction);
      return updated;
    });
    await this.recordOperation(actor, "Ticket closed", { ticketId });
    return this.presentTicket(closed);
  }

  async assignTicket(
    actor: AuthenticatedUser,
    ticketId: string,
    dto: AssignTicketDto,
  ) {
    const ticket = await this.requireTicket(ticketId);
    const assignee = await this.prisma.adminAccount.findUnique({
      where: { id: dto.assignedAdminId },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        branch: true,
        managedBranches: true,
        isActive: true,
      },
    });
    if (!assignee || !assignee.isActive) {
      throw new BadRequestException("Assignee must be an active account");
    }
    const isSelf = assignee.id === actor.id;
    const ticketOwner = ticket.assignedAdminId;
    const ownerName = ticket.assignedAdminName;
    const now = new Date();
    const reason = dto.reason?.trim() || undefined;

    if (actor.role === UserRole.ADMIN) {
      if (!isSelf) {
        throw new ForbiddenException("Branch admins can claim tickets or request a transfer");
      }
      if (ticketOwner && ticketOwner !== actor.id) {
        throw new ForbiddenException("Only the ticket's current assignee or a manager can reassign it");
      }
      if (ticketOwner === actor.id) {
        return this.presentTicket(
          await this.prisma.ticket.findUniqueOrThrow({
            where: { id: ticketId },
            include: ticketInclude,
          }),
        );
      }
      if (ticket.status === TicketStatus.CLOSED) {
        throw new ConflictException("Closed tickets cannot be claimed");
      }
      const pending = await this.prisma.ticketTransferRequest.findFirst({
        where: { ticketId, status: TicketTransferRequestStatus.PENDING },
        select: { id: true },
      });
      if (pending) throw new ConflictException("A manager assignment is waiting for acceptance");
      if (!this.access.isEmployeeCreated(ticket)) {
        throw new ForbiddenException("Only unassigned employee-created tickets can be claimed");
      }
      const claimed = await this.prisma.ticket.updateMany({
        where: { id: ticketId, assignedAdminId: null, status: { not: TicketStatus.CLOSED } },
        data: {
          assignedAdminId: assignee.id,
          assignedAdminName: assignee.fullName,
          assignedAdminUsername: assignee.username,
          assignedById: actor.id,
          assignedAt: ticket.assignedAt ?? now,
          ...(ticket.firstRespondedAt ? {} : { firstRespondedAt: now }),
        },
      });
      if (!claimed.count) {
        throw new ConflictException("This ticket has already been claimed or is no longer available");
      }
      await this.prisma.ticketAssignmentHistory.create({
        data: {
          ticketId,
          action: TicketAssignmentAction.CLAIMED,
          actorId: actor.id,
          actorName: actor.fullName,
          previousOwnerId: ticketOwner,
          previousOwnerName: ownerName,
          newOwnerId: assignee.id,
          newOwnerName: assignee.fullName,
          previousStatus: ticket.status,
          newStatus: ticket.status,
          reason,
        },
      });
      await this.recordOperation(actor, "Ticket assigned", {
        ticketId,
        previousAssignedAdminId: ticketOwner,
        assignedAdminId: assignee.id,
        branch: ticket.branch,
        action: TicketAssignmentAction.CLAIMED,
      });
      return this.presentTicket(
        await this.prisma.ticket.findUniqueOrThrow({
          where: { id: ticketId },
          include: ticketInclude,
        }),
      );
    }

    if (actor.role === UserRole.MANAGER) {
      this.access.assertCanManageTicket(actor, ticket);
      if (!isSelf) {
        if (assignee.role !== UserRole.ADMIN) {
          throw new BadRequestException("Managers can assign tickets to administrators only");
        }
        if (!assignee.branch) {
          throw new BadRequestException("Assignee must be an active admin with an assigned branch");
        }
        if (!this.access.canAccessBranch(actor, assignee.branch)) {
          throw new ForbiddenException("Assignee is outside your branch scope");
        }
      }
    } else if (actor.role === UserRole.SUPER_ADMIN) {
      if (!isSelf && assignee.role !== UserRole.ADMIN && assignee.role !== UserRole.MANAGER) {
        throw new BadRequestException("Assignee must be an active administrator or manager");
      }
      if (!isSelf && assignee.role === UserRole.ADMIN && !assignee.branch) {
        throw new BadRequestException("Assignee must be an active admin with an assigned branch");
      }
    } else {
      throw new ForbiddenException("Support staff access required");
    }

    if (ticketOwner === assignee.id) {
      const pending = await this.prisma.ticketTransferRequest.findMany({
        where: { ticketId, status: TicketTransferRequestStatus.PENDING },
        select: { id: true, targetAdminId: true },
      });
      if (pending.length) {
        await this.cancelPendingTransfers(ticketId, actor, pending, "Assignment confirmed by management");
      }
      return this.presentTicket(
        await this.prisma.ticket.findUniqueOrThrow({
          where: { id: ticketId },
          include: ticketInclude,
        }),
      );
    }

    const action =
      ticketOwner == null
        ? isSelf
          ? TicketAssignmentAction.CLAIMED
          : TicketAssignmentAction.ASSIGNED
        : isSelf
          ? TicketAssignmentAction.TAKEOVER
          : TicketAssignmentAction.REASSIGNED;
    const pendingTransfers = await this.prisma.ticketTransferRequest.findMany({
      where: { ticketId, status: TicketTransferRequestStatus.PENDING },
      select: { id: true, targetAdminId: true },
    });
    const updated = await this.prisma.$transaction(async (transaction) => {
      if (pendingTransfers.length) {
        await transaction.ticketTransferRequest.updateMany({
          where: { ticketId, status: TicketTransferRequestStatus.PENDING },
          data: { status: TicketTransferRequestStatus.CANCELLED, respondedAt: now },
        });
      }
      const changed = await transaction.ticket.updateMany({
        where: { id: ticketId, assignedAdminId: ticketOwner },
        data: {
          assignedAdminId: assignee.id,
          assignedAdminName: assignee.fullName,
          assignedAdminUsername: assignee.username,
          assignedById: actor.id,
          assignedAt: now,
          ...(ticket.firstRespondedAt ? {} : { firstRespondedAt: now }),
        },
      });
      if (!changed.count) {
        throw new ConflictException("Ticket assignment changed concurrently; please retry");
      }
      await transaction.ticketAssignmentHistory.create({
        data: {
          ticketId,
          action,
          actorId: actor.id,
          actorName: actor.fullName,
          previousOwnerId: ticketOwner,
          previousOwnerName: ownerName,
          newOwnerId: assignee.id,
          newOwnerName: assignee.fullName,
          previousStatus: ticket.status,
          newStatus: ticket.status,
          reason,
        },
      });
      const notifications: CreateNotificationInput[] = [];
      if (assignee.id !== actor.id) {
        notifications.push({
          userId: assignee.id,
          type: ticketOwner ? NotificationType.TICKET_REASSIGNED : NotificationType.TICKET_ASSIGNED,
          title: ticketOwner ? "Ticket reassigned to you" : "Ticket assigned to you",
          message: `Ticket #${ticket.ticketNumber} (${ticket.title}) is now assigned to you.`,
          ticketId,
          metadata: { action },
        });
      }
      if (ticketOwner && ticketOwner !== assignee.id && ticketOwner !== actor.id) {
        notifications.push({
          userId: ticketOwner,
          type: NotificationType.TICKET_REASSIGNED,
          title: "Ticket reassigned",
          message: `Ticket #${ticket.ticketNumber} was reassigned to ${assignee.fullName}.`,
          ticketId,
          metadata: { action, newOwnerId: assignee.id },
        });
      }
      for (const pending of pendingTransfers) {
        if (pending.targetAdminId && pending.targetAdminId !== assignee.id) {
          notifications.push({
            userId: pending.targetAdminId,
            type: NotificationType.TRANSFER_CANCELLED,
            title: "Transfer request cancelled",
            message: `The transfer request for ticket #${ticket.ticketNumber} was cancelled.`,
            ticketId,
            metadata: { requestId: pending.id },
          });
        }
      }
      await this.notifications.createMany(notifications, transaction);
      return transaction.ticket.findUniqueOrThrow({
        where: { id: ticketId },
        include: ticketInclude,
      });
    });
    await this.recordOperation(actor, "Ticket assigned", {
      ticketId,
      previousAssignedAdminId: ticketOwner,
      assignedAdminId: assignee.id,
      assignedByAdminId: actor.id,
      branch: ticket.branch,
      action,
    });
    return this.presentTicket(updated);
  }

  async getTransferTargets(actor: AuthenticatedUser) {
    if (!hasPerm(actor, "tickets.assign")) {
      throw new ForbiddenException("Only branch admins can request ticket transfers");
    }
    const where: Prisma.AdminAccountWhereInput = {
      role: UserRole.ADMIN,
      isActive: true,
      id: { not: actor.id },
      ...(actor.role === UserRole.MANAGER
        ? { branch: { in: this.access.managerBranches(actor) } }
        : {}),
    };
    return this.prisma.adminAccount.findMany({
      where,
      select: { id: true, username: true, fullName: true, branch: true },
      orderBy: [{ branch: "asc" }, { fullName: "asc" }],
    });
  }

  async getTransferInbox(actor: AuthenticatedUser) {
    if (!hasPerm(actor, "tickets.approve")) {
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
    if (!hasPerm(actor, "tickets.assign")) {
      throw new ForbiddenException("Only branch admins can request ticket transfers");
    }
    if (actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only the assigned administrator can request a transfer");
    }
    const ticket = await this.requireTicket(ticketId);
    if (ticket.assignedAdminId !== actor.id) {
      throw new ForbiddenException("Only the assigned admin can request a transfer");
    }
    if (ticket.status === TicketStatus.CLOSED) {
      throw new BadRequestException("Closed tickets cannot be transferred");
    }
    const target = await this.prisma.adminAccount.findUnique({
      where: { id: dto.targetAdminId },
      select: { id: true, username: true, fullName: true, role: true, branch: true, isActive: true },
    });
    if (!target || target.role !== UserRole.ADMIN || !target.isActive || !target.branch) {
      throw new BadRequestException("Transfer recipient must be an active admin with an assigned branch");
    }
    if (target.id === actor.id) {
      throw new BadRequestException("Choose a different admin as transfer recipient");
    }
    const reason = dto.message?.trim();
    if (!reason) throw new BadRequestException("A transfer reason is required");
    const pending = await this.prisma.ticketTransferRequest.findFirst({
      where: { ticketId, status: TicketTransferRequestStatus.PENDING },
      select: { id: true },
    });
    if (pending) throw new ConflictException("A transfer request is already pending for this ticket");

    const request = await this.prisma.$transaction(async (transaction) => {
      const created = await transaction.ticketTransferRequest.create({
        data: {
          ticketId,
          requestedByAdminId: actor.id,
          requesterName: actor.fullName,
          requesterUsername: actor.username,
          targetAdminId: target.id,
          targetName: target.fullName,
          targetUsername: target.username,
          message: reason,
        },
      });
      await transaction.ticketAssignmentHistory.create({
        data: {
          ticketId,
          action: TicketAssignmentAction.TRANSFER_REQUESTED,
          actorId: actor.id,
          actorName: actor.fullName,
          previousOwnerId: ticket.assignedAdminId,
          previousOwnerName: ticket.assignedAdminName,
          newOwnerId: target.id,
          newOwnerName: target.fullName,
          previousStatus: ticket.status,
          newStatus: ticket.status,
          reason,
        },
      });
      await this.notifications.create(
        {
          userId: target.id,
          type: NotificationType.TRANSFER_REQUESTED,
          title: "Ticket transfer requested",
          message: `${actor.fullName} requested to transfer ticket #${ticket.ticketNumber} (${ticket.title}) to you.`,
          ticketId,
          metadata: { requestId: created.id },
        },
        transaction,
      );
      return created;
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
    if (!hasPerm(actor, "tickets.approve")) {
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
    if (transfer.status !== TicketTransferRequestStatus.PENDING) {
      throw new ConflictException("Transfer request has already been answered");
    }
    if (approve && actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only an administrator can accept a transfer");
    }
    await this.prisma.$transaction(async (transaction) => {
      const respondedAt = new Date();
      const changed = await transaction.ticketTransferRequest.updateMany({
        where: {
          id: requestId,
          targetAdminId: actor.id,
          status: TicketTransferRequestStatus.PENDING,
        },
        data: {
          status: approve
            ? TicketTransferRequestStatus.ACCEPTED
            : TicketTransferRequestStatus.REJECTED,
          respondedAt,
        },
      });
      if (!changed.count) throw new ConflictException("Transfer request has already been answered");
      if (approve) {
        if (!actor.branch) throw new BadRequestException("Receiving admin has no assigned branch");
        const ownershipChanged = await transaction.ticket.updateMany({
          where: { id: transfer.ticketId, assignedAdminId: transfer.ticket.assignedAdminId },
          data: {
            assignedAdminId: actor.id,
            assignedAdminName: actor.fullName,
            assignedAdminUsername: actor.username,
            assignedById: actor.id,
            assignedAt: respondedAt,
          },
        });
        if (!ownershipChanged.count) {
          throw new ConflictException("Ticket ownership changed while responding");
        }
        await transaction.ticketAssignmentHistory.create({
          data: {
            ticketId: transfer.ticketId,
            action: TicketAssignmentAction.TRANSFER_ACCEPTED,
            actorId: actor.id,
            actorName: actor.fullName,
            previousOwnerId: transfer.ticket.assignedAdminId,
            previousOwnerName: transfer.ticket.assignedAdminName,
            newOwnerId: actor.id,
            newOwnerName: actor.fullName,
            previousStatus: transfer.ticket.status,
            newStatus: transfer.ticket.status,
            reason: transfer.message ?? undefined,
          },
        });
        if (transfer.requestedByAdminId && transfer.requestedByAdminId !== actor.id) {
          await this.notifications.create(
            {
              userId: transfer.requestedByAdminId,
              type: NotificationType.TRANSFER_ACCEPTED,
              title: "Transfer accepted",
              message: `${actor.fullName} accepted the transfer of ticket #${transfer.ticket.ticketNumber}.`,
              ticketId: transfer.ticketId,
              metadata: { requestId },
            },
            transaction,
          );
        }
      } else {
        await transaction.ticketAssignmentHistory.create({
          data: {
            ticketId: transfer.ticketId,
            action: TicketAssignmentAction.TRANSFER_REJECTED,
            actorId: actor.id,
            actorName: actor.fullName,
            previousOwnerId: transfer.ticket.assignedAdminId,
            previousOwnerName: transfer.ticket.assignedAdminName,
            newOwnerId: transfer.targetAdminId,
            newOwnerName: transfer.targetName,
            previousStatus: transfer.ticket.status,
            newStatus: transfer.ticket.status,
            reason: transfer.message ?? undefined,
          },
        });
        if (transfer.requestedByAdminId) {
          await this.notifications.create(
            {
              userId: transfer.requestedByAdminId,
              type: NotificationType.TRANSFER_REJECTED,
              title: "Transfer rejected",
              message: `${actor.fullName} rejected the transfer of ticket #${transfer.ticket.ticketNumber}.`,
              ticketId: transfer.ticketId,
              metadata: { requestId },
            },
            transaction,
          );
        }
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
    return { id: requestId, status: approve ? "ACCEPTED" : "REJECTED" };
  }

  async cancelTransfer(
    actor: AuthenticatedUser,
    requestId: string,
    dto: CancelTransferDto,
  ) {
    if (!hasPerm(actor, "tickets.assign")) {
      throw new ForbiddenException("Only authorized staff can cancel transfer requests");
    }
    const transfer = await this.prisma.ticketTransferRequest.findUnique({
      where: { id: requestId },
      include: { ticket: true },
    });
    if (!transfer) throw new NotFoundException("Transfer request not found");
    if (transfer.status !== TicketTransferRequestStatus.PENDING) {
      throw new ConflictException("Transfer request has already been answered");
    }
    const isRequester = transfer.requestedByAdminId === actor.id;
    const canManage =
      actor.role === UserRole.SUPER_ADMIN ||
      (actor.role === UserRole.MANAGER && this.access.canManageTicket(actor, transfer.ticket));
    if (!isRequester && !canManage) {
      throw new ForbiddenException("Only the requester or a manager can cancel this transfer request");
    }
    const reason = dto.reason?.trim() || undefined;
    await this.prisma.$transaction(async (transaction) => {
      const changed = await transaction.ticketTransferRequest.updateMany({
        where: { id: requestId, status: TicketTransferRequestStatus.PENDING },
        data: { status: TicketTransferRequestStatus.CANCELLED, respondedAt: new Date() },
      });
      if (!changed.count) throw new ConflictException("Transfer request has already been answered");
      await transaction.ticketAssignmentHistory.create({
        data: {
          ticketId: transfer.ticketId,
          action: TicketAssignmentAction.TRANSFER_CANCELLED,
          actorId: actor.id,
          actorName: actor.fullName,
          previousOwnerId: transfer.ticket.assignedAdminId,
          previousOwnerName: transfer.ticket.assignedAdminName,
          newOwnerId: transfer.targetAdminId,
          newOwnerName: transfer.targetName,
          previousStatus: transfer.ticket.status,
          newStatus: transfer.ticket.status,
          reason,
        },
      });
      const notifications: CreateNotificationInput[] = [];
      if (transfer.targetAdminId && transfer.targetAdminId !== actor.id) {
        notifications.push({
          userId: transfer.targetAdminId,
          type: NotificationType.TRANSFER_CANCELLED,
          title: "Transfer request cancelled",
          message: `The transfer request for ticket #${transfer.ticket.ticketNumber} was cancelled.`,
          ticketId: transfer.ticketId,
          metadata: { requestId },
        });
      }
      if (transfer.requestedByAdminId && transfer.requestedByAdminId !== actor.id) {
        notifications.push({
          userId: transfer.requestedByAdminId,
          type: NotificationType.TRANSFER_CANCELLED,
          title: "Transfer request cancelled",
          message: `Your transfer request for ticket #${transfer.ticket.ticketNumber} was cancelled.`,
          ticketId: transfer.ticketId,
          metadata: { requestId },
        });
      }
      await this.notifications.createMany(notifications, transaction);
    });
    await this.recordOperation(actor, "Ticket transfer cancelled", {
      ticketId: transfer.ticketId,
      transferRequestId: requestId,
      requestedByAdminId: transfer.requestedByAdminId,
      targetAdminId: transfer.targetAdminId,
      branch: transfer.ticket.branch,
      reason,
    });
    return { id: requestId, status: "CANCELLED" };
  }

  async addComment(actor: AuthenticatedUser, ticketId: string, dto: CommentDto) {
    const ticket = await this.requireTicket(ticketId);
    this.assertCanInteractWithTicket(actor, ticket);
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
    this.assertCanInteractWithTicket(actor, ticket);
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
    await this.assertCanViewTicket(actor, ticket);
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
    const status = normalizeStatusInput(query.status);
    const where = this.withFilters(this.access.visibilityWhere(actor), {}, query, undefined, status);
    const resolutionMetricsPromise = this.resolutionMetrics.summarize({
      from: query.from,
      to: query.to,
      ...(query.branch ? { branch: query.branch } : {}),
      assignedAdminId: query.assignedAdminId,
      category: query.category,
      priority: query.priority,
      ...(status && status !== TicketStatus.CLOSED ? { status } : {}),
      closed: query.closed,
      scopeSql: this.access.scopePredicate(actor, "t"),
    });
    const monthlyConditions: Prisma.Sql[] = [this.access.scopePredicate(actor)];
    if (query.branch) monthlyConditions.push(Prisma.sql`"branch" = ${query.branch}`);
    if (query.assignedAdminId) {
      monthlyConditions.push(Prisma.sql`"assignedAdminId" = ${query.assignedAdminId}`);
    }
    if (query.category) monthlyConditions.push(Prisma.sql`"category"::text = ${query.category}`);
    if (query.priority) monthlyConditions.push(Prisma.sql`"priority"::text = ${query.priority}`);
    if (status === TicketStatus.CLOSED) {
      monthlyConditions.push(Prisma.sql`"status"::text = 'CLOSED'`);
    } else if (status) {
      monthlyConditions.push(Prisma.sql`"status"::text = ${status}`);
    }
    if (query.closed !== undefined) {
      monthlyConditions.push(query.closed
        ? Prisma.sql`"status"::text = 'CLOSED'`
        : Prisma.sql`"status"::text <> 'CLOSED'`);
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
        Promise.resolve(0),
        this.prisma.ticket.count({
          where: { ...where, status: TicketStatus.CLOSED },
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
            ...(actor.role === UserRole.MANAGER
              ? { branch: { in: this.access.managerBranches(actor) } }
              : {}),
          },
          select: { id: true, username: true, fullName: true, branch: true },
          orderBy: [{ branch: "asc" }, { fullName: "asc" }],
        }),
        this.prisma.ticket.findMany({
          where: {
            ...where,
            status: TicketStatus.CLOSED,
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
        status === TicketStatus.CLOSED &&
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
      where: this.access.visibilityWhere(actor),
      _count: { _all: true },
      orderBy: [{ branch: "asc" }, { status: "asc" }],
    });
    return rows.map(({ branch, status, _count }) => ({
      branch,
      status: visibleStatus(status),
      count: _count._all,
    }));
  }

  private async requireTicket(ticketId: string) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: { createdBy: { select: { role: true } } },
    });
    if (!ticket) throw new NotFoundException("Ticket not found");
    return ticket;
  }

  private withFilters(
    scope: Prisma.TicketWhereInput,
    view: Prisma.TicketWhereInput,
    query: TicketQueryDto,
    branchOverride?: string,
    normalizedStatus?: TicketStatus,
  ): Prisma.TicketWhereInput {
    const status = normalizedStatus ?? normalizeStatusInput(query.status);
    const branch = branchOverride ?? query.branch;
    const filters: Prisma.TicketWhereInput = {
      ...(branch ? { branch } : {}),
      ...(query.assignedAdminId ? { assignedAdminId: query.assignedAdminId } : {}),
      ...(status ? { status } : {}),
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
      ...(query.closed === undefined
        ? {}
        : { status: query.closed ? TicketStatus.CLOSED : { not: TicketStatus.CLOSED } }),
    };
    return { AND: [scope, view, filters] };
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
    if (this.isSelfServiceActor(actor)) {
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

  private employeeBranchScope(actor: AuthenticatedUser): string[] | null {
    return this.access.employeeBranchScope(actor);
  }

  private assertAffectedEmployeeInScope(actor: AuthenticatedUser, branch?: string | null) {
    if (actor.role === UserRole.SUPER_ADMIN) return;
    const employeeBranch = branch?.trim();
    if (!employeeBranch) {
      throw new BadRequestException("The selected employee has no assigned branch");
    }
    const allowedBranches = this.employeeBranchScope(actor) ?? [];
    if (!allowedBranches.includes(employeeBranch)) {
      throw new ForbiddenException("The selected employee is outside your assigned branches");
    }
  }

  private async assertCanViewTicket(
    actor: AuthenticatedUser,
    ticket: {
      id: string;
      branch: string;
      requesterId: string | null;
      affectedEmployeeId: string | null;
      createdById: string | null;
      createdBy?: { role: UserRole } | null;
      assignedAdminId: string | null;
      assignedAdminName?: string | null;
      status: TicketStatus;
    },
  ) {
    let transferred = false;
    if (actor.role === UserRole.ADMIN && !this.access.canViewTicket(actor, ticket)) {
      transferred = await this.access.isTransferredHistoryFor(actor, ticket.id);
    }
    if (!this.access.canViewTicket(actor, ticket, transferred)) {
      throw new ForbiddenException("Ticket is outside your access scope");
    }
  }

  private assertCanInteractWithTicket(
    actor: AuthenticatedUser,
    ticket: {
      requesterId: string | null;
      createdById: string | null;
      createdBy?: { role: UserRole } | null;
      affectedEmployeeId: string | null;
      branch: string;
      assignedAdminId: string | null;
      status: TicketStatus;
    },
  ) {
    if (this.isSelfServiceActor(actor)) {
      if (ticket.requesterId !== actor.id && ticket.createdById !== actor.id) {
        throw new ForbiddenException("Ticket is outside your access scope");
      }
      return;
    }
    this.access.assertCanManageTicket(actor, ticket);
  }

  private async cancelPendingTransfers(
    ticketId: string,
    actor: AuthenticatedUser,
    pending: Array<{ id: string; targetAdminId: string | null }>,
    reason: string,
  ) {
    if (!pending.length) return;
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      await transaction.ticketTransferRequest.updateMany({
        where: { ticketId, status: TicketTransferRequestStatus.PENDING },
        data: { status: TicketTransferRequestStatus.CANCELLED, respondedAt: now },
      });
      for (const request of pending) {
        await transaction.ticketAssignmentHistory.create({
          data: {
            ticketId,
            action: TicketAssignmentAction.TRANSFER_CANCELLED,
            actorId: actor.id,
            actorName: actor.fullName,
            newOwnerId: request.targetAdminId,
            reason,
          },
        });
      }
      await this.notifications.createMany(
        pending.flatMap((request) =>
          request.targetAdminId && request.targetAdminId !== actor.id
            ? [
                {
                  userId: request.targetAdminId,
                  type: NotificationType.TRANSFER_CANCELLED,
                  title: "Transfer request cancelled",
                  message: "A pending ticket transfer request was cancelled by management.",
                  ticketId,
                  metadata: { requestId: request.id },
                },
              ]
            : [],
        ),
        transaction,
      );
    });
  }

  private async notifyStatusChange(
    actor: AuthenticatedUser,
    ticket: {
      ticketNumber: number;
      title: string;
      requesterId: string | null;
      assignedAdminId: string | null;
    },
    ticketId: string,
    status: TicketStatus,
    reopened: boolean,
    client?: Prisma.TransactionClient,
  ) {
    const type = reopened
      ? NotificationType.TICKET_REOPENED
      : status === TicketStatus.CLOSED
        ? NotificationType.TICKET_CLOSED
        : NotificationType.TICKET_STATUS_CHANGED;
    const title = reopened
      ? "Ticket reopened"
      : status === TicketStatus.CLOSED
        ? "Ticket closed"
        : "Ticket status updated";
    const message = `Ticket #${ticket.ticketNumber} (${ticket.title}) is now ${visibleStatus(status)}.`;
    const notifications: CreateNotificationInput[] = [];
    if (ticket.requesterId && ticket.requesterId !== actor.id) {
      notifications.push({
        userId: ticket.requesterId,
        type,
        title,
        message,
        ticketId,
        metadata: { status: visibleStatus(status) },
      });
    }
    if (ticket.assignedAdminId && ticket.assignedAdminId !== actor.id) {
      notifications.push({
        userId: ticket.assignedAdminId,
        type,
        title,
        message,
        ticketId,
        metadata: { status: visibleStatus(status) },
      });
    }
    await this.notifications.createMany(notifications, client);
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

  private assertManager(actor: AuthenticatedUser) {
    if (!hasPerm(actor, "tickets.analytics.view")) {
      throw new ForbiddenException("Manager access required");
    }
  }

  private assertSupportRole(actor: AuthenticatedUser) {
    if (!hasPerm(actor, "tickets.progress")) {
      throw new ForbiddenException("Support staff access required");
    }
  }

  private assertPersonalHistoryRole(actor: AuthenticatedUser, query: TicketQueryDto) {
    if (
      query.personalHistory &&
      !hasPerm(actor, "tickets.progress")
    ) {
      throw new ForbiddenException("Personal closed-ticket history is available to administrators and managers");
    }
  }
}
