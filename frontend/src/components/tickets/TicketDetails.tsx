import type { ReactNode } from "react";
import type { Ticket } from "../../lib/api";
import { Badge } from "../ui/Badge";

function formatDuration(milliseconds: number): string {
  const minutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  const remainingMinutes = minutes % 60;
  const parts = [
    ...(days ? [`${days} يوم`] : []),
    ...(hours ? [`${hours} ساعة`] : []),
    ...(remainingMinutes || minutes === 0 ? [`${remainingMinutes} دقيقة`] : []),
  ];
  return parts.join(" و");
}

function timestamp(value: string | null): number | null {
  if (!value) return null;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

export function TicketDetails({
  ticket,
  children,
}: {
  ticket: Ticket;
  children?: ReactNode;
}) {
  const createdAt = timestamp(ticket.createdAt);
  const actualAssignedAt = timestamp(ticket.assignedAt);
  const assignedAt = actualAssignedAt ?? (ticket.assignedAdminId ? createdAt : null);
  const closedAt = timestamp(ticket.closedAt ?? ticket.resolvedAt) ??
    (ticket.status === "CLOSED" ? timestamp(ticket.updatedAt) : null);
  const assignmentDuration =
    createdAt !== null && assignedAt !== null ? assignedAt - createdAt : null;
  const closureDuration =
    assignedAt !== null && closedAt !== null ? closedAt - assignedAt : null;
  const waitingSince = timestamp(ticket.waitingUserStartedAt) ??
    (ticket.status === "WAITING_USER" ? timestamp(ticket.updatedAt) : null);
  const waitingDuration =
    ticket.waitingUserDurationMs +
    (waitingSince !== null && ticket.status === "WAITING_USER"
      ? Math.max(0, Date.now() - waitingSince)
      : 0);

  return (
    <div className="grid gap-4 border-t border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
      <section className="space-y-2" aria-labelledby={`ticket-description-${ticket.id}`}>
        <h4 id={`ticket-description-${ticket.id}`} className="text-sm font-semibold text-slate-900">
          التفاصيل
        </h4>
        <p className="whitespace-pre-wrap text-sm text-slate-800">{ticket.description}</p>
        <div className="flex flex-wrap gap-2">
          <Badge kind="category" value={ticket.category} />
          <span className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-xs text-slate-800 ring-1 ring-slate-200">
            الفرع: {ticket.branch}
          </span>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby={`ticket-contact-${ticket.id}`}>
        <h4 id={`ticket-contact-${ticket.id}`} className="text-sm font-semibold text-slate-900">
          التواصل
        </h4>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-600">مقدم الطلب</dt>
            <dd className="font-medium text-slate-900">{ticket.requester?.fullName ?? ticket.requesterName}</dd>
          </div>
          {ticket.requesterEmail && (
            <div>
              <dt className="text-slate-600">البريد الإلكتروني</dt>
              <dd dir="ltr" className="break-all text-start font-medium text-slate-900">{ticket.requesterEmail}</dd>
            </div>
          )}
          {ticket.requesterPhone && (
            <div>
              <dt className="text-slate-600">الهاتف</dt>
              <dd dir="ltr" className="text-start font-medium text-slate-900">{ticket.requesterPhone}</dd>
            </div>
          )}
          {ticket.requesterLocation && (
            <div>
              <dt className="text-slate-600">الموقع</dt>
              <dd className="font-medium text-slate-900">{ticket.requesterLocation}</dd>
            </div>
          )}
        </dl>
      </section>

      {(ticket.remoteSupportType || ticket.remoteSupportId) && (
        <section className="space-y-2" aria-labelledby={`ticket-remote-${ticket.id}`}>
          <h4 id={`ticket-remote-${ticket.id}`} className="text-sm font-semibold text-slate-900">
            الاتصال عن بُعد
          </h4>
          <p className="text-sm text-slate-800">
            {ticket.remoteSupportType && <span dir="ltr">{ticket.remoteSupportType}</span>}
            {ticket.remoteSupportType && ticket.remoteSupportId && " · "}
            {ticket.remoteSupportId && <bdi dir="ltr">{ticket.remoteSupportId}</bdi>}
          </p>
        </section>
      )}

      <section className="space-y-2" aria-labelledby={`ticket-timing-${ticket.id}`}>
        <h4 id={`ticket-timing-${ticket.id}`} className="text-sm font-semibold text-slate-900">
          التوقيتات
        </h4>
        <dl className="flex flex-wrap gap-2 text-xs">
          <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
            <dt className="text-slate-600">الإرسال إلى الاستلام</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {assignmentDuration === null ? "بانتظار الاستلام" : formatDuration(assignmentDuration)}
            </dd>
          </div>
          <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
            <dt className="text-slate-600">الاستلام إلى الإغلاق</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {closureDuration === null ? "غير متاح" : formatDuration(closureDuration)}
            </dd>
          </div>
          <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
            <dt className="text-slate-600">انتظار الموظف</dt>
            <dd className="mt-1 font-semibold text-slate-900">{formatDuration(waitingDuration)}</dd>
          </div>
        </dl>
      </section>

      {children}
    </div>
  );
}
