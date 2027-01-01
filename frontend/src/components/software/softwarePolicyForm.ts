import type {
  SoftwareCriticality,
  SoftwarePolicyInput,
  SoftwarePolicySummary,
  SoftwareScopeMode,
  SoftwareVersionComparisonMode,
} from "../../lib/api";

/**
 * Pure state helpers for the software policy dialog.
 *
 * Everything that decides "which values the form starts with", "what a valid
 * form looks like" and "what the API payload is" lives here so it can be unit
 * tested without a DOM. The dialog itself only wires these helpers to inputs.
 */

export interface SoftwarePolicyAliasForm {
  name: string;
  publisher: string;
}

export interface SoftwarePolicyDeviceTarget {
  id: string;
  computerName: string;
  branch: string | null;
}

export interface SoftwarePolicyFormState {
  name: string;
  publisher: string;
  category: string;
  approvedVersion: string;
  minimumVersion: string;
  comparisonMode: SoftwareVersionComparisonMode;
  criticality: SoftwareCriticality;
  isMandatory: boolean;
  scopeMode: SoftwareScopeMode;
  description: string;
  aliases: SoftwarePolicyAliasForm[];
  branches: string[];
  devices: SoftwarePolicyDeviceTarget[];
}

export interface SoftwarePolicyInitialTargets {
  branches?: string[];
  deviceIds?: string[];
  deviceNames?: Record<string, string>;
  aliases?: Array<{ name: string; publisher?: string | null }>;
}

export type SoftwarePolicyFormErrorCode = "NAME_REQUIRED" | "SCOPE_REQUIRED";
export type SoftwarePolicyFormErrors = Partial<Record<SoftwarePolicyFormErrorCode, true>>;

export const EMPTY_POLICY_FORM: SoftwarePolicyFormState = Object.freeze({
  name: "",
  publisher: "",
  category: "",
  approvedVersion: "",
  minimumVersion: "",
  comparisonMode: "MINIMUM_VERSION" as SoftwareVersionComparisonMode,
  criticality: "MEDIUM" as SoftwareCriticality,
  isMandatory: true,
  scopeMode: "ALL_DEVICES" as SoftwareScopeMode,
  description: "",
  aliases: [],
  branches: [],
  devices: [],
});

/**
 * Identity of one "form session". Only primitives are involved, so callers can
 * safely use the result as an effect dependency: arrays/objects passed as
 * initial scope targets never change the key.
 */
export function policyFormResetKey(open: boolean, policyId: string | null): string {
  if (!open) return "closed";
  return `open:${policyId ?? "new"}`;
}

/**
 * The form may only be (re)initialised when the session key changes.
 * Keeping this explicit prevents the regression where an effect listed
 * array/object props as dependencies and therefore reset every keystroke.
 */
export function shouldInitializePolicyForm(previousKey: string | null, nextKey: string): boolean {
  return previousKey !== nextKey;
}

export function createPolicyFormState(
  policy: SoftwarePolicySummary | null,
  initial: SoftwarePolicyInitialTargets = {},
): SoftwarePolicyFormState {
  if (!policy) {
    return {
      ...EMPTY_POLICY_FORM,
      aliases: [],
      branches: [],
      devices: [],
    };
  }
  const deviceNames = initial.deviceNames ?? {};
  const scoped = policy.scopeMode === "SELECTED";
  return {
    name: policy.name ?? "",
    publisher: policy.publisher ?? "",
    category: policy.category ?? "",
    approvedVersion: policy.approvedVersion ?? "",
    minimumVersion: policy.minimumVersion ?? "",
    comparisonMode: policy.comparisonMode,
    criticality: policy.criticality,
    isMandatory: policy.isMandatory,
    scopeMode: policy.scopeMode,
    description: policy.description ?? "",
    // Aliases are not part of the policy summary in every call site; when the
    // detail page passes them they are pre-filled so an edit does not wipe them.
    aliases: (initial.aliases ?? []).map((alias) => ({
      name: alias.name,
      publisher: alias.publisher ?? "",
    })),
    branches: scoped ? [...(initial.branches ?? [])] : [],
    devices: scoped
      ? (initial.deviceIds ?? []).map((id) => ({
          id,
          computerName: deviceNames[id] ?? id,
          branch: null,
        }))
      : [],
  };
}

export function validatePolicyForm(state: SoftwarePolicyFormState): SoftwarePolicyFormErrors {
  const errors: SoftwarePolicyFormErrors = {};
  if (!state.name.trim()) errors.NAME_REQUIRED = true;
  if (state.scopeMode === "SELECTED" && !state.branches.length && !state.devices.length) {
    errors.SCOPE_REQUIRED = true;
  }
  return errors;
}

export function buildPolicyPayload(state: SoftwarePolicyFormState): SoftwarePolicyInput {
  const scoped = state.scopeMode === "SELECTED";
  return {
    name: state.name.trim(),
    publisher: state.publisher.trim(),
    category: state.category.trim(),
    approvedVersion: state.approvedVersion.trim(),
    minimumVersion: state.minimumVersion.trim(),
    comparisonMode: state.comparisonMode,
    criticality: state.criticality,
    isMandatory: state.isMandatory,
    scopeMode: state.scopeMode,
    scopeBranchNames: scoped ? [...state.branches] : [],
    scopeDeviceIds: scoped ? state.devices.map((device) => device.id) : [],
    description: state.description.trim(),
    aliases: state.aliases
      .filter((alias) => alias.name.trim())
      .map((alias) => ({
        name: alias.name.trim(),
        ...(alias.publisher.trim() ? { publisher: alias.publisher.trim() } : {}),
      })),
  };
}

export function addAliasRow(
  aliases: SoftwarePolicyAliasForm[],
  alias: SoftwarePolicyAliasForm = { name: "", publisher: "" },
): SoftwarePolicyAliasForm[] {
  return [...aliases, alias];
}

export function updateAliasRow(
  aliases: SoftwarePolicyAliasForm[],
  index: number,
  patch: Partial<SoftwarePolicyAliasForm>,
): SoftwarePolicyAliasForm[] {
  return aliases.map((alias, current) => (current === index ? { ...alias, ...patch } : alias));
}

export function removeAliasRow(aliases: SoftwarePolicyAliasForm[], index: number): SoftwarePolicyAliasForm[] {
  return aliases.filter((_, current) => current !== index);
}

export function addBranchTarget(branches: string[], value: string): string[] {
  const branch = value.trim();
  if (!branch || branches.includes(branch)) return branches;
  return [...branches, branch];
}

export function removeBranchTarget(branches: string[], branch: string): string[] {
  return branches.filter((item) => item !== branch);
}

export function addDeviceTarget(
  devices: SoftwarePolicyDeviceTarget[],
  device: SoftwarePolicyDeviceTarget,
): SoftwarePolicyDeviceTarget[] {
  if (devices.some((item) => item.id === device.id)) return devices;
  return [...devices, device];
}

export function removeDeviceTarget(devices: SoftwarePolicyDeviceTarget[], id: string): SoftwarePolicyDeviceTarget[] {
  return devices.filter((item) => item.id !== id);
}
