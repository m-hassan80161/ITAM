import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { SoftwareComplianceService } from "./software-compliance.service";
import type { AuthenticatedUser } from "../auth/authenticated-user";

const actor: AuthenticatedUser = {
  id: "admin-1",
  username: "admin@example.com",
  fullName: "Admin",
  phone: null,
  department: null,
  role: "ADMIN" as never,
  branch: null,
  managedBranches: [],
  permissions: [
    "inventory.view",
    "inventory.devices.view",
    "inventory.devices.view_all",
    "software.compliance.view",
    "software.policies.create",
    "software.policies.update",
    "software.policies.disable",
  ],
};

function policyFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "policy-chrome",
    name: "Google Chrome",
    publisher: "Google LLC",
    category: "Browser",
    minRequiredVersion: "",
    approvedVersion: "131.0",
    comparisonMode: "MINIMUM_VERSION",
    criticality: "HIGH",
    scopeMode: "ALL_DEVICES",
    isActive: true,
    description: null,
    isMandatory: true,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    aliases: [],
    targets: [],
    exemptions: [],
    ...overrides,
  };
}

function deviceFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "device-1",
    computerName: "PC-001",
    domain: "example.local",
    agents: [{ lastInventoryAt: new Date() }],
    ...overrides,
  };
}

function buildPrisma(overrides: {
  policies?: ReturnType<typeof policyFixture>[];
  devices?: ReturnType<typeof deviceFixture>[];
  installations?: Array<Record<string, unknown>>;
  updatedPolicy?: ReturnType<typeof policyFixture>;
  existingPolicy?: ReturnType<typeof policyFixture>;
} = {}) {
  const tx = {
    masterSoftware: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) =>
        policyFixture({ ...data, id: "policy-new" }),
      ),
      update: jest.fn(async () => overrides.updatedPolicy ?? policyFixture({ isActive: false })),
    },
    softwarePolicyHistory: { create: jest.fn(async () => ({})) },
    applicationLog: { create: jest.fn(async () => ({})) },
    softwarePolicyExemption: { delete: jest.fn(async () => ({})) },
  };

  const prisma = {
    branchPattern: { findMany: jest.fn().mockResolvedValue([]) },
    branch: { findMany: jest.fn().mockResolvedValue([]) },
    device: {
      findMany: jest.fn().mockResolvedValue(overrides.devices ?? []),
      findUnique: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    },
    masterSoftware: {
      findMany: jest.fn().mockResolvedValue(overrides.policies ?? []),
      findUnique: jest.fn().mockResolvedValue(overrides.existingPolicy ?? null),
    },
    installedSoftware: {
      findMany: jest.fn().mockResolvedValue(overrides.installations ?? []),
      groupBy: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({ _max: { updatedAt: null } }),
      deleteMany: jest.fn(),
    },
    softwarePolicyExemption: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    },
    softwarePolicyHistory: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
    },
    adminAccount: { findMany: jest.fn().mockResolvedValue([]) },
    windowsAgent: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };

  return { prisma: prisma as never, tx };
}

