import { ForbiddenException } from "@nestjs/common";
import { UserPermissionOverrideEffect, UserRole } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { DERIVED_PERMISSION_SOURCES } from "./permission-catalog";

export interface PermissionOverrideLike {
  permissionKey: string;
  effect: UserPermissionOverrideEffect | "ALLOW" | "DENY";
}

/**
 * Central effective-permission evaluation.
 *
 * Precedence (non-SUPER_ADMIN):
 * 1. Explicit user DENY removes the key.
 * 2. Explicit user ALLOW adds the key.
 * 3. Otherwise the role permission decides.
 * 4. For granular keys with no explicit override, the legacy source key in
 *    DERIVED_PERMISSION_SOURCES decides (backward compatibility, no widening).
 * SUPER_ADMIN always passes and is never reduced by overrides.
 */
export function evaluatePermission(
  role: UserRole,
  rolePermissions: readonly string[],
  overrides: readonly PermissionOverrideLike[] | undefined,
  permission: string,
): boolean {
  if (role === UserRole.SUPER_ADMIN) return true;
  const override = (overrides ?? []).find((item) => item.permissionKey === permission);
  if (override) return override.effect === UserPermissionOverrideEffect.ALLOW;
  if (rolePermissions.includes(permission)) return true;
  const sources = DERIVED_PERMISSION_SOURCES[permission] ?? [];
  return sources.some((source) => evaluatePermission(role, rolePermissions, overrides, source));
}

export function effectivePermissionKeys(
  role: UserRole,
  rolePermissions: readonly string[],
  overrides: readonly PermissionOverrideLike[] | undefined,
  catalogKeys: readonly string[],
): string[] {
  if (role === UserRole.SUPER_ADMIN) return [...catalogKeys].sort();
  return catalogKeys
    .filter((key) => evaluatePermission(role, rolePermissions, overrides, key))
    .sort();
}

/** Central permission predicates shared by guards and services. SUPER_ADMIN always passes. */
export function hasPermission(actor: Pick<AuthenticatedUser, "role" | "permissions">, permission: string): boolean {
  return actor.role === UserRole.SUPER_ADMIN || (actor.permissions ?? []).includes(permission);
}

export function hasAnyPermission(actor: Pick<AuthenticatedUser, "role" | "permissions">, permissions: string[]): boolean {
  return actor.role === UserRole.SUPER_ADMIN || permissions.some((p) => (actor.permissions ?? []).includes(p));
}

export function hasAllPermissions(actor: Pick<AuthenticatedUser, "role" | "permissions">, permissions: string[]): boolean {
  return actor.role === UserRole.SUPER_ADMIN || permissions.every((p) => (actor.permissions ?? []).includes(p));
}

export function assertPermission(actor: AuthenticatedUser, permission: string, message = "Insufficient permissions") {
  if (!hasPermission(actor, permission)) throw new ForbiddenException(message);
}

export function assertAnyPermission(
  actor: AuthenticatedUser,
  permissions: string[],
  message = "Insufficient permissions",
) {
  if (!hasAnyPermission(actor, permissions)) throw new ForbiddenException(message);
}
