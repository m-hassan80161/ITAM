import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppUser, Ticket, TicketStatus } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { TicketCard } from "../components/TicketCard";
import { TicketForm } from "../components/TicketForm";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";

interface EmployeeTicketsProps {
  user: AppUser;
  create?: boolean;
}

export function EmployeeTickets({ user, create = false }: EmployeeTicketsProps) {
  const { isEnglish } = useLanguage();
  const text = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketsTotal, setTicketsTotal] = useState(0);
  const [status, setStatus] = useState<TicketStatus | "">("");
  const [closedOnly, setClosedOnly] = useState(false);
  const [showTickets, setShowTickets] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const pagination = usePagination(tickets, {
    storageKey: "employee-tickets",
    defaultSize: 10,
    resetKey: JSON.stringify({ status, closedOnly }),
    total: ticketsTotal,
    serverSide: true,
    queryKey: "employeeTickets",
  });

  const loadTickets = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const { data } = await ticketsApi.list({
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        status: status || undefined,
        closed: closedOnly,
      });
      setTickets(data.data);
      setTicketsTotal(data.total);
    } catch {
      setError("ticket-load-error");
    } finally {
      setLoading(false);
    }
  }, [closedOnly, pagination.page, pagination.pageSize, status]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  if (create) {
    return (
      <section className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          title={text("طلب دعم جديد", "New Support Ticket")}
          description={text("أرسل تفاصيل المشكلة لفريق الدعم لمتابعتها.", "Share the issue details with the support team so they can follow up.")}
          actions={<Link to="/tickets" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-blue-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{text("العودة إلى طلباتي", "Back to My Tickets")}</Link>}
        />
        {user.branch && <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-slate-700">{text("فرعك:", "Your branch:")} <strong>{user.branch}</strong></p>}
        <TicketForm branch={user.branch ?? ""} requesterPhone={user.phone ?? ""} onCreated={loadTickets} />
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <PageHeader
        title={text("طلباتي", "My Tickets")}
        description={user.branch
          ? text(`تابع حالة الطلبات وتواصل مع فريق الدعم. فرعك: ${user.branch}`, `Track your tickets and contact the support team. Your branch: ${user.branch}`)
          : text("تابع حالة الطلبات وتواصل مع فريق الدعم.", "Track your tickets and contact the support team.")}
        actions={<>
          <button
            type="button"
            aria-expanded={showTickets}
            onClick={() => setShowTickets((visible) => !visible)}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            {showTickets ? text("إخفاء الطلبات المعروضة", "Hide tickets") : text("عرض الطلبات", "Show tickets")}
          </button>
          <Link to="/tickets/new" className="inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{text("طلب جديد", "New Ticket")}</Link>
        </>}
      />
      {error && <ErrorState description={error === "ticket-load-error" ? text("تعذر تحميل طلباتك.", "Unable to load your tickets.") : error} onRetry={() => void loadTickets()} />}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={text("تقسيم طلباتي", "My tickets view")}>
        <button
          role="tab"
          aria-selected={!closedOnly}
          onClick={() => { pagination.setPage(1); setClosedOnly(false); setStatus(""); }}
          className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${!closedOnly ? "bg-blue-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
        >{text("الطلبات الفعالة", "Active")}</button>
        <button
          role="tab"
          aria-selected={closedOnly}
          onClick={() => { pagination.setPage(1); setClosedOnly(true); setStatus(""); }}
          className={`min-h-11 rounded-lg px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${closedOnly ? "bg-slate-700 text-white" : "border border-slate-300 bg-white hover:bg-slate-50"}`}
        >{text("الأرشيف · المغلقة", "Archive · Closed")}</button>
      </div>
      <label className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <span className="font-medium">{text("تصفية الحالة", "Filter by status")}</span>
        <select disabled={closedOnly} value={status} onChange={(event) => { pagination.setPage(1); setStatus(event.target.value as TicketStatus | ""); }} className="min-h-11 min-w-48 rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
          <option value="">{closedOnly ? text("الأرشيف: مغلقة", "Archive: Closed") : text("كل الحالات", "All statuses")}</option>
          <option value="OPEN">{text("مفتوحة", "Open")}</option>
          <option value="IN_PROGRESS">{text("قيد المعالجة", "In Progress")}</option>
          <option value="WAITING_USER">{text("بانتظار الموظف", "Waiting for User")}</option>
        </select>
      </label>
      {showTickets && (loading ? <div className="ui-card p-5"><Skeleton label={text("جارٍ تحميل الطلبات...", "Loading tickets...")} /></div> : tickets.length === 0 ? (
        <EmptyState title={text("لا توجد طلبات مطابقة", "No matching tickets")} description={text("يمكنك إنشاء طلب دعم جديد من الزر أعلاه.", "Create a new support ticket using the button above.")} />
      ) : (
        <div className="space-y-4">
          {pagination.pageItems.map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} user={user} mode="employee" onRefresh={loadTickets} onError={setError} />
          ))}
        </div>
      ))}
      {showTickets && !loading && ticketsTotal > 0 && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <Pagination
            page={pagination.page}
            pageCount={pagination.pageCount}
            pageSize={pagination.pageSize}
            total={pagination.total}
            from={pagination.from}
            to={pagination.to}
            onPage={pagination.setPage}
            onPageSize={pagination.setPageSize}
          />
        </div>
      )}
    </section>
  );
}
