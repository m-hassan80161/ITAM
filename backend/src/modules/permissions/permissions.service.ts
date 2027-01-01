import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { UserPermissionOverrideEffect, UserRole } from "@prisma/client";
import { PrismaService } from "../../common/prisma/prisma.service";
import { LogsService } from "../logs/logs.service";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  PERMISSION_KEYS,
  PERMISSION_MODULES,
  SUPER_ADMIN_PERMISSION_KEYS,
} from "./permission-catalog";
import { effectivePermissionKeys } from "./permission-checks";

const MANAGE_KEY = "roles.permissions.manage";

@Injectable()
export class PermissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logsService: LogsService,
  ) {}

  hasAllPermissions(actor: Pick<AuthenticatedUser, "role" | "permissions">, required: string[]) {
    if (actor.role === UserRole.SUPER_ADMIN) return true;
    const owned = new Set(actor.permissions ?? []);
    return required.every((permission) => owned.has(permission));
  }

  assertCanManageRoles(actor: AuthenticatedUser) {
    if (actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException("Only super administrators can manage role permissions");
    }
    if (!this.hasAllPermissions(actor, [MANAGE_KEY])) {
      throw new ForbiddenException("Insufficient permissions");
    }
  }

  async permissionsForRole(role: UserRole): Promise<string[]> {
    if (role === UserRole.SUPER_ADMIN) return [...SUPER_ADMIN_PERMISSION_KEYS];
    const rows = await this.prisma.rolePermission.findMany({
      where: { role },
      select: { permission: { select: { key: true } } },
    });
    return rows.map((row) => row.permission.key).sort();
  }

  async catalog() {
    const definitions = new Map(PERMISSION_CATALOG.map((item) => [item.key, item]));
    const rows = await this.prisma.permission.findMany({
      orderBy: [{ module: "asc" }, { sortOrder: "asc" }, { key: "asc" }],
      select: {
        key: true, module: true, action: true, labelAr: true, labelEn: true,
        isSensitive: true, sortOrder: true,
      },
    });
    const permissions = (rows.length ? rows : PERMISSION_CATALOG).map((row) => ({
      ...row,
      managed: definitions.has(row.key),
    }));
    return {
      modules: PERMISSION_MODULES,
      permissions,
      roles: [UserRole.EMPLOYEE, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN],
      lockedRole: UserRole.SUPER_ADMIN,
    };
  }

  async getRolePermissions(role: UserRole) {
    this.assertKnownRole(role);
    const assigned = await this.permissionsForRole(role);
    return {
      role,
      locked: role === UserRole.SUPER_ADMIN,
      permissionKeys: assigned,
      total: assigned.length,
    };
  }

  async updateRolePermissions(actor: AuthenticatedUser, role: UserRole, permissionKeys: string[]) {
    this.assertCanManageRoles(actor);
    this.assertKnownRole(role);
    if (role === UserRole.SUPER_ADMIN) {
      throw new BadRequestException("Super administrator permissions cannot be modified");
    }
    const requested = [...new Set(permissionKeys ?? [])];
    const known = new Set(PERMISSION_KEYS);
    const unknown = requested.filter((key) => !known.has(key));
    if (unknown.length) {
      throw new BadRequestException(`Unknown permission(s): ${unknown.join(", ")}`);
    }
    if (actor.role !== UserRole.SUPER_ADMIN) {
      const owned = new Set(actor.permissions ?? []);
      const escalations = requested.filter((key) => !owned.has(key));
      if (escalations.length) {
        throw new ForbiddenException(
          `You cannot grant permissions you do not hold: ${escalations.join(", ")}`,
        );
      }
      if (role === actor.role) {
        throw new ForbiddenException("You cannot modify permissions for your own role");
      }
    }

    const before = await this.permissionsForRole(role);
    const beforeSet = new Set(before);
    const afterSet = new Set(requested);
    const added = requested.filter((key) => !beforeSet.has(key)).sort();
    const removed = before.filter((key) => !afterSet.has(key)).sort();

    await this.prisma.$transaction(async (transaction) => {
      const catalog = await transaction.permission.findMany({ select: { id: true, key: true } });
      const byKey = new Map(catalog.map((row) => [row.key, row.id]));
      const missing = requested.filter((key) => !byKey.has(key));
      if (missing.length) {
        throw new BadRequestException(`Permission(s) not seeded: ${missing.join(", ")}`);
      }
      await transaction.rolePermission.deleteMany({ where: { role } });
      if (requested.length) {
        await transaction.rolePermission.createMany({
          data: requested.map((key) => ({
            role,
            permissionId: byKey.get(key) as string,
            assignedById: actor.id,
          })),
          skipDuplicates: true,
        });
      }
    });

    await this.logsService.safeRecord(
      this.logsService.audit(actor.id, "Role permissions updated", {
        targetRole: role,
        added,
        removed,
        beforeCount: before.length,
        afterCount: requested.length,
      }),
    );

    return {
      role,
      locked: false,
      permissionKeys: [...requested].sort(),
      total: requested.length,
      added,
      removed,
    };
  }

  async defaultPermissionsFor(role: UserRole): Promise<string[]> {
    if (role === UserRole.SUPER_ADMIN) return [...SUPER_ADMIN_PERMISSION_KEYS];
    return [...(DEFAULT_ROLE_PERMISSIONS[role] ?? [])];
  }

  async listPermissionUsers(search?: string) {
    const term = search?.trim() ?? "";
    return this.prisma.adminAccount.findMany({
      where: {
        ...(term
          ? {
              OR: [
                { username: { contains: term, mode: "insensitive" as const } },
                { fullName: { contains: term, mode: "insensitive" as const } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        branch: true,
        managedBranches: true,
        isActive: true,
      },
      orderBy: [{ role: "asc" }, { fullName: "asc" }, { username: "asc" }],
      take: 100,
    });
  }

  async getUserOverrides(userId: string) {
    const user = await this.requirePermissionUser(userId);
    const roleKeys = await this.permissionsForRole(user.role);
    const rows = await this.prisma.userPermissionOverride.findMany({
      where: { userId },
      select: { effect: true, permission: { select: { key: true } } },
    });
    const overrides = rows.map((row) => ({
      permissionKey: row.permission.key,
      effect: row.effect,
    }));
    return {
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      branch: user.branch,
      managedBranches: user.managedBranches,
      locked: user.role === UserRole.SUPER_ADMIN,
      rolePermissionKeys: roleKeys,
      allowKeys: overrides
        .filter((row) => row.effect === UserPermissionOverrideEffect.ALLOW)
        .map((row) => row.permissionKey)
        .sort(),
      denyKeys: overrides
        .filter((row) => row.effect === UserPermissionOverrideEffect.DENY)
        .map((row) => row.permissionKey)
        .sort(),
      effectivePermissionKeys: effectivePermissionKeys(
        user.role,
        roleKeys,
        overrides,
        PERMISSION_KEYS,
      ),
    };
  }

  async updateUserOverrides(
    actor: AuthenticatedUser,
    userId: string,
    allowKeysInput: string[],
    denyKeysInput: string[],
  ) {
    this.assertCanManageRoles(actor);
    const user = await this.requirePermissionUser(userId);
    if (user.role === UserRole.SUPER_ADMIN) {
      throw new BadRequestException("Super administrator permissions cannot be modified");
    }
    const allowKeys = [...new Set(allowKeysInput ?? [])];
    const denyKeys = [...new Set(denyKeysInput ?? [])];
    const overlap = allowKeys.filter((key) => denyKeys.includes(key));
    if (overlap.length) {
      throw new BadRequestException(
        `Permission(s) cannot be both allowed and denied: ${overlap.join(", ")}`,
      );
    }
    const known = new Set(PERMISSION_KEYS);
    const unknown = [...new Set([...allowKeys, ...denyKeys])].filter((key) => !known.has(key));
    if (unknown.length) {
      throw new BadRequestException(`Unknown permission(s): ${unknown.join(", ")}`);
    }

    const before = await this.getUserOverrides(userId);
    const beforeAllow = new Set(before.allowKeys);
    const beforeDeny = new Set(before.denyKeys);

    await this.prisma.$transaction(async (transaction) => {
      const catalog = await transaction.permission.findMany({ select: { id: true, key: true } });
      const byKey = new Map(catalog.map((row) => [row.key, row.id]));
      const missing = [...allowKeys, ...denyKeys].filter((key) => !byKey.has(key));
      if (missing.length) {
        throw new BadRequestException(`Permission(s) not seeded: ${missing.join(", ")}`);
      }
      await transaction.userPermissionOverride.deleteMany({ where: { userId } });
      const data = [
        ...allowKeys.map((key) => ({
          userId,
          permissionId: byKey.get(key) as string,
          effect: UserPermissionOverrideEffect.ALLOW,
          assignedById: actor.id,
        })),
        ...denyKeys.map((key) => ({
          userId,
          permissionId: byKey.get(key) as string,
          effect: UserPermissionOverrideEffect.DENY,
          assignedById: actor.id,
        })),
      ];
      if (data.length) {
        await transaction.userPermissionOverride.createMany({ data, skipDuplicates: true });
      }
    });

    await this.logsService.safeRecord(
      this.logsService.audit(actor.id, "User permission overrides updated", {
        targetUserId: userId,
        targetRole: user.role,
        addedAllow: allowKeys.filter((key) => !beforeAllow.has(key)).sort(),
        removedAllow: before.allowKeys.filter((key) => !allowKeys.includes(key)).sort(),
        addedDeny: denyKeys.filter((key) => !beforeDeny.has(key)).sort(),
        removedDeny: before.denyKeys.filter((key) => !denyKeys.includes(key)).sort(),
        beforeAllowCount: before.allowKeys.length,
        afterAllowCount: allowKeys.length,
        beforeDenyCount: before.denyKeys.length,
        afterDenyCount: denyKeys.length,
      }),
    );

    return this.getUserOverrides(userId);
  }

  private async requirePermissionUser(userId: string) {
    const user = await this.prisma.adminAccount.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        branch: true,
        managedBranches: true,
      },
    });
    if (!user) throw new NotFoundException("User not found");
    return user;
  }

  private assertKnownRole(role: UserRole) {
    if (!Object.values(UserRole).includes(role)) {
      throw new NotFoundException("Unknown role");
    }
  }
}
