import { ForbiddenException, Injectable } from "@nestjs/common";
import {
  Prisma,
  TicketStatus,
  TicketTransferRequestStatus,
  UserRole,
} from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuthenticatedUser } from "../auth/authenticated-user";

export type TicketView = "all" | "available" | "mine" | "transferred";

type TicketAccessShape = {
  branch: string;
  requesterId?: string | null;
  affectedEmployeeId?: string | null;
  createdById?: string | null;
  createdBy?: { role: UserRole } | null;
  assignedAdminId?: string | null;
  assignedAdminName?: string | null;
  status?: TicketStatus;
};

@Injectable()
export class TicketAccessService {
  constructor(private readonly prisma: PrismaService) {}

  isSelfServiceActor(actor: AuthenticatedUser) {
    return actor.role === UserRole.EMPLOYEE;
  }

  managerBranches(actor: AuthenticatedUser): string[] {
    return [
      ...new Set([
        ...(actor.managedBranches ?? []),
        ...(actor.branch ? [actor.branch] : []),
      ]),
    ].filter(Boolean);
  }

  employeeBranchScope(actor: AuthenticatedUser): string[] | null {
    if (actor.role === UserRole.SUPER_ADMIN) return null;
    if (actor.role === UserRole.MANAGER) return this.managerBranches(actor);
    return actor.branch ? [actor.branch] : [];
  }

  /** Employee-created tickets: created by an EMPLOYEE account, or legacy rows without creator metadata that reference an employee. */
  employeeCreatedWhere(): Prisma.TicketWhereInput {
    return {
      OR: [
        { createdBy: { is: { role: UserRole.EMPLOYEE } } },
        {
          createdById: null,
          OR: [{ requesterId: { not: null } }, { affectedEmployeeId: { not: null } }],
        },
      ],
    };
  }

  isEmployeeCreated(ticket: TicketAccessShape): boolean {
    if (ticket.createdBy?.role) return ticket.createdBy.role === UserRole.EMPLOYEE;
    if (ticket.createdById) return false;
    return Boolean(ticket.requesterId) || Boolean(ticket.affectedEmployeeId);
  }

  availableWhere(actor: AuthenticatedUser): Prisma.TicketWhereInput {
    const scope: Prisma.TicketWhereInput[] = [
      { assignedAdminId: null },
      { status: { not: TicketStatus.CLOSED } },
      this.employeeCreatedWhere(),
    ];
    if (actor.role === UserRole.MANAGER) {
      scope.push({ branch: { in: this.managerBranches(actor) } });
    }
    return { AND: scope };
  }

  ownWhere(actor: AuthenticatedUser): Prisma.TicketWhereInput {
    return {
      OR: [
        { assignedAdminId: actor.id },
        { createdById: actor.id, assignedAdminId: null },
      ],
    };
  }

  transferredHistoryWhere(actor: AuthenticatedUser): Prisma.TicketWhereInput {
    return {
      AND: [
        { assignedAdminId: { not: actor.id } },
        {
          OR: [
            {
              transferRequests: {
                some: {
                  requestedByAdminId: actor.id,
                  status: {
                    in: [
                      TicketTransferRequestStatus.ACCEPTED,
                      TicketTransferRequestStatus.APPROVED,
                    ],
                  },
                },
              },
            },
            {
              assignmentHistory: {
                some: {
                  previousOwnerId: actor.id,
                  newOwnerId: { not: actor.id },
                },
              },
            },
          ],
        },
      ],
    };
  }

  visibilityWhere(actor: AuthenticatedUser): Prisma.TicketWhereInput {
    switch (actor.role) {
      case UserRole.SUPER_ADMIN:
        return {};
      case UserRole.MANAGER: {
        const branches = this.managerBranches(actor);
        return branches.length ? { branch: { in: branches } } : { id: { in: [] } };
      }
      case UserRole.ADMIN:
        return {
          OR: [
            { assignedAdminId: actor.id },
            { createdById: actor.id, assignedAdminId: null },
            {
              AND: [
                { assignedAdminId: null },
                { status: { not: TicketStatus.CLOSED } },
                this.employeeCreatedWhere(),
              ],
            },
            this.transferredHistoryWhere(actor),
          ],
        };
      default:
        return {
          OR: [{ requesterId: actor.id }, { createdById: actor.id }],
        };
    }
  }

  viewWhere(actor: AuthenticatedUser, view?: TicketView): Prisma.TicketWhereInput {
    if (!view || view === "all") return {};
    if (actor.role === UserRole.EMPLOYEE) return {};
    if (view === "available") return this.availableWhere(actor);
    if (view === "mine") return this.ownWhere(actor);
    return this.transferredHistoryWhere(actor);
  }

  canAccessBranch(actor: AuthenticatedUser, branch: string): boolean {
    if (actor.role === UserRole.SUPER_ADMIN) return true;
    if (actor.role === UserRole.MANAGER) return this.managerBranches(actor).includes(branch);
    if (actor.role === UserRole.ADMIN) return true;
    return false;
  }

