/**
 * Software identification helpers shared by the inventory ingest and the
 * Software Compliance evaluation.
 *
 * Windows Agent reports display names exactly as the vendor registered them, so
 * the same product can appear as "Google Chrome", "Google Chrome™" or
 * "google  chrome". Matching is exact on a normalized key (never fuzzy), and an
 * optional publisher narrows a match so two products with similar names are not
 * treated as identical.
 */

const TRADEMARK_SYMBOLS = /[\u2122\u00AE\u00A9]/g;

/** Lowercase, NFC, collapsed whitespace, trademark symbols removed, trimmed. */
export function normalizeSoftwareName(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFC")
    .replace(TRADEMARK_SYMBOLS, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

/** One accepted identification of a product (policy name or configured alias). */
export interface SoftwareMatcher {
  normalizedName: string;
  normalizedPublisher: string | null;
}

export interface SoftwareAliasInput {
  name: string;
  publisher?: string | null;
}

/**
 * Builds the accepted matchers for a policy: the catalog name plus every
 * configured alias. A matcher without a publisher matches on name only.
 */
export function buildSoftwareMatchers(
  name: string,
  publisher: string | null | undefined,
  aliases: SoftwareAliasInput[] = [],
): SoftwareMatcher[] {
  const matchers: SoftwareMatcher[] = [];
  const seen = new Set<string>();
  const push = (rawName: string, rawPublisher: string | null | undefined) => {
    const normalizedName = normalizeSoftwareName(rawName);
    if (!normalizedName) return;
    const normalizedPublisher = normalizeSoftwareName(rawPublisher) || null;
    const key = `${normalizedName}\u0000${normalizedPublisher ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    matchers.push({ normalizedName, normalizedPublisher });
  };
  push(name, publisher);
  for (const alias of aliases) push(alias.name, alias.publisher);
  return matchers;
}

/**
 * Publisher comparison tolerates the usual vendor wording differences
 * ("Google LLC" / "Google", "Microsoft Corporation" / "Microsoft") but never
 * matches unrelated publishers.
 */
export function publishersMatch(
  required: string | null | undefined,
  installed: string | null | undefined,
): boolean {
  const expected = normalizeSoftwareName(required);
  if (!expected) return true;
  const actual = normalizeSoftwareName(installed);
  if (!actual) return false;
  if (expected === actual) return true;
  return actual.includes(expected) || expected.includes(actual);
}

export interface InstallableSoftwareLike {
  normalizedName?: string | null;
  name: string;
  publisher?: string | null;
}

/** Exact normalized name match plus the optional publisher constraint. */
export function matchesSoftwareMatcher(
  matcher: SoftwareMatcher,
  installation: InstallableSoftwareLike,
): boolean {
  const normalizedName = installation.normalizedName
    ? normalizeSoftwareName(installation.normalizedName)
    : normalizeSoftwareName(installation.name);
  if (normalizedName !== matcher.normalizedName) return false;
  if (!matcher.normalizedPublisher) return true;
  return publishersMatch(matcher.normalizedPublisher, installation.publisher);
}

export function matchesAnySoftwareMatcher(
  matchers: readonly SoftwareMatcher[],
  installation: InstallableSoftwareLike,
): boolean {
  return matchers.some((matcher) => matchesSoftwareMatcher(matcher, installation));
}
