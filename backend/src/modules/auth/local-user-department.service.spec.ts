import { AuthProvider, UserRole } from "@prisma/client";
import { AuthService } from "./auth.service";
import { CreateLocalUserDto } from "./dto/create-local-user.dto";
import { UpdateLocalUserDto } from "./dto/update-local-user.dto";
import { EmailVerificationService } from "./email-verification.service";
import { LogsService } from "../logs/logs.service";
import { PrismaService } from "../../common/prisma/prisma.service";

const superAdminActor = (overrides: Record<string, unknown> = {}) => ({
  id: "super-1",
  username: "super@example.com",
  fullName: "Super Admin",
  phone: null,
  department: null,
  role: UserRole.SUPER_ADMIN,
  branch: null,
  managedBranches: [],
  permissions: [],
  ...overrides,
});

const branchAdminActor = (overrides: Record<string, unknown> = {}) => ({
  id: "branch-admin-1",
  username: "admin@example.com",
  fullName: "Branch Admin",
  phone: null,
  department: null,
  role: UserRole.ADMIN,
  branch: "Main",
  managedBranches: [],
  permissions: ["users.edit", "users.view"],
  ...overrides,
});

const baseAccount = (overrides: Record<string, unknown> = {}) => ({
  id: "target-1",
  username: "target@example.com",
  fullName: "Target User",
  phone: null,
  department: null,
  role: UserRole.EMPLOYEE,
  authProvider: AuthProvider.LOCAL,
  branch: "Main",
  managedBranches: [],
  isActive: true,
  passwordHash: "hash",
  verifiedEmail: null,
  ...overrides,
});

