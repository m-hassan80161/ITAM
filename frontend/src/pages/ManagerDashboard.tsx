import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppUser, ManagedAdmin, ManagerDashboardData, Ticket, TicketCategory, TicketPriority, TicketStatus, authApi } from "../lib/api";
import { Link } from "react-router-dom";
import { TicketFilters, ticketsApi } from "../lib/ticketsApi";
import { formatTicketCode } from "../lib/ticketFormatting";
import { ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { TicketProgressPanel } from "../components/tickets/TicketProgressPanel";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

interface ManagerDashboardProps {
  user: AppUser;
}

const emptyStats: ManagerDashboardData = {
  total: 0,
  open: 0,
  inProgress: 0,
  waitingUser: 0,
  closed: 0,
  highPriority: 0,
  urgentPriority: 0,
  adminCount: 0,
  averageResolutionMinutes: null,
  resolutionMetrics: {
    includedCount: 0,
    excludedMissingResolvedAtCount: 0,
    excludedInvalidTimestampCount: 0,
    historyCompleteCount: 0,
    historyEstimatedCount: 0,
    gross: { averageMinutes: null, medianMinutes: null },
    net: { averageMinutes: null, medianMinutes: null },
  },
  byBranch: [],
  recurrentProblems: [],
  monthlyTickets: [],
  admins: [],
};
const ticketStatuses: TicketStatus[] = ["OPEN", "IN_PROGRESS", "WAITING_USER"];
const ticketCategories: TicketCategory[] = ["HARDWARE", "SOFTWARE", "NETWORK", "PRINTER", "OTHER"];
const ticketPriorities: TicketPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const ticketPriorityLabels: Record<TicketPriority, [string, string]> = {
  LOW: ["منخفضة", "Low"],
  MEDIUM: ["متوسطة", "Medium"],
  HIGH: ["عالية", "High"],
  URGENT: ["عاجلة", "Urgent"],
};
const ticketCategoryLabels: Record<TicketCategory, [string, string]> = {
  HARDWARE: ["أجهزة", "Hardware"],
  SOFTWARE: ["برمجيات", "Software"],
  NETWORK: ["شبكة", "Network"],
  PRINTER: ["طابعة", "Printer"],
  OTHER: ["أخرى", "Other"],
};
const ticketStatusColors: Record<TicketStatus, string> = {
  OPEN: "bg-blue-100 text-blue-800",
  IN_PROGRESS: "bg-violet-100 text-violet-800",
  WAITING_USER: "bg-amber-100 text-amber-900",
  RESOLVED: "bg-emerald-100 text-emerald-800",
  CLOSED: "bg-slate-200 text-slate-700",
};
const ticketStatusLabels: Record<TicketStatus, [string, string]> = {
  OPEN: ["مفتوحة", "Open"],
  IN_PROGRESS: ["قيد المعالجة", "In Progress"],
  WAITING_USER: ["بانتظار الموظف", "Waiting for Employee"],
  RESOLVED: ["مغلقة", "Closed"],
  CLOSED: ["مغلقة", "Closed"],
};
const ticketPriorityColors: Record<TicketPriority, string> = {
  LOW: "bg-slate-100 text-slate-700",
  MEDIUM: "bg-sky-100 text-sky-800",
  HIGH: "bg-orange-100 text-orange-800",
  URGENT: "bg-red-100 text-red-800",
};
const tableColumns = [
  ["id", "Ticket ID"],
  ["title", "العنوان"],
  ["requester", "مقدم الطلب"],
  ["status", "الحالة"],
  ["branch", "الفرع"],
  ["admin", "المسؤول المكلّف"],
  ["timing", "المدة"],
  ["priority", "الأولوية"],
  ["assignment", "الإسناد"],
] as const;
type TicketColumn = typeof tableColumns[number][0];
type TicketSort = { column: TicketColumn; direction: "asc" | "desc" };
const defaultColumnWidths: Record<TicketColumn, number> = {
  id: 150,
  title: 220,
  requester: 180,
  status: 130,
  branch: 140,
  admin: 180,
  timing: 330,
  priority: 120,
  assignment: 280,
};
function durationLabel(milliseconds: number, isEnglish: boolean) {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1_000);
  if (totalSeconds < 60) return localize(isEnglish, `${totalSeconds} ثانية`, `${totalSeconds} sec`);
  const minutes = Math.floor(totalSeconds / 60);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  return isEnglish
    ? `${days ? `${days}d ` : ""}${hours ? `${hours}h ` : ""}${minutes % 60}m`
    : `${days ? `${days}ي ` : ""}${hours ? `${hours}س ` : ""}${minutes % 60}د`;
}

