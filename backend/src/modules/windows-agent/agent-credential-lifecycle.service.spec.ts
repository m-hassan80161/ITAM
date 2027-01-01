import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../common/prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/authenticated-user";
import { WindowsAgentService } from "./windows-agent.service";

const SECRET_HASH = (value: string) => createHash("sha256").update(value).digest("hex");

const admin: AuthenticatedUser = {
  id: "admin-1",
  username: "admin",
  fullName: "Admin",
  phone: null,
  department: null,
  role: UserRole.ADMIN,
  branch: null,
  managedBranches: [],
  permissions: ["agents.manage", "agents.view"],
};

const viewer: AuthenticatedUser = {
  ...admin,
  id: "viewer-1",
  permissions: ["agents.view"],
};

interface PrismaMock {
  $transaction: jest.Mock;
  windowsAgent: {
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
    create: jest.Mock;
    findMany: jest.Mock;
  };
  windowsAgentRelease: { findFirst: jest.Mock; findUnique: jest.Mock; create: jest.Mock };
  windowsAgentReleaseTarget: { findFirst: jest.Mock };
  windowsAgentConfigurationPassword: { findUnique: jest.Mock; upsert: jest.Mock };
}

interface Harness {
  service: WindowsAgentService;
  prisma: PrismaMock;
  audit: jest.Mock;
  info: jest.Mock;
  warning: jest.Mock;
  agentUpdateEvent: jest.Mock;
  ingest: jest.Mock;
  transaction: Record<string, unknown>;
  password: string;
}

async function createHarness(agentRecord: Record<string, unknown> | null = null): Promise<Harness> {
  const password = "agent-password";
  const passwordRecord: Record<string, unknown> = { passwordHash: "", salt: "salt" };
  const audit = jest.fn(async () => undefined);
  const info = jest.fn(async () => undefined);
  const warning = jest.fn(async () => undefined);
  const agentUpdateEvent = jest.fn(async () => undefined);
  const ingest = jest.fn(async () => ({ deviceId: "device-1", status: "ok" }));

  const transaction = {
    $executeRaw: jest.fn(async () => 1),
    windowsAgent: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async () => ({ id: "created-agent" })),
      update: jest.fn(async ({ where, data }: { where?: { id?: string }; data: Record<string, unknown> }) => ({
        id: where?.id ?? "created-agent",
        ...data,
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => null),
    },
    deviceIdentity: { findMany: jest.fn(async () => []), findFirst: jest.fn(async () => null) },
    device: {
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => null),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "device-1", ...data })),
    },
    applicationLog: { create: jest.fn(async () => ({ id: "log-id" })) },
  };

  const prisma = {
    $transaction: jest.fn((callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    windowsAgent: {
      findUnique: jest.fn(async () => agentRecord),
      findFirst: jest.fn(async () => agentRecord),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "agent-id", ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "agent-id", ...data })),
      findMany: jest.fn(async () => []),
    },
    windowsAgentRelease: {
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        publishedAt: new Date(),
        targets: [],
      })),
    },
    windowsAgentReleaseTarget: { findFirst: jest.fn(async () => null) },
    windowsAgentEnrollmentPolicy: {
      findUnique: jest.fn(async () => ({ automaticEnrollmentEnabled: true })),
      upsert: jest.fn(async () => ({ id: "global" })),
    },
    windowsAgentConfigurationPassword: {
      findUnique: jest.fn(async () => passwordRecord),
      upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => {
        passwordRecord.passwordHash = String(create.passwordHash);
        passwordRecord.salt = String(create.salt);
        return { id: "global" };
      }),
    },
  };

  const config = {
    get: jest.fn((key: string) =>
      key === "AGENT_RELEASES_DIR" ? "/tmp/itam-agent-releases" : undefined,
    ),
  };

  const service = new WindowsAgentService(
    prisma as unknown as PrismaService,
    config as unknown as ConfigService,
    { ingest, syncDeviceIdentities: jest.fn(async () => undefined) } as never,
    { audit, info, warning, agentUpdateEvent } as never,
  );
  await service.setConfigurationPassword(password, password, admin.id);

  return {
    service,
    prisma: prisma as unknown as Harness["prisma"],
    audit,
    info,
    warning,
    agentUpdateEvent,
    ingest,
    transaction,
    password,
  };
}

