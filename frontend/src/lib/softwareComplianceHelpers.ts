import type {
  SoftwareComplianceCounts,
  SoftwareComplianceFreshness,
  SoftwareComplianceReportParams,
  SoftwareComplianceState,
  SoftwareCriticality,
  SoftwarePolicyInput,
  SoftwarePolicySummary,
  SoftwareScopeMode,
  SoftwareVersionComparisonMode,
} from "./api";

/**
 * Shared presentation helpers for the Software Compliance pages.
 * Status semantics are fixed by the backend evaluation contract:
 * CRITICAL = mandatory software missing, ERROR = installed but needs an update.
 */
export const SOFTWARE_COMPLIANCE_STATES: SoftwareComplianceState[] = [
  "CRITICAL",
  "ERROR",
  "UNKNOWN",
  "COMPLIANT",
  "EXEMPT",
];

export function complianceStateLabel(state: SoftwareComplianceState, isEnglish: boolean): string {
  switch (state) {
    case "COMPLIANT":
      return isEnglish ? "Compliant" : "متوافق";
    case "CRITICAL":
      return isEnglish ? "Critical" : "حرج";
    case "ERROR":
      return isEnglish ? "Update required" : "يتطلب تحديثًا";
    case "UNKNOWN":
      return isEnglish ? "Unknown" : "غير معروف";
    default:
      return isEnglish ? "Exempt" : "مستثنى";
  }
}

export function complianceStateBadgeClass(state: SoftwareComplianceState): string {
  switch (state) {
    case "COMPLIANT":
      return "bg-green-100 text-green-900 border border-green-200";
    case "CRITICAL":
      return "bg-red-100 text-red-900 border border-red-200";
    case "ERROR":
      return "bg-orange-100 text-orange-950 border border-orange-200";
    default:
      return "bg-slate-100 text-slate-700 border border-slate-200";
  }
}

export function complianceReasonLabel(reason: string, isEnglish: boolean): string {
  const labels: Record<string, [string, string]> = {
    OK: ["مطابق للسياسة", "Matches the policy"],
    MISSING: ["البرنامج الإلزامي غير مثبت", "Mandatory software is not installed"],
    OUTDATED: ["الإصدار أقدم من المطلوب", "Installed version is older than required"],
    NOT_REQUIRED: ["غير إلزامي على هذا الجهاز", "Not required on this device"],
    OUT_OF_SCOPE: ["خارج نطاق السياسة", "Outside the policy scope"],
    EXEMPT: ["استثناء معتمد", "Approved exemption"],
    NO_INVENTORY: ["لم يتم جمع جرد البرامج بعد", "Software inventory has never been collected"],
    STALE_INVENTORY: ["الجرد قديم ولا يمكن الاعتماد عليه", "Inventory is stale and cannot be evaluated"],
    INVALID_VERSION: ["تعذر قراءة إصدار البرنامج المثبت", "Installed version cannot be read"],
    INVALID_POLICY_VERSION: ["إصدار السياسة غير صالح", "The policy version is invalid"],
  };
  const [arabic, english] = labels[reason] ?? [reason, reason];
  return isEnglish ? english : arabic;
}

export function criticalityLabel(criticality: SoftwareCriticality, isEnglish: boolean): string {
  const labels: Record<SoftwareCriticality, [string, string]> = {
    CRITICAL: ["حرجة", "Critical"],
    HIGH: ["عالية", "High"],
    MEDIUM: ["متوسطة", "Medium"],
    LOW: ["منخفضة", "Low"],
  };
  const [arabic, english] = labels[criticality];
  return isEnglish ? english : arabic;
}

