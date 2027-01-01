import {
  matchesAnySoftwareMatcher,
  type SoftwareMatcher,
} from "../../common/software/software-matching";
import { compareVersions, highestVersion, isValidVersion, parseVersion } from "../../common/software/version-compare";

/**
 * Compliance evaluation, deliberately kept pure so the rules can be unit tested
 * without a database.
 */

export type SoftwareComplianceState = "COMPLIANT" | "CRITICAL" | "ERROR" | "UNKNOWN" | "EXEMPT";

export type SoftwareComplianceReason =
  | "OK"
  | "MISSING"
  | "OUTDATED"
  | "NOT_REQUIRED"
  | "OUT_OF_SCOPE"
  | "EXEMPT"
  | "NO_INVENTORY"
  | "STALE_INVENTORY"
  | "INVALID_VERSION"
  | "INVALID_POLICY_VERSION";

export type SoftwareVersionComparisonMode = "EXACT_VERSION" | "MINIMUM_VERSION";
export type SoftwareScopeMode = "ALL_DEVICES" | "SELECTED";

export interface SoftwarePolicyRule {
  id: string;
  name: string;
  publisher: string | null;
  approvedVersion: string | null;
  minimumVersion: string | null;
  comparisonMode: SoftwareVersionComparisonMode;
  isMandatory: boolean;
  scopeMode: SoftwareScopeMode;
  targetedBranches: readonly string[];
  targetedDeviceIds: readonly string[];
  matchers: readonly SoftwareMatcher[];
}

export interface InstalledSoftwareSnapshot {
  name: string;
  /** Stored normalized lookup key, when the inventory row provides one. */
  normalizedName?: string | null;
  version: string;
  publisher: string | null;
}

export interface DeviceSoftwareSnapshot {
  deviceId: string;
  computerName: string;
  branch: string | null;
  /** Last successful inventory collection; `null` means it never happened. */
  lastInventoryAt: Date | null;
  installations: readonly InstalledSoftwareSnapshot[];
}

export interface SoftwareEvaluationResult {
  deviceId: string;
  policyId: string;
  state: SoftwareComplianceState;
  reason: SoftwareComplianceReason;
  installedVersion: string | null;
  approvedVersion: string | null;
  requiredVersion: string | null;
  lastInventoryAt: Date | null;
  matchedInstallations: number;
}

export interface SoftwareEvaluationOptions {
  now: Date;
  staleAfterMs: number;
  exemptDeviceIds?: ReadonlySet<string>;
}

/** Default staleness threshold (7 days), overridable by configuration. */
export const DEFAULT_SOFTWARE_COMPLIANCE_STALE_HOURS = 168;

export function resolveStaleAfterMs(value: string | number | null | undefined): number {
  const hours = typeof value === "number" ? value : Number(value ?? DEFAULT_SOFTWARE_COMPLIANCE_STALE_HOURS);
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SOFTWARE_COMPLIANCE_STALE_HOURS;
  return safeHours * 60 * 60 * 1000;
}

/** Inventory freshness of one device, independent of any compliance result. */
export type SoftwareInventoryFreshness = "FRESH" | "STALE" | "NEVER";

/**
 * Inventory freshness of a single device, derived **only** from the recorded
 * `lastInventoryAt` and the existing staleness threshold.
 *
 * It deliberately stays independent of the compliance classification: inside
 * `evaluatePolicyForDevice` an approved exemption (or an out-of-scope device)
 * short-circuits before the inventory checks, so the state/reason of a result
 * cannot be used to infer how old its inventory is.
 *
 * - `NEVER`: no inventory timestamp exists.
 * - `STALE`: the timestamp is older than the threshold.
 * - `FRESH`: the timestamp is within the threshold.
 *
 * The comparison (`>` against `staleAfterMs`, UTC epoch milliseconds) matches
 * the staleness rule used by `evaluatePolicyForDevice`, so both stay aligned.
 */
export function resolveInventoryFreshness(
  lastInventoryAt: Date | null | undefined,
  options: { now: Date; staleAfterMs: number },
): SoftwareInventoryFreshness {
  if (!lastInventoryAt) return "NEVER";
  const timestamp = lastInventoryAt.getTime();
  // An unreadable timestamp is not usable inventory evidence.
  if (!Number.isFinite(timestamp)) return "NEVER";
  return options.now.getTime() - timestamp > options.staleAfterMs ? "STALE" : "FRESH";
}

function trimmed(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return text ? text : null;
}

/** Effective version the policy requires, preferring the approved version. */
export function requiredVersionOf(policy: SoftwarePolicyRule): string | null {
  return trimmed(policy.approvedVersion) ?? trimmed(policy.minimumVersion);
}

function isInScope(policy: SoftwarePolicyRule, device: DeviceSoftwareSnapshot): boolean {
  if (policy.scopeMode === "ALL_DEVICES") return true;
  if (policy.targetedDeviceIds.includes(device.deviceId)) return true;
  if (!device.branch) return false;
  const branch = device.branch.trim().toLocaleLowerCase("en-US");
  return policy.targetedBranches.some(
    (target) => target.trim().toLocaleLowerCase("en-US") === branch,
  );
}