describe("AuthService local user department", () => {
  let service: AuthService;
  let activeDepartments: Record<string, { isActive: boolean; name: string }>;
  let branchAdminTargets: Record<string, Record<string, unknown>>;
  let createdPayload: Record<string, unknown> | undefined;
  let updatedPayload: Record<string, unknown> | undefined;
  let auditLogs: Array<Record<string, unknown>>;

  beforeEach(() => {
    activeDepartments = {
      it: { isActive: true, name: "IT" },
      finance: { isActive: true, name: "Finance" },
      inactive: { isActive: false, name: "Inactive" },
    };
    branchAdminTargets = { "target-1": baseAccount() };
    createdPayload = undefined;
    updatedPayload = undefined;
    auditLogs = [];

    const lookupFindUnique = jest.fn(async ({ where }: any) => {
      const key = where.kind_normalizedName.normalizedName;
      return activeDepartments[key] ?? null;
    });

    const createAccount = jest.fn(async ({ data }: any) => {
      createdPayload = data;
      return {
        id: data.id,
        username: data.username,
        fullName: data.fullName,
        phone: data.phone ?? null,
        department: data.department ?? null,
        role: data.role,
        branch: data.branch ?? null,
        managedBranches: data.managedBranches ?? [],
        isActive: true,
        createdAt: new Date(),
      };
    });

    const updateAccount = jest.fn(async ({ where, data }: any) => {
      updatedPayload = data;
      const current = branchAdminTargets[where.id] ?? baseAccount({ id: where.id });
      return {
        ...current,
        ...data,
        id: where.id,
        username: data.username ?? current.username,
        fullName: data.fullName ?? current.fullName,
        phone: data.phone !== undefined ? data.phone : current.phone,
        department: data.department !== undefined ? data.department : current.department,
        role: data.role ?? current.role,
        branch: data.branch !== undefined ? data.branch : current.branch,
        managedBranches: data.managedBranches ?? current.managedBranches,
        isActive: data.isActive ?? current.isActive,
        deleteAfter: current.deleteAfter ?? null,
      };
    });

    const findUniqueAccount = jest.fn(async ({ where }: any) => {
      if (where.username) return null;
      return branchAdminTargets[where.id] ?? null;
    });

    const transaction = {
      adminAccount: {
        findUnique: findUniqueAccount,
        create: createAccount,
        update: updateAccount,
      },
      device: { updateMany: jest.fn(async () => ({ count: 0 })) },
      adminSession: { deleteMany: jest.fn(async () => ({ count: 0 })) },
      applicationLog: {
        create: jest.fn(async ({ data }: any) => {
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const prisma = {
      adminAccount: {
        findUnique: findUniqueAccount,
        create: createAccount,
        update: updateAccount,
        count: jest.fn(async () => 2),
      },
      lookupOption: { findUnique: lookupFindUnique },
      branch: {
        findMany: jest.fn(async ({ where }: any) =>
          (where?.name?.in ?? ["Main"]).map((name: string) => ({ name })),
        ),
      },
      $transaction: jest.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    };

    const config = { get: jest.fn(() => "x".repeat(32)) };
    const logs = {
      audit: jest.fn((_actorId: string, message: string, details: Record<string, unknown>) => ({
        message,
        details,
      })),
      safeRecord: jest.fn(async (entry: Record<string, unknown>) => {
        auditLogs.push(entry);
      }),
    };
    const email = {
      sendRegistrationCode: jest.fn(async () => undefined),
      sendPasswordResetCode: jest.fn(async () => undefined),
      sendPasswordResetConfirmation: jest.fn(async () => undefined),
    };

    service = new AuthService(
      prisma as unknown as PrismaService,
      config as never,
      logs as unknown as LogsService,
      email as unknown as EmailVerificationService,
    );
  });

  it("creates an account linked to the canonical active department", async () => {
    const dto: CreateLocalUserDto = {
      username: "new.user",
      fullName: "New User",
      password: "StrongPass123!",
      role: UserRole.EMPLOYEE,
      branch: "Main",
      department: "  it ",
    };

    const result = await service.createUser(superAdminActor() as never, dto);

    expect(createdPayload?.department).toBe("IT");
    expect(result).toMatchObject({ department: "IT", role: UserRole.EMPLOYEE, branch: "Main" });
  });

  it("allows creating an account without a department", async () => {
    const dto: CreateLocalUserDto = {
      username: "no.dept",
      fullName: "No Department",
      password: "StrongPass123!",
      role: UserRole.EMPLOYEE,
      branch: "Main",
    };

    const result = await service.createUser(superAdminActor() as never, dto);

    expect(createdPayload?.department).toBeNull();
    expect(result).toMatchObject({ department: null });
  });

  it("rejects creating an account with an inactive or unknown department", async () => {
    const dto: CreateLocalUserDto = {
      username: "bad.dept",
      fullName: "Bad Department",
      password: "StrongPass123!",
      role: UserRole.EMPLOYEE,
      branch: "Main",
      department: "Inactive",
    };

    await expect(service.createUser(superAdminActor() as never, dto)).rejects.toThrow(
      "Select an active department from the configured list",
    );
    expect(createdPayload).toBeUndefined();
  });

  it("updates the department of an existing account and persists the canonical value", async () => {
    branchAdminTargets["target-1"] = baseAccount({ department: "IT" });
    const dto: UpdateLocalUserDto = { department: " finance " };

    const result = await service.updateUser(branchAdminActor() as never, "target-1", dto);

    expect(updatedPayload?.department).toBe("Finance");
    expect(result).toMatchObject({ department: "Finance" });
  });

  it("keeps the existing department when the update omits the department field", async () => {
    branchAdminTargets["target-1"] = baseAccount({ department: "IT" });
    const dto: UpdateLocalUserDto = { fullName: "Renamed User" };

    await service.updateUser(branchAdminActor() as never, "target-1", dto);

    expect(updatedPayload && "department" in updatedPayload).toBe(false);
  });

  it("keeps an existing legacy department when the unchanged value is sent back", async () => {
    branchAdminTargets["target-1"] = baseAccount({ department: "Legacy Dept" });
    const dto: UpdateLocalUserDto = { fullName: "Renamed", department: "Legacy Dept" };

    const result = await service.updateUser(branchAdminActor() as never, "target-1", dto);

    expect(updatedPayload && "department" in updatedPayload).toBe(false);
    expect(result).toMatchObject({ department: "Legacy Dept" });
  });

  it("rejects changing to an inactive department", async () => {
    const dto: UpdateLocalUserDto = { department: "Inactive" };

    await expect(
      service.updateUser(branchAdminActor() as never, "target-1", dto),
    ).rejects.toThrow("Select an active department from the configured list");
    expect(updatedPayload).toBeUndefined();
  });

  it("clears the department when null is provided", async () => {
    branchAdminTargets["target-1"] = baseAccount({ department: "IT" });

    const result = await service.updateUser(branchAdminActor() as never, "target-1", {
      department: null,
    });

    expect(updatedPayload?.department).toBeNull();
    expect(result).toMatchObject({ department: null });
  });

  it("does not allow an employee without users.edit to change their department", async () => {
    const employee = {
      id: "target-1",
      username: "target@example.com",
      fullName: "Target User",
      phone: null,
      department: "IT",
      role: UserRole.EMPLOYEE,
      branch: "Main",
      managedBranches: [],
      permissions: [],
    };

    await expect(
      service.updateUser(employee as never, "target-1", { department: "Finance" }),
    ).rejects.toThrow("Employees can only update their name, username, or password");
    expect(updatedPayload).toBeUndefined();
  });
});
