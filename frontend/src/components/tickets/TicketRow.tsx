import type { ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { Ticket } from "../../lib/api";
import { formatTicketCode } from "../../lib/ticketFormatting";
import { Badge } from "../ui/Badge";
import { TicketDetails } from "./TicketDetails";

function timingLabel(ticket: Ticket): string {
  if (!ticket.assignedAt && !ticket.assignedAdminId) return "بانتظار الاستلام";
  if (ticket.status === "WAITING_USER") return "بانتظار الموظف";
  if (ticket.status === "CLOSED" || ticket.status === "RESOLVED") return "مغلقة";
  return "قيد المعالجة";
}

export function TicketRow({
  ticket,
  expanded,
  onToggle,
  detailsContent,
}: {
  ticket: Ticket;
  expanded: boolean;
  onToggle: () => void;
  detailsContent?: ReactNode;
}) {
  const detailsId = `ticket-details-${ticket.id}`;

  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={onToggle}
        className="grid w-full gap-3 p-4 text-start transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 md:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))_auto] md:items-center"
      >
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <bdi dir="ltr" className="font-mono text-xs font-semibold text-slate-600">
              #{formatTicketCode(ticket.ticketNumber)}
            </bdi>
            <span className="truncate font-semibold text-slate-950">{ticket.title}</span>
          </span>
          <span className="mt-1 block text-sm text-slate-700">
            {ticket.branch} · {ticket.requester?.fullName ?? ticket.requesterName}
          </span>
        </span>
        <span className="flex flex-wrap gap-2">
          <Badge kind="status" value={ticket.status} />
          <Badge kind="priority" value={ticket.priority} />
        </span>
        <span className="flex flex-wrap gap-2">
          <Badge kind="category" value={ticket.category} />
          <span className="text-sm text-slate-800">
            المسؤول: {ticket.assignedAdmin?.fullName ?? ticket.assignedAdminName ?? "غير مستلم"}
          </span>
        </span>
        <time
          dateTime={ticket.createdAt}
          className="text-sm text-slate-700"
          dir="ltr"
        >
          {new Date(ticket.createdAt).toLocaleString("en-GB", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })}
        </time>
        <span className="flex items-center justify-between gap-2">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">
            {timingLabel(ticket)}
          </span>
          {expanded
            ? <ChevronUp className="h-4 w-4 text-slate-600" aria-hidden="true" />
            : <ChevronDown className="h-4 w-4 text-slate-600" aria-hidden="true" />}
          <span className="sr-only">{expanded ? "إخفاء التفاصيل" : "عرض التفاصيل"}</span>
        </span>
      </button>
      {expanded && (
        <div id={detailsId}>
          <TicketDetails ticket={ticket}>{detailsContent}</TicketDetails>
        </div>
      )}
    </article>
  );
}
