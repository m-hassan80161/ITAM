import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppUser, ManagedAdmin, ManagerDashboardData, Ticket, TicketCategory, TicketPriority, TicketStatus, authApi } from "../lib/api";
import { TicketFilters, ticketsApi } from "../lib/ticketsApi";
import { formatDurationMinutes, formatTicketCode } from "../lib/ticketFormatting";
import { ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { TicketReportDialog } from "../components/tickets/TicketReportDialog";
import { TicketProgressPanel } from "../components/tickets/TicketProgressPanel";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { FileText } from "lucide-react";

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

function formatMonth(value: string, isEnglish: boolean) {
  const [year, month] = value.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(isEnglish ? "en-US" : "ar", {
    year: "numeric",
    month: "long",
  });
}

export function ManagerDashboard({ user }: ManagerDashboardProps) {
  const { isEnglish } = useLanguage();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [stats, setStats] = useState(emptyStats);
  const [admins, setAdmins] = useState<ManagedAdmin[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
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
  const [reportLoading, setReportLoading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportTickets, setReportTickets] = useState<Ticket[]>([]);
  const [reportFilters, setReportFilters] = useState<string[]>([]);
  const [closedOnly, setClosedOnly] = useState(false);
  const [openQueueOnly, setOpenQueueOnly] = useState(false);
  const [progressTicketId, setProgressTicketId] = useState<string | null>(null);
  const [showAllStatusStats, setShowAllStatusStats] = useState(false);
  const [showAllBranchStats, setShowAllBranchStats] = useState(false);
  const [showAllAdminStats, setShowAllAdminStats] = useState(false);
  const [ticketSort, setTicketSort] = useState<TicketSort>({ column: "id", direction: "desc" });
  const ticketPagination = usePagination(tickets, {
    storageKey: "manager-tickets",
    defaultSize: 10,
    total,
    serverSide: true,
    queryKey: "managerTickets",
  });
  const monthlyPagination = usePagination(stats.monthlyTickets, {
    storageKey: "manager-monthly-ticket-stats",
    defaultSize: 10,
    queryKey: "managerMonthly",
  });
  const branchStatsPagination = usePagination(stats.byBranch, {
    storageKey: "manager-branch-ticket-stats",
    defaultSize: 10,
    queryKey: "managerBranches",
  });
  const adminStatsPagination = usePagination(stats.admins, {
    storageKey: "manager-admin-performance-stats",
    defaultSize: 10,
    queryKey: "managerAdminStats",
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
      setBranches(branchList.data.map(({ name }) => name));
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

  const openTicketReport = async () => {
    setReportLoading(true);
    setError("");
    try {
      const commonFilters: TicketFilters = {
        ...(priority ? { priority } : {}),
        ...(category ? { category } : {}),
        ...(assignedAdminId ? { assignedAdminId } : {}),
        ...(rangeFrom ? { from: new Date(rangeFrom).toISOString() } : {}),
        ...(rangeTo ? { to: new Date(rangeTo).toISOString() } : {}),
      };
      const collectAll = async (filters: TicketFilters, openQueue = false) => {
        const all: Ticket[] = [];
        let reportTotal = 0;
        for (let pageSkip = 0; pageSkip === 0 || pageSkip < reportTotal; pageSkip += 100) {
          const response = openQueue
            ? await ticketsApi.openQueue({
                ...(filters.branch ? { branch: filters.branch } : {}),
                ...(filters.priority ? { priority: filters.priority } : {}),
                ...(filters.category ? { category: filters.category } : {}),
                skip: pageSkip,
                take: 100,
              })
            : await ticketsApi.managerList({
                ...filters,
                skip: pageSkip,
                take: 100,
                sortBy: "ticketNumber",
                sortOrder: "desc",
              });
          all.push(...response.data.data);
          reportTotal = response.data.total;
        }
        return all;
      };
      const all = openQueueOnly
        ? await collectAll({
            ...commonFilters,
            ...(selectedBranch ? { branch: selectedBranch } : {}),
          }, true)
        : closedOnly || user.role !== "MANAGER"
        ? await collectAll({
          ...commonFilters,
          ...(selectedBranch ? { branch: selectedBranch } : {}),
          ...(status ? { status } : {}),
          closed: closedOnly,
          ...(closedOnly && user.role === "MANAGER" ? { personalHistory: true } : {}),
        })
        : await (async () => {
          const [currentBranchTickets, personalHistory] = await Promise.all([
            collectAll({
              ...commonFilters,
              ...(selectedBranch ? { branch: selectedBranch } : {}),
              ...(status ? { status } : {}),
              closed: false,
            }),
            collectAll({
              ...commonFilters,
              closed: true,
              personalHistory: true,
            }),
          ]);
          return [...new Map(
            [...currentBranchTickets, ...personalHistory].map((ticket) => [ticket.id, ticket]),
          ).values()];
        })();
      if (all.length === 0) {
        setError(localize(isEnglish, "لا توجد تذاكر مطابقة لإعداد التقرير.", "No tickets match the report filters."));
        return;
      }
      const selectedAdmin = admins.find((admin) => admin.id === assignedAdminId);
      const formatFilterDate = (value: string) => new Date(value).toLocaleDateString(isEnglish ? "en-GB" : "ar-EG");
      setReportFilters([
        `${localize(isEnglish, "الحالة", "Status")}: ${openQueueOnly
          ? localize(isEnglish, "مفتوحة غير مستلمة", "Unclaimed open")
          : closedOnly
          ? localize(isEnglish, "الأرشيف · مغلقة", "Archive · Closed")
          : status
            ? localize(isEnglish, ...ticketStatusLabels[status])
            : localize(isEnglish, "كل الحالات", "All statuses")}`,
        `${localize(isEnglish, "الفرع", "Branch")}: ${closedOnly
          ? localize(isEnglish, "سجل ما أغلقته في كل الفروع", "Tickets closed by you across branches")
          : user.role === "MANAGER"
            ? `${localize(isEnglish, "تذاكر مفتوحة", "Open tickets")}: ${selectedBranch}`
            : selectedBranch || localize(isEnglish, "كل الفروع", "All branches")}`,
        `${localize(isEnglish, "الأولوية", "Priority")}: ${priority
          ? localize(isEnglish, ...ticketPriorityLabels[priority])
          : localize(isEnglish, "كل الأولويات", "All priorities")}`,
        `${localize(isEnglish, "التصنيف", "Category")}: ${category
          ? localize(isEnglish, ...ticketCategoryLabels[category])
          : localize(isEnglish, "كل التصنيفات", "All categories")}`,
        `${localize(isEnglish, "المسؤول", "Administrator")}: ${selectedAdmin?.fullName ?? localize(isEnglish, "كل المسؤولين", "All administrators")}`,
        `${localize(isEnglish, "الفترة", "Date range")}: ${rangeFrom ? formatFilterDate(rangeFrom) : "—"} – ${rangeTo ? formatFilterDate(rangeTo) : "—"}`,
      ]);
      setReportTickets(all);
      setReportOpen(true);
    } catch {
      setError(localize(isEnglish, "تعذر إعداد التقرير لكل النتائج المطابقة.", "Unable to prepare a report for all matching results."));
    } finally {
      setReportLoading(false);
    }
  };

  const statuses = useMemo(() => [
    { label: localize(isEnglish, "مفتوحة", "Open"), value: stats.open },
    { label: localize(isEnglish, "قيد المعالجة", "In Progress"), value: stats.inProgress },
    { label: localize(isEnglish, "بانتظار الموظف", "Waiting for Employee"), value: stats.waitingUser },
    { label: localize(isEnglish, "مغلقة", "Closed"), value: stats.closed },
  ], [isEnglish, stats]);

  const maxStatus = Math.max(1, ...statuses.map((item) => item.value));
  const maxBranch = Math.max(1, ...stats.byBranch.map((item) => item.total));
  const maxResolution = Math.max(
    1,
    ...stats.admins.map((admin) => admin.averageResolutionMinutes ?? 0),
  );
  const mostAssignedAdmin = stats.admins.reduce<(typeof stats.admins)[number] | null>(
    (current, admin) => !current || admin.assignedTickets > current.assignedTickets ? admin : current,
    null,
  );
  const mostProblemBranch = stats.byBranch.reduce<(typeof stats.byBranch)[number] | null>(
    (current, item) => !current || item.total > current.total ? item : current,
    null,
  );
  const adminsForBranch = (ticketBranch: string) =>
    admins.filter((admin) => admin.isActive && Boolean(admin.branch))
      .sort((left, right) => Number(right.branch === ticketBranch) - Number(left.branch === ticketBranch));
  const branchChoices = [...new Set([
    ...branches,
    ...user.managedBranches,
    ...stats.byBranch.map((item) => item.branch),
    ...admins.map((admin) => admin.branch).filter((value): value is string => Boolean(value)),
  ])];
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
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [localize(isEnglish, "إجمالي التذاكر", "Total Tickets"), stats.total],
          [localize(isEnglish, "عدد المسؤولين", "Administrators"), stats.adminCount],
          [localize(isEnglish, "عالية الأولوية", "High Priority"), stats.highPriority],
          [localize(isEnglish, "عاجلة", "Urgent"), stats.urgentPriority],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-3xl font-bold text-blue-800">{value}</p>
          </div>
        ))}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:col-span-2 lg:col-span-4">
          <p className="text-sm text-slate-500">{localize(isEnglish, "متوسط وقت الحل", "Average Resolution Time")}</p>
          <p className="mt-2 text-3xl font-bold text-blue-800">
            {stats.averageResolutionMinutes === null
              ? localize(isEnglish, "لا توجد بيانات", "No data available")
              : formatDurationMinutes(stats.averageResolutionMinutes, isEnglish)}
          </p>
        </div>
      </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-3">
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">{localize(isEnglish, "أكثر مسؤول تعامل مع تذاكر", "Administrator with the Most Assigned Tickets")}</h2>
          <p className="mt-2 text-xl font-bold text-blue-800">{mostAssignedAdmin?.fullName ?? localize(isEnglish, "لا توجد بيانات", "No data available")}</p>
          <p className="text-sm text-slate-500">{localize(isEnglish, `${mostAssignedAdmin?.assignedTickets ?? 0} تذكرة مُسنَدة`, `${mostAssignedAdmin?.assignedTickets ?? 0} assigned tickets`)}</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">{localize(isEnglish, "أكثر فرع به مشاكل", "Branch with the Most Issues")}</h2>
          <p className="mt-2 text-xl font-bold text-blue-800">{mostProblemBranch?.branch ?? localize(isEnglish, "لا توجد بيانات", "No data available")}</p>
          <p className="text-sm text-slate-500">{localize(isEnglish, `${mostProblemBranch?.total ?? 0} تذكرة`, `${mostProblemBranch?.total ?? 0} tickets`)}</p>
        </article>
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold">{localize(isEnglish, "المشاكل المتكررة", "Recurring Issues")}</h2>
          <ul className="space-y-2 text-sm">
            {stats.recurrentProblems.slice(0, 5).map((problem) => (
              <li key={`${problem.category}:${problem.title}`} className="flex justify-between gap-2">
                <span className="truncate">{problem.title} · {problem.category}</span><b>{problem.total}</b>
              </li>
            ))}
            {!stats.recurrentProblems.length && <li className="text-slate-500">{localize(isEnglish, "لا توجد مشاكل متكررة في الفترة.", "No recurring issues during this period.")}</li>}
          </ul>
        </article>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold">{localize(isEnglish, "عدد التذاكر شهريًا", "Tickets per Month")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {monthlyPagination.pageItems.map((item) => (
            <div key={item.month} className="flex justify-between rounded bg-slate-50 p-3">
              <span>{formatMonth(item.month, isEnglish)}</span>
              <b>{item.total}</b>
            </div>
          ))}
          {!stats.monthlyTickets.length && <p className="text-sm text-slate-500">{localize(isEnglish, "لا توجد تذاكر في الفترة المحددة.", "No tickets during the selected period.")}</p>}
        </div>
        <Pagination {...monthlyPagination} onPage={monthlyPagination.setPage} onPageSize={monthlyPagination.setPageSize} />
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold">{localize(isEnglish, "التذاكر حسب الحالة", "Tickets by Status")}</h2>
          <div
            role="region"
            aria-label={localize(isEnglish, "إحصائيات الحالات", "Status statistics")}
            className={`space-y-2 ${showAllStatusStats ? "max-h-56 overflow-y-auto overscroll-contain pe-1" : ""}`}
            tabIndex={showAllStatusStats ? 0 : undefined}
          >
            {(showAllStatusStats ? statuses : statuses.slice(0, 3)).map((item) => (
              <div key={item.label}>
                <div className="mb-1 flex justify-between text-sm"><span>{item.label}</span><b>{item.value}</b></div>
                <div className="h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-blue-700" style={{ width: `${(item.value / maxStatus) * 100}%` }} /></div>
              </div>
            ))}
          </div>
          {statuses.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAllStatusStats((visible) => !visible)}
              className="mt-3 min-h-9 rounded-lg px-2 text-sm font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              {localize(isEnglish, showAllStatusStats ? "عرض أقل" : "عرض المزيد", showAllStatusStats ? "Show less" : "Show more")}
            </button>
          )}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold">{localize(isEnglish, "التذاكر حسب الفرع", "Tickets by Branch")}</h2>
          <div
            role="region"
            aria-label={localize(isEnglish, "إحصائيات الفروع", "Branch statistics")}
            className={`space-y-2 ${showAllBranchStats ? "max-h-56 overflow-y-auto overscroll-contain pe-1" : ""}`}
            tabIndex={showAllBranchStats ? 0 : undefined}
          >
            {(showAllBranchStats ? branchStatsPagination.pageItems : stats.byBranch.slice(0, 3)).map((item) => (
              <div key={item.branch}>
                <div className="mb-1 flex justify-between text-sm"><span>{item.branch}</span><b>{item.total}</b></div>
                <div className="h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-indigo-600" style={{ width: `${(item.total / maxBranch) * 100}%` }} /></div>
              </div>
            ))}
            {stats.byBranch.length === 0 && <p className="text-sm text-slate-500">{localize(isEnglish, "لا توجد بيانات فروع.", "No branch data available.")}</p>}
          </div>
          {stats.byBranch.length > 3 && (
            <button
              type="button"
              onClick={() => {
                if (showAllBranchStats) branchStatsPagination.setPage(1);
                setShowAllBranchStats((visible) => !visible);
              }}
              className="mt-3 min-h-9 rounded-lg px-2 text-sm font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              {localize(isEnglish, showAllBranchStats ? "عرض أقل" : "عرض المزيد", showAllBranchStats ? "Show less" : "Show more")}
            </button>
          )}
          {showAllBranchStats && (
            <Pagination {...branchStatsPagination} onPage={branchStatsPagination.setPage} onPageSize={branchStatsPagination.setPageSize} />
          )}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold">{localize(isEnglish, "متوسط الحل حسب المسؤول", "Average Resolution Time by Admin")}</h2>
          <div
            role="region"
            aria-label={localize(isEnglish, "متوسط الحل حسب المسؤول", "Resolution time by admin")}
            className={`space-y-2 ${showAllAdminStats ? "max-h-56 overflow-y-auto overscroll-contain pe-1" : ""}`}
            tabIndex={showAllAdminStats ? 0 : undefined}
          >
            {(showAllAdminStats ? adminStatsPagination.pageItems : stats.admins.slice(0, 3)).map((admin) => (
              <div key={admin.id}>
                <div className="mb-1 flex justify-between gap-2 text-sm">
                  <span className="truncate">{admin.fullName}</span>
                  <b>{admin.averageResolutionMinutes === null ? "—" : formatDurationMinutes(admin.averageResolutionMinutes, isEnglish)}</b>
                </div>
                <div className="h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-amber-500" style={{ width: `${((admin.averageResolutionMinutes ?? 0) / maxResolution) * 100}%` }} /></div>
                <p className="text-xs text-slate-500">{localize(isEnglish, `${admin.resolvedTickets} طلب محلول`, `${admin.resolvedTickets} tickets resolved`)} · {admin.branch ?? "—"}</p>
              </div>
            ))}
            {stats.admins.length === 0 && <p className="text-sm text-slate-500">{localize(isEnglish, "لا توجد بيانات لمسؤولي الدعم.", "No administrator data available.")}</p>}
          </div>
          {stats.admins.length > 3 && (
            <button
              type="button"
              onClick={() => {
                if (showAllAdminStats) adminStatsPagination.setPage(1);
                setShowAllAdminStats((visible) => !visible);
              }}
              className="mt-3 min-h-9 rounded-lg px-2 text-sm font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              {localize(isEnglish, showAllAdminStats ? "عرض أقل" : "عرض المزيد", showAllAdminStats ? "Show less" : "Show more")}
            </button>
          )}
          {showAllAdminStats && (
            <Pagination {...adminStatsPagination} onPage={adminStatsPagination.setPage} onPageSize={adminStatsPagination.setPageSize} />
          )}
        </section>
      </div>

      <section className="space-y-4 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">{localize(isEnglish, `${closedOnly ? "أرشيف التذاكر المغلقة" : openQueueOnly ? "الطلبات المفتوحة الجديدة" : "تذاكر الفروع"} (${total})`, `${closedOnly ? "Closed Ticket Archive" : openQueueOnly ? "New Open Tickets" : "Branch Tickets"} (${total})`)}</h2>
          <button type="button" onClick={() => void openTicketReport()} disabled={reportLoading} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
            <FileText className="h-4 w-4" aria-hidden="true" />
            {reportLoading
              ? localize(isEnglish, "جارٍ إعداد التقرير...", "Preparing report...")
              : localize(isEnglish, "التقرير", "Report")}
          </button>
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
              <select
                aria-label={localize(isEnglish, "تصفية الفرع", "Filter by branch")}
                value={branch}
                onChange={(event) => { ticketPagination.setPage(1); setBranch(event.target.value); }}
                className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <option value="">{localize(isEnglish, "كل الفروع", "All Branches")}</option>
                {(branches.length ? branches : stats.byBranch.map((item) => item.branch)).map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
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
        <h2 className="text-xl font-semibold">{localize(isEnglish, "إدارة المسؤولين والأداء", "Administrator Management and Performance")}</h2>
        {adminManagementPagination.pageItems.map((admin) => (
          <div key={admin.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <p className="font-semibold">{admin.fullName}</p>
              <p className="text-sm text-slate-500">{localize(isEnglish, `${admin.assignedTickets} تذكرة مُسنَدة · متوسط الإغلاق`, `${admin.assignedTickets} assigned tickets · average resolution`)} {admin.averageResolutionMinutes === null ? "—" : formatDurationMinutes(admin.averageResolutionMinutes, isEnglish)}</p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              {localize(isEnglish, "الفرع", "Branch")}
              <select
                value={admin.branch ?? ""}
                onChange={async (event) => {
                  try {
                    await authApi.assignAdminBranch(admin.id, event.target.value);
                    await load();
                  } catch {
                    setError(localize(isEnglish, "تعذر تحديث فرع المسؤول.", "Unable to update the administrator's branch."));
                  }
                }}
                className="min-h-11 rounded-lg border border-slate-300 px-2 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                {branchChoices.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
          </div>
        ))}
        <Pagination {...adminManagementPagination} onPage={adminManagementPagination.setPage} onPageSize={adminManagementPagination.setPageSize} />
      </section>
      <TicketReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        tickets={reportTickets}
        filters={reportFilters}
        generatedBy={user.fullName}
        isEnglish={isEnglish}
      />
    </section>
  );
}