function ticketTiming(ticket: Ticket, isEnglish: boolean) {
  const estimatedAssignment = !ticket.assignedAt && Boolean(ticket.assignedAdminId);
  const assignedAt = ticket.assignedAt ?? (ticket.assignedAdminId ? ticket.createdAt : null);
  const estimatedClosure = !ticket.closedAt && ticket.status === "CLOSED";
  const closedAt = ticket.closedAt ??
    (ticket.status === "CLOSED" ? ticket.resolvedAt ?? ticket.updatedAt : null);
  const waitingSince = ticket.waitingUserStartedAt ??
    (ticket.status === "WAITING_USER" ? ticket.updatedAt : null);
  const waitingMs = ticket.waitingUserDurationMs +
    (waitingSince ? Math.max(0, Date.now() - new Date(waitingSince).getTime()) : 0);
  return {
    submittedToAssignment: assignedAt
      ? `${estimatedAssignment ? localize(isEnglish, "تقريبًا ", "Approx. ") : ""}${durationLabel(new Date(assignedAt).getTime() - new Date(ticket.createdAt).getTime(), isEnglish)}`
      : localize(isEnglish, "بانتظار الاستلام", "Awaiting assignment"),
    assignmentToClosure: assignedAt
      ? `${estimatedAssignment || estimatedClosure ? localize(isEnglish, "تقريبًا ", "Approx. ") : ""}${durationLabel(
          (closedAt ? new Date(closedAt).getTime() : Date.now()) - new Date(assignedAt).getTime(),
          isEnglish,
        )}${closedAt ? "" : localize(isEnglish, " (مستمر)", " (ongoing)")}`
      : localize(isEnglish, "غير متاح قبل الاستلام", "Unavailable before assignment"),
    waiting: waitingSince || ticket.waitingUserDurationMs > 0
      ? `${durationLabel(waitingMs, isEnglish)}${ticket.status === "WAITING_USER" ? localize(isEnglish, " (مستمر)", " (ongoing)") : ""}`
      : localize(isEnglish, "لا يوجد وقت انتظار مسجل", "No waiting time recorded"),
  };
}

function ticketSortValue(ticket: Ticket, column: TicketColumn): string | number {
  switch (column) {
    case "id": return ticket.ticketNumber;
    case "title": return ticket.title;
    case "requester": return ticket.requester?.fullName ?? ticket.requesterName;
    case "status": return ticket.status;
    case "branch": return ticket.branch;
    case "admin": return ticket.assignedAdmin?.fullName ?? ticket.assignedAdminName ?? "";
    case "priority": return ticketPriorities.indexOf(ticket.priority);
    case "assignment": return ticket.assignedAdminId ? 1 : 0;
    case "timing": return ticket.assignedAt
      ? new Date(ticket.assignedAt).getTime() - new Date(ticket.createdAt).getTime()
      : Number.MAX_SAFE_INTEGER;
  }
}

function dateTimeLocalValue(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 19);
}

