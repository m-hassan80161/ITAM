import { useEffect, useMemo, useState } from "react";
import { AppUser, ManagedAdmin, RemoteSupportType, Ticket, TicketCategory, TicketStatus } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { formatTicketCode } from "../lib/ticketFormatting";
import { Modal, StatusBadge } from "./Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "./ui/Pagination";
import { remoteSupportLines } from "../lib/remoteSupport";
import { TicketProgressPanel } from "./tickets/TicketProgressPanel";

interface TicketCardProps {
  ticket: Ticket;
  user: AppUser;
  mode: "employee" | "admin" | "readonly";
  assignableAdmins?: ManagedAdmin[];
  assignableAdminsLoading?: boolean;
  onRefresh: () => Promise<void>;
  onError: (message: string) => void;
}

const statuses: TicketStatus[] = ["OPEN", "IN_PROGRESS", "CLOSED"];
const statusLabels: Record<TicketStatus, string> = {
  OPEN: "مفتوحة",
  IN_PROGRESS: "قيد المعالجة",
  CLOSED: "مغلقة",
};
const englishStatusLabels: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  CLOSED: "Closed",
};
const categoryLabels: Record<TicketCategory, { ar: string; en: string }> = {
  HARDWARE: { ar: "أجهزة", en: "Hardware" },
  SOFTWARE: { ar: "برامج", en: "Software" },
  NETWORK: { ar: "شبكة", en: "Network" },
  PRINTER: { ar: "طابعة", en: "Printer" },
  OTHER: { ar: "أخرى", en: "Other" },
};
const priorityLabels: Record<Ticket["priority"], { ar: string; en: string }> = {
  LOW: { ar: "منخفضة", en: "Low" },
  MEDIUM: { ar: "متوسطة", en: "Medium" },
  HIGH: { ar: "عالية", en: "High" },
  URGENT: { ar: "عاجلة", en: "Urgent" },
};
const priorityColors: Record<Ticket["priority"], string> = {
  LOW: "bg-slate-100 text-slate-700",
  MEDIUM: "bg-blue-100 text-blue-800",
  HIGH: "bg-amber-100 text-amber-900",
  URGENT: "bg-red-100 text-red-800",
};

function formatDuration(milliseconds: number, isEnglish: boolean) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1_000);
  if (seconds < 60) return isEnglish ? `${seconds} second${seconds === 1 ? "" : "s"}` : `${seconds} ثانية`;
  const minutes = Math.floor(seconds / 60);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  const remainingMinutes = minutes % 60;
  if (isEnglish) {
    const parts = [
      ...(days ? [`${days} day${days === 1 ? "" : "s"}`] : []),
      ...(hours ? [`${hours} hour${hours === 1 ? "" : "s"}`] : []),
      ...(remainingMinutes ? [`${remainingMinutes} minute${remainingMinutes === 1 ? "" : "s"}`] : []),
    ];
    return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  }
  return [
    ...(days ? [`${days} يوم`] : []),
    ...(hours ? [`${hours} ساعة`] : []),
    `${remainingMinutes} دقيقة`,
  ].join(" و");
}

