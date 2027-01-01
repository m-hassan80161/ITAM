import { ArrayMaxSize, IsArray, IsEnum, IsString, IsUUID } from "class-validator";
import { UserPermissionOverrideEffect, UserRole } from "@prisma/client";

export class UpdateRolePermissionsDto {
  @IsEnum(UserRole)
  role!: UserRole;

  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  permissionKeys!: string[];
}

export class UpdateUserPermissionOverridesDto {
  @IsUUID()
  userId!: string;

  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  allowKeys!: string[];

  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  denyKeys!: string[];
}

export { UserPermissionOverrideEffect };