export function ManagerDashboard({ user }: ManagerDashboardProps) {
  const { isEnglish } = useLanguage();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [stats, setStats] = useState(emptyStats);
  const [admins, setAdmins] = useState<ManagedAdmin[]>([]);
  const [branches, setBranches] = useState<CentralizedSelectOption[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [total, setTotal] = useState(0);
  const [branch, setBranch] = useState("");
  const [status, setStatus] = useState<TicketStatus | "">("");
  const [priority, setPriority] = useState<TicketPriority | "">("");
  const [category, setCategory] = useState<TicketCategory | "">("");
  const [assignedAdminId, setAssignedAdminId] = useState("");
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [closedOnly, setClosedOnly] = useState(false);
  const [openQueueOnly, setOpenQueueOnly] = useState(false);
  const [progressTicketId, setProgressTicketId] = useState<string | null>(null);
  const [ticketSort, setTicketSort] = useState<TicketSort>({ column: "id", direction: "desc" });
  const ticketPagination = usePagination(tickets, {
    storageKey: "manager-tickets",
    defaultSize: 10,
    total,
    serverSide: true,
    queryKey: "managerTickets",
  });
  const adminManagementPagination = usePagination(stats.admins, {
    storageKey: "manager-admin-management",
    defaultSize: 10,
    queryKey: "managerAdminManagement",
  });
  const skip = (ticketPagination.page - 1) * ticketPagination.pageSize;
  const selectedBranch = branch;

  const load = useCallback(async () => {
    setError("");
    if (rangeFrom && rangeTo && new Date(rangeFrom) > new Date(rangeTo)) {
      setError(localize(isEnglishRef.current, "تاريخ البداية يجب أن يكون قبل تاريخ النهاية.", "The start date must be earlier than the end date."));
      setLoading(false);
      return;
    }
    const filters: TicketFilters = {
      ...(selectedBranch ? { branch: selectedBranch } : {}),
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(category ? { category } : {}),
      ...(assignedAdminId ? { assignedAdminId } : {}),
      ...(rangeFrom ? { from: new Date(rangeFrom).toISOString() } : {}),
      ...(rangeTo ? { to: new Date(rangeTo).toISOString() } : {}),
      closed: closedOnly,
      ...(closedOnly && user.role === "MANAGER" ? { personalHistory: true } : {}),
      skip,
      take: ticketPagination.pageSize,
      sortBy: "ticketNumber",
      sortOrder: "desc",
    };
    try {
      const [overview, ticketList, adminList, branchList] = await Promise.all([
        ticketsApi.managerDashboard({
          ...filters,
          closed: undefined,
          personalHistory: undefined,
          ...(selectedBranch ? { branch: selectedBranch } : {}),
        }),
        openQueueOnly
          ? ticketsApi.openQueue({
              ...(selectedBranch ? { branch: selectedBranch } : {}),
              ...(priority ? { priority } : {}),
              ...(category ? { category } : {}),
              skip,
              take: ticketPagination.pageSize,
            })
          : ticketsApi.managerList(filters),
        authApi.admins(),
        ticketsApi.branches(),
      ]);
      setStats(overview.data);
      setTickets(ticketList.data.data);
      setTotal(ticketList.data.total);
      setAdmins(adminList.data);
      setBranches(branchList.data.map(({ name }) => ({ value: name, label: name })));
    } catch {
      setError(localize(isEnglishRef.current, "تعذر تحميل بيانات المتابعة أو حسابات المسؤولين.", "Unable to load dashboard data or administrator accounts."));
    } finally {
      setLoading(false);
    }
  }, [assignedAdminId, branch, category, closedOnly, openQueueOnly, priority, rangeFrom, rangeTo, selectedBranch, skip, status, ticketPagination.pageSize, user.role]);

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(interval);
  }, [load]);

  const adminsForBranch = (ticketBranch: string) =>
    admins.filter((admin) => admin.isActive && Boolean(admin.branch))
      .sort((left, right) => Number(right.branch === ticketBranch) - Number(left.branch === ticketBranch));
  const branchChoices = branches;
  const orderedTableColumns = tableColumns;
  const sortedTickets = useMemo(() => {
    const collator = new Intl.Collator(isEnglish ? "en" : "ar", { numeric: true, sensitivity: "base" });
    return [...tickets].sort((left, right) => {
      const a = ticketSortValue(left, ticketSort.column);
      const b = ticketSortValue(right, ticketSort.column);
      const result = typeof a === "number" && typeof b === "number"
        ? a - b
        : collator.compare(String(a), String(b));
      return ticketSort.direction === "asc" ? result : -result;
    });
  }, [isEnglish, tickets, ticketSort]);

  if (loading) return (
    <section className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={localize(isEnglish, "لوحة متابعة المدير", "Manager Dashboard")}
        description={localize(isEnglish, `الفروع ضمن نطاق الحساب: ${user.managedBranches.join("، ") || "كل الفروع"}`, `Branches in scope: ${user.managedBranches.join(", ") || "All branches"}`)}
        actions={<button type="button" onClick={() => void load()} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{localize(isEnglish, "تحديث", "Refresh")}</button>}
      />
      <div className="ui-card p-5"><Skeleton label={localize(isEnglish, "جارٍ تحميل لوحة المتابعة...", "Loading dashboard...")} /></div>
    </section>
  );

  const toggleSort = (column: TicketColumn) => {
    ticketPagination.setPage(1);
    setTicketSort((current) => ({
      column,
      direction: current.column === column && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  const assign = async (ticket: Ticket) => {
    const adminId = assignments[ticket.id];
    if (!adminId) return;
    try {
      await ticketsApi.assign(ticket.id, adminId);
      await load();
    } catch {
      setError(localize(isEnglish, "تعذر إسناد التذكرة إلى هذا المسؤول.", "Unable to assign this ticket to the selected administrator."));
    }
  };

  return (
    <section className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={localize(isEnglish, "لوحة متابعة المدير", "Manager Dashboard")}
        description={localize(isEnglish, `الفروع ضمن نطاق الحساب: ${user.managedBranches.join("، ") || "كل الفروع"}`, `Branches in scope: ${user.managedBranches.join(", ") || "All branches"}`)}
        actions={<button type="button" onClick={() => void load()} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{localize(isEnglish, "تحديث", "Refresh")}</button>}
      />
      {error && <ErrorState description={error} onRetry={() => void load()} />}

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">{localize(isEnglish, "ملخص الإحصائيات", "Statistics Summary")}</h2>
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => {
            const now = new Date();
            setRangeFrom(dateTimeLocalValue(new Date(now.getTime() - 24 * 60 * 60 * 1000)));
            setRangeTo(dateTimeLocalValue(now));
            ticketPagination.setPage(1);
          }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{localize(isEnglish, "آخر 24 ساعة", "Last 24 Hours")}</button>
          <button type="button" onClick={() => {
            const now = new Date();
            setRangeFrom(dateTimeLocalValue(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)));
            setRangeTo(dateTimeLocalValue(now));
            ticketPagination.setPage(1);
          }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{localize(isEnglish, "آخر 7 أيام", "Last 7 Days")}</button>
          <button type="button" onClick={() => {
            setRangeFrom("");
            setRangeTo("");
            ticketPagination.setPage(1);
          }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{localize(isEnglish, "كل الفترات", "All Time")}</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">{localize(isEnglish, "من تاريخ ووقت", "From Date and Time")}
            <input type="datetime-local" step="1" value={rangeFrom} onChange={(event) => {
              setRangeFrom(event.target.value);
              ticketPagination.setPage(1);
            }} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <label className="text-sm">{localize(isEnglish, "إلى تاريخ ووقت", "To Date and Time")}
            <input type="datetime-local" step="1" value={rangeTo} onChange={(event) => {
              setRangeTo(event.target.value);
              ticketPagination.setPage(1);
            }} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          [localize(isEnglish, "إجمالي التذاكر", "Total tickets"), stats.total],
          [localize(isEnglish, "مفتوحة", "Open"), stats.open],
          [localize(isEnglish, "قيد المعالجة", "In progress"), stats.inProgress],
          [localize(isEnglish, "بانتظار الموظف", "Waiting for user"), stats.waitingUser],
          [localize(isEnglish, "مغلقة", "Resolved / closed"), stats.closed],
          [localize(isEnglish, "المسؤولون النشطون", "Active administrators"), stats.adminCount],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-600">{label}</p>
            <p className="mt-2 text-2xl font-bold text-blue-800">{Number(value).toLocaleString("en-US")}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
        <p className="text-sm text-indigo-950">{localize(isEnglish, "التحليلات التفصيلية، اتجاهات التذاكر ومؤشرات SLA موجودة في مركز التقارير.", "Detailed analytics, ticket trends, and SLA metrics are in the Reports Center.")}</p>
        <Link to="/reports?tab=tickets" className="inline-flex min-h-11 items-center rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800">
          {localize(isEnglish, "فتح تقارير التذاكر", "Open ticket reports")}
        </Link>
      </div>
      </section>
      <section className="space-y-4 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">{localize(isEnglish, `${closedOnly ? "أرشيف التذاكر المغلقة" : openQueueOnly ? "الطلبات المفتوحة الجديدة" : "تذاكر الفروع"} (${total})`, `${closedOnly ? "Closed Ticket Archive" : openQueueOnly ? "New Open Tickets" : "Branch Tickets"} (${total})`)}</h2>
          <Link to="/reports?tab=tickets" className="inline-flex min-h-11 items-center rounded-lg border border-indigo-700 px-4 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-50">
            {localize(isEnglish, "التقارير والتحليلات", "Analytics and reports")}
          </Link>
        </div>
        <div className="flex gap-2" role="tablist" aria-label={localize(isEnglish, "تقسيم التذاكر", "Ticket Views")}>
          <button
            role="tab"
            aria-selected={!closedOnly && !openQueueOnly}
            onClick={() => { setClosedOnly(false); setOpenQueueOnly(false); setStatus(""); ticketPagination.setPage(1); }}
            className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${!closedOnly && !openQueueOnly ? "bg-blue-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
          >{localize(isEnglish, "التذاكر الفعالة", "Active Tickets")}</button>
          <button
            role="tab"
            aria-selected={openQueueOnly}
            onClick={() => { setClosedOnly(false); setOpenQueueOnly(true); setStatus(""); ticketPagination.setPage(1); }}
            className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 ${openQueueOnly ? "bg-indigo-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
          >{localize(isEnglish, "الطلبات المفتوحة الجديدة", "New Open Tickets")}</button>
          <button
            role="tab"
            aria-selected={closedOnly}
            onClick={() => { setClosedOnly(true); setOpenQueueOnly(false); setStatus(""); ticketPagination.setPage(1); }}
            className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${closedOnly ? "bg-slate-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
          >{localize(isEnglish, "الأرشيف · المغلقة", "Archive · Closed")}</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <CentralizedSelect
                id="manager-ticket-branch-filter"
                mode="single"
                label={localize(isEnglish, "الفرع", "Branch")}
                value={branch}
                onChange={(value) => { ticketPagination.setPage(1); setBranch(value); }}
                options={branches}
                placeholder={localize(isEnglish, "كل الفروع", "All branches")}
                emptyMessage={localize(isEnglish, "لا توجد فروع مطابقة.", "No matching branches.")}
                loadingMessage={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")}
                retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
                createErrorFallback={localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add a branch.")}
                requiredMessage={localize(isEnglish, "اختر فرعًا من القائمة.", "Choose a branch from the list.")}
                selectedLabel={localize(isEnglish, "الفروع المحددة", "Selected branches")}
                removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
                loading={loading}
                error={error}
              />
          <select aria-label={localize(isEnglish, "الحالة", "Status")} disabled={closedOnly || openQueueOnly} value={status} onChange={(event) => { ticketPagination.setPage(1); setStatus(event.target.value as TicketStatus | ""); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
            <option value="">{closedOnly ? localize(isEnglish, "الأرشيف: مغلقة", "Archive: Closed") : openQueueOnly ? localize(isEnglish, "مفتوحة غير مستلمة", "Unclaimed open") : localize(isEnglish, "كل الحالات", "All Statuses")}</option>
            {ticketStatuses.map((value) => <option key={value} value={value}>{localize(isEnglish, ticketStatusLabels[value][0], ticketStatusLabels[value][1])}</option>)}
          </select>
          <select aria-label={localize(isEnglish, "المسؤول", "Administrator")} disabled={openQueueOnly} value={assignedAdminId} onChange={(event) => {
            ticketPagination.setPage(1);
            setAssignedAdminId(event.target.value);
          }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
            <option value="">{localize(isEnglish, "كل المسؤولين", "All Administrators")}</option>
            {admins.filter((admin) => admin.isActive).map((admin) => (
              <option key={admin.id} value={admin.id}>{admin.fullName} · {admin.branch ?? localize(isEnglish, "بدون فرع", "No branch")}</option>
            ))}
          </select>
          <select aria-label={localize(isEnglish, "الأولوية", "Priority")} value={priority} onChange={(event) => { ticketPagination.setPage(1); setPriority(event.target.value as TicketPriority | ""); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
            <option value="">{localize(isEnglish, "كل الأولويات", "All Priorities")}</option>
            {ticketPriorities.map((value) => <option key={value} value={value}>{localize(isEnglish, ticketPriorityLabels[value][0], ticketPriorityLabels[value][1])}</option>)}
          </select>
          <select aria-label={localize(isEnglish, "التصنيف", "Category")} value={category} onChange={(event) => { ticketPagination.setPage(1); setCategory(event.target.value as TicketCategory | ""); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
            <option value="">{localize(isEnglish, "كل التصنيفات", "All Categories")}</option>
            {ticketCategories.map((value) => <option key={value} value={value}>{localize(isEnglish, ticketCategoryLabels[value][0], ticketCategoryLabels[value][1])}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <ResizableTable storageKey="manager-ticket-list" initialWidths={orderedTableColumns.map(([column]) => defaultColumnWidths[column])} className="w-full table-fixed text-start text-sm">
            <thead className="sticky top-0 z-10 bg-slate-100"><tr>
              {orderedTableColumns.map(([column, label]) => (
                <th key={column} className="relative p-3">
                  <button type="button" onClick={() => toggleSort(column)} className="min-h-10 rounded px-1 text-start font-semibold hover:text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                    {localize(
                      isEnglish,
                      label,
                      ({
                        id: "Ticket ID",
                        title: "Title",
                        requester: "Requester",
                        status: "Status",
                        branch: "Branch",
                        admin: "Assigned Admin",
                        timing: "Timing",
                        priority: "Priority",
                        assignment: "Assignment",
                      } satisfies Record<TicketColumn, string>)[column],
                    )}{ticketSort.column === column ? (ticketSort.direction === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
              ))}
            </tr></thead>
            <tbody className="divide-y">
              {sortedTickets.map((ticket) => (
                <tr key={ticket.id} className="hover:bg-slate-50">
                  {orderedTableColumns.map(([column]) => {
                    let cell: React.ReactNode;
                    switch (column) {
                      case "id": cell = <span className="font-mono" title={ticket.id} dir="ltr">#{formatTicketCode(ticket.ticketNumber)}</span>; break;
                      case "title": cell = (
                        <div className="space-y-2">
                          <span>{ticket.title}</span>
                          <button
                            type="button"
                            aria-expanded={progressTicketId === ticket.id}
                            onClick={() => setProgressTicketId((current) => current === ticket.id ? null : ticket.id)}
                            className="block min-h-9 rounded-lg px-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
                          >
                            {localize(isEnglish, "عرض سجل خطوات الحل", "View solution progress")}
                          </button>
                          {progressTicketId === ticket.id && <TicketProgressPanel ticketId={ticket.id} />}
                        </div>
                      ); break;
                      case "requester": cell = <><div>{ticket.requester?.fullName ?? ticket.requesterName}</div>{ticket.requesterEmail && <div dir="ltr" className="text-xs text-slate-500">{ticket.requesterEmail}</div>}{ticket.requesterLocation && <div className="text-xs text-slate-500">{ticket.requesterLocation}</div>}{ticket.requesterPhone && <div dir="ltr" className="text-xs text-slate-500">{ticket.requesterPhone}</div>}</>; break;
                      case "status": cell = <span className={`rounded-full px-2 py-1 text-xs font-medium ${ticketStatusColors[ticket.status]}`}>{localize(isEnglish, ticketStatusLabels[ticket.status][0], ticketStatusLabels[ticket.status][1])}</span>; break;
                      case "branch": cell = ticket.originBranch !== ticket.branch
                        ? <span>{ticket.branch}<span className="block text-xs text-slate-500">{localize(isEnglish, `الأصل: ${ticket.originBranch}`, `Origin: ${ticket.originBranch}`)}</span></span>
                        : ticket.branch; break;
                      case "admin": cell = ticket.assignedAdmin?.fullName ?? ticket.assignedAdminName ?? localize(isEnglish, "غير مسند", "Unassigned"); break;
                      case "timing": {
                        const timing = ticketTiming(ticket, isEnglish);
                        cell = <div className="space-y-1 text-xs leading-5">
                          <div>{localize(isEnglish, "من الإرسال للاستلام:", "Submitted to assignment:")} <b>{timing.submittedToAssignment}</b></div>
                          <div>{localize(isEnglish, "من الاستلام للإغلاق:", "Assignment to closure:")} <b>{timing.assignmentToClosure}</b></div>
                          <div>{localize(isEnglish, "وقت انتظار الموظف:", "Employee wait time:")} <b>{timing.waiting}</b></div>
                        </div>;
                        break;
                      }
                      case "priority": cell = <span className={`rounded-full px-2 py-1 text-xs font-medium ${ticketPriorityColors[ticket.priority]}`}>{localize(isEnglish, ticketPriorityLabels[ticket.priority][0], ticketPriorityLabels[ticket.priority][1])}</span>; break;
                      case "assignment": {
                        const pendingAssignment = ticket.transferRequests?.[0];
                        const selectedAdminId = assignments[ticket.id] ??
                          pendingAssignment?.targetAdminId ??
                          ticket.assignedAdminId ??
                          "";
                        const cancellingPending = Boolean(
                          pendingAssignment &&
                          selectedAdminId &&
                          selectedAdminId === ticket.assignedAdminId,
                        );
                        const alreadySelected = selectedAdminId === ticket.assignedAdminId &&
                          !cancellingPending;
                        cell = user.role !== "ADMIN" || !ticket.assignedAdminId
                          ? <div className="space-y-1">
                              <label className="block text-xs font-semibold">
                                {localize(isEnglish, "إسناد المسؤول", "Assign Administrator")}
                                <select
                                  aria-label={localize(isEnglish, `إسناد المسؤول للتذكرة ${formatTicketCode(ticket.ticketNumber)}`, `Assign administrator to ticket ${formatTicketCode(ticket.ticketNumber)}`)}
                                  value={selectedAdminId}
                                  onChange={(event) => setAssignments((current) => ({ ...current, [ticket.id]: event.target.value }))}
                                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                                >
                                  <option value="">{localize(isEnglish, "اختر المسؤول", "Select an administrator")}</option>
                                  {adminsForBranch(ticket.branch).map((admin) => (
                                    <option key={admin.id} value={admin.id}>{admin.fullName}</option>
                                  ))}
                                </select>
                              </label>
                              <div className="flex flex-col gap-2">
                                <button
                                  disabled={!selectedAdminId || alreadySelected || selectedAdminId === pendingAssignment?.targetAdminId}
                                  onClick={() => void assign(ticket)}
                                  className="min-h-11 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-50"
                                >
                                  {cancellingPending
                                    ? localize(isEnglish, "إلغاء النقل", "Cancel Transfer")
                                    : pendingAssignment || ticket.assignedAdminId
                                      ? localize(isEnglish, "إعادة الإسناد", "Reassign")
                                      : localize(isEnglish, "إسناد وإشعار", "Assign and Notify")}
                                </button>
                              </div>
                              {pendingAssignment && (
                                <span className="text-xs text-amber-700">{localize(isEnglish, `بانتظار تأكيد ${pendingAssignment.targetName}`, `Awaiting confirmation from ${pendingAssignment.targetName}`)}</span>
                              )}
                            </div>
                          : "—";
                        break;
                      }
                    }
                    return <td key={column} className={`p-3 ${column === "timing" || column === "assignment" || column === "requester" ? "whitespace-normal break-words" : "truncate"}`}>{cell}</td>;
                  })}
                </tr>
              ))}
              {!tickets.length && <tr><td colSpan={Math.max(1, orderedTableColumns.length)} className="p-5 text-center text-slate-500">{localize(isEnglish, "لا توجد تذاكر مطابقة.", "No tickets match the selected filters.")}</td></tr>}
            </tbody>
          </ResizableTable>
        </div>
        <Pagination {...ticketPagination} onPage={ticketPagination.setPage} onPageSize={ticketPagination.setPageSize} />
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">{localize(isEnglish, "إدارة المسؤولين وتوزيع التذاكر", "Administrator Management and Ticket Assignment")}</h2>
        {adminManagementPagination.pageItems.map((admin) => (
          <div key={admin.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <p className="font-semibold">{admin.fullName}</p>
              <p className="text-sm text-slate-500">{localize(isEnglish, `${admin.assignedTickets} تذكرة مُسنَدة`, `${admin.assignedTickets} assigned tickets`)}</p>
            </div>
            <CentralizedSelect
              id={`manager-admin-branch-${admin.id}`}
              mode="single"
              label={localize(isEnglish, "الفرع", "Branch")}
              value={admin.branch ?? ""}
              onChange={(value) => {
                void (async () => {
                  try {
                    await authApi.assignAdminBranch(admin.id, value);
                    await load();
                  } catch {
                    setError(localize(isEnglish, "تعذر تحديث فرع المسؤول.", "Unable to update the administrator's branch."));
                  }
                })();
              }}
              options={branchChoices}
              placeholder={localize(isEnglish, "اختر الفرع", "Select branch")}
              emptyMessage={localize(isEnglish, "لا توجد فروع مطابقة.", "No matching branches.")}
              loadingMessage={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")}
              retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
              createErrorFallback={localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add a branch.")}
              requiredMessage={localize(isEnglish, "اختر فرعًا من القائمة.", "Choose a branch from the list.")}
              selectedLabel={localize(isEnglish, "الفروع المحددة", "Selected branches")}
              removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
              loading={loading}
              error={error}
            />
          </div>
        ))}
        <Pagination {...adminManagementPagination} onPage={adminManagementPagination.setPage} onPageSize={adminManagementPagination.setPageSize} />
      </section>
    </section>
  );
}
