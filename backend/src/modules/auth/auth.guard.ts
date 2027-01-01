import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Request } from "express";
import { Reflector } from "@nestjs/core";
import { createHash } from "node:crypto";
import { PrismaService } from "../../common/prisma/prisma.service";
import { UserRole } from "@prisma/client";
import { PERMISSION_KEYS, SUPER_ADMIN_PERMISSION_KEYS } from "../permissions/permission-catalog";
import { effectivePermissionKeys } from "../permissions/permission-checks";
import {
  IS_PUBLIC_KEY,
  SESSION_COOKIE,
} from "./auth.constants";
import { AuthenticatedUser } from "./authenticated-user";

interface AuthenticatedRequest extends Request {
  adminSessionId?: string;
  user?: AuthenticatedUser;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.readCookie(request.headers.cookie, SESSION_COOKIE);
    if (!token) throw new UnauthorizedException("Authentication required");

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const session = await this.prisma.adminSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        admin: {
          select: {
            id: true,
            username: true,
            fullName: true,
            phone: true,
            department: true,
            role: true,
            branch: true,
            managedBranches: true,
            isActive: true,
          },
        },
      },
    });
    if (!session) throw new UnauthorizedException("Authentication required");
    if (session.expiresAt <= new Date()) {
      await this.prisma.adminSession.deleteMany({ where: { id: session.id } });
      throw new UnauthorizedException("Session expired");
    }
    if (!session.admin.isActive) {
      throw new UnauthorizedException("Account is disabled");
    }
    request.adminSessionId = session.id;
    const { isActive: _isActive, ...baseUser } = session.admin;
    if (baseUser.role === UserRole.SUPER_ADMIN) {
      request.user = { ...baseUser, permissions: [...SUPER_ADMIN_PERMISSION_KEYS] };
      return true;
    }
    const [roleRows, overrideRows] = await Promise.all([
      this.prisma.rolePermission.findMany({
        where: { role: baseUser.role },
        select: { permission: { select: { key: true } } },
      }),
      this.prisma.userPermissionOverride.findMany({
        where: { userId: baseUser.id },
        select: { effect: true, permission: { select: { key: true } } },
      }),
    ]);
    const rolePermissions = roleRows.map((row) => row.permission.key);
    const overrides = overrideRows.map((row) => ({
      permissionKey: row.permission.key,
      effect: row.effect,
    }));
    const permissions = effectivePermissionKeys(
      baseUser.role,
      rolePermissions,
      overrides,
      PERMISSION_KEYS,
    );
    request.user = { ...baseUser, permissions };
    return true;
  }

  private readCookie(cookieHeader: string | undefined, name: string): string | null {
    if (!cookieHeader) return null;
    const prefix = `${name}=`;
    const cookie = cookieHeader
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    return cookie ? cookie.slice(prefix.length) : null;
  }
}