describe("SoftwareComplianceService", () => {
  it("excludes disabled policies from the active compliance summary", async () => {
    const { prisma } = buildPrisma({
      policies: [
        policyFixture(),
        policyFixture({ id: "policy-firefox", name: "Mozilla Firefox", approvedVersion: "128.0", isActive: false }),
      ],
      devices: [deviceFixture()],
      installations: [
        {
          deviceId: "device-1",
          name: "Google Chrome",
          normalizedName: "google chrome",
          version: "131.0.6778.86",
          publisher: "Google LLC",
          updatedAt: new Date(),
        },
      ],
    });
    const service = new SoftwareComplianceService(prisma);
    const result = await service.overview(actor, { page: 1, pageSize: 10, status: "ALL" });

    expect(result.summary.activePolicies).toBe(1);
    expect(result.summary.disabledPolicies).toBe(1);
    expect(result.summary.totalPolicies).toBe(2);
    expect(result.summary.compliantDevices).toBe(1);
    expect(result.summary.evaluatedResults).toBe(1);
    expect(result.summary.criticalDevices).toBe(0);

    const disabled = result.data.find((row) => row.id === "policy-firefox");
    expect(disabled?.evaluated).toBe(false);
    expect(disabled?.counts.total).toBe(0);
  });

  it("counts missing mandatory software as CRITICAL on the dashboard", async () => {
    const { prisma } = buildPrisma({
      policies: [policyFixture()],
      devices: [deviceFixture()],
      installations: [],
    });
    const service = new SoftwareComplianceService(prisma);
    const result = await service.overview(actor, { page: 1, pageSize: 10 });
    expect(result.summary.criticalDevices).toBe(1);
    expect(result.summary.compliancePercent).toBe(0);
    expect(result.data[0].counts.critical).toBe(1);
  });

  it("records an approved-version change in the policy history and audit log", async () => {
    const existing = policyFixture({ approvedVersion: "130.0" });
    const { prisma, tx } = buildPrisma({
      existingPolicy: existing,
      updatedPolicy: policyFixture({ approvedVersion: "131.0" }),
    });
    const service = new SoftwareComplianceService(prisma);

    await service.updatePolicy(actor, existing.id, { approvedVersion: "131.0" });

    expect(tx.softwarePolicyHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "VERSION_CHANGED", policyId: existing.id, actorId: actor.id }),
      }),
    );
    const historyCreate = tx.softwarePolicyHistory.create as unknown as jest.Mock;
    const written = historyCreate.mock.calls[0][0] as {
      data: { changes: Record<string, { previous: unknown; next: unknown }> };
    };
    expect(written.data.changes.approvedVersion).toEqual({ previous: "130.0", next: "131.0" });
    expect(tx.applicationLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: actor.id, message: "Software policy updated" }),
      }),
    );
    // Updating a version must never delete or rewrite installed software rows.
    expect((prisma as unknown as { installedSoftware: { deleteMany: jest.Mock } }).installedSoftware.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("rejects a status change without the disable permission", async () => {
    const { prisma } = buildPrisma({ existingPolicy: policyFixture() });
    const service = new SoftwareComplianceService(prisma);
    const limited = { ...actor, permissions: ["software.compliance.view"] };
    await expect(service.updatePolicy(limited, "policy-chrome", { isActive: false }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("disables a policy without deleting inventory", async () => {
    const { prisma, tx } = buildPrisma({
      existingPolicy: policyFixture(),
      updatedPolicy: policyFixture({ isActive: false }),
    });
    const service = new SoftwareComplianceService(prisma);

    const result = await service.setPolicyStatus(actor, "policy-chrome", false);

    expect(result.isActive).toBe(false);
    expect(tx.softwarePolicyHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "DISABLED" }) }),
    );
    expect((prisma as unknown as { installedSoftware: { deleteMany: jest.Mock } }).installedSoftware.deleteMany)
      .not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // Reports Center integration (report filters, breakdown, freshness)
  // -------------------------------------------------------------------------

  const staleDate = () => new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);

  function reportScenario() {
    return buildPrisma({
      policies: [
        policyFixture(),
        policyFixture({
          id: "policy-firefox",
          name: "Mozilla Firefox",
          publisher: "Mozilla",
          approvedVersion: "128.0",
          criticality: "MEDIUM",
        }),
      ],
      devices: [
        deviceFixture({
          id: "device-1",
          computerName: "PC-001",
          computerSerialNumber: "SN-1-SERIAL",
          owner: { fullName: "Owner One", username: "owner1@example.com" },
          linkedAsset: { department: "IT", serialNumber: null, employee: null },
        }),
        deviceFixture({
          id: "device-2",
          computerName: "PC-002",
          computerSerialNumber: "SN-2-SERIAL",
          agents: [{ lastInventoryAt: staleDate() }],
          linkedAsset: {
            department: "HR",
            serialNumber: null,
            employee: { name: "Asset Employee" },
          },
        }),
        deviceFixture({
          id: "device-3",
          computerName: "PC-003",
          agents: [],
          linkedAsset: null,
        }),
      ],
      installations: [
        {
          deviceId: "device-1",
          name: "Google Chrome",
          normalizedName: "google chrome",
          version: "131.0.6778.86",
          publisher: "Google LLC",
          updatedAt: new Date(),
        },
        {
          deviceId: "device-1",
          name: "Mozilla Firefox",
          normalizedName: "mozilla firefox",
          version: "120.0",
          publisher: "Mozilla",
          updatedAt: new Date(),
        },
      ],
    });
  }

  it("aggregates the per-software breakdown from the existing classification", async () => {
    const { prisma } = reportScenario();
    const service = new SoftwareComplianceService(prisma);
    const result = await service.report(actor, { page: 1, pageSize: 50 });

    const chrome = result.software.find((row) => row.policyId === "policy-chrome");
    expect(chrome).toMatchObject({ compliant: 1, outdated: 0, missing: 0, unknown: 2, total: 3 });
    expect(chrome?.approvedVersion).toBe("131.0");

    const firefox = result.software.find((row) => row.policyId === "policy-firefox");
    expect(firefox).toMatchObject({ compliant: 0, outdated: 1, missing: 0, unknown: 2, total: 3 });

    // UNKNOWN results must never be counted as compliant.
    expect(result.summary.unknown).toBe(4);
    expect(result.summary.compliant).toBe(1);
  });

  it("derives inventory freshness from each device's own last inventory timestamp", async () => {
    const { prisma } = reportScenario();
    const service = new SoftwareComplianceService(prisma);

    const fresh = await service.report(actor, { freshness: "FRESH", page: 1, pageSize: 50 });
    expect(fresh.data.every((row) => row.deviceId === "device-1")).toBe(true);
    expect(fresh.data.every((row) => row.freshness === "FRESH")).toBe(true);

    const stale = await service.report(actor, { freshness: "STALE", page: 1, pageSize: 50 });
    expect(stale.data.every((row) => row.deviceId === "device-2")).toBe(true);
    expect(stale.data.every((row) => row.freshness === "STALE")).toBe(true);
    // The classification stays unchanged: stale inventory is UNKNOWN/STALE_INVENTORY.
    expect(stale.data.every((row) => row.state === "UNKNOWN" && row.reason === "STALE_INVENTORY")).toBe(true);

    const never = await service.report(actor, { freshness: "NEVER", page: 1, pageSize: 50 });
    expect(never.data.every((row) => row.deviceId === "device-3")).toBe(true);
    expect(never.data.every((row) => row.freshness === "NEVER")).toBe(true);
    expect(never.data.every((row) => row.reason === "NO_INVENTORY")).toBe(true);
  });

  /**
   * Approved exemptions are checked before the inventory checks inside
   * `evaluatePolicyForDevice`, so an exempt device reports reason `EXEMPT` no
   * matter how old its inventory is. Freshness must therefore come from the
   * timestamp, never from the reason.
   */
  function exemptScenario() {
    return buildPrisma({
      policies: [
        policyFixture({
          exemptions: [
            { deviceId: "device-exempt-never", reason: "Approved by IT", expiresAt: null },
            { deviceId: "device-exempt-stale", reason: "Approved by IT", expiresAt: null },
            { deviceId: "device-exempt-fresh", reason: "Approved by IT", expiresAt: null },
          ],
        }),
      ],
      devices: [
        deviceFixture({ id: "device-exempt-never", computerName: "PC-NEVER", agents: [], linkedAsset: null }),
        deviceFixture({
          id: "device-exempt-stale",
          computerName: "PC-STALE",
          agents: [{ lastInventoryAt: staleDate() }],
          linkedAsset: null,
        }),
        deviceFixture({
          id: "device-exempt-fresh",
          computerName: "PC-FRESH",
          agents: [{ lastInventoryAt: new Date() }],
          linkedAsset: null,
        }),
      ],
      installations: [
        {
          deviceId: "device-exempt-fresh",
          name: "Google Chrome",
          normalizedName: "google chrome",
          version: "131.0.6778.86",
          publisher: "Google LLC",
          updatedAt: new Date(),
        },
      ],
    });
  }

  it("keeps inventory freshness independent from an approved exemption", async () => {
    const { prisma } = exemptScenario();
    const service = new SoftwareComplianceService(prisma);

    const result = await service.report(actor, { page: 1, pageSize: 50 });
    const byDevice = new Map(result.data.map((row) => [row.deviceId, row]));

    // The exemption (which also hides a genuinely COMPLIANT installation on
    // PC-FRESH) keeps the existing classification for every device.
    expect(result.data.every((row) => row.state === "EXEMPT" && row.reason === "EXEMPT")).toBe(true);
    // Freshness still describes the actual inventory age.
    expect(byDevice.get("device-exempt-never")?.freshness).toBe("NEVER");
    expect(byDevice.get("device-exempt-never")?.lastInventoryAt).toBeNull();
    expect(byDevice.get("device-exempt-stale")?.freshness).toBe("STALE");
    expect(byDevice.get("device-exempt-fresh")?.freshness).toBe("FRESH");
  });

  it("filters exempt devices by their own inventory freshness", async () => {
    const { prisma } = exemptScenario();
    const service = new SoftwareComplianceService(prisma);

    const never = await service.report(actor, { freshness: "NEVER", page: 1, pageSize: 50 });
    expect(never.data.map((row) => row.deviceId)).toEqual(["device-exempt-never"]);

    const stale = await service.report(actor, { freshness: "STALE", page: 1, pageSize: 50 });
    expect(stale.data.map((row) => row.deviceId)).toEqual(["device-exempt-stale"]);
    expect(stale.data.every((row) => row.freshness === "STALE")).toBe(true);
    expect(stale.data.every((row) => row.state === "EXEMPT" && row.reason === "EXEMPT")).toBe(true);

    const fresh = await service.report(actor, { freshness: "FRESH", page: 1, pageSize: 50 });
    expect(fresh.data.map((row) => row.deviceId)).toEqual(["device-exempt-fresh"]);
    expect(fresh.data.every((row) => row.freshness === "FRESH")).toBe(true);
    expect(fresh.data.every((row) => row.state === "EXEMPT")).toBe(true);
  });

  it("keeps non-exempt freshness and classification unchanged", async () => {
    const { prisma } = buildPrisma({
      policies: [policyFixture()],
      devices: [
        deviceFixture({ id: "device-fresh", computerName: "PC-FRESH-OK", linkedAsset: null }),
        deviceFixture({
          id: "device-stale",
          computerName: "PC-STALE-OK",
          agents: [{ lastInventoryAt: staleDate() }],
          linkedAsset: null,
        }),
      ],
      installations: [
        {
          deviceId: "device-fresh",
          name: "Google Chrome",
          normalizedName: "google chrome",
          version: "131.0.6778.86",
          publisher: "Google LLC",
          updatedAt: new Date(),
        },
      ],
    });
    const service = new SoftwareComplianceService(prisma);

    const result = await service.report(actor, { page: 1, pageSize: 50 });
    const byDevice = new Map(result.data.map((row) => [row.deviceId, row]));
    expect(byDevice.get("device-fresh")).toMatchObject({
      state: "COMPLIANT",
      reason: "OK",
      freshness: "FRESH",
    });
    expect(byDevice.get("device-stale")).toMatchObject({
      state: "UNKNOWN",
      reason: "STALE_INVENTORY",
      freshness: "STALE",
    });

    const freshOnly = await service.report(actor, { freshness: "FRESH", page: 1, pageSize: 50 });
    expect(freshOnly.data.map((row) => row.deviceId)).toEqual(["device-fresh"]);
    const staleOnly = await service.report(actor, { freshness: "STALE", page: 1, pageSize: 50 });
    expect(staleOnly.data.map((row) => row.deviceId)).toEqual(["device-stale"]);
    const neverOnly = await service.report(actor, { freshness: "NEVER", page: 1, pageSize: 50 });
    expect(neverOnly.data).toHaveLength(0);
  });

  it("rejects unreadable policy versions instead of storing them", async () => {
    const { prisma } = buildPrisma();
    const service = new SoftwareComplianceService(prisma);
    await expect(service.createPolicy(actor, { name: "Adobe Acrobat Reader", approvedVersion: "latest" }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("filters by department, device, criticality and compliance state", async () => {
    const { prisma } = reportScenario();
    const service = new SoftwareComplianceService(prisma);

    const byDepartment = await service.report(actor, { department: "IT", page: 1, pageSize: 50 });
    expect(new Set(byDepartment.data.map((row) => row.deviceId))).toEqual(new Set(["device-1"]));

    const bySerial = await service.report(actor, { device: "sn-2", page: 1, pageSize: 50 });
    expect(new Set(bySerial.data.map((row) => row.deviceId))).toEqual(new Set(["device-2"]));

    const byCriticality = await service.report(actor, { criticality: "MEDIUM", page: 1, pageSize: 50 });
    expect(new Set(byCriticality.data.map((row) => row.policyId))).toEqual(new Set(["policy-firefox"]));

    // Missing mandatory software keeps the existing CRITICAL classification.
    const missingScenario = buildPrisma({
      policies: [policyFixture()],
      devices: [
        deviceFixture({ id: "device-fresh", computerName: "PC-FRESH", linkedAsset: null }),
        deviceFixture({ id: "device-stale", computerName: "PC-STALE", agents: [{ lastInventoryAt: staleDate() }], linkedAsset: null }),
      ],
      installations: [],
    });
    const missingService = new SoftwareComplianceService(missingScenario.prisma);
    const criticalOnly = await missingService.report(actor, { state: "CRITICAL", page: 1, pageSize: 50 });
    expect(new Set(criticalOnly.data.map((row) => row.deviceId))).toEqual(new Set(["device-fresh"]));
    expect(criticalOnly.data.every((row) => row.state === "CRITICAL" && row.reason === "MISSING")).toBe(true);
  });

  it("returns device metadata and hides the assigned user without inventory authorization", async () => {
    const { prisma } = reportScenario();
    const service = new SoftwareComplianceService(prisma);

    const authorized = await service.report(actor, { device: "PC-001", page: 1, pageSize: 50 });
    expect(authorized.data[0]).toMatchObject({
      serialNumber: "SN-1-SERIAL",
      department: "IT",
      assignedUser: "Owner One",
    });

    const withoutInventoryView = {
      ...actor,
      permissions: ["inventory.devices.view_all", "software.compliance.view"],
    };
    const restricted = await service.report(withoutInventoryView, { device: "PC-001", page: 1, pageSize: 50 });
    expect(restricted.data[0].assignedUser).toBeNull();
    // Serial number and department are device metadata, not user data.
    expect(restricted.data[0].serialNumber).toBe("SN-1-SERIAL");
  });

  it("exports every filtered row with the existing CSV conventions", async () => {
    const { prisma } = reportScenario();
    const service = new SoftwareComplianceService(prisma);

    const stream = await service.exportReport(actor, { department: "HR", page: 1, pageSize: 10 });
    const chunks: string[] = [];
    for await (const chunk of stream) chunks.push(String(chunk));
    const csv = chunks.join("");

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("الجهاز");
    expect(csv).toContain("PC-002");
    expect(csv).not.toContain("PC-001");
    // The export stays page-independent: both policy rows of the device are present.
    expect(csv).toContain("Google Chrome");
    expect(csv).toContain("Mozilla Firefox");
  });
});
