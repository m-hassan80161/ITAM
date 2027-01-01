import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AppUser, authApi, ManagedAdmin, Ticket, TicketCategory, TicketPriority, TicketStatus } from "../lib/api";
import { TicketFilters, ticketsApi } from "../lib/ticketsApi";
import { TicketCard } from "../components/TicketCard";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

interface AdminDashboardProps {
  user: AppUser;
}

const priorities: TicketPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const categories: TicketCategory[] = ["HARDWARE", "SOFTWARE", "NETWORK", "PRINTER", "OTHER"];
const statuses: TicketStatus[] = ["OPEN", "IN_PROGRESS", "CLOSED"];
const priorityLabels: Record<TicketPriority, [string, string]> = {
  LOW: ["منخفضة", "Low"],
  MEDIUM: ["متوسطة", "Medium"],
  HIGH: ["عالية", "High"],
  URGENT: ["عاجلة", "Urgent"],
};
const categoryLabels: Record<TicketCategory, [string, string]> = {
  HARDWARE: ["أجهزة", "Hardware"],
  SOFTWARE: ["برامج", "Software"],
  NETWORK: ["شبكة", "Network"],
  PRINTER: ["طابعة", "Printer"],
  OTHER: ["أخرى", "Other"],
};
const statusLabels: Record<TicketStatus, [string, string]> = {
  OPEN: ["مفتوحة", "Open"],
  IN_PROGRESS: ["قيد المعالجة", "In Progress"],
  CLOSED: ["مغلقة", "Closed"],
};

