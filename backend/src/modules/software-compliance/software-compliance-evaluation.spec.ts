import { buildSoftwareMatchers } from "../../common/software/software-matching";
import {
  compliancePercentage,
  emptyComplianceCounts,
  evaluatePolicyForDevice,
  requiredVersionOf,
  resolveInventoryFreshness,
  resolveStaleAfterMs,
  tallyCompliance,
  type DeviceSoftwareSnapshot,
  type SoftwarePolicyRule,
} from "./software-compliance-evaluation";

const NOW = new Date("2027-01-01T12:00:00.000Z");
const STALE_MS = resolveStaleAfterMs(168);

function policy(overrides: Partial<SoftwarePolicyRule> = {}): SoftwarePolicyRule {
  return {
    id: "policy-1",
    name: "Google Chrome",
    publisher: "Google LLC",
    approvedVersion: "131.0",
    minimumVersion: null,
    comparisonMode: "MINIMUM_VERSION",
    isMandatory: true,
    scopeMode: "ALL_DEVICES",
    targetedBranches: [],
    targetedDeviceIds: [],
    matchers: buildSoftwareMatchers("Google Chrome", "Google LLC"),
    ...overrides,
  };
}

function device(overrides: Partial<DeviceSoftwareSnapshot> = {}): DeviceSoftwareSnapshot {
  return {
    deviceId: "device-1",
    computerName: "PC-001",
    branch: "Head Office",
    lastInventoryAt: new Date("2026-12-31T12:00:00.000Z"),
    installations: [
      { name: "Google Chrome", version: "131.0.6778.86", publisher: "Google LLC" },
    ],
    ...overrides,
  };
}

const options = { now: NOW, staleAfterMs: STALE_MS };

describe("software compliance evaluation", () => {
  it("reports CRITICAL when mandatory software is missing", () => {
    const result = evaluatePolicyForDevice(policy(), device({ installations: [] }), options);
    expect(result.state).toBe("CRITICAL");
    expect(result.reason).toBe("MISSING");
    expect(result.installedVersion).toBeNull();
  });

  it("reports ERROR when the installed version is older than the policy", () => {
    const result = evaluatePolicyForDevice(
      policy({ approvedVersion: "131.0" }),
      device({ installations: [{ name: "Google Chrome", version: "128.0", publisher: "Google LLC" }] }),
      options,
    );
    expect(result.state).toBe("ERROR");
    expect(result.reason).toBe("OUTDATED");
    expect(result.installedVersion).toBe("128.0");
    expect(result.requiredVersion).toBe("131.0");
  });

  it("reports COMPLIANT when the minimum version is satisfied", () => {
    const result = evaluatePolicyForDevice(policy(), device(), options);
    expect(result.state).toBe("COMPLIANT");
    expect(result.reason).toBe("OK");
    expect(result.installedVersion).toBe("131.0.6778.86");
  });

  it("supports EXACT_VERSION mode including equal trailing components", () => {
    const exactPolicy = policy({ comparisonMode: "EXACT_VERSION", approvedVersion: "131.0" });
    const exactDevice = device({
      installations: [{ name: "Google Chrome", version: "131.0.0", publisher: "Google LLC" }],
    });
    expect(evaluatePolicyForDevice(exactPolicy, exactDevice, options).state).toBe("COMPLIANT");
    expect(evaluatePolicyForDevice(exactPolicy, device(), options).state).toBe("ERROR");
    const outdatedPolicy = policy({ comparisonMode: "EXACT_VERSION", approvedVersion: "131.0.6778.87" });
    expect(evaluatePolicyForDevice(outdatedPolicy, device(), options).state).toBe("ERROR");
  });

  it("applies the minimum acceptable version independently of the approved version", () => {
    const result = evaluatePolicyForDevice(
      policy({ approvedVersion: "131.0", minimumVersion: "130.0" }),
      device({ installations: [{ name: "Google Chrome", version: "129.0", publisher: "Google LLC" }] }),
      options,
    );
    expect(result.state).toBe("ERROR");
  });

  it("reports UNKNOWN when inventory has never been collected", () => {
    const result = evaluatePolicyForDevice(policy(), device({ lastInventoryAt: null }), options);
    expect(result.state).toBe("UNKNOWN");
    expect(result.reason).toBe("NO_INVENTORY");
    expect(result.state).not.toBe("COMPLIANT");
  });

  it("reports UNKNOWN when the inventory is stale beyond the threshold", () => {
    const result = evaluatePolicyForDevice(
      policy(),
      device({ lastInventoryAt: new Date("2026-11-01T00:00:00.000Z") }),
      options,
    );
    expect(result.state).toBe("UNKNOWN");
    expect(result.reason).toBe("STALE_INVENTORY");
  });

  it("reports UNKNOWN for unreadable installed versions", () => {
    const result = evaluatePolicyForDevice(
      policy(),
      device({ installations: [{ name: "Google Chrome", version: "Unknown", publisher: "Google LLC" }] }),
      options,
    );
    expect(result.state).toBe("UNKNOWN");
    expect(result.reason).toBe("INVALID_VERSION");
  });

  it("reports UNKNOWN when the policy version itself is invalid", () => {
    const result = evaluatePolicyForDevice(policy({ approvedVersion: "latest" }), device(), options);
    expect(result.state).toBe("UNKNOWN");
    expect(result.reason).toBe("INVALID_POLICY_VERSION");
  });

  it("reports EXEMPT for devices outside a selected scope", () => {
    const scoped = policy({ scopeMode: "SELECTED", targetedBranches: ["Other Branch"] });
    expect(evaluatePolicyForDevice(scoped, device(), options).state).toBe("EXEMPT");
    const byDevice = policy({ scopeMode: "SELECTED", targetedDeviceIds: ["device-2"] });
    expect(evaluatePolicyForDevice(byDevice, device(), options)).toMatchObject({
      state: "EXEMPT",
      reason: "OUT_OF_SCOPE",
    });
    const included = policy({ scopeMode: "SELECTED", targetedBranches: ["Head Office"] });
    expect(evaluatePolicyForDevice(included, device(), options).state).toBe("COMPLIANT");
  });

  it("reports EXEMPT for an approved device exemption", () => {
    const result = evaluatePolicyForDevice(policy(), device({ installations: [] }), {
      ...options,
      exemptDeviceIds: new Set(["device-1"]),
    });
    expect(result.state).toBe("EXEMPT");
    expect(result.reason).toBe("EXEMPT");
  });

  it("does not count optional software missing as non-compliant", () => {
    const result = evaluatePolicyForDevice(
      policy({ isMandatory: false }),
      device({ installations: [] }),
      options,
    );
    expect(result.state).toBe("EXEMPT");
    expect(result.reason).toBe("NOT_REQUIRED");
  });

  it("matches aliases without merging similar product names", () => {
    const aliased = policy({
      matchers: buildSoftwareMatchers("Google Chrome", null, [{ name: "Chrome" }]),
    });
    expect(
      evaluatePolicyForDevice(
        aliased,
        device({ installations: [{ name: "Chrome", version: "131.0", publisher: null }] }),
        options,
      ).state,
    ).toBe("COMPLIANT");
    expect(
      evaluatePolicyForDevice(
        aliased,
        device({ installations: [{ name: "Chrome Remote Desktop", version: "131.0", publisher: null }] }),
        options,
      ).state,
    ).toBe("CRITICAL");
  });

  it("uses the approved version as the displayed requirement and falls back to the minimum", () => {
    expect(requiredVersionOf(policy())).toBe("131.0");
    expect(requiredVersionOf(policy({ approvedVersion: null, minimumVersion: "130.0" }))).toBe("130.0");
    expect(requiredVersionOf(policy({ approvedVersion: null, minimumVersion: null }))).toBeNull();
  });

  it("only counts evaluable results in the compliance percentage", () => {
    const counts = emptyComplianceCounts();
    (["COMPLIANT", "COMPLIANT", "CRITICAL", "ERROR", "UNKNOWN", "EXEMPT"] as const).forEach((state) =>
      tallyCompliance(counts, state),
    );
    expect(counts).toEqual({ total: 6, compliant: 2, critical: 1, outdated: 1, unknown: 1, exempt: 1 });
    expect(compliancePercentage(counts)).toBe(50);
    expect(compliancePercentage(emptyComplianceCounts())).toBeNull();
  });
});

