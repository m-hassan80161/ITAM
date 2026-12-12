import type { ReactNode } from "react";
import type { Ticket } from "../../lib/api";
import { Badge } from "../ui/Badge";
import { remoteSupportLines } from "../../lib/remoteSupport";
import { useLanguage } from "../../lib/locale";

function formatDuration(milliseconds: number, isEnglish = false): string {
  const minutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  const remainingMinutes = minutes % 60;
  const parts = isEnglish
    ? [
        ...(days ? [`${days}d`] : []),
        ...(hours ? [`${hours}h`] : []),
        ...(remainingMinutes || minutes === 0 ? [`${remainingMinutes}m`] : []),
      ]
    : [
        ...(days ? [`${days} يوم`] : []),
        ...(hours ? [`${hours} ساعة`] : []),
        ...(remainingMinutes || minutes === 0 ? [`${remainingMinutes} دقيقة`] : []),
      ];
  return parts.join(isEnglish ? " " : " و");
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
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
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
          {t("التفاصيل", "Details")}
        </h4>
        <p className="whitespace-pre-wrap text-sm text-slate-800">{ticket.description}</p>
        <div className="flex flex-wrap gap-2">
          <Badge kind="category" value={ticket.category} />
          <span className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-xs text-slate-800 ring-1 ring-slate-200">
            {t("الفرع:", "Branch:")} {ticket.branch}
          </span>
        </div>
      </section>

      <section className="space-y-2" aria-labelledby={`ticket-contact-${ticket.id}`}>
        <h4 id={`ticket-contact-${ticket.id}`} className="text-sm font-semibold text-slate-900">
          {t("التواصل", "Contact")}
        </h4>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-600">{t("مقدم الطلب", "Requester")}</dt>
            <dd className="font-medium text-slate-900">{ticket.requester?.fullName ?? ticket.requesterName}</dd>
          </div>
          {ticket.requesterEmail && (
            <div>
              <dt className="text-slate-600">{t("البريد الإلكتروني", "Email")}</dt>
              <dd dir="ltr" className="break-all text-start font-medium text-slate-900">{ticket.requesterEmail}</dd>
            </div>
          )}
          {ticket.requesterPhone && (
            <div>
              <dt className="text-slate-600">{t("الهاتف", "Phone")}</dt>
              <dd dir="ltr" className="text-start font-medium text-slate-900">{ticket.requesterPhone}</dd>
            </div>
          )}
          {ticket.requesterLocation && (
            <div>
              <dt className="text-slate-600">{t("الموقع", "Location")}</dt>
              <dd className="font-medium text-slate-900">{ticket.requesterLocation}</dd>
            </div>
          )}
        </dl>
      </section>

      {(ticket.remoteSupportType || ticket.remoteSupportId || (ticket.remoteSupportMethods?.length ?? 0) > 0) && (
        <section className="space-y-2" aria-labelledby={`ticket-remote-${ticket.id}`}>
          <h4 id={`ticket-remote-${ticket.id}`} className="text-sm font-semibold text-slate-900">
            {t("الاتصال عن بُعد", "Remote access")}
          </h4>
          <ul className="space-y-1 text-sm text-slate-800">
            {remoteSupportLines(ticket).map((line) => (
              <li key={line.label}>
                <span dir="ltr">{line.label}</span>
                {line.value && <> · <bdi dir="ltr">{line.value}</bdi></>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2" aria-labelledby={`ticket-timing-${ticket.id}`}>
        <h4 id={`ticket-timing-${ticket.id}`} className="text-sm font-semibold text-slate-900">
          {t("التوقيتات", "Timings")}
        </h4>
        <dl className="flex flex-wrap gap-2 text-xs">
          <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
            <dt className="text-slate-600">{t("الإرسال إلى الاستلام", "Sent to assigned")}</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {assignmentDuration === null ? t("بانتظار الاستلام", "Awaiting assignment") : formatDuration(assignmentDuration, isEnglish)}
            </dd>
          </div>
          <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
            <dt className="text-slate-600">{t("الاستلام إلى الإغلاق", "Assigned to closed")}</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {closureDuration === null ? t("غير متاح", "Unavailable") : formatDuration(closureDuration, isEnglish)}
            </dd>
          </div>
          <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
            <dt className="text-slate-600">{t("انتظار الموظف", "Employee waiting")}</dt>
            <dd className="mt-1 font-semibold text-slate-900">{formatDuration(waitingDuration, isEnglish)}</dd>
          </div>
        </dl>
      </section>

      {children}
    </div>
  );
}
