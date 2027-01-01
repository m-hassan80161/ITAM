import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { SoftwarePolicySummary } from "../src/lib/api.ts";
import {
  addAliasRow,
  addBranchTarget,
  addDeviceTarget,
  buildPolicyPayload,
  createPolicyFormState,
  policyFormResetKey,
  removeAliasRow,
  removeBranchTarget,
  removeDeviceTarget,
  shouldInitializePolicyForm,
  updateAliasRow,
  validatePolicyForm,
  type SoftwarePolicyFormState,
} from "../src/components/software/softwarePolicyForm.ts";

const here = dirname(fileURLToPath(import.meta.url));

function policyFixture(overrides: Partial<SoftwarePolicySummary> = {}): SoftwarePolicySummary {
  return {
    id: "policy-1",
    name: "Google Chrome",
    publisher: "Google LLC",
    category: "Browser",
    approvedVersion: "131.0",
    minimumVersion: "130.0",
    comparisonMode: "MINIMUM_VERSION",
    criticality: "HIGH",
    isMandatory: true,
    isActive: true,
    scopeMode: "ALL_DEVICES",
    description: "Company browser",
    aliasCount: 0,
    targetCount: 0,
    exemptionCount: 0,
    updatedAt: "2027-01-01T00:00:00.000Z",
    createdAt: "2027-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/** Mirrors the dialog: the effect initialises only when the session key changes. */
function formSession() {
  let appliedKey: string | null = null;
  let form: SoftwarePolicyFormState = createPolicyFormState(null);
  return {
    render(open: boolean, policy: SoftwarePolicySummary | null) {
      const key = policyFormResetKey(open, policy?.id ?? null);
      if (shouldInitializePolicyForm(appliedKey, key)) {
        appliedKey = key;
        if (open) form = createPolicyFormState(policy);
      }
      return form;
    },
    type(patch: Partial<SoftwarePolicyFormState>) {
      form = { ...form, ...patch };
      return form;
    },
    get state() {
      return form;
    },
  };
}

test("typing is never rolled back by a re-render", () => {
  const session = formSession();
  session.render(true, null);

  session.type({ name: "Google Chrome" });
  // Unrelated re-renders keep the same session key (arrays/objects are ignored).
  session.render(true, null);
  session.render(true, null);

  assert.equal(session.state.name, "Google Chrome");
  assert.equal(session.state.publisher, "");
});

test("the reset key only depends on the dialog state and the policy id", () => {
  assert.equal(policyFormResetKey(false, null), "closed");
  assert.equal(policyFormResetKey(true, null), "open:new");
  assert.equal(policyFormResetKey(true, "policy-1"), "open:policy-1");
  assert.equal(policyFormResetKey(true, "policy-1"), policyFormResetKey(true, "policy-1"));
});

test("dropdown selections persist across re-renders", () => {
  const session = formSession();
  session.render(true, null);

  session.type({
    category: "Browser",
    criticality: "CRITICAL",
    scopeMode: "SELECTED",
    comparisonMode: "EXACT_VERSION",
    isMandatory: false,
  });
  session.render(true, null);

  assert.equal(session.state.category, "Browser");
  assert.equal(session.state.criticality, "CRITICAL");
  assert.equal(session.state.scopeMode, "SELECTED");
  assert.equal(session.state.comparisonMode, "EXACT_VERSION");
  assert.equal(session.state.isMandatory, false);
});

test("aliases can be added, edited and removed", () => {
  let aliases = addAliasRow([]);
  assert.deepEqual(aliases, [{ name: "", publisher: "" }]);

  aliases = updateAliasRow(aliases, 0, { name: "Chrome" });
  aliases = addAliasRow(aliases);
  aliases = updateAliasRow(aliases, 1, { name: "Google Chrome Beta", publisher: "Google LLC" });
  assert.deepEqual(aliases, [
    { name: "Chrome", publisher: "" },
    { name: "Google Chrome Beta", publisher: "Google LLC" },
  ]);

  aliases = removeAliasRow(aliases, 0);
  assert.deepEqual(aliases, [{ name: "Google Chrome Beta", publisher: "Google LLC" }]);
});

test("scope targets can be added once and removed", () => {
  let branches = addBranchTarget([], "Head Office");
  branches = addBranchTarget(branches, "Head Office");
  branches = addBranchTarget(branches, "  Branch Two  ");
  assert.deepEqual(branches, ["Head Office", "Branch Two"]);
  branches = removeBranchTarget(branches, "Head Office");
  assert.deepEqual(branches, ["Branch Two"]);

  const device = { id: "device-1", computerName: "PC-001", branch: "Head Office" };
  let devices = addDeviceTarget([], device);
  devices = addDeviceTarget(devices, device);
  assert.equal(devices.length, 1);
  devices = removeDeviceTarget(devices, "device-1");
  assert.deepEqual(devices, []);
});

test("create mode starts from the documented defaults", () => {
  const form = createPolicyFormState(null);
  assert.equal(form.name, "");
  assert.equal(form.comparisonMode, "MINIMUM_VERSION");
  assert.equal(form.criticality, "MEDIUM");
  assert.equal(form.isMandatory, true);
  assert.equal(form.scopeMode, "ALL_DEVICES");
  assert.deepEqual(form.aliases, []);
  assert.deepEqual(form.branches, []);
  assert.deepEqual(form.devices, []);
});

test("edit mode pre-fills the policy, its scope targets and aliases", () => {
  const form = createPolicyFormState(policyFixture({ scopeMode: "SELECTED" }), {
    branches: ["Head Office"],
    deviceIds: ["device-1", "device-2"],
    deviceNames: { "device-1": "PC-001" },
    aliases: [{ name: "Chrome", publisher: null }],
  });

  assert.equal(form.name, "Google Chrome");
  assert.equal(form.publisher, "Google LLC");
  assert.equal(form.approvedVersion, "131.0");
  assert.equal(form.minimumVersion, "130.0");
  assert.equal(form.criticality, "HIGH");
  assert.equal(form.scopeMode, "SELECTED");
  assert.deepEqual(form.branches, ["Head Office"]);
  assert.deepEqual(form.devices, [
    { id: "device-1", computerName: "PC-001", branch: null },
    { id: "device-2", computerName: "device-2", branch: null },
  ]);
  assert.deepEqual(form.aliases, [{ name: "Chrome", publisher: "" }]);
});

test("closing and reopening an edit reloads the saved values", () => {
  const session = formSession();
  session.render(true, policyFixture());
  session.type({ name: "Unsaved edit" });
  session.render(false, policyFixture());
  session.render(true, policyFixture());

  assert.equal(session.state.name, "Google Chrome");
});

test("switching between create and edit re-initialises the form", () => {
  const session = formSession();
  session.render(true, null);
  session.type({ name: "Draft" });
  session.render(true, policyFixture());
  assert.equal(session.state.name, "Google Chrome");
});

test("validation reports a missing name and a scoped policy without targets", () => {
  const empty = createPolicyFormState(null);
  assert.deepEqual(validatePolicyForm(empty), { NAME_REQUIRED: true });

  const scopedWithoutTargets: SoftwarePolicyFormState = {
    ...empty,
    name: "7-Zip",
    scopeMode: "SELECTED",
  };
  assert.deepEqual(validatePolicyForm(scopedWithoutTargets), { SCOPE_REQUIRED: true });

  const scopedWithBranch: SoftwarePolicyFormState = {
    ...scopedWithoutTargets,
    branches: ["Head Office"],
  };
  assert.deepEqual(validatePolicyForm(scopedWithBranch), {});
});

test("a valid form builds the exact API payload for create/update", () => {
  const state: SoftwarePolicyFormState = {
    ...createPolicyFormState(null),
    name: "  7-Zip  ",
    publisher: " Igor Pavlov ",
    category: "Utility",
    approvedVersion: " 24.09 ",
    minimumVersion: "",
    comparisonMode: "EXACT_VERSION",
    criticality: "HIGH",
    isMandatory: true,
    scopeMode: "SELECTED",
    description: "  archive tool ",
    branches: ["Head Office"],
    devices: [{ id: "device-1", computerName: "PC-001", branch: null }],
    aliases: [
      { name: " 7-Zip 24 ", publisher: " " },
      { name: "   ", publisher: "ignored" },
    ],
  };

  assert.deepEqual(buildPolicyPayload(state), {
    name: "7-Zip",
    publisher: "Igor Pavlov",
    category: "Utility",
    approvedVersion: "24.09",
    minimumVersion: "",
    comparisonMode: "EXACT_VERSION",
    criticality: "HIGH",
    isMandatory: true,
    scopeMode: "SELECTED",
    scopeBranchNames: ["Head Office"],
    scopeDeviceIds: ["device-1"],
    description: "archive tool",
    aliases: [{ name: "7-Zip 24" }],
  });

  // Switching back to "all devices" clears the scope arrays in the payload.
  const allDevices = buildPolicyPayload({ ...state, scopeMode: "ALL_DEVICES" });
  assert.deepEqual(allDevices.scopeBranchNames, []);
  assert.deepEqual(allDevices.scopeDeviceIds, []);
});

test("cancelling does not mutate the form and payload building is pure", () => {
  const state: SoftwarePolicyFormState = { ...createPolicyFormState(null), name: "Draft" };
  const snapshot = structuredClone(state);
  buildPolicyPayload(state);
  assert.deepEqual(state, snapshot);
});

test("dialog wiring guard: no per-render reset, no implicit submit", () => {
  const source = readFileSync(
    join(here, "../src/components/software/SoftwarePolicyDialog.tsx"),
    "utf8",
  );

  // Initialisation is guarded by a primitive session key...
  assert.ok(source.includes("shouldInitializePolicyForm("));
  assert.ok(source.includes("}, [open, resetKey]);"));
  // ...and the old identity-based dependencies/defaults are gone.
  assert.equal(source.includes("initialBranches, initialDeviceIds, initialDeviceNames]"), false);
  assert.equal(/initialBranches\s*=\s*\[\]/.test(source), false);
  assert.equal(/initialDeviceIds\s*=\s*\[\]/.test(source), false);
  assert.equal(/initialDeviceNames\s*=\s*\{\}/.test(source), false);

  // No <form> element (typing Enter cannot submit) and every native button is
  // explicitly type="button" so no button acts as an implicit submit.
  assert.equal(/<form[\s>]/.test(source), false);
  const buttonCount = (source.match(/<button/g) ?? []).length;
  const typedButtons = (source.match(/type="button"/g) ?? []).length;
  assert.equal(typedButtons, buttonCount);

  // Cancel only closes the dialog.
  assert.ok(source.includes("onClick={onClose}"));
});