function dateTimeLocalValue(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

type AttachmentPreview = {
  url: string;
  fileName: string;
  mimeType: string;
};

export function TicketCard({
  ticket,
  user,
  mode,
  assignableAdmins = [],
  assignableAdminsLoading = false,
  onRefresh,
  onError,
}: TicketCardProps) {
  const { isEnglish } = useLanguage();
  const text = (arabic: string, english: string) => isEnglish ? english : arabic;
  const { hasPermission, isSuperAdmin } = usePermissions();
  const [comment, setComment] = useState("");
  const [commentSearch, setCommentSearch] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(ticket.title);
  const [description, setDescription] = useState(ticket.description);
  const [category, setCategory] = useState<TicketCategory>(ticket.category);
  const [remoteSupportType, setRemoteSupportType] = useState<RemoteSupportType | "">(ticket.remoteSupportType ?? "");
  const [remoteSupportId, setRemoteSupportId] = useState(ticket.remoteSupportId ?? "");
  const [createdAt, setCreatedAt] = useState(dateTimeLocalValue(ticket.createdAt));
  const [editingDate, setEditingDate] = useState(false);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState("");
  const [assignmentReason, setAssignmentReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<AttachmentPreview | null>(null);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);

  useEffect(() => {
    setCreatedAt(dateTimeLocalValue(ticket.createdAt));
  }, [ticket.createdAt]);

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    onError("");
    try {
      await action();
      await onRefresh();
    } catch {
      onError(failure);
    } finally {
      setBusy(false);
    }
  };

  const upload = () => {
    if (!file) return;
    void run(() => ticketsApi.upload(ticket.id, file), text("تعذر رفع المرفق.", "Unable to upload the attachment."));
    setFile(null);
  };

  const openAttachment = async (attachmentId: string) => {
    onError("");
    try {
      const { data } = await ticketsApi.getAttachment(ticket.id, attachmentId);
      const [metadata, encoded] = data.fileUrl.split(",", 2);
      const mimeType = metadata.match(/^data:(.*);base64$/)?.[1] ?? "application/octet-stream";
      const binary = atob(encoded);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
      if (mimeType.startsWith("image/") || mimeType.startsWith("video/") || mimeType === "application/pdf") {
        setPreview({ url, fileName: data.fileName, mimeType });
        return;
      }
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = data.fileName;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      onError(text("تعذر فتح المرفق.", "Unable to open the attachment."));
    }
  };

  const isRequester = ticket.requesterId === user.id;
  const canEdit = mode === "employee" && isRequester && ticket.status === "OPEN";
  const canEditOpeningDate = mode === "admin" &&
    (isSuperAdmin || ticket.assignedAdminId === user.id);
  const estimatedAssignment = !ticket.assignedAt && Boolean(ticket.assignedAdminId);
  const assignedAt = ticket.assignedAt
    ? new Date(ticket.assignedAt).getTime()
    : ticket.assignedAdminId
      ? new Date(ticket.createdAt).getTime()
      : null;
  const estimatedClosure = !ticket.closedAt && ticket.status === "CLOSED";
  const closedAt = ticket.closedAt
    ? new Date(ticket.closedAt).getTime()
    : ticket.status === "CLOSED"
      ? new Date(ticket.resolvedAt ?? ticket.updatedAt).getTime()
      : null;
  const waitingDuration = ticket.waitingUserDurationMs;
  const filteredComments = useMemo(() => {
    const query = commentSearch.trim().toLocaleLowerCase();
    if (!query) return ticket.comments;
    return ticket.comments.filter((item) =>
      `${item.author?.fullName ?? item.authorName} ${item.content}`.toLocaleLowerCase().includes(query),
    );
  }, [ticket.comments, commentSearch]);
  const commentsPagination = usePagination(filteredComments, {
    storageKey: `ticket:${ticket.id}:comments`,
    defaultSize: 10,
    queryKey: `ticket${ticket.id}Comments`,
    resetKey: commentSearch,
  });

  return (
    <article className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold leading-snug">
            <span dir="ltr" className="ms-2 font-mono text-sm text-slate-500">#{formatTicketCode(ticket.ticketNumber)}</span>
            {ticket.title}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {text(`الفرع الأصلي: ${ticket.originBranch} · فرع المعالجة: ${ticket.branch}`, `Origin branch: ${ticket.originBranch} · Current branch: ${ticket.branch}`)} · {isEnglish ? categoryLabels[ticket.category].en : categoryLabels[ticket.category].ar} · <span className={`rounded-full px-2 py-0.5 ${priorityColors[ticket.priority]}`}>{isEnglish ? priorityLabels[ticket.priority].en : priorityLabels[ticket.priority].ar}</span> · {new Date(ticket.createdAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}
          </p>
        </div>
        <StatusBadge
          status={ticket.status}
          label={isEnglish ? englishStatusLabels[ticket.status] : statusLabels[ticket.status]}
        />
      </div>

      {editing ? (
        <div className="space-y-3">
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} className="w-full rounded border px-3 py-2" aria-label={text("عنوان التذكرة", "Ticket title")} />
          <select dir="ltr" value={category} onChange={(event) => setCategory(event.target.value as TicketCategory)} className="rounded border px-3 py-2">
            {(["HARDWARE", "SOFTWARE", "NETWORK", "PRINTER", "OTHER"] as TicketCategory[]).map((value) => <option key={value} value={value}>{isEnglish ? categoryLabels[value].en : categoryLabels[value].ar}</option>)}
          </select>
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={10000} rows={3} className="w-full rounded border px-3 py-2" aria-label={text("وصف التذكرة", "Ticket description")} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{text("برنامج الدعم عن بُعد", "Remote support software")}
              <select dir="ltr" value={remoteSupportType} onChange={(event) => setRemoteSupportType(event.target.value as RemoteSupportType | "")} className="mt-1 w-full rounded border px-3 py-2">
                <option value="">{text("بدون", "None")}</option><option value="VNC">VNC</option><option value="ANYDESK">AnyDesk</option><option value="ON_LOCATION">On-location</option>
              </select>
            </label>
            <label className="text-sm">{text("رقم VNC أو AnyDesk", "VNC or AnyDesk ID")}
              <input dir="ltr" value={remoteSupportId} onChange={(event) => setRemoteSupportId(event.target.value)} maxLength={100} disabled={!remoteSupportType || remoteSupportType === "ON_LOCATION"} className="mt-1 w-full rounded border px-3 py-2 disabled:bg-slate-100" />
            </label>
          </div>
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => void run(
              () => ticketsApi.update(ticket.id, {
                title,
                description,
                category,
                remoteSupportType: remoteSupportType || null,
                remoteSupportId: remoteSupportType === "ON_LOCATION" ? null : remoteSupportId.trim() || null,
              }),
              text("تعذر تحديث الطلب.", "Unable to update the ticket."),
            ).then(() => setEditing(false))} className="rounded bg-blue-700 px-3 py-1 text-white">{text("حفظ التغييرات", "Save Changes")}</button>
            <button onClick={() => setEditing(false)} className="rounded border px-3 py-1">{text("إلغاء", "Cancel")}</button>
          </div>
        </div>
      ) : (
        <div>
          <p className="whitespace-pre-wrap text-slate-700">{ticket.description}</p>
          {remoteSupportLines(ticket).length > 0 && (
            <div className="mt-3 space-y-1 rounded bg-amber-50 p-3 text-sm text-amber-900">
              {remoteSupportLines(ticket).map((line) => (
                <p key={line.label}>{line.label}{line.value && <>: <b dir="ltr">{line.value}</b></>}</p>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <span>{text("مقدم الطلب:", "Requested by:")} {ticket.requester?.fullName ?? ticket.requesterName}</span>
        {ticket.requesterEmail && <span>{text("البريد:", "Email:")} <b dir="ltr">{ticket.requesterEmail}</b></span>}
        {ticket.requesterLocation && <span>{text("المكان:", "Location:")} {ticket.requesterLocation}</span>}
        {ticket.requesterPhone && <span>{text("هاتف التواصل:", "Contact phone:")} <b dir="ltr">{ticket.requesterPhone}</b></span>}
        <span>{text("المسؤول:", "Assigned to:")} {ticket.assignedAdmin?.fullName ?? ticket.assignedAdminName ?? text("غير مستلم", "Unassigned")}</span>
      </div>
      <div className="grid gap-2 rounded bg-slate-50 p-3 text-sm sm:grid-cols-3">
        <p>{text("من الإرسال للاستلام:", "Time from submission to assignment:")} <b>{assignedAt === null ? text("بانتظار الاستلام", "Awaiting assignment") : `${estimatedAssignment ? text("تقريبًا ", "About ") : ""}${formatDuration(assignedAt - new Date(ticket.createdAt).getTime(), isEnglish)}`}</b></p>
        <p>{text("من الاستلام للإغلاق:", "Time from assignment to closure:")} <b>{assignedAt === null ? text("غير متاح قبل الاستلام", "Not available before assignment") : `${estimatedAssignment || estimatedClosure ? text("تقريبًا ", "About ") : ""}${formatDuration((closedAt ?? Date.now()) - assignedAt, isEnglish)}${closedAt === null ? text(" (مستمر)", " (ongoing)") : ""}`}</b></p>
        <p>{text("وقت انتظار الموظف (مسجل):", "Recorded employee wait time:")} <b>{waitingDuration > 0 ? formatDuration(waitingDuration, isEnglish) : text("لا يوجد وقت انتظار مسجل", "No wait time recorded")}</b></p>
      </div>
      {canEdit && !editing && (
        <button onClick={() => setEditing(true)} className="rounded border px-3 py-1 text-sm hover:bg-slate-50">{text("تعديل الطلب", "Edit Ticket")}</button>
      )}

      {mode === "admin" && (
        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          {isSuperAdmin && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm">
                {text("تعيين مسؤول الدعم", "Assign support administrator")}
                <select
                  value={selectedAssigneeId}
                  onChange={(event) => setSelectedAssigneeId(event.target.value)}
                  disabled={busy || assignableAdminsLoading}
                  className="ms-2 min-h-10 rounded border px-2 py-1"
                >
                  <option value="">
                    {assignableAdminsLoading
                      ? text("جارٍ تحميل المسؤولين...", "Loading administrators...")
                      : text("اختر المسؤول", "Select an administrator")}
                  </option>
                  {assignableAdmins
                    .filter((admin) => admin.id !== ticket.assignedAdminId)
                    .filter((admin) => !ticket.transferRequests?.some((request) => request.targetAdminId === admin.id))
                    .map((admin) => (
                      <option key={admin.id} value={admin.id}>
                        {admin.fullName} ({admin.branch ?? text("بدون فرع", "No branch")})
                      </option>
                    ))}
                </select>
              </label>
              <label className="text-sm">
                {text("السبب / ملاحظة", "Reason / note")}
                <input
                  value={assignmentReason}
                  onChange={(event) => setAssignmentReason(event.target.value)}
                  maxLength={1000}
                  className="ms-2 min-h-10 rounded border px-2 py-1"
                />
              </label>
              <button
                type="button"
                disabled={busy || !selectedAssigneeId || assignableAdminsLoading || (user.role === "ADMIN" && !assignmentReason.trim())}
                onClick={() => void run(
                  () => user.role === "ADMIN"
                    ? ticketsApi.requestTransfer(ticket.id, selectedAssigneeId, assignmentReason.trim())
                    : ticketsApi.assign(ticket.id, selectedAssigneeId, assignmentReason.trim() || undefined),
                  user.role === "ADMIN"
                    ? text("تعذر إرسال طلب النقل.", "Unable to send the transfer request.")
                    : text("تعذر إسناد التذكرة للمسؤول المحدد.", "Unable to assign the ticket to the selected administrator."),
                ).then(() => { setSelectedAssigneeId(""); setAssignmentReason(""); })}
                className="min-h-10 rounded border border-blue-700 px-3 py-1 text-blue-700 hover:bg-blue-50 disabled:opacity-50"
              >
                {user.role === "ADMIN"
                  ? text("إرسال طلب نقل", "Send transfer request")
                  : text("إسناد المسؤول", "Assign administrator")}
              </button>
              <span className="text-xs text-slate-500">
                {user.role === "ADMIN"
                  ? text("سيصل طلب النقل للمسؤول المحدد ليؤكد القبول أو الرفض.", "The selected administrator receives a transfer request to accept or reject.")
                  : text("سيتم إسناد التذكرة للمسؤول فورًا.", "The ticket is assigned to the administrator immediately.")}
              </span>
            </div>
          )}
          {(ticket.transferRequests?.length ?? 0) > 0 && (
            <div className="w-full space-y-1 text-sm">
              {ticket.transferRequests?.map((request) => (
                <div key={request.id} className="flex flex-wrap items-center gap-2">
                  <span>
                    {text("طلب نقل معلّق إلى:", "Pending transfer to:")} <b>{request.targetName}</b>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(
                      () => ticketsApi.cancelTransfer(request.id, text("أُلغي من قِبل فريق الدعم", "Cancelled by support staff")),
                      text("تعذر إلغاء طلب النقل.", "Unable to cancel the transfer request."),
                    )}
                    className="rounded border border-amber-700 px-3 py-1 text-amber-800 hover:bg-amber-50"
                  >
                    {text("إلغاء طلب النقل", "Cancel transfer request")}
                  </button>
                </div>
              ))}
            </div>
          )}
          {canEditOpeningDate && (
            editingDate ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label>{text("تاريخ فتح التذكرة", "Ticket creation date")}
                  <input
                    type="datetime-local"
                    value={createdAt}
                    onChange={(event) => setCreatedAt(event.target.value)}
                    dir="ltr"
                    className="ms-2 rounded border px-2 py-1"
                  />
                </label>
                <button
                  disabled={busy || !createdAt}
                  onClick={() => void run(
                    () => ticketsApi.update(ticket.id, { createdAt: new Date(createdAt).toISOString() }),
                    text("تعذر تعديل تاريخ فتح التذكرة.", "Unable to update the ticket creation date."),
                  ).then(() => setEditingDate(false))}
                  className="rounded border px-3 py-1"
                >{text("حفظ التاريخ", "Save Date")}</button>
                <button onClick={() => { setCreatedAt(dateTimeLocalValue(ticket.createdAt)); setEditingDate(false); }} className="rounded border px-3 py-1">{text("إلغاء", "Cancel")}</button>
              </div>
            ) : (
              <button onClick={() => setEditingDate(true)} className="rounded border px-3 py-1 text-sm">{text("تعديل تاريخ الفتح", "Edit Creation Date")}</button>
            )
          )}
          <label className="text-sm">
            {text("الحالة", "Status")}
            <select
              dir="ltr"
              value={ticket.status}
              disabled={busy || (user.role === "ADMIN" && ticket.assignedAdminId !== user.id) || !hasPermission("tickets.progress")}
              onChange={(event) => void run(
                () => ticketsApi.update(ticket.id, { status: event.target.value as TicketStatus }),
                text("تعذر تحديث حالة الطلب.", "Unable to update the ticket status."),
              )}
              className="ms-2 rounded border px-2 py-1"
            >
              {statuses.map((value) => <option key={value} value={value}>{isEnglish ? englishStatusLabels[value] : statusLabels[value]}</option>)}
            </select>
          </label>
          {hasPermission("tickets.assign") && user.role === "ADMIN" && ticket.status !== "CLOSED" && !ticket.assignedAdminId && (
            <button disabled={busy} onClick={() => void run(
              () => ticketsApi.assign(ticket.id, user.id),
              text("تعذر استلام الطلب.", "Unable to claim the ticket."),
            )} className="rounded border border-blue-700 px-3 py-1 text-blue-700 hover:bg-blue-50">{text("استلام التذكرة", "Claim Ticket")}</button>
          )}
          {ticket.status !== "CLOSED" && (user.role !== "ADMIN" || ticket.assignedAdminId === user.id) && (
            <button disabled={busy} onClick={() => void run(
              () => ticketsApi.close(ticket.id),
              text("تعذر إغلاق التذكرة.", "Unable to close the ticket."),
            )} className="rounded border px-3 py-1">{text("إغلاق التذكرة", "Close Ticket")}</button>
          )}
        </div>
      )}
      {ticket.attachments.length > 0 && (
        <div className="border-t pt-3">
          <h4 className="mb-2 font-medium">{text("المرفقات", "Attachments")}</h4>
          <ul className="space-y-1">
            {ticket.attachments.map((attachment) => (
              <li key={attachment.id}>
                <button onClick={() => void openAttachment(attachment.id)} className="text-sm text-blue-700 hover:underline">
                  {attachment.fileName} ({Math.ceil(attachment.fileSize / 1024)} KB)
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {mode !== "readonly" && ticket.status !== "CLOSED" && (
        <label className="block border-t pt-3 text-sm font-medium">
          {text("إضافة مرفق (PDF أو PNG أو JPEG، 5MB كحد أقصى)", "Add an attachment (PDF, PNG, or JPEG; max 5 MB)")}
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              onChange={(event) => {
                const selected = event.target.files?.[0] ?? null;
                if (selected && (
                  !["application/pdf", "image/png", "image/jpeg"].includes(selected.type) ||
                  selected.size > 5 * 1024 * 1024
                )) {
                  onError(text("المرفق يجب أن يكون PDF أو PNG أو JPEG وألا يتجاوز 5MB.", "The attachment must be a PDF, PNG, or JPEG file no larger than 5 MB."));
                  event.target.value = "";
                  setFile(null);
                  return;
                }
                onError("");
                setFile(selected);
              }}
              className="min-w-0 flex-1"
            />
            <button type="button" disabled={!file || busy} onClick={upload} className="rounded border px-3 py-1 disabled:opacity-50">{text("رفع", "Upload")}</button>
          </div>
        </label>
      )}

      <div className="space-y-2 border-t pt-3">
        <h4 className="font-medium">{text("التعليقات", "Comments")}</h4>
        {ticket.comments.length > 0 && (
          <input
            type="search"
            value={commentSearch}
            onChange={(event) => setCommentSearch(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm sm:max-w-sm"
            placeholder={text("ابحث في التعليقات...", "Search comments...")}
            aria-label={text("ابحث في التعليقات", "Search comments")}
          />
        )}
        {commentsPagination.pageItems.map((item) => (
          <p key={item.id} className="rounded bg-slate-50 p-2 text-sm">
            <span className="font-semibold">{item.author?.fullName ?? item.authorName}:</span> {item.content}
            <time className="ms-2 text-xs text-slate-500">{new Date(item.createdAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}</time>
          </p>
        ))}
        {filteredComments.length === 0 && (
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            {ticket.comments.length === 0
              ? text("لا توجد تعليقات بعد.", "No comments yet.")
              : text("لا توجد تعليقات مطابقة للبحث.", "No comments match your search.")}
          </p>
        )}
        <Pagination {...commentsPagination} onPage={commentsPagination.setPage} onPageSize={commentsPagination.setPageSize} sizes={[10, 20, 30, 50]} />
        {mode !== "readonly" && (
          <div className="flex gap-2">
            <input value={comment} onChange={(event) => setComment(event.target.value)} maxLength={5000} className="min-w-0 flex-1 rounded border px-3 py-2" placeholder={text("أضف تعليقًا...", "Add a comment...")} aria-label={text(`تعليق على ${ticket.title}`, `Comment on ${ticket.title}`)} />
            <button disabled={!comment.trim() || busy} onClick={() => void run(
              () => ticketsApi.comment(ticket.id, comment.trim()),
              text("تعذر إضافة التعليق.", "Unable to add the comment."),
            ).then(() => setComment(""))} className="rounded bg-slate-800 px-3 py-2 text-white disabled:opacity-50">{text("إرسال", "Send")}</button>
          </div>
        )}
      </div>
      {mode === "admin" && <TicketProgressPanel ticketId={ticket.id} />}
      {preview && (
        <Modal open title={preview.fileName} onClose={() => setPreview(null)} className="max-w-5xl">
          <div className="flex min-h-[50vh] items-center justify-center">
            {preview.mimeType.startsWith("image/") ? (
              <img src={preview.url} alt={preview.fileName} className="max-h-[70vh] max-w-full object-contain" />
            ) : preview.mimeType.startsWith("video/") ? (
              <video src={preview.url} controls className="max-h-[70vh] w-full" aria-label={preview.fileName} />
            ) : (
              <iframe src={preview.url} title={preview.fileName} className="h-[70vh] w-full rounded-lg border border-slate-200" />
            )}
          </div>
          <a href={preview.url} download={preview.fileName} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 text-sm text-blue-800 hover:bg-blue-50">
            {text("تنزيل المرفق", "Download attachment")}
          </a>
        </Modal>
      )}
    </article>
  );
}
