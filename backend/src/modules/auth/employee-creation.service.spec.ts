import { AuthProvider, Prisma, UserRole } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { AuthService } from "./auth.service";
import { CreateEmployeeDto } from "./dto/create-employee.dto";
import { EmailVerificationService } from "./email-verification.service";
import { LogsService } from "../logs/logs.service";
import { PrismaService } from "../../common/prisma/prisma.service";

type TestActor = {
  id: string;
  username: string;
  fullName: string;
  phone: string | null;
  department: string | null;
  role: UserRole;
  branch: string | null;
  managedBranches: string[];
  permissions: string[];
};

const validDto = (overrides: Partial<CreateEmployeeDto> = {}): CreateEmployeeDto => ({
  fullName: "  Employee One  ",
  username: "  Employee.One@Example.com ",
  phone: "  +201234567890 ",
  password: "StrongPass123!",
  branch: "Main",
  department: " IT ",
  ...overrides,
});

const defaultActor = (overrides: Partial<TestActor> = {}): TestActor => ({
  id: "admin-1",
  username: "admin@example.com",
  fullName: "Admin One",
  phone: null,
  department: null,
  role: UserRole.ADMIN,
  branch: "Main",
  managedBranches: [],
  permissions: ["tickets.create", "tickets.progress", "users.view"],
  ...overrides,
});

