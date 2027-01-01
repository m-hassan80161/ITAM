import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request } from "express";
import { UserRole } from "@prisma/client";
import { IS_PUBLIC_KEY } from "../auth/auth.constants";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { PERMISSIONS_KEY } from "./permissions.decorator";

interface PermissionRequest extends Request {
  user?: AuthenticatedUser;
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) return true;

    const request = context.switchToHttp().getRequest<PermissionRequest>();
    const user = request.user;
    if (!user) throw new ForbiddenException("Insufficient permissions");
    if (user.role === UserRole.SUPER_ADMIN) return true;

    const owned = new Set(user.permissions ?? []);
    if (required.every((permission) => owned.has(permission))) return true;
    throw new ForbiddenException("Insufficient permissions");
  }
}
