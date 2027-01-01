import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS } from "./permission-catalog";

// Phase-2 enforcement contract: every catalog key except documented
// metadata/scope-modifier keys must be enforced on at least one real endpoint.
// tickets.view_all widens ticket scope in services; inventory.devices.view_all
// widens device scope in InventoryService; reports.overview.view is a
// frontend section gate whose data endpoints are the module summaries.
const METADATA_ONLY = new Set([
  "tickets.view_all",
  "inventory.devices.view_all",
  "reports.overview.view",
]);

function controllerSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...controllerSources(full));
    else if (entry.name.endsWith(".controller.ts")) out.push(readFileSync(full, "utf8"));
  }
  return out;
}

describe("permission enforcement coverage", () => {
  const sources = controllerSources(join(__dirname, "../..")).join("\n");
  const used = new Set(
    [...sources.matchAll(/@Permissions\(([^)]*)\)/g)].flatMap((match) =>
      [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    ),
  );

  it("enforces every non-metadata catalog key on at least one endpoint", () => {
    const missing = PERMISSION_KEYS.filter((key) => !METADATA_ONLY.has(key) && !used.has(key));
    expect(missing).toEqual([]);
  });

  it("references no unknown permission keys in controllers", () => {
    const known = new Set(PERMISSION_KEYS);
    const unknown = [...used].filter((key) => !known.has(key));
    expect(unknown).toEqual([]);
  });

  it("defaults mirror current access: EMPLOYEE cannot reach admin keys", () => {
    const employee = new Set(DEFAULT_ROLE_PERMISSIONS.EMPLOYEE);
    for (const adminOnly of ["assets.view", "inventory.view", "users.create", "agents.manage", "logs.view"]) {
      expect(employee.has(adminOnly)).toBe(false);
    }
    expect(employee.has("tickets.create")).toBe(true);
  });
});