describe("AuthService employee account creation", () => {
  let service: AuthService;
  let accounts: Array<Record<string, any>>;
  let auditLogs: Array<Record<string, any>>;
  let duplicateAccount: { id: string } | null;
  let activeBranches: string[];
  let departmentOption: { isActive: boolean; name: string } | null;
  let failAudit: boolean;
  let createAccount: jest.Mock;
  let findAccountFirst: jest.Mock;

  beforeEach(() => {
    accounts = [];
    auditLogs = [];
    duplicateAccount = null;
    activeBranches = ["Main", "North"];
    departmentOption = { isActive: true, name: "IT" };
    failAudit = false;

    findAccountFirst = jest.fn(async () => duplicateAccount);
    createAccount = jest.fn(async ({ data, select }) => {
      const stored = { verifiedEmail: null, ...data };
      accounts.push(stored);
      if (!select) return stored;
      return Object.fromEntries(
        Object.keys(select).map((key) => [key, stored[key] ?? null]),
      );
    });

    const transaction = {
      adminAccount: {
        findFirst: findAccountFirst,
        create: createAccount,
      },
      lookupOption: {
        findUnique: jest.fn(async ({ where }) =>
          departmentOption &&
          where.kind_normalizedName.normalizedName === departmentOption.name.toLowerCase()
            ? departmentOption
            : null,
        ),
      },
      applicationLog: {
        create: jest.fn(async ({ data }) => {
          if (failAudit) throw new Error("audit write failed");
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const branch = {
      findMany: jest.fn(async ({ where }) =>
        (where?.name?.in ?? [])
          .filter((name: string) => activeBranches.includes(name))
          .map((name: string) => ({ name })),
      ),
    };

    const prisma = {
      adminAccount: { findFirst: findAccountFirst },
      branch,
      $transaction: jest.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => {
        const accountSnapshot = accounts.map((account) => ({ ...account }));
        const logSnapshot = auditLogs.map((log) => ({ ...log }));
        try {
          return await callback(transaction);
        } catch (error) {
          accounts.length = 0;
          accounts.push(...accountSnapshot);
          auditLogs.length = 0;
          auditLogs.push(...logSnapshot);
          throw error;
        }
      }),
    };

    const config = { get: jest.fn(() => "x".repeat(32)) };
    const logs = {
      audit: jest.fn(() => Promise.resolve()),
      safeRecord: jest.fn(() => Promise.resolve()),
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

  it("creates an active local EMPLOYEE account with normalized username/email and hashed password", async () => {
    const result = await service.createEmployeeAccount(defaultActor(), validDto());

    expect(result).toMatchObject({
      username: "employee.one@example.com",
      fullName: "Employee One",
      role: UserRole.EMPLOYEE,
      branch: "Main",
      department: "IT",
      phone: "+201234567890",
      verifiedEmail: null,
    });
    expect(result).not.toHaveProperty("passwordHash");
    expect(result).not.toHaveProperty("password");
    const stored = accounts[0];
    expect(stored.role).toBe(UserRole.EMPLOYEE);
    expect(stored.authProvider).toBe(AuthProvider.LOCAL);
    expect(stored.isActive).toBe(true);
    expect(stored.deleteAfter).toBeNull();
    expect(stored.managedBranches).toEqual([]);
    expect(stored.verifiedEmail).toBeNull();
    expect(createAccount.mock.calls[0][0].data).not.toHaveProperty("verifiedEmail");
    expect(stored.passwordHash).toMatch(/^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(stored.passwordHash).not.toContain("StrongPass123!");
    expect(findAccountFirst).toHaveBeenCalledWith({
      where: { username: { equals: "employee.one@example.com", mode: "insensitive" } },
      select: { id: true },
    });
  });

  it("writes an audit log without credentials", async () => {
    await service.createEmployeeAccount(defaultActor(), validDto());

    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]).toMatchObject({
      userId: "admin-1",
      message: "Employee account created from ticket intake",
      details: {
        username: "employee.one@example.com",
        role: UserRole.EMPLOYEE,
        branch: "Main",
        department: "IT",
      },
    });
    const serialized = JSON.stringify(auditLogs[0]);
    expect(serialized).not.toContain("StrongPass123!");
    expect(serialized).not.toContain("scrypt$");
    expect(serialized).not.toContain("passwordHash");
  });

  it("ignores client attempts to override role, status, and managed branches", async () => {
    const tampered = {
      ...validDto(),
      role: UserRole.SUPER_ADMIN,
      isActive: false,
      managedBranches: ["Main"],
      authProvider: AuthProvider.CPANEL,
      passwordHash: "attacker-hash",
      actorId: "someone-else",
    } as unknown as CreateEmployeeDto;

    await service.createEmployeeAccount(defaultActor(), tampered);

    expect(accounts[0].role).toBe(UserRole.EMPLOYEE);
    expect(accounts[0].isActive).toBe(true);
    expect(accounts[0].managedBranches).toEqual([]);
    expect(accounts[0].authProvider).toBe(AuthProvider.LOCAL);
    expect(accounts[0].passwordHash).not.toBe("attacker-hash");
    expect(accounts[0].passwordHash).toMatch(/^scrypt\$/);
  });

  it("rejects case-insensitive duplicate usernames", async () => {
    duplicateAccount = { id: "existing-1" };
    await expect(
      service.createEmployeeAccount(
        defaultActor(),
        validDto({ username: "EMPLOYEE.ONE@example.com" }),
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("maps database unique-constraint races to a conflict response", async () => {
    createAccount.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "5.22.0",
      }),
    );
    await expect(
      service.createEmployeeAccount(defaultActor(), validDto()),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("rejects invalid and inactive branches", async () => {
    await expect(
      service.createEmployeeAccount(
        defaultActor({ role: UserRole.SUPER_ADMIN, branch: null }),
        validDto({ branch: "Unknown" }),
      ),
    ).rejects.toMatchObject({ status: 400 });
    activeBranches = ["North"];
    await expect(
      service.createEmployeeAccount(
        defaultActor({ role: UserRole.SUPER_ADMIN, branch: null }),
        validDto({ branch: "Main" }),
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("rejects invalid and inactive departments", async () => {
    await expect(
      service.createEmployeeAccount(defaultActor(), validDto({ department: "Unknown" })),
    ).rejects.toMatchObject({ status: 400 });
    departmentOption = { isActive: false, name: "IT" };
    await expect(
      service.createEmployeeAccount(defaultActor(), validDto({ department: "IT" })),
    ).rejects.toMatchObject({ status: 400 });
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("allows SUPER_ADMIN to create in any active branch", async () => {
    await service.createEmployeeAccount(
      defaultActor({ role: UserRole.SUPER_ADMIN, branch: null }),
      validDto({ branch: "North" }),
    );
    expect(accounts[0].branch).toBe("North");
  });

  it("forbids ADMIN from creating outside their own branch", async () => {
    await expect(
      service.createEmployeeAccount(
        defaultActor({ role: UserRole.ADMIN, branch: "Main" }),
        validDto({ branch: "North" }),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("allows MANAGER only in their own or managed branches", async () => {
    const manager = defaultActor({
      role: UserRole.MANAGER,
      branch: "Main",
      managedBranches: ["North"],
    });
    await service.createEmployeeAccount(manager, validDto({ branch: "North" }));
    expect(accounts).toHaveLength(1);
    await expect(
      service.createEmployeeAccount(manager, validDto({ branch: "West" })),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects callers missing required permissions", async () => {
    await expect(
      service.createEmployeeAccount(
        defaultActor({ permissions: ["tickets.create", "tickets.progress"] }),
        validDto(),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.createEmployeeAccount(
        defaultActor({ role: UserRole.EMPLOYEE, permissions: ["tickets.create"] }),
        validDto(),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("rolls back account creation when audit logging fails", async () => {
    failAudit = true;
    await expect(
      service.createEmployeeAccount(defaultActor(), validDto()),
    ).rejects.toThrow("audit write failed");
    expect(accounts).toHaveLength(0);
    expect(auditLogs).toHaveLength(0);
  });

  it("rejects whitespace-only full name at service level", async () => {
    await expect(
      service.createEmployeeAccount(defaultActor(), validDto({ fullName: "   " })),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("rejects missing or invalid required fields at DTO validation", async () => {
    const validateDto = async (input: Record<string, unknown>) => {
      const errors = await validate(plainToInstance(CreateEmployeeDto, input));
      return errors.map((error) => error.property);
    };
    expect(await validateDto({})).toEqual(
      expect.arrayContaining(["fullName", "username", "password", "branch", "department"]),
    );
    expect(await validateDto({ ...validDto(), password: undefined })).toContain("password");
    expect(await validateDto({ ...validDto(), password: "12345" })).toContain("password");
    expect(await validateDto({ ...validDto(), username: "not-an-email" })).toContain("username");
    expect(await validateDto({ ...validDto(), username: "user@example.com" })).toEqual([]);
  });
});