describe("WindowsAgentService credential lifecycle", () => {
  it("requires the agents.manage permission to request a rotation", async () => {
    const { service, password } = await createHarness({ id: "agent-id", computerName: "PC-1" });
    await expect(
      service.requestCredentialRotation(viewer, "agent-id", password),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("opens a rotation window without ever returning a credential", async () => {
    const harness = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      isEnabled: true,
      credentialRevokedAt: null,
    });

    const result = await harness.service.requestCredentialRotation(
      admin,
      "agent-id",
      harness.password,
      "routine rotation",
    );

    expect(result).toEqual(
      expect.objectContaining({
        id: "agent-id",
        computerName: "PC-1",
        delivery: "AGENT_INITIATED",
        rotationRequestedAt: expect.any(Date),
        rotationExpiresAt: expect.any(Date),
      }),
    );
    expect(Object.keys(result)).not.toContain("secret");
    expect(harness.prisma.windowsAgent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "agent-id" },
        data: expect.objectContaining({
          credentialRotationRequestedAt: expect.any(Date),
          credentialRotationExpiresAt: expect.any(Date),
        }),
      }),
    );
    expect(harness.audit).toHaveBeenCalledWith(
      admin.id,
      "Agent credential rotation requested",
      expect.objectContaining({ category: "AGENT_CREDENTIAL_ROTATE_REQUEST" }),
    );
  });

  it("refuses to rotate a revoked or disabled Agent credential", async () => {
    const revoked = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      isEnabled: true,
      credentialRevokedAt: new Date(),
    });
    await expect(
      revoked.service.requestCredentialRotation(admin, "agent-id", revoked.password),
    ).rejects.toBeInstanceOf(ConflictException);

    const disabled = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      isEnabled: false,
      credentialRevokedAt: null,
    });
    await expect(
      disabled.service.requestCredentialRotation(admin, "agent-id", disabled.password),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("swaps the credential only inside an open rotation window", async () => {
    const newSecret = "b".repeat(43);
    const expired = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      secretHash: SECRET_HASH("old-secret"),
      credentialRevokedAt: null,
      credentialRotationExpiresAt: new Date(Date.now() - 60_000),
    });
    await expect(expired.service.rotateAgentCredential("agent-id", newSecret)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(expired.prisma.windowsAgent.updateMany).not.toHaveBeenCalled();

    const open = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      secretHash: SECRET_HASH("old-secret"),
      credentialRevokedAt: null,
      credentialRotationExpiresAt: new Date(Date.now() + 60_000),
    });
    await expect(open.service.rotateAgentCredential("agent-id", newSecret)).resolves.toEqual(
      expect.objectContaining({ id: "agent-id", previousCredentialInvalidated: true }),
    );
    expect(open.prisma.windowsAgent.updateMany).toHaveBeenCalledWith({
      where: { id: "agent-id", secretHash: SECRET_HASH("old-secret"), credentialRevokedAt: null },
      data: expect.objectContaining({
        secretHash: SECRET_HASH(newSecret),
        credentialRotationRequestedAt: null,
        credentialRotationExpiresAt: null,
        credentialRotatedAt: expect.any(Date),
      }),
    });
    expect(open.info).toHaveBeenCalledWith(
      "Agent credential rotated",
      expect.objectContaining({ category: "AGENT_CREDENTIAL_ROTATE" }),
    );
    expect(JSON.stringify(open.info.mock.calls)).not.toContain(newSecret);
  });

  it("rejects malformed or unchanged rotation secrets", async () => {
    const harness = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      secretHash: SECRET_HASH("c".repeat(43)),
      credentialRevokedAt: null,
      credentialRotationExpiresAt: new Date(Date.now() + 60_000),
    });
    await expect(harness.service.rotateAgentCredential("agent-id", "short")).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      harness.service.rotateAgentCredential("agent-id", "c".repeat(43)),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("loses the compare-and-swap race instead of overwriting another rotation", async () => {
    const harness = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      secretHash: SECRET_HASH("d".repeat(43)),
      credentialRevokedAt: null,
      credentialRotationExpiresAt: new Date(Date.now() + 60_000),
    });
    harness.prisma.windowsAgent.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      harness.service.rotateAgentCredential("agent-id", "e".repeat(43)),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe("WindowsAgentService rollout and configuration control", () => {
  it("revokes a credential, clears pending directives and audits the decision", async () => {
    const harness = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      credentialRevokedAt: null,
    });

    const result = await harness.service.revokeAgentCredential(
      admin,
      "agent-id",
      harness.password,
      "device returned",
    );

    expect(result).toEqual(
      expect.objectContaining({
        id: "agent-id",
        credentialRevokedAt: expect.any(Date),
        recovery: "REINSTALL_AGENT",
      }),
    );
    expect(harness.prisma.windowsAgent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          credentialRevokedAt: expect.any(Date),
          credentialRotationRequestedAt: null,
          credentialRotationExpiresAt: null,
          pendingServerUrl: null,
        }),
      }),
    );
    expect(harness.audit).toHaveBeenCalledWith(
      admin.id,
      "Agent credential revoked",
      expect.objectContaining({ category: "AGENT_CREDENTIAL_REVOKE", agentId: "agent-id" }),
    );
  });

  it("refuses a second revocation of the same credential", async () => {
    const harness = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      credentialRevokedAt: new Date(),
    });
    await expect(
      harness.service.revokeAgentCredential(admin, "agent-id", harness.password),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("pauses and resumes rollout for a single Agent", async () => {
    const harness = await createHarness({ id: "agent-id", computerName: "PC-1" });

    await expect(
      harness.service.setUpdatePaused(admin, "agent-id", true, harness.password),
    ).resolves.toEqual({ id: "agent-id", updatePaused: true });
    expect(harness.prisma.windowsAgent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { updatePaused: true } }),
    );
    expect(harness.audit).toHaveBeenCalledWith(
      admin.id,
      "Agent update rollout paused",
      expect.objectContaining({ category: "AGENT_ROLLOUT_PAUSE" }),
    );
  });

  it("queues an immediate update check for one Agent", async () => {
    const harness = await createHarness({ id: "agent-id", computerName: "PC-1" });

    await expect(
      harness.service.requestUpdateCheck(admin, "agent-id", harness.password),
    ).resolves.toEqual({ id: "agent-id", updateCheckRequestedAt: expect.any(Date) });
    expect(harness.prisma.windowsAgent.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { updateCheckRequestedAt: expect.any(Date) } }),
    );
  });

  it("accepts only a bare HTTPS origin as a new server address", async () => {
    const harness = await createHarness({ id: "agent-id", computerName: "PC-1" });

    await expect(
      harness.service.setAgentServerUrl(admin, "agent-id", "http://itam.example.com", harness.password),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      harness.service.setAgentServerUrl(admin, "agent-id", "https://itam.example.com/api", harness.password),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      harness.service.setAgentServerUrl(admin, "agent-id", "https://itam.example.com/", harness.password),
    ).resolves.toEqual(
      expect.objectContaining({ id: "agent-id", pendingServerUrl: "https://itam.example.com" }),
    );
    expect(harness.prisma.windowsAgent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { pendingServerUrl: "https://itam.example.com", pendingServerUrlSetAt: expect.any(Date) },
      }),
    );
  });

  it("withholds updates from a paused Agent", async () => {
    const harness = await createHarness({
      id: "agent-id",
      computerName: "PC-1",
      agentVersion: "1.0.0",
      updateStatus: "IDLE",
      updateTargetVersion: null,
      updateStatusAt: null,
      updatePaused: true,
    });
    harness.prisma.windowsAgentRelease.findFirst.mockResolvedValue({
      version: "1.2.0",
      notes: "",
      sha256: "hash",
      signature: "signature",
      publishedAt: new Date(),
      targetAll: true,
      targets: [],
    });

    await expect(harness.service.latestRelease("agent-id")).resolves.toEqual({
      version: null,
      updateStatus: "PAUSED",
    });
  });

  it("blocks publishing a release that is not newer than the latest one", async () => {
    const harness = await createHarness({ id: "agent-id", computerName: "PC-1" });
    harness.prisma.windowsAgentRelease.findFirst.mockResolvedValue({ version: "1.2.0" });

    await expect(
      harness.service.publishRelease(
        { originalname: "ITAM.WindowsAgent.msi", size: 10, buffer: Buffer.from("package") },
        "1.1.0",
        undefined,
        "c2lnbmF0dXJl",
        admin.fullName,
        harness.password,
      ),
    ).rejects.toThrow(/downgrades are not permitted/i);
    expect(harness.prisma.windowsAgentRelease.create).not.toHaveBeenCalled();
  });
});

