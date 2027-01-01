import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PermissionsService } from "./permissions.service";
import { PERMISSION_KEYS, SUPER_ADMIN_PERMISSION_KEYS } from "./permission-catalog";
import { evaluatePermission, effectivePermissionKeys } from "./permission-checks";

function actor(role: UserRole, permissions: string[]) {
  return {
    id: "actor-1", username: "actor", fullName: "Actor", phone: null,
    department: null, role, branch: "Main", managedBranches: [], permissions,
  };
}

function makeService(assigned: Record<string, string[]>) {
  const rows = (role: UserRole) =>
    (assigned[role] ?? []).map((key) => ({ permission: { key } }));
  const prisma = {
    rolePermission: {
      findMany: jest.fn(async ({ where }: { where: { role: UserRole } }) => rows(where.role)),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    permission: {
      findMany: jest.fn(async () => [
        { id: "p-tickets-view", key: "tickets.view" },
        { id: "p-assets-view", key: "assets.view" },
        { id: "p-manage", key: "roles.permissions.manage" },
      ]),
    },
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) =>
      cb({
        permission: prisma.permission,
        rolePermission: prisma.rolePermission,
      }),
    ),
  };
  const logs = {
    audit: jest.fn(() => Promise.resolve()),
    safeRecord: jest.fn(async (p: Promise<unknown>) => p),
  };
  const service = new PermissionsService(prisma as never, logs as never);
  return { service, prisma, logs };
}

describe("effective permission evaluation (granular overrides)", () => {
  it("inherits role permissions by default, including derived section keys", () => {
    const role = ["reports.view", "assets.analytics.view", "inventory.view"];
    expect(evaluatePermission(UserRole.ADMIN, role, [], "reports.assets.view")).toBe(true);
    expect(evaluatePermission(UserRole.ADMIN, role, [], "inventory.devices.view")).toBe(true);
    expect(evaluatePermission(UserRole.ADMIN, role, [], "inventory.devices.view_all")).toBe(false);
  });

  it("ALLOW grants a permission the role does not have", () => {
    const overrides = [{ permissionKey: "reports.assets.view", effect: "ALLOW" as const }];
    expect(evaluatePermission(UserRole.EMPLOYEE, [], overrides, "reports.assets.view")).toBe(true);
  });

  it("DENY removes a permission the role has, and explicit DENY beats derivation", () => {
    const overrides = [{ permissionKey: "assets.analytics.view", effect: "DENY" as const }];
    expect(evaluatePermission(UserRole.ADMIN, ["assets.analytics.view"], overrides, "assets.analytics.view")).toBe(false);
    expect(evaluatePermission(UserRole.ADMIN, ["assets.analytics.view"], overrides, "reports.assets.view")).toBe(false);
    const sectionDeny = [{ permissionKey: "reports.assets.view", effect: "DENY" as const }];
    expect(evaluatePermission(UserRole.ADMIN, ["assets.analytics.view"], sectionDeny, "reports.assets.view")).toBe(false);
  });

  it("SUPER_ADMIN always passes even with a DENY override present", () => {
    const overrides = [{ permissionKey: "assets.view", effect: "DENY" as const }];
    expect(evaluatePermission(UserRole.SUPER_ADMIN, [], overrides, "assets.view")).toBe(true);
    expect(effectivePermissionKeys(UserRole.SUPER_ADMIN, [], overrides, PERMISSION_KEYS)).toHaveLength(PERMISSION_KEYS.length);
  });

  it("hierarchical reports access needs both parent and section keys effective", () => {
    const role = ["reports.view", "assets.analytics.view"];
    const ceoLike = [
      { permissionKey: "reports.overview.view", effect: "DENY" as const },
      { permissionKey: "reports.tickets.view", effect: "DENY" as const },
      { permissionKey: "reports.inventory.view", effect: "DENY" as const },
      { permissionKey: "reports.activity.view", effect: "DENY" as const },
    ];
    expect(evaluatePermission(UserRole.ADMIN, role, ceoLike, "reports.view")).toBe(true);
    expect(evaluatePermission(UserRole.ADMIN, role, ceoLike, "reports.assets.view")).toBe(true);
    expect(evaluatePermission(UserRole.ADMIN, role, ceoLike, "reports.tickets.view")).toBe(false);
    expect(evaluatePermission(UserRole.ADMIN, role, ceoLike, "reports.overview.view")).toBe(false);
  });
});

describe("PermissionsService", () => {
  it("SUPER_ADMIN always holds every catalog permission", async () => {
    const { service } = makeService({});
    expect((await service.permissionsForRole(UserRole.SUPER_ADMIN)).sort()).toEqual(
      [...SUPER_ADMIN_PERMISSION_KEYS].sort(),
    );
    expect(service.hasAllPermissions(actor(UserRole.SUPER_ADMIN, []), ["nope.nope"])).toBe(true);
  });

  it("rejects modifying SUPER_ADMIN permissions", async () => {
    const { service } = makeService({});
    await expect(
      service.updateRolePermissions(
        actor(UserRole.SUPER_ADMIN, SUPER_ADMIN_PERMISSION_KEYS),
        UserRole.SUPER_ADMIN,
        [],
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects unknown permission keys", async () => {
    const { service } = makeService({});
    await expect(
      service.updateRolePermissions(
        actor(UserRole.SUPER_ADMIN, SUPER_ADMIN_PERMISSION_KEYS),
        UserRole.ADMIN,
        ["ghost.permission"],
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("non-super-admin actors cannot manage role permissions even with the manage key", async () => {
    const { service } = makeService({});
    await expect(
      service.updateRolePermissions(
        actor(UserRole.ADMIN, ["roles.permissions.manage"]),
        UserRole.EMPLOYEE,
        [],
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("SUPER_ADMIN can update a role and the change is audited with before/after diff", async () => {
    const { service, logs } = makeService({
      EMPLOYEE: ["tickets.view"],
    });
    const result = await service.updateRolePermissions(
      actor(UserRole.SUPER_ADMIN, SUPER_ADMIN_PERMISSION_KEYS),
      UserRole.EMPLOYEE,
      ["tickets.view", "assets.view"],
    );
    expect(result).toMatchObject({ role: UserRole.EMPLOYEE, total: 2 });
    expect(result.added).toEqual(["assets.view"]);
    expect(result.removed).toEqual([]);
    expect(logs.audit).toHaveBeenCalledWith(
      "actor-1",
      "Role permissions updated",
      expect.objectContaining({ targetRole: UserRole.EMPLOYEE, beforeCount: 1, afterCount: 2 }),
    );
  });
});
