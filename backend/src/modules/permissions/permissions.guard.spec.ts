import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ExecutionContext } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PermissionsGuard } from "./permissions.guard";

function context(user: unknown, required?: string[], isPublic = false) {
  const reflector = {
    getAllAndOverride: (_key: string, _targets: unknown) =>
      _key === "isPublic" ? isPublic : required,
  } as unknown as Reflector;
  const guard = new PermissionsGuard(reflector);
  return {
    guard,
    ctx: {
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext,
  };
}

const baseUser = {
  id: "u1", username: "emp", fullName: "Emp", phone: null, department: null,
  branch: "Main", managedBranches: [], permissions: ["tickets.view"],
};

describe("PermissionsGuard", () => {
  it("allows public routes", () => {
    const { guard, ctx } = context(undefined, ["tickets.view"], true);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("allows routes without required permissions (backward compatibility)", () => {
    const { guard, ctx } = context(baseUser, undefined);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("allows when the user holds every required permission", () => {
    const { guard, ctx } = context(baseUser, ["tickets.view"]);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("denies when a required permission is missing", () => {
    const { guard, ctx } = context(baseUser, ["assets.view"]);
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it("SUPER_ADMIN bypasses ordinary permission checks", () => {
    const { guard, ctx } = context(
      { ...baseUser, role: UserRole.SUPER_ADMIN, permissions: [] },
      ["anything.at.all", "roles.permissions.manage"],
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });
});