describe("WindowsAgentService heartbeat directives", () => {
  const heartbeatAgent = (overrides: Record<string, unknown> = {}) => ({
    id: "agent-id",
    computerName: "PC-1",
    agentVersion: "1.0.0",
    updateStatus: "IDLE",
    updateTargetVersion: null,
    updateStatusAt: null,
    scanStatus: "IDLE",
    scanStatusAt: null,
    scanRequestedAt: null,
    identityStatus: "ACTIVE",
    identityProofAt: new Date(),
    credentialRotationRequestedAt: null,
    credentialRotationExpiresAt: null,
    updateCheckRequestedAt: null,
    pendingServerUrl: null,
    ...overrides,
  });

  const heartbeatPayload = (overrides: Record<string, unknown> = {}) => ({
    computerName: "PC-1",
    agentVersion: "1.0.0",
    macAddresses: ["b4:2e:99:11:22:33"],
    ...overrides,
  });

  it("asks the Agent to rotate its credential while a rotation window is open", async () => {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const harness = await createHarness(
      heartbeatAgent({
        credentialRotationRequestedAt: new Date(),
        credentialRotationExpiresAt: expiresAt,
      }),
    );

    const result = await harness.service.heartbeat("agent-id", heartbeatPayload());

    expect(result.credentialRotation).toEqual({ expiresAt });
    expect(result.updateCheckRequested).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/[A-Za-z0-9_-]{43}/);
  });

  it("does not deliver an expired rotation window", async () => {
    const harness = await createHarness(
      heartbeatAgent({
        credentialRotationRequestedAt: new Date(Date.now() - 120_000),
        credentialRotationExpiresAt: new Date(Date.now() - 60_000),
      }),
    );

    const result = await harness.service.heartbeat("agent-id", heartbeatPayload());

    expect(result.credentialRotation).toBeUndefined();
  });

  it("claims a requested update check exactly once", async () => {
    const harness = await createHarness(heartbeatAgent({ updateCheckRequestedAt: new Date() }));

    const result = await harness.service.heartbeat("agent-id", heartbeatPayload());

    expect(result.updateCheckRequested).toBe(true);
    expect(harness.prisma.windowsAgent.updateMany).toHaveBeenCalledWith({
      where: { id: "agent-id", updateCheckRequestedAt: { not: null } },
      data: { updateCheckRequestedAt: null },
    });
  });

  it("delivers a queued server address and clears it once the Agent reports it", async () => {
    const pendingUrl = "https://itam.example.com";
    const deliver = await createHarness(heartbeatAgent({ pendingServerUrl: pendingUrl }));
    const delivered = await deliver.service.heartbeat("agent-id", heartbeatPayload());
    expect(delivered.pendingServerUrl).toBe(pendingUrl);

    const acknowledged = await createHarness(heartbeatAgent({ pendingServerUrl: pendingUrl }));
    const result = await acknowledged.service.heartbeat(
      "agent-id",
      heartbeatPayload({ serverUrl: `${pendingUrl}/` }),
    );
    expect(result.pendingServerUrl).toBeUndefined();
    expect(acknowledged.prisma.windowsAgent.updateMany).toHaveBeenCalledWith({
      where: { id: "agent-id", pendingServerUrl: pendingUrl },
      data: { pendingServerUrl: null, pendingServerUrlSetAt: null },
    });
    expect(acknowledged.info).toHaveBeenCalledWith(
      "Agent server address migration applied",
      expect.objectContaining({ category: "AGENT_SERVER_URL_MIGRATION_APPLIED" }),
    );
  });

  it("stops re-delivering a server address the Agent had to revert", async () => {
    const pendingUrl = "https://broken.example.com";
    const harness = await createHarness(heartbeatAgent({ pendingServerUrl: pendingUrl }));

    const result = await harness.service.heartbeat(
      "agent-id",
      heartbeatPayload({ serverUrl: "https://itam.example.com", rejectedServerUrl: pendingUrl }),
    );

    expect(result.pendingServerUrl).toBeUndefined();
    expect(harness.prisma.windowsAgent.updateMany).toHaveBeenCalledWith({
      where: { id: "agent-id", pendingServerUrl: pendingUrl },
      data: { pendingServerUrl: null, pendingServerUrlSetAt: null },
    });
    expect(harness.warning).toHaveBeenCalledWith(
      "Agent reverted an unreachable server address",
      expect.objectContaining({ category: "AGENT_SERVER_URL_MIGRATION_REVERTED" }),
    );
  });
});

