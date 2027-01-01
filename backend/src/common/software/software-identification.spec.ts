import { compareVersions, highestVersion, isVersionAtLeast, isValidVersion, parseVersion, versionsEqual } from "./version-compare";
import { normalizeSoftwareName, publishersMatch, buildSoftwareMatchers, matchesAnySoftwareMatcher } from "./software-matching";

describe("version comparison", () => {
  it("compares numeric components numerically, not lexicographically", () => {
    expect(compareVersions("1.2.10", "1.2.9")).toBe(1);
    expect(compareVersions("1.2.9", "1.2.10")).toBe(-1);
    expect(compareVersions("131.0.6723.92", "131.0.6723.91")).toBe(1);
    expect(compareVersions("9.0", "10.0")).toBe(-1);
  });

  it("treats trailing zero components as equal", () => {
    expect(compareVersions("131.0", "131.0.0")).toBe(0);
    expect(compareVersions("1", "1.0.0.0")).toBe(0);
    expect(versionsEqual("2024.1", "2024.1.0")).toBe(true);
  });

  it("treats identical versions as equal", () => {
    expect(compareVersions("7-Zip 24.09", "7-Zip 24.09")).toBe(0);
    expect(compareVersions("128.0", "128.0")).toBe(0);
  });

  it("supports multi-component versions", () => {
    expect(compareVersions("16.0.17328.20162", "16.0.17328.20161")).toBe(1);
    expect(compareVersions("16.0.17328.20162", "16.0.17329.1")).toBe(-1);
    expect(compareVersions("1.2.3.4.5", "1.2.3.4.4")).toBe(1);
  });

  it("ignores vendor prefixes and keeps vendor suffixes comparable", () => {
    expect(compareVersions("ad 7.0.16", "7.0.16")).toBe(0);
    expect(compareVersions("v131.0.6723.92", "131.0.6723.92")).toBe(0);
    expect(compareVersions("version 2.0", "2.0.1")).toBe(-1);
    expect(compareVersions("24H2", "24H1")).toBe(1);
    expect(compareVersions("1.2.10b", "1.2.10")).toBe(-1);
    expect(compareVersions("R 1.2", "1.2")).toBe(0);
  });

  it("treats a numeric component as newer than a text component", () => {
    expect(compareVersions("1.2.3", "1.2.beta")).toBe(1);
    expect(compareVersions("1.2.beta", "1.2.3")).toBe(-1);
  });

  it("reports invalid versions instead of guessing", () => {
    expect(parseVersion("")).toBeNull();
    expect(parseVersion("Unknown")).toBeNull();
    expect(parseVersion(null)).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
    expect(isValidVersion("not-a-version")).toBe(false);
    expect(compareVersions("Unknown", "1.0")).toBeNull();
    expect(compareVersions("1.0", "Unknown")).toBeNull();
    expect(isVersionAtLeast("Unknown", "1.0")).toBeNull();
    expect(versionsEqual("Unknown", "Unknown")).toBeNull();
  });

  it("selects the highest interpretable version and skips invalid ones", () => {
    const best = highestVersion([
      { version: "1.2.9" },
      { version: "Unknown" },
      { version: "1.2.10" },
      { version: "" },
    ]);
    expect(best?.version).toBe("1.2.10");
    expect(highestVersion([{ version: "Unknown" }])).toBeNull();
  });

  it("isVersionAtLeast implements the minimum-version mode", () => {
    expect(isVersionAtLeast("131.0", "131.0")).toBe(true);
    expect(isVersionAtLeast("131.0.1", "131.0")).toBe(true);
    expect(isVersionAtLeast("128.0", "131.0")).toBe(false);
  });
});

describe("software identification", () => {
  const matchers = buildSoftwareMatchers("Google Chrome", "Google LLC", [
    { name: "Chrome" },
    { name: "Google Chrome Beta", publisher: "Google LLC" },
  ]);

  it("normalizes names without merging punctuation", () => {
    expect(normalizeSoftwareName("  Google   Chrome™ ")).toBe("google chrome");
    expect(normalizeSoftwareName("7-Zip")).toBe("7-zip");
    expect(normalizeSoftwareName("7 Zip")).toBe("7 zip");
    expect(normalizeSoftwareName(null)).toBe("");
  });

  it("matches the catalog name and configured aliases exactly", () => {
    expect(matchesAnySoftwareMatcher(matchers, { name: "Google Chrome™", publisher: "Google LLC" })).toBe(true);
    expect(matchesAnySoftwareMatcher(matchers, { name: "chrome", publisher: null })).toBe(true);
  });

  it("does not match a different but similarly named product", () => {
    expect(matchesAnySoftwareMatcher(matchers, { name: "Chrome Remote Desktop", publisher: "Google LLC" })).toBe(false);
    expect(matchesAnySoftwareMatcher(matchers, { name: "Chromium", publisher: "Google LLC" })).toBe(false);
    expect(matchesAnySoftwareMatcher(matchers, { name: "Google Chrome", publisher: "SomeOtherVendor" })).toBe(false);
  });

  it("allows a publisher-tolerant but unrelated-safe comparison", () => {
    expect(publishersMatch("Google LLC", "Google")).toBe(true);
    expect(publishersMatch("Microsoft Corporation", "Microsoft Corporation")).toBe(true);
    expect(publishersMatch("Microsoft Corporation", "Adobe Inc.")).toBe(false);
    expect(publishersMatch(null, "Anything")).toBe(true);
  });

  it("prefers the stored normalized name when present", () => {
    expect(matchesAnySoftwareMatcher(matchers, {
      name: "Something else",
      normalizedName: "google chrome",
      publisher: "Google LLC",
    })).toBe(true);
  });
});
