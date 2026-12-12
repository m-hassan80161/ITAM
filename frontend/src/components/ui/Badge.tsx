import { getTicketLabel } from "../../lib/labels";
import { useLanguage } from "../../lib/locale";

type BadgeKind = "status" | "priority" | "category" | "neutral";

const statusColors: Record<string, string> = {
  OPEN: "bg-blue-100 text-blue-900",
  IN_PROGRESS: "bg-amber-100 text-amber-950",
  WAITING_USER: "bg-purple-100 text-purple-950",
  RESOLVED: "bg-green-100 text-green-900",
  CLOSED: "bg-slate-100 text-slate-800",
};

const priorityColors: Record<string, string> = {
  LOW: "bg-slate-100 text-slate-800",
  MEDIUM: "bg-blue-100 text-blue-900",
  HIGH: "bg-orange-100 text-orange-950",
  URGENT: "bg-red-100 text-red-900",
};

const categoryColors: Record<string, string> = {
  HARDWARE: "bg-indigo-100 text-indigo-900",
  SOFTWARE: "bg-indigo-100 text-indigo-900",
  NETWORK: "bg-cyan-100 text-cyan-950",
  PRINTER: "bg-teal-100 text-teal-950",
  OTHER: "bg-slate-100 text-slate-800",
};

export function Badge({
  value,
  label,
  kind = "neutral",
}: {
  value: string;
  label?: string;
  kind?: BadgeKind;
}) {
  const { isEnglish } = useLanguage();
  const colors =
    kind === "status"
      ? statusColors[value]
      : kind === "priority"
        ? priorityColors[value]
        : kind === "category"
          ? categoryColors[value]
          : undefined;

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
        colors ?? "bg-slate-100 text-slate-800"
      }`}
    >
      {label ?? getTicketLabel(value, isEnglish)}
    </span>
  );
}
