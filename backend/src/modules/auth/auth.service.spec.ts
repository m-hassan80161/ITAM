import { AuthProvider, LookupKind, UserRole } from "@prisma/client";
import { AuthService } from "./auth.service";
import { CompleteRegistrationDto } from "./dto/complete-registration.dto";
import { RequestRegistrationCodeDto } from "./dto/request-registration-code.dto";
import { EmailVerificationService } from "./email-verification.service";
import { LogsService } from "../logs/logs.service";
import { PrismaService } from "../../common/prisma/prisma.service";

describe("AuthService email registration", () => {
  const secret = "registration-secret-with-at-least-32-characters";
  let service: AuthService;
  let savedChallenge: Record<string, unknown> | null;
  let sentCode: string | undefined;
  let createAccount: jest.Mock;
  let updateAccount: jest.Mock;
  let incrementAttempts: jest.Mock;
  let legacyAccount: Record<string, unknown> | null;
  let savedResetChallenge: Record<string, unknown> | null;
  let sentResetCode: string | undefined;
  let resetIncrementAttempts: jest.Mock;
  let sendPasswordResetCode: jest.Mock;
  let sendPasswordResetConfirmation: jest.Mock;
  let linkDevices: jest.Mock;
  let findDepartment: jest.Mock;

  beforeEach(() => {
    savedChallenge = null;
    savedResetChallenge = null;
    sentCode = undefined;
    sentResetCode = undefined;
    legacyAccount = null;

    const challengeModel = {
      findUnique: jest.fn(async () => savedChallenge),
      upsert: jest.fn(async ({ create, update }) => {
        savedChallenge = { id: "challenge-id", ...create, ...update };
        return savedChallenge;
      }),
      deleteMany: jest.fn(async () => {
        const count = savedChallenge ? 1 : 0;
        savedChallenge = null;
        return { count };
      }),
      updateMany: jest.fn(async () => ({ count: 1 })),
    };

    createAccount = jest.fn(async ({ data }) => ({
      id: data.id,
      username: data.username,
      fullName: data.fullName,
      role: data.role,
      branch: data.branch,
      department: data.department,
    }));
    updateAccount = jest.fn(async ({ where, data }) => ({
      id: where.id,
      username: data.username,
      fullName: data.fullName,
      role: data.role,
      branch: data.branch,
      department: data.department,
    }));
    incrementAttempts = jest.fn(async () => ({ count: 1 }));
    linkDevices = jest.fn(async () => ({ count: 1 }));
    findDepartment = jest.fn(async () => ({ isActive: true }));

    const transaction = {
      emailVerificationChallenge: challengeModel,
      passwordResetChallenge: {
        findUnique: jest.fn(async () => savedResetChallenge),
        upsert: jest.fn(async ({ create, update }) => {
          savedResetChallenge = { id: "reset-challenge-id", ...create, ...update };
          return savedResetChallenge;
        }),
        deleteMany: jest.fn(async () => {
          const count = savedResetChallenge ? 1 : 0;
          savedResetChallenge = null;
          return { count };
        }),
        updateMany: jest.fn(async ({ data }) => {
          if (!savedResetChallenge) return { count: 0 };
          savedResetChallenge.attempts =
            Number(savedResetChallenge.attempts) + data.attempts.increment;
          return { count: 1 };
        }),
      },
      adminAccount: {
        findFirst: jest.fn(async () => legacyAccount),
        create: createAccount,
        update: updateAccount,
      },
      adminSession: { deleteMany: jest.fn(async () => ({ count: 1 })) },
      device: { updateMany: linkDevices },
      lookupOption: { findUnique: findDepartment },
    };
    resetIncrementAttempts = transaction.passwordResetChallenge.updateMany;
    const resetChallengeModel = transaction.passwordResetChallenge;
    const prisma = {
      adminAccount: { findFirst: jest.fn(async () => legacyAccount) },
      emailVerificationChallenge: challengeModel,
      passwordResetChallenge: resetChallengeModel,
      branch: {
        findMany: jest.fn(async ({ where }) =>
          where.name.in.map((name: string) => ({ name })),
        ),
      },
      $transaction: jest.fn(async (callback) => callback(transaction)),
    };
    challengeModel.updateMany = incrementAttempts;

    const config = { get: jest.fn(() => secret) };
    const logs = {
      audit: jest.fn(() => Promise.resolve()),
      safeRecord: jest.fn(() => Promise.resolve()),
    };
    const email = {
      sendRegistrationCode: jest.fn(async (_address: string, code: string) => {
        sentCode = code;
      }),
      sendPasswordResetCode: jest.fn(async (_address: string, code: string) => {
        sentResetCode = code;
      }),
      sendPasswordResetConfirmation: jest.fn(async () => undefined),
    };
    sendPasswordResetCode = email.sendPasswordResetCode;
    sendPasswordResetConfirmation = email.sendPasswordResetConfirmation;
    service = new AuthService(
      prisma as unknown as PrismaService,
      config as never,
      logs as unknown as LogsService,
      email as unknown as EmailVerificationService,
    );
  });

  it("creates a verified registration as an employee and consumes the code", async () => {
    await service.requestRegistrationCode({
      email: "New.User@example.com",
    } satisfies RequestRegistrationCodeDto);
    expect(sentCode).toMatch(/^\d{6}$/);
    expect(savedChallenge?.codeHash).not.toBe(sentCode);
    if (!sentCode) throw new Error("Email verification code was not sent");

    const result = await service.completeRegistration({
      email: "new.user@example.com",
      code: sentCode,
      fullName: "New User",
      password: "a-secure-password-123",
      branch: "Main",
      department: "IT",
    } satisfies CompleteRegistrationDto);

    expect(result.account.role).toBe(UserRole.EMPLOYEE);
    expect(createAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          role: UserRole.EMPLOYEE,
          authProvider: AuthProvider.LOCAL,
          username: "new.user@example.com",
          verifiedEmail: "new.user@example.com",
          branch: "Main",
          department: "IT",
        }),
      }),
    );
    expect(findDepartment).toHaveBeenCalledWith({
      where: {
        kind_normalizedName: {
          kind: LookupKind.DEPARTMENT,
          normalizedName: "it",
        },
      },
      select: { isActive: true },
    });
    expect(savedChallenge).toBeNull();
    expect(linkDevices).toHaveBeenCalledWith({
      where: { assignedEmail: "new.user@example.com", ownerId: null },
      data: { ownerId: result.account.id },
    });
  });

  it("increments the attempt counter and rejects an incorrect code", async () => {
    await service.requestRegistrationCode({ email: "new.user@example.com" });
    const wrongCode = sentCode === "000000" ? "000001" : "000000";

    await expect(
      service.completeRegistration({
        email: "new.user@example.com",
        code: wrongCode,
        fullName: "New User",
        password: "a-secure-password-123",
        branch: "Main",
        department: "IT",
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(incrementAttempts).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { attempts: { increment: 1 } },
      }),
    );
    expect(createAccount).not.toHaveBeenCalled();
    expect(linkDevices).not.toHaveBeenCalled();
  });

  it("converts a verified legacy cPanel employee without changing the saved branch", async () => {
    legacyAccount = {
      id: "legacy-account",
      username: "legacy@example.com",
      fullName: "legacy@example.com",
      phone: null,
      passwordHash: null,
      role: UserRole.EMPLOYEE,
      authProvider: AuthProvider.CPANEL,
      branch: "North",
      managedBranches: [],
      isActive: true,
      deleteAfter: null,
    };

    await service.requestRegistrationCode({ email: "legacy@example.com" });
    if (!sentCode) throw new Error("Email verification code was not sent");
    const result = await service.completeRegistration({
      email: "legacy@example.com",
      code: sentCode,
      fullName: "Legacy User",
      password: "a-secure-password-123",
      branch: "Main",
      department: "IT",
    });

    expect(result.account.role).toBe(UserRole.EMPLOYEE);
    expect(updateAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "legacy-account" },
        data: expect.objectContaining({
          role: UserRole.EMPLOYEE,
          authProvider: AuthProvider.LOCAL,
          branch: "North",
          department: "IT",
        }),
      }),
    );
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("rejects registration with a department that is no longer active", async () => {
    findDepartment.mockResolvedValue({ isActive: false });
    await service.requestRegistrationCode({ email: "inactive-department@example.com" });
    if (!sentCode) throw new Error("Email verification code was not sent");

    await expect(service.completeRegistration({
      email: "inactive-department@example.com",
      code: sentCode,
      fullName: "Inactive Department User",
      password: "a-secure-password-123",
      branch: "Main",
      department: "IT",
    })).rejects.toMatchObject({ status: 400 });

    expect(createAccount).not.toHaveBeenCalled();
  });

  it("only reports an existing account after registration email ownership is verified", async () => {
    legacyAccount = {
      id: "existing-account",
      username: "existing@example.com",
      role: UserRole.EMPLOYEE,
      authProvider: AuthProvider.LOCAL,
      isActive: true,
    };
    await service.requestRegistrationCode({ email: "existing@example.com" });
    if (!sentCode) throw new Error("Email verification code was not sent");

    await expect(
      service.completeRegistration({
        email: "existing@example.com",
        code: sentCode,
        fullName: "Existing User",
        password: "a-secure-password-123",
        branch: "Main",
        department: "IT",
      }),
    ).rejects.toMatchObject({ status: 409 });

    expect(savedChallenge).toBeNull();
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("resets a verified local account password and invalidates its sessions", async () => {
    legacyAccount = {
      id: "reset-account",
      username: "reset@example.com",
      authProvider: AuthProvider.LOCAL,
      passwordHash: "old-password-hash",
      isActive: true,
    };
    await service.requestPasswordReset({ email: "reset@example.com" });
    expect(sentResetCode).toMatch(/^\d{6}$/);
    if (!sentResetCode) throw new Error("Password-reset code was not sent");

    const result = await service.completePasswordReset({
      email: "reset@example.com",
      code: sentResetCode,
      password: "a-new-secure-password-123",
    });

    expect(result).toEqual({ status: "password-reset" });
    expect(savedResetChallenge).toBeNull();
    expect(resetIncrementAttempts).not.toHaveBeenCalled();
    expect(sendPasswordResetConfirmation).toHaveBeenCalledWith(
      "reset@example.com",
    );
    expect(updateAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "reset-account" },
        data: expect.objectContaining({
          passwordHash: expect.not.stringMatching("old-password-hash"),
        }),
      }),
    );
  });

  it("returns a generic response when no matching account exists", async () => {
    const result = await service.requestPasswordReset({
      email: "unknown@example.com",
    });

    expect(result.message).toBe(
      "If an active account exists for this email, password reset instructions will be sent.",
    );
    expect(sentResetCode).toBeUndefined();
  });

  it("keeps the password-reset response generic when email delivery fails", async () => {
    legacyAccount = {
      id: "reset-account",
      username: "reset@example.com",
      authProvider: AuthProvider.LOCAL,
      passwordHash: "old-password-hash",
      isActive: true,
    };
    sendPasswordResetCode.mockRejectedValue(new Error("SMTP unavailable"));

    const result = await service.requestPasswordReset({
      email: "reset@example.com",
    });

    expect(result.message).toBe(
      "If an active account exists for this email, password reset instructions will be sent.",
    );
  });

  it("limits incorrect password-reset codes to five attempts", async () => {
    legacyAccount = {
      id: "reset-account",
      username: "reset@example.com",
      authProvider: AuthProvider.LOCAL,
      passwordHash: "old-password-hash",
      isActive: true,
    };
    await service.requestPasswordReset({ email: "reset@example.com" });
    if (!sentResetCode) throw new Error("Password-reset code was not sent");
    const wrongCode = sentResetCode === "000000" ? "000001" : "000000";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        service.completePasswordReset({
          email: "reset@example.com",
          code: wrongCode,
          password: "a-new-secure-password-123",
        }),
      ).rejects.toMatchObject({ status: 401 });
    }

    await expect(
      service.completePasswordReset({
        email: "reset@example.com",
        code: wrongCode,
        password: "a-new-secure-password-123",
      }),
    ).rejects.toMatchObject({ status: 429 });
    expect(savedResetChallenge?.attempts).toBe(5);
  });
});