describe("WindowsAgentService revoked-credential enrollment rejection", () => {
  const enrollment = (overrides: Record<string, unknown> = {}) => ({
    installId: "11111111-1111-4111-8111-111111111111",
    computerName: "PC-1",
    agentVersion: "1.1.0",
    macAddresses: ["b4:2e:99:11:22:33"],
    ...overrides,
  });

  it.each([null, "device-1"])(
    "rejects a revoked Install ID whether or not its Agent row has a Device link (%s)",
    async (deviceId) => {
      const harness = await createHarness(null);
      const tx = harness.transaction as unknown as {
        windowsAgent: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
        deviceIdentity: { findMany: jest.Mock };
      };
      tx.windowsAgent.findUnique.mockResolvedValue({
        id: "revoked-agent",
        credentialRevokedAt: new Date(),
        deviceId,
        isDeleted: false,
      });

      await expect(harness.service.enroll(enrollment())).rejects.toBeInstanceOf(ConflictException);
      expect(tx.windowsAgent.create).not.toHaveBeenCalled();
      expect(tx.windowsAgent.update).not.toHaveBeenCalled();
      expect(tx.deviceIdentity.findMany).not.toHaveBeenCalled();
      expect(harness.ingest).not.toHaveBeenCalled();
    },
  );

  it("rejects a revoked unlinked Install ID before it can match an occupied Device", async () => {
    const harness = await createHarness(null);
    const tx = harness.transaction as unknown as {
      windowsAgent: {
        findUnique: jest.Mock;
        findFirst: jest.Mock;
        create: jest.Mock;
        update: jest.Mock;
      };
      deviceIdentity: { findMany: jest.Mock };
    };
    tx.windowsAgent.findUnique.mockResolvedValue({
      id: "revoked-agent",
      credentialRevokedAt: new Date(),
      deviceId: null,
      isDeleted: false,
    });
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "device-1", identifierType: "MAC", normalizedValue: "b4:2e:99:11:22:33" },
    ]);
    tx.windowsAgent.findFirst.mockResolvedValue({ id: "occupying-agent" });

    await expect(harness.service.enroll(enrollment())).rejects.toBeInstanceOf(ConflictException);

    expect(tx.deviceIdentity.findMany).not.toHaveBeenCalled();
    expect(tx.windowsAgent.findFirst).not.toHaveBeenCalled();
    expect(tx.windowsAgent.create).not.toHaveBeenCalled();
    expect(tx.windowsAgent.update).not.toHaveBeenCalled();
    expect(harness.ingest).not.toHaveBeenCalled();
  });

  it("still refuses to re-enroll an installation that holds a valid credential", async () => {
    const harness = await createHarness(null);
    const tx = harness.transaction as unknown as {
      windowsAgent: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    };
    tx.windowsAgent.findUnique.mockResolvedValue({
      id: "active-agent",
      credentialRevokedAt: null,
      deviceId: "device-1",
    });

    await expect(harness.service.enroll(enrollment())).rejects.toBeInstanceOf(ConflictException);
    expect(tx.windowsAgent.create).not.toHaveBeenCalled();
  });
});

