import { AlertTriangle, ArrowUpCircle, CheckCircle2, HelpCircle, MinusCircle } from "lucide-react";
import type { SoftwareComplianceState } from "../../lib/api";
import { useLanguage } from "../../lib/locale";
import { complianceStateBadgeClass, complianceStateLabel } from "../../lib/softwareComplianceHelpers";

const icons: Record<SoftwareComplianceState, typeof CheckCircle2> = {
  COMPLIANT: CheckCircle2,
  CRITICAL: AlertTriangle,
  ERROR: ArrowUpCircle,
  UNKNOWN: HelpCircle,
  EXEMPT: MinusCircle,
};

/** Status chip. Colors: red = CRITICAL, orange = ERROR, green = COMPLIANT, grey = UNKNOWN/EXEMPT. */
export function SoftwareComplianceBadge({ state }: { state: SoftwareComplianceState }) {
  const { isEnglish } = useLanguage();
  const Icon = icons[state];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${complianceStateBadgeClass(state)}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {complianceStateLabel(state, isEnglish)}
    </span>
  );
}