export function criticalityBadgeClass(criticality: SoftwareCriticality): string {
  switch (criticality) {
    case "CRITICAL":
      return "bg-red-100 text-red-900";
    case "HIGH":
      return "bg-orange-100 text-orange-950";
    case "MEDIUM":
      return "bg-amber-100 text-amber-950";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function comparisonModeLabel(mode: SoftwareVersionComparisonMode, isEnglish: boolean): string {
  if (mode === "EXACT_VERSION") return isEnglish ? "Exact version" : "إصدار مطابق تمامًا";
  return isEnglish ? "Minimum version" : "الحد الأدنى للإصدار";
}

export function scopeModeLabel(mode: SoftwareScopeMode, isEnglish: boolean): string {
  return mode === "ALL_DEVICES"
    ? (isEnglish ? "All devices" : "جميع الأجهزة")
    : (isEnglish ? "Selected devices / branches" : "أجهزة أو فروع محددة");
}

export function formatCompliancePercent(value: number | null, isEnglish: boolean): string {
  if (value === null || Number.isNaN(value)) return isEnglish ? "Not evaluable" : "غير قابل للاحتساب";
  return `${value.toLocaleString(isEnglish ? "en-US" : "ar-EG", { maximumFractionDigits: 1 })}%`;
}

/** Evaluated results only; UNKNOWN and EXEMPT never count as compliant. */
export function summarizeComplianceCounts(counts: SoftwareComplianceCounts) {
  const evaluated = counts.compliant + counts.critical + counts.outdated;
  return {
    evaluated,
    compliancePercent: evaluated ? Math.round((counts.compliant / evaluated) * 1000) / 10 : null,
  };
}

/** Booleans cannot be sent as empty strings in the update payload. */
export function policyToFormValues(policy: SoftwarePolicySummary): SoftwarePolicyInput {
  return {
    name: policy.name,
    publisher: policy.publisher ?? "",
    category: policy.category ?? "",
    approvedVersion: policy.approvedVersion ?? "",
    minimumVersion: policy.minimumVersion ?? "",
    comparisonMode: policy.comparisonMode,
    criticality: policy.criticality,
    isMandatory: policy.isMandatory,
    scopeMode: policy.scopeMode,
    description: policy.description ?? "",
  };
}

/** Human-readable summary of one policy history change entry. */
export function describePolicyChange(
  key: string,
  previous: unknown,
  next: unknown,
  isEnglish: boolean,
): string {
  const render = (value: unknown) => {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "boolean") return value ? (isEnglish ? "Yes" : "نعم") : (isEnglish ? "No" : "لا");
    if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
    return String(value);
  };
  return `${key}: ${render(previous)} → ${render(next)}`;
}

/**
 * Inventory freshness labels for the compliance report. The values come from
 * the backend, which derives them from the existing evaluation reason.
 */
export function freshnessLabel(freshness: SoftwareComplianceFreshness | "" | null, isEnglish: boolean): string {
  switch (freshness) {
    case "FRESH":
      return isEnglish ? "Fresh" : "حديث";
    case "STALE":
      return isEnglish ? "Stale" : "قديم";
    case "NEVER":
      return isEnglish ? "Never collected" : "لم يُجمع";
    default:
      return isEnglish ? "Unknown" : "غير معروف";
  }
}

export interface SoftwareComplianceReportFilters {
  policyId?: string;
  state?: SoftwareComplianceState | "" | null;
  branch?: string;
  department?: string;
  device?: string;
  criticality?: SoftwareCriticality | "" | null;
  freshness?: SoftwareComplianceFreshness | "" | null;
}

/**
 * Builds the request parameters for the software compliance report and its CSV
 * export, so the table and the export always filter the same rows. Empty
 * values are omitted; whitespace around free-text filters is trimmed.
 */
export function softwareComplianceReportParams(
  filters: SoftwareComplianceReportFilters,
  page?: number,
  pageSize?: number,
): SoftwareComplianceReportParams {
  const params: SoftwareComplianceReportParams = {};
  if (filters.policyId) params.policyId = filters.policyId;
  if (filters.state) params.state = filters.state;
  if (filters.criticality) params.criticality = filters.criticality;
  if (filters.freshness) params.freshness = filters.freshness;
  const branch = filters.branch?.trim();
  if (branch) params.branch = branch;
  const department = filters.department?.trim();
  if (department) params.department = department;
  const device = filters.device?.trim();
  if (device) params.device = device;
  if (page && page > 0) params.page = page;
  if (pageSize && pageSize > 0) params.pageSize = pageSize;
  return params;
}
