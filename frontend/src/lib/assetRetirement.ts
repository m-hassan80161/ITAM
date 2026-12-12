import type { AssetRetirementReason } from "./api";

export const RETIREMENT_REASONS: Array<{ value: AssetRetirementReason; ar: string; en: string }> = [
  { value: "BROKEN", ar: "تالف / لا يمكن إصلاحه", en: "Broken / beyond repair" },
  { value: "OBSOLETE", ar: "قديم / انتهى عمره الافتراضي", en: "Obsolete / end of life" },
  { value: "LOST_OR_STOLEN", ar: "مفقود / مسروق", en: "Lost / stolen" },
  { value: "OTHER", ar: "سبب آخر", en: "Other" },
];

export function retirementReasonLabel(reason: AssetRetirementReason | null | undefined, isEnglish: boolean) {
  const match = RETIREMENT_REASONS.find((item) => item.value === reason);
  return match ? (isEnglish ? match.en : match.ar) : "";
}
