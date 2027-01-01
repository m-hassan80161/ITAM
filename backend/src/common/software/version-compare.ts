/**
 * Version comparison for software compliance.
 *
 * Vendors do not follow semantic versioning consistently ("130.0.6723.92",
 * "24H2", "ad 7.0.16", "1.2.10b", "V16.0.17328.20162"), so versions are compared
 * component by component as numbers where possible — never lexicographically.
 *
 * Rules:
 * - Leading alphabetic tokens are treated as product/version prefixes
 *   ("ad 7.0.16", "v1.2.3", "version 2.0") and ignored.
 * - Numeric components compare numerically ("1.2.10" > "1.2.9").
 * - Missing components are equal to numeric zero ("131.0" === "131.0.0").
 * - A numeric component is newer than an alphabetic one, so a release is newer
 *   than its own pre-release/build suffix ("1.2.3" > "1.2.3b").
 * - Alphabetic components compare case-insensitively.
 * - A value with no numeric component is invalid (returns `null`) and must be
 *   reported as UNKNOWN instead of compliant.
 */

export type VersionToken = number | string;

const TOKEN_PATTERN = /(\d{1,12})|([a-z]+)/gi;
const MAX_TOKENS = 32;

export function parseVersion(value: string | null | undefined): VersionToken[] | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  const tokens: VersionToken[] = [];
  let sawNumber = false;
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    if (tokens.length >= MAX_TOKENS) break;
    if (match[1] !== undefined) {
      const parsed = Number(match[1]);
      if (!Number.isSafeInteger(parsed)) return null;
      tokens.push(parsed);
      sawNumber = true;
    } else if (sawNumber) {
      tokens.push(match[2].toLocaleLowerCase("en-US"));
    }
  }
  return sawNumber ? tokens : null;
}

export function isValidVersion(value: string | null | undefined): boolean {
  return parseVersion(value) !== null;
}

/**
 * Compares two version strings.
 * Returns -1 when `left` is older, 0 when equivalent, 1 when newer and `null`
 * when either side cannot be interpreted as a version.
 */
export function compareVersions(
  left: string | null | undefined,
  right: string | null | undefined,
): -1 | 0 | 1 | null {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;

  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const x = a[index];
    const y = b[index];

    if (x === undefined) {
      if (typeof y === "number") {
        if (y !== 0) return -1;
        continue;
      }
      // A missing trailing token is a release; a suffix marks a pre-release.
      return 1;
    }
    if (y === undefined) {
      if (typeof x === "number") {
        if (x !== 0) return 1;
        continue;
      }
      return -1;
    }
    if (typeof x === "number" && typeof y === "number") {
      if (x !== y) return x < y ? -1 : 1;
      continue;
    }
    if (typeof x === "number") return 1;
    if (typeof y === "number") return -1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export function versionsEqual(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean | null {
  const comparison = compareVersions(left, right);
  return comparison === null ? null : comparison === 0;
}

export function isVersionAtLeast(
  installed: string | null | undefined,
  required: string | null | undefined,
): boolean | null {
  const comparison = compareVersions(installed, required);
  return comparison === null ? null : comparison >= 0;
}

/** Highest interpretable version, or `null` when none is valid. */
export function highestVersion<T extends { version: string | null | undefined }>(
  candidates: readonly T[],
): T | null {
  let best: T | null = null;
  for (const candidate of candidates) {
    if (!isValidVersion(candidate.version)) continue;
    if (!best) {
      best = candidate;
      continue;
    }
    const comparison = compareVersions(candidate.version, best.version);
    if (comparison === 1) best = candidate;
  }
  return best;
}