export function AdminDashboard({ user }: AdminDashboardProps) {
  const { isEnglish } = useLanguage();
  const { hasPermission, isSuperAdmin } = usePermissions();
  const text = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [branches, setBranches] = useState<CentralizedSelectOption[]>([]);
  const [branchLoadError, setBranchLoadError] = useState("");
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branch, setBranch] = useState("");
  const [dashboard, setDashboard] = useState({
    branch: null as string | null,
    open: 0,
    inProgress: 0,
    closed: 0,
    high: 0,
    urgent: 0,
  });
  const [status, setStatus] = useState<TicketStatus | "">("");
  const [priority, setPriority] = useState<TicketPriority | "">("");
  const [category, setCategory] = useState<TicketCategory | "">("");
  const [sortBy, setSortBy] = useState<TicketFilters["sortBy"]>("ticketNumber");
  const [sortOrder, setSortOrder] = useState<TicketFilters["sortOrder"]>("desc");
  const [total, setTotal] = useState(0);
  const [supportAdmins, setSupportAdmins] = useState<ManagedAdmin[]>([]);
  const [supportAdminsError, setSupportAdminsError] = useState("");
  const [supportAdminsLoading, setSupportAdminsLoading] = useState(false);
  const [transferTargets, setTransferTargets] = useState<Array<Pick<ManagedAdmin, "id" | "username" | "fullName" | "branch">>>([]);
  const [transferInbox, setTransferInbox] = useState<Array<{
    id: string;
    requesterName: string;
    requesterUsername: string;
    message: string | null;
    createdAt: string;
    ticket: Pick<Ticket, "id" | "title" | "branch" | "status" | "priority">;
  }>>([]);
  const [transferTargetByTicket, setTransferTargetByTicket] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [newOpenTickets, setNewOpenTickets] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showTickets, setShowTickets] = useState(true);
  const [closedOnly, setClosedOnly] = useState(false);
  const [openQueueOnly, setOpenQueueOnly] = useState(false);
  const previousOpen = useRef<number | null>(null);
  const transferPagination = usePagination(transferInbox, {
    storageKey: "admin-transfer-inbox",
    defaultSize: 10,
    queryKey: "adminTransfers",
  });
  const ticketPagination = usePagination(tickets, {
    storageKey: "admin-tickets",
    defaultSize: 10,
    total,
    serverSide: true,
    queryKey: "adminTickets",
  });
  const skip = (ticketPagination.page - 1) * ticketPagination.pageSize;

  const loadSupportAdmins = useCallback(async () => {
    if (!isSuperAdmin) return;
    setSupportAdminsLoading(true);
    setSupportAdminsError("");
    try {
      const { data } = await authApi.admins();
      setSupportAdmins(data.filter((admin) => admin.isActive));
    } catch {
      setSupportAdminsError(
        isEnglish ? "Unable to load support administrators." : "تعذر تحميل مسؤولي الدعم.",
      );
    } finally {
      setSupportAdminsLoading(false);
    }
  }, [isEnglish, user.role]);

  const loadBranches = useCallback(async () => {
    setBranchesLoading(true);
    try {
      const { data } = await ticketsApi.branches();
      setBranches(data.map(({ name }) => ({ value: name, label: name })));
      setBranchLoadError("");
    } catch {
      setBranchLoadError(isEnglish ? "Unable to load branch filters." : "تعذر تحميل قائمة الفروع.");
    } finally {
      setBranchesLoading(false);
    }
  }, [isEnglish]);

  const loadData = useCallback(async () => {
    setError("");
    setLoadError("");
    const filters = {
      status: status || undefined,
      priority: priority || undefined,
      category: category || undefined,
      branch: branch || undefined,
      closed: closedOnly,
      sortBy,
      sortOrder,
      skip,
      take: ticketPagination.pageSize,
    } satisfies TicketFilters;
    try {
      const [listResponse, dashboardResponse, inboxResponse, targetsResponse] = await Promise.all([
        openQueueOnly
          ? ticketsApi.openQueue({
              branch: branch || undefined,
              priority: priority || undefined,
              category: category || undefined,
              skip,
              take: ticketPagination.pageSize,
            })
          : ticketsApi.list({
              ...filters,
              personalHistory: closedOnly && hasPermission("tickets.progress"),
            }),
        ticketsApi.adminDashboard(branch || undefined),
        hasPermission("tickets.approve") ? ticketsApi.transferInbox() : Promise.resolve({ data: [] }),
        hasPermission("tickets.assign") ? ticketsApi.transferTargets() : Promise.resolve({ data: [] }),
      ]);
      setTickets(listResponse.data.data);
      setTotal(listResponse.data.total);
      if (previousOpen.current !== null && dashboardResponse.data.open > previousOpen.current) {
        setNewOpenTickets(dashboardResponse.data.open - previousOpen.current);
      }
      previousOpen.current = dashboardResponse.data.open;
      setDashboard(dashboardResponse.data);
      setTransferInbox(inboxResponse.data);
      setTransferTargets(targetsResponse.data);
    } catch {
      setLoadError("branch-load-error");
    } finally {
      setLoading(false);
    }
  }, [branch, category, closedOnly, openQueueOnly, priority, skip, sortBy, sortOrder, status, ticketPagination.pageSize, user.role]);

  const retryLoad = () => {
    setLoading(true);
    void loadData();
  };

  useEffect(() => {
    void loadData();
    const interval = window.setInterval(() => void loadData(), 15_000);
    return () => window.clearInterval(interval);
  }, [loadData]);

  useEffect(() => {
    void loadSupportAdmins();
  }, [loadSupportAdmins]);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  const cards = [
    [text("مفتوحة", "Open"), dashboard.open],
    [text("قيد المعالجة", "In Progress"), dashboard.inProgress],
    [text("مغلقة", "Closed"), dashboard.closed],
    [text("أولوية عالية", "High Priority"), dashboard.high],
    [text("عاجلة", "Urgent"), dashboard.urgent],
  ];

  const transferTicket = async (ticket: Ticket) => {
    const targetAdminId = transferTargetByTicket[ticket.id];
    if (!targetAdminId) return;
    setError("");
    try {
      await ticketsApi.requestTransfer(ticket.id, targetAdminId, text("طلب نقل التذكرة", "Ticket transfer request"));
      setTransferTargetByTicket((current) => ({ ...current, [ticket.id]: "" }));
      await loadData();
    } catch {
      setError(text("تعذر إرسال طلب النقل إلى المسؤول المحدد.", "Unable to send the transfer request to the selected administrator."));
    }
  };

  const respondToTransfer = async (requestId: string, approve: boolean) => {
    setError("");
    try {
      await ticketsApi.respondToTransfer(requestId, approve);
      await loadData();
    } catch {
      setError(text("تعذر الرد على طلب نقل التذكرة.", "Unable to respond to the ticket transfer request."));
    }
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title={text("إدارة تذاكر الفرع", "Branch Ticket Management")}
        description={text(`فرع التصفية: ${dashboard.branch ?? "كل الفروع"}`, `Branch filter: ${dashboard.branch ?? "All branches"}`)}
        actions={<>
          <Link to="/admin/tickets/new" className="rounded bg-blue-700 px-4 py-2 text-white hover:bg-blue-800">
            {text("فتح تذكرة لموظف", "Create a Ticket for an Employee")}
          </Link>
          <button
            type="button"
            aria-expanded={showTickets}
            onClick={() => setShowTickets((visible) => !visible)}
            className="rounded border px-4 py-2 hover:bg-slate-50"
          >
            {showTickets ? text("إخفاء التذاكر المعروضة", "Hide tickets") : text("عرض التذاكر", "Show tickets")}
          </button>
        </>}
      />
      {loadError && <ErrorState description={text("تعذر تحميل تذاكر الفرع أو إحصائياته.", "Unable to load branch tickets or statistics.")} onRetry={retryLoad} />}
      {branchLoadError && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {branchLoadError}{" "}
          <button type="button" onClick={() => void loadBranches()} className="font-semibold underline">
            {text("إعادة المحاولة", "Retry")}
          </button>
        </p>
      )}
      {isSuperAdmin && supportAdminsError && (
        <ErrorState
          description={supportAdminsError}
          onRetry={() => void loadSupportAdmins()}
        />
      )}
      {error && <p role="alert" className="rounded bg-red-100 p-3 text-red-800">{error}</p>}
      {newOpenTickets > 0 && (
        <p role="status" className="rounded bg-amber-100 p-3 text-amber-900">
          {text(`وصل ${newOpenTickets} طلب جديد إلى نطاق الفرع خلال آخر تحديث.`, `${newOpenTickets} new ticket${newOpenTickets === 1 ? "" : "s"} arrived for this branch during the last refresh.`)}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-3xl font-bold text-blue-800">{value}</p>
          </div>
        ))}
      </div>
      {hasPermission("tickets.approve") && transferInbox.length > 0 && (
        <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">{text(`تذاكر بانتظار تأكيد استلامك (${transferInbox.length})`, `Tickets Awaiting Your Acceptance (${transferInbox.length})`)}</h2>
          {transferPagination.pageItems.map((request) => (
            <article key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-100 bg-white p-4">
              <div>
                <p className="font-semibold">{request.ticket.title} · {request.ticket.branch}</p>
                <p className="text-sm text-slate-600">
                  {text("من", "From")} {request.requesterName} (<bdi dir="ltr">{request.requesterUsername}</bdi>) · {new Date(request.createdAt).toLocaleString(isEnglish ? "en-US" : undefined)}
                </p>
                {request.message && <p className="mt-1 text-sm">{request.message}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void respondToTransfer(request.id, true)} className="min-h-11 rounded-lg bg-green-700 px-4 py-2 text-white hover:bg-green-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700">{text("تأكيد استلام التذكرة", "Accept Ticket")}</button>
                <button type="button" onClick={() => void respondToTransfer(request.id, false)} className="min-h-11 rounded-lg border border-red-300 px-4 py-2 text-red-800 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">{text("رفض الاستلام", "Decline")}</button>
              </div>
            </article>
          ))}
          <Pagination
            page={transferPagination.page}
            pageCount={transferPagination.pageCount}
            pageSize={transferPagination.pageSize}
            total={transferPagination.total}
            from={transferPagination.from}
            to={transferPagination.to}
            onPage={transferPagination.setPage}
            onPageSize={transferPagination.setPageSize}
          />
        </section>
      )}
      {showTickets && <>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={text("تقسيم التذاكر", "Ticket views")}>
        <button
          role="tab"
          aria-selected={!closedOnly && !openQueueOnly}
          onClick={() => { setClosedOnly(false); setOpenQueueOnly(false); setStatus(""); ticketPagination.setPage(1); }}
          className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${!closedOnly && !openQueueOnly ? "bg-blue-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
        >{text("التذاكر الفعالة", "Active Tickets")}</button>
        <button
          role="tab"
          aria-selected={openQueueOnly}
          onClick={() => { setClosedOnly(false); setOpenQueueOnly(true); setStatus(""); ticketPagination.setPage(1); }}
          className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 ${openQueueOnly ? "bg-indigo-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
        >{text("الطلبات المفتوحة الجديدة", "New Open Tickets")}</button>
        <button
          role="tab"
          aria-selected={closedOnly}
          onClick={() => { setClosedOnly(true); setOpenQueueOnly(false); setStatus(""); ticketPagination.setPage(1); }}
          className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${closedOnly ? "bg-slate-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
        >{text("الأرشيف · المغلقة", "Archive · Closed")}</button>
      </div>
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <CentralizedSelect
          id="admin-ticket-branch-filter"
          mode="single"
          label={text("الفرع", "Branch")}
          value={branch}
          onChange={(value) => { ticketPagination.setPage(1); setBranch(value); }}
          options={branches}
          placeholder={text("كل الفروع", "All branches")}
          emptyMessage={text("لا توجد فروع مطابقة.", "No matching branches.")}
          loadingMessage={text("جارٍ تحميل الفروع...", "Loading branches...")}
          retryLabel={text("إعادة المحاولة", "Retry")}
          createErrorFallback={text("تعذر إضافة الفرع.", "Unable to add a branch.")}
          requiredMessage={text("اختر فرعًا من القائمة.", "Choose a branch from the list.")}
          selectedLabel={text("الفروع المحددة", "Selected branches")}
          removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
          loading={branchesLoading}
          error={branchLoadError}
          onRetry={() => void loadBranches()}
        />
        <select dir="ltr" aria-label={text("تصفية الحالة", "Filter by status")} disabled={closedOnly || openQueueOnly} value={status} onChange={(event) => { ticketPagination.setPage(1); setStatus(event.target.value as TicketStatus | ""); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
          <option value="">{closedOnly ? text("الأرشيف: مغلقة", "Archive: Closed") : openQueueOnly ? text("مفتوحة غير مستلمة", "Unclaimed open") : text("كل الحالات", "All statuses")}</option>
          {statuses.map((value) => <option key={value} value={value}>{text(...statusLabels[value])}</option>)}
        </select>
        <select dir="ltr" aria-label={text("تصفية الأولوية", "Filter by priority")} value={priority} onChange={(event) => { ticketPagination.setPage(1); setPriority(event.target.value as TicketPriority | ""); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
          <option value="">{text("كل الأولويات", "All priorities")}</option>
          {priorities.map((value) => <option key={value} value={value}>{text(...priorityLabels[value])}</option>)}
        </select>
        <select dir="ltr" aria-label={text("تصفية التصنيف", "Filter by category")} value={category} onChange={(event) => { ticketPagination.setPage(1); setCategory(event.target.value as TicketCategory | ""); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
          <option value="">{text("كل التصنيفات", "All categories")}</option>
          {categories.map((value) => <option key={value} value={value}>{text(...categoryLabels[value])}</option>)}
        </select>
        <select aria-label={text("ترتيب حسب", "Sort by")} disabled={openQueueOnly} value={sortBy} onChange={(event) => { ticketPagination.setPage(1); setSortBy(event.target.value as TicketFilters["sortBy"]); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
          <option value="ticketNumber">{text("رقم التذكرة", "Ticket Number")}</option>
          <option value="createdAt">{text("تاريخ الإنشاء", "Creation Date")}</option>
          <option value="priority">{text("الأولوية", "Priority")}</option>
        </select>
        <select aria-label={text("اتجاه الترتيب", "Sort direction")} disabled={openQueueOnly} value={sortOrder} onChange={(event) => { ticketPagination.setPage(1); setSortOrder(event.target.value as TicketFilters["sortOrder"]); }} className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
          <option value="desc">{text("تنازلي", "Descending")}</option>
          <option value="asc">{text("تصاعدي", "Ascending")}</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{closedOnly ? text("أرشيف التذاكر المغلقة", "Closed Tickets Archive") : openQueueOnly ? text("الطلبات المفتوحة الجديدة", "New Open Tickets") : text("تذاكر الفروع", "Branch Tickets")} ({total})</h2>
      </div>
      {loading ? <div className="ui-card p-5"><Skeleton label={text("جارٍ تحميل التذاكر...", "Loading tickets...")} /></div> : tickets.length === 0 ? (
        <EmptyState title={text("لا توجد تذاكر مطابقة", "No matching tickets")} />
      ) : (
        <div className="space-y-4">
          {tickets.map((ticket) => (
            <div key={ticket.id} className="space-y-3">
              <TicketCard
                ticket={ticket}
                user={user}
                mode="admin"
                assignableAdmins={supportAdmins}
                assignableAdminsLoading={supportAdminsLoading}
                onRefresh={loadData}
                onError={setError}
              />
              {hasPermission("tickets.assign") && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-3 shadow">
                  <label className="text-sm">{text("طلب نقل إلى أي مسؤول (يتطلب موافقته)", "Transfer to an administrator (requires their approval)")}
                    <select
                      aria-label={text(`المسؤول المستلم للتذكرة ${ticket.id}`, `Ticket recipient administrator ${ticket.id}`)}
                      value={transferTargetByTicket[ticket.id] ?? ""}
                      onChange={(event) => setTransferTargetByTicket((current) => ({ ...current, [ticket.id]: event.target.value }))}
                      className="ml-2 rounded border px-2 py-1"
                    >
                      <option value="">{text("اختر المسؤول", "Select an administrator")}</option>
                      {transferTargets.filter((target) => target.id !== user.id && target.id !== ticket.assignedAdminId).map((target) => (
                        <option key={target.id} value={target.id}>
                          {target.fullName} ({target.branch ?? text("بدون فرع", "No branch")})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    disabled={!transferTargetByTicket[ticket.id]}
                    onClick={() => void transferTicket(ticket)}
                    className="rounded border border-amber-700 px-3 py-1 text-amber-800 disabled:opacity-50"
                  >
                    {text("إرسال طلب نقل", "Request Transfer")}
                  </button>
                </div>
              )}
              {!loading && tickets.length > 0 && (
                <Pagination {...ticketPagination} onPage={ticketPagination.setPage} onPageSize={ticketPagination.setPageSize} />
              )}
            </div>
          ))}
        </div>
      )}
      </>}
    </section>
  );
}