/**
 * Evaluates one policy against one device.
 *
 * Order matters and is part of the contract:
 * 1. out-of-scope device -> EXEMPT
 * 2. approved exemption -> EXEMPT
 * 3. no inventory ever collected -> UNKNOWN
 * 4. inventory older than the threshold -> UNKNOWN
 * 5. mandatory software not installed -> CRITICAL
 * 6. optional software not installed -> EXEMPT (not required on this device)
 * 7. installed version unreadable -> UNKNOWN
 * 8. version below policy -> ERROR, otherwise COMPLIANT
 */
export function evaluatePolicyForDevice(
  policy: SoftwarePolicyRule,
  device: DeviceSoftwareSnapshot,
  options: SoftwareEvaluationOptions,
): SoftwareEvaluationResult {
  const approvedVersion = trimmed(policy.approvedVersion);
  const minimumVersion = trimmed(policy.minimumVersion);
  const base = {
    deviceId: device.deviceId,
    policyId: policy.id,
    approvedVersion,
    requiredVersion: requiredVersionOf(policy),
    lastInventoryAt: device.lastInventoryAt,
    matchedInstallations: 0,
  } satisfies Omit<SoftwareEvaluationResult, "state" | "reason" | "installedVersion">;

  const result = (
    state: SoftwareComplianceState,
    reason: SoftwareComplianceReason,
    installedVersion: string | null = null,
    matchedInstallations = 0,
  ): SoftwareEvaluationResult => ({ ...base, state, reason, installedVersion, matchedInstallations });

  if (!isInScope(policy, device)) return result("EXEMPT", "OUT_OF_SCOPE");
  if (options.exemptDeviceIds?.has(device.deviceId)) return result("EXEMPT", "EXEMPT");

  if (!device.lastInventoryAt) return result("UNKNOWN", "NO_INVENTORY");
  const inventoryAge = options.now.getTime() - new Date(device.lastInventoryAt).getTime();
  if (inventoryAge > options.staleAfterMs) {
    const installed = highestVersion(
      device.installations.filter((item) => matchesAnySoftwareMatcher(policy.matchers, item)),
    );
    return result("UNKNOWN", "STALE_INVENTORY", installed?.version ?? null);
  }

  const matched = device.installations.filter((item) =>
    matchesAnySoftwareMatcher(policy.matchers, item),
  );

  if (!matched.length) {
    return policy.isMandatory
      ? result("CRITICAL", "MISSING")
      : result("EXEMPT", "NOT_REQUIRED");
  }

  const hasVersionRequirement = Boolean(approvedVersion || minimumVersion);
  const validInstallations = matched.filter((item) => isValidVersion(item.version));
  const best = highestVersion(validInstallations);

  if (!best) {
    if (!hasVersionRequirement) {
      return result("COMPLIANT", "OK", matched[0]?.version ?? null, matched.length);
    }
    return result("UNKNOWN", "INVALID_VERSION", matched[0]?.version ?? null, matched.length);
  }

  if (approvedVersion && parseVersion(approvedVersion) === null) {
    return result("UNKNOWN", "INVALID_POLICY_VERSION", best.version, matched.length);
  }
  if (minimumVersion && parseVersion(minimumVersion) === null) {
    return result("UNKNOWN", "INVALID_POLICY_VERSION", best.version, matched.length);
  }

  const meetsMinimum = minimumVersion
    ? validInstallations.some((item) => compareVersions(item.version, minimumVersion) !== -1)
    : true;

  if (approvedVersion) {
    const candidate = policy.comparisonMode === "EXACT_VERSION"
      ? validInstallations.find((item) => compareVersions(item.version, approvedVersion) === 0)
      : validInstallations.find((item) => compareVersions(item.version, approvedVersion) !== -1);
    if (!candidate || !meetsMinimum) {
      return result("ERROR", "OUTDATED", candidate?.version ?? best.version, matched.length);
    }
    return result("COMPLIANT", "OK", candidate.version, matched.length);
  }

  // Only a minimum acceptable version is configured.
  const minimumCandidate = validInstallations.find(
    (item) => compareVersions(item.version, minimumVersion ?? "") !== -1,
  );
  if (!minimumCandidate) return result("ERROR", "OUTDATED", best.version, matched.length);
  return result("COMPLIANT", "OK", minimumCandidate.version, matched.length);
}

export interface SoftwareComplianceCounts {
  total: number;
  compliant: number;
  critical: number;
  outdated: number;
  unknown: number;
  exempt: number;
}

export function emptyComplianceCounts(): SoftwareComplianceCounts {
  return { total: 0, compliant: 0, critical: 0, outdated: 0, unknown: 0, exempt: 0 };
}

export function tallyCompliance(counts: SoftwareComplianceCounts, state: SoftwareComplianceState) {
  counts.total += 1;
  if (state === "COMPLIANT") counts.compliant += 1;
  else if (state === "CRITICAL") counts.critical += 1;
  else if (state === "ERROR") counts.outdated += 1;
  else if (state === "UNKNOWN") counts.unknown += 1;
  else counts.exempt += 1;
  return counts;
}

/**
 * Overall compliance percentage. UNKNOWN and EXEMPT results are excluded from
 * the denominator because they cannot be evaluated; when nothing is evaluable
 * the percentage is reported as `null` rather than a misleading 100%.
 */
export function compliancePercentage(counts: SoftwareComplianceCounts): number | null {
  const evaluated = counts.compliant + counts.critical + counts.outdated;
  if (!evaluated) return null;
  return Math.round((counts.compliant / evaluated) * 1000) / 10;
}

