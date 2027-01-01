import {
  Body,
  Controller,
  Get,
  ParseEnumPipe,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Request } from "express";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { PermissionsGuard } from "./permissions.guard";
import { Permissions } from "./permissions.decorator";
import { UserRole } from "@prisma/client";
import { PermissionsService } from "./permissions.service";
import {
  UpdateRolePermissionsDto,
  UpdateUserPermissionOverridesDto,
} from "./dto/update-role-permissions.dto";

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

@ApiTags("roles")
@UseGuards(PermissionsGuard)
@Controller("roles")
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Get("permissions/catalog")
  @Permissions("roles.permissions.manage")
  catalog() {
    return this.permissionsService.catalog();
  }

  @Get("permissions")
  @Permissions("roles.permissions.manage")
  rolePermissions(
    @Query("role", new ParseEnumPipe(UserRole)) role: UserRole,
  ) {
    return this.permissionsService.getRolePermissions(role);
  }

  @Put("permissions")
  @Permissions("roles.permissions.manage")
  update(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateRolePermissionsDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.permissionsService.updateRolePermissions(request.user, dto.role, dto.permissionKeys);
  }

  @Get("users")
  @Permissions("roles.permissions.manage")
  listUsers(@Query("search") search?: string) {
    return this.permissionsService.listPermissionUsers(search);
  }

  @Get("user-overrides")
  @Permissions("roles.permissions.manage")
  userOverrides(@Query("userId") userId: string) {
    return this.permissionsService.getUserOverrides(userId);
  }

  @Put("user-overrides")
  @Permissions("roles.permissions.manage")
  updateUserOverrides(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateUserPermissionOverridesDto,
  ) {
    if (!request.user) throw new UnauthorizedException("Authentication required");
    return this.permissionsService.updateUserOverrides(
      request.user,
      dto.userId,
      dto.allowKeys,
      dto.denyKeys,
    );
  }
}