describe("WindowsAgentService automatic enrollment anti-takeover rules", () => {
  const enrollment = (overrides: Record<string, unknown> = {}) => ({
    installId: "22222222-2222-4222-8222-222222222222",
    computerName: "PC-2",
    agentVersion: "1.1.0",
    macAddresses: ["b4:2e:99:11:22:33"],
    ...overrides,
  });

  it("routes a fresh installation to identity resolution when any Agent row is associated with the Device", async () => {
    const harness = await createHarness(null);
    const tx = harness.transaction as unknown as {
      windowsAgent: { create: jest.Mock; findFirst: jest.Mock };
      deviceIdentity: { findMany: jest.Mock };
    };
    // Hardware identity resolves to a registered Device...
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "device-1", identifierType: "MAC", normalizedValue: "b4:2e:99:11:22:33" },
    ]);
    // The existing row may be disabled, deleted, or revoked; hardware identity
    // is not proof that this new installation owns the Device.
    tx.windowsAgent.findFirst.mockResolvedValue({ id: "previous-agent" });

    const result = await harness.service.enroll(enrollment());

    expect(result.identityStatus).toBe("PENDING_IDENTITY_RESOLUTION");
    expect(result.identityConflictReason).toBe("DEVICE_ALREADY_HAS_ACTIVE_AGENT");
    expect(tx.windowsAgent.findFirst).toHaveBeenCalledWith({
      where: { deviceId: "device-1" },
      select: { id: true },
    });
    expect(tx.windowsAgent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          identityStatus: "PENDING_IDENTITY_RESOLUTION",
          identityConflictReason: "DEVICE_ALREADY_HAS_ACTIVE_AGENT",
          enrollmentMethod: "AUTOMATIC",
        }),
      }),
    );
    // Nothing is written into the device inventory while the identity is pending.
    expect(harness.ingest).not.toHaveBeenCalled();
  });

  it("enrolls a device as pending instead of guessing when hardware identity is ambiguous", async () => {
    const harness = await createHarness(null);
    const tx = harness.transaction as unknown as {
      windowsAgent: { create: jest.Mock };
      deviceIdentity: { findMany: jest.Mock };
    };
    tx.deviceIdentity.findMany.mockResolvedValue([
      { deviceId: "device-1", identifierType: "MAC", normalizedValue: "b4:2e:99:11:22:33" },
      { deviceId: "device-3", identifierType: "MAC", normalizedValue: "b4:2e:99:11:22:33" },
    ]);

    const result = await harness.service.enroll(enrollment());

    expect(result.identityStatus).toBe("PENDING_IDENTITY_RESOLUTION");
    expect(harness.ingest).not.toHaveBeenCalled();
  });

  it("rejects an enrollment payload with a blank computer name before touching the database", async () => {
    const harness = await createHarness(null);

    await expect(
      harness.service.enroll(enrollment({ computerName: "   " })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(harness.prisma.$transaction).not.toHaveBeenCalled();
  });
});