  assertCanAccessBranch(actor: AuthenticatedUser, branch: string) {
    if (!this.canAccessBranch(actor, branch)) {
      throw new ForbiddenException("Ticket is outside your branch scope");
    }
  }

  canViewTicket(
    actor: AuthenticatedUser,
    ticket: TicketAccessShape,
    isTransferredHistory = false,
  ): boolean {
    if (actor.role === UserRole.SUPER_ADMIN) return true;
    if (actor.role === UserRole.MANAGER) {
      return this.managerBranches(actor).includes(ticket.branch);
    }
    if (actor.role === UserRole.ADMIN) {
      if (ticket.assignedAdminId === actor.id) return true;
      if (ticket.createdById === actor.id && ticket.assignedAdminId == null) return true;
      if (
        ticket.assignedAdminId == null &&
        ticket.status !== TicketStatus.CLOSED &&
        this.isEmployeeCreated(ticket)
      ) {
        return true;
      }
      return isTransferredHistory;
    }
    return ticket.requesterId === actor.id || ticket.createdById === actor.id;
  }

  async isTransferredHistoryFor(actor: AuthenticatedUser, ticketId: string): Promise<boolean> {
    if (actor.role !== UserRole.ADMIN) return false;
    const [transferRequests, history] = await Promise.all([
      this.prisma.ticketTransferRequest.count({
        where: {
          ticketId,
          requestedByAdminId: actor.id,
          status: {
            in: [
              TicketTransferRequestStatus.ACCEPTED,
              TicketTransferRequestStatus.APPROVED,
            ],
          },
        },
      }),
      this.prisma.ticketAssignmentHistory.count({
        where: {
          ticketId,
          previousOwnerId: actor.id,
          newOwnerId: { not: actor.id },
        },
      }),
    ]);
    return transferRequests > 0 || history > 0;
  }

  canManageTicket(actor: AuthenticatedUser, ticket: TicketAccessShape): boolean {
    if (actor.role === UserRole.SUPER_ADMIN) return true;
    if (actor.role === UserRole.MANAGER) {
      return this.managerBranches(actor).includes(ticket.branch);
    }
    if (actor.role === UserRole.ADMIN) {
      return ticket.assignedAdminId === actor.id;
    }
    return false;
  }

  assertCanManageTicket(actor: AuthenticatedUser, ticket: TicketAccessShape) {
    if (this.canManageTicket(actor, ticket)) return;
    if (actor.role === UserRole.EMPLOYEE) {
      throw new ForbiddenException("Support staff access required");
    }
    if (actor.role === UserRole.ADMIN) {
      throw new ForbiddenException("Only the assigned admin can manage this ticket");
    }
    throw new ForbiddenException("Ticket is outside your branch scope");
  }

  private column(name: string, alias?: string) {
    return alias ? Prisma.raw(`"${alias}"."${name}"`) : Prisma.raw(`"${name}"`);
  }

  /**
   * SQL predicate equivalent of visibilityWhere() for raw analytics/report queries.
   * Alias must be a trusted identifier (never user input).
   */
  scopePredicate(actor: AuthenticatedUser, alias?: string): Prisma.Sql {
    const col = (name: string) => this.column(name, alias);
    if (actor.role === UserRole.SUPER_ADMIN) return Prisma.sql`TRUE`;
    if (actor.role === UserRole.MANAGER) {
      const branches = this.managerBranches(actor);
      if (!branches.length) return Prisma.sql`FALSE`;
      return Prisma.sql`${col("branch")} IN (${Prisma.join(branches)})`;
    }
    if (actor.role === UserRole.ADMIN) {
      return Prisma.sql`(
        ${col("assignedAdminId")} = ${actor.id}
        OR (${col("createdById")} = ${actor.id} AND ${col("assignedAdminId")} IS NULL)
        OR (
          ${col("assignedAdminId")} IS NULL
          AND ${col("status")}::text <> 'CLOSED'
          AND (
            ${col("requesterId")} IS NOT NULL
            OR ${col("affectedEmployeeId")} IS NOT NULL
            OR EXISTS (
              SELECT 1 FROM "AdminAccount" _acc
              WHERE _acc."id" = ${col("createdById")} AND _acc."role" = 'EMPLOYEE'
            )
          )
        )
        OR (
          ${col("assignedAdminId")} IS DISTINCT FROM ${actor.id}
          AND (
            EXISTS (
              SELECT 1 FROM "TicketTransferRequest" _tr
              WHERE _tr."ticketId" = ${col("id")}
                AND _tr."requestedByAdminId" = ${actor.id}
                AND _tr."status"::text IN ('ACCEPTED', 'APPROVED')
            )
            OR EXISTS (
              SELECT 1 FROM "TicketAssignmentHistory" _ah
              WHERE _ah."ticketId" = ${col("id")}
                AND _ah."previousOwnerId" = ${actor.id}
                AND _ah."newOwnerId" IS DISTINCT FROM ${actor.id}
            )
          )
        )
      )`;
    }
    return Prisma.sql`(${col("requesterId")} = ${actor.id} OR ${col("createdById")} = ${actor.id})`;
  }
}