describe("inventory freshness", () => {
  it("reports NEVER when no inventory timestamp exists", () => {
    expect(resolveInventoryFreshness(null, options)).toBe("NEVER");
    expect(resolveInventoryFreshness(undefined, options)).toBe("NEVER");
    // An unreadable timestamp is not usable inventory evidence either.
    expect(resolveInventoryFreshness(new Date("not-a-date"), options)).toBe("NEVER");
  });

  it("reports STALE when the timestamp exceeds the existing threshold", () => {
    expect(resolveInventoryFreshness(new Date("2026-11-01T00:00:00.000Z"), options)).toBe("STALE");
  });

  it("reports FRESH within the threshold using the evaluator's own boundary", () => {
    const withinThreshold = new Date(NOW.getTime() - STALE_MS + 1);
    const exactlyAtThreshold = new Date(NOW.getTime() - STALE_MS);
    const beyondThreshold = new Date(NOW.getTime() - STALE_MS - 1);

    expect(resolveInventoryFreshness(withinThreshold, options)).toBe("FRESH");
    // Same `>` comparison as the evaluator: exactly at the threshold is not stale.
    expect(resolveInventoryFreshness(exactlyAtThreshold, options)).toBe("FRESH");
    expect(resolveInventoryFreshness(beyondThreshold, options)).toBe("STALE");
  });

  it("derives freshness from the timestamp alone, whatever the classification", () => {
    const staleInventory = new Date("2026-11-01T00:00:00.000Z");
    const exempt = evaluatePolicyForDevice(policy(), device({ installations: [] }), {
      ...options,
      exemptDeviceIds: new Set(["device-1"]),
    });
    // An exemption short-circuits the inventory checks, so the result reason
    // says nothing about freshness ...
    expect(exempt).toMatchObject({ state: "EXEMPT", reason: "EXEMPT" });
    // ... while the timestamp keeps reporting STALE. The evaluator can never
    // classify stale inventory as COMPLIANT (staleness precedes version
    // matching), which is exactly why freshness must not be read from it.
    expect(resolveInventoryFreshness(device({ lastInventoryAt: staleInventory }).lastInventoryAt, options))
      .toBe("STALE");
    expect(resolveInventoryFreshness(device().lastInventoryAt, options)).toBe("FRESH");
  });
});
