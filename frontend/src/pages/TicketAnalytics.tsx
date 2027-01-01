import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, Printer, RotateCcw } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppUser, authApi, Ticket } from "../lib/api";
import { ticketsApi, TicketAnalyticsSummary, TicketAnalyticsTable } from "../lib/ticketsApi";
import {
  ticketCategoryLabels,
  ticketCategoryLabelsEnglish,
  ticketPriorityLabels,
  ticketPriorityLabelsEnglish,
  ticketStatusLabels,
  ticketStatusLabelsEnglish,
} from "../lib/labels";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { Bars, ChartCard, Donut } from "../components/analytics/Charts";
import { TicketDetails } from "../components/tickets/TicketDetails";
import { formatCompactDurationMinutes } from "../lib/ticketFormatting";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

const FILTER_KEYS = ["from", "to", "status", "priority", "category", "branch", "assignedAdminId"] as const;

export function TicketAnalytics({ user }: { user: AppUser }) {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const statusLabels = isEnglish ? ticketStatusLabelsEnglish : ticketStatusLabels;
  const priorityLabels = isEnglish ? ticketPriorityLabelsEnglish : ticketPriorityLabels;
  const categoryLabels = isEnglish ? ticketCategoryLabelsEnglish : ticketCategoryLabels;
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => {
    const value: Record<string, string> = {};
    for (const key of FILTER_KEYS) { const raw = params.get(key); if (raw) value[key] = raw; }
    return value;
  }, [params]);
  const filterKey = JSON.stringify(filters);
  const [trendGroup, setTrendGroup] = useState<"day" | "week" | "month">("month");
  const [summary, setSummary] = useState<TicketAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [branches, setBranches] = useState<CentralizedSelectOption[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branchError, setBranchError] = useState("");
  const [branchRetry, setBranchRetry] = useState(0);
  const [technicians, setTechnicians] = useState<Array<{ id: string; fullName: string }>>([]);
  const [table, setTable] = useState<TicketAnalyticsTable | null>(null);
  const [tableLoading, setTableLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const sortBy = "createdAt";
  const sortOrder: "asc" | "desc" = "desc";
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [selectedLoading, setSelectedLoading] = useState(false);

  useEffect(() => { const h = window.setTimeout(() => setQuery(search.trim()), 300); return () => window.clearTimeout(h); }, [search]);
  useEffect(() => { setPage(1); }, [filterKey, query, sortBy, sortOrder, pageSize]);

  useEffect(() => {
    let active = true;
    setBranchesLoading(true);
    setBranchError("");
    ticketsApi.branches()
      .then((r) => {
        if (active) setBranches(r.data.map((b) => ({ value: b.name, label: b.name })));
      })
      .catch(() => {
        if (active) setBranchError(t("تعذر تحميل قائمة الفروع.", "Unable to load the branch list."));
      })
      .finally(() => {
        if (active) setBranchesLoading(false);
      });
    if (hasPermission("users.manage_branches")) {
      authApi.admins()
        .then(({ data }) => setTechnicians(data.map(({ id, fullName }) => ({ id, fullName }))))
        .catch(() => undefined);
    }
    return () => { active = false; };
  }, [branchRetry, isEnglish, user.role]);

  const loadSummary = useCallback(() => {
    setLoading(true); setError("");
    ticketsApi.analyticsSummary({ ...JSON.parse(filterKey), trendGroup })
      .then((r) => setSummary(r.data))
      .catch(() => setError(t("تعذر تحميل تحليلات التذاكر.", "Unable to load ticket analytics.")))
      .finally(() => setLoading(false));
  }, [filterKey, isEnglish, trendGroup]);
  useEffect(loadSummary, [loadSummary]);

  useEffect(() => {
    let active = true; setTableLoading(true);
    ticketsApi.analyticsTable({ ...JSON.parse(filterKey), search: query, sortBy, sortOrder, page, pageSize })
      .then((r) => { if (active) setTable(r.data); })
      .catch(() => { if (active) setTable(null); })
      .finally(() => { if (active) setTableLoading(false); });
    return () => { active = false; };
  }, [filterKey, query, sortBy, sortOrder, page, pageSize]);

  const setFilter = (key: (typeof FILTER_KEYS)[number], value: string) => {
    const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true });
  };
  const reset = () => setParams({}, { replace: true });
  const exportCsv = async () => {
    const response = await ticketsApi.analyticsExport({ ...JSON.parse(filterKey), search: query });
    const url = URL.createObjectURL(response.data); const a = document.createElement("a");
    a.href = url; a.download = "tickets-analytics.csv"; a.click(); URL.revokeObjectURL(url);
  };
  const openTicket = async (id: string) => {
    setSelectedLoading(true);
    try { const r = await ticketsApi.get(id); setSelected(r.data); } finally { setSelectedLoading(false); }
  };

  const trendData = summary?.trend.map((row) => ({ name: new Date(row.period).toLocaleDateString("en-GB"), created: row.created, resolved: row.resolved })) ?? [];
  const statusData = summary?.byStatus.map((x) => ({ name: statusLabels[x.key], count: x.count, percent: x.percent })) ?? [];
  const priorityData = summary?.byPriority.map((x) => ({ name: priorityLabels[x.key], count: x.count, percent: x.percent })) ?? [];
  const categoryData = summary?.byCategory.map((x) => ({ name: categoryLabels[x.key], count: x.count })) ?? [];
  const branchData = summary?.byBranch.map((x) => ({ name: x.name, count: x.count })) ?? [];

  const kpis = summary ? [
    [t("إجمالي التذاكر", "Total tickets"), summary.kpis.total, "text-slate-900"],
    [t("مفتوحة", "Open"), summary.kpis.open, "text-blue-700"],
    [t("قيد المعالجة", "In progress"), summary.kpis.inProgress, "text-amber-700"],
    [t("مغلقة", "Closed"), summary.kpis.closed, "text-green-700"],
    [t("متأخرة", "Overdue"), summary.kpis.overdue, "text-red-700"],
    [t("أُعيد فتحها", "Reopened"), summary.kpis.reopened, "text-purple-700"],
  ] as Array<[string, number, string]> : [];

  return (
    <div className="space-y-5 print-report" dir={isEnglish ? "ltr" : "rtl"}>
      <PageHeader title={t("تحليلات وتقارير التذاكر", "Ticket analytics and reports")} description={t("نظرة مؤسسية عن حجم التذاكر والأداء والـ SLA", "An organizational view of ticket volume, performance, and SLA compliance")} actions={
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={exportCsv} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm"><Download className="h-4 w-4" /> {t("تصدير CSV", "Export CSV")}</button>
          <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm"><Printer className="h-4 w-4" /> {t("طباعة / PDF", "Print / PDF")}</button>
        </div>
      } />

      <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3 md:grid-cols-3 xl:grid-cols-7 print:hidden">
        <label className="text-sm">{t("من", "From")}<input type="date" value={params.get("from") ?? ""} onChange={(e) => setFilter("from", e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3" /></label>
        <label className="text-sm">{t("إلى", "To")}<input type="date" value={params.get("to") ?? ""} onChange={(e) => setFilter("to", e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3" /></label>
        <select aria-label={t("الحالة", "Status")} value={params.get("status") ?? ""} onChange={(e) => setFilter("status", e.target.value)} className="mt-6 h-10 rounded-lg border border-slate-200 px-3"><option value="">{t("كل الحالات", "All statuses")}</option>{Object.entries(statusLabels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label={t("الأولوية", "Priority")} value={params.get("priority") ?? ""} onChange={(e) => setFilter("priority", e.target.value)} className="mt-6 h-10 rounded-lg border border-slate-200 px-3"><option value="">{t("كل الأولويات", "All priorities")}</option>{Object.entries(priorityLabels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label={t("الفئة", "Category")} value={params.get("category") ?? ""} onChange={(e) => setFilter("category", e.target.value)} className="mt-6 h-10 rounded-lg border border-slate-200 px-3"><option value="">{t("كل الفئات", "All categories")}</option>{Object.entries(categoryLabels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
        <CentralizedSelect
          id="ticket-analytics-branch"
          className="mt-1"
          mode="single"
          label={t("الفرع", "Branch")}
          value={params.get("branch") ?? ""}
          onChange={(value) => setFilter("branch", value)}
          options={branches}
          placeholder={t("كل الفروع", "All branches")}
          emptyMessage={t("لا توجد فروع مطابقة.", "No matching branches.")}
          loadingMessage={t("جارٍ تحميل الفروع...", "Loading branches...")}
          retryLabel={t("إعادة المحاولة", "Retry")}
          createErrorFallback={t("تعذر إضافة الفرع.", "Unable to add a branch.")}
          requiredMessage={t("اختر فرعًا من القائمة.", "Choose a branch from the list.")}
          selectedLabel={t("الفروع المحددة", "Selected branches")}
          removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
          loading={branchesLoading}
          error={branchError}
          onRetry={() => setBranchRetry((value) => value + 1)}
        />
        <select aria-label={t("الفني", "Technician")} value={params.get("assignedAdminId") ?? ""} onChange={(e) => setFilter("assignedAdminId", e.target.value)} className="mt-6 h-10 rounded-lg border border-slate-200 px-3"><option value="">{t("كل الفنيين", "All technicians")}</option>{technicians.map((tech) => <option key={tech.id} value={tech.id}>{tech.fullName}</option>)}</select><button type="button" onClick={reset} className="mt-6 inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 text-sm"><RotateCcw className="h-4 w-4" /> {t("إعادة الضبط", "Reset")}</button>
      </section>

      {loading ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">{Array.from({length:6}).map((_,i)=><Skeleton key={i} className="h-28" />)}</div> : error ? <ErrorState title={error} description={t("تحقق من الاتصال بالخادم وحاول مرة أخرى.", "Check the server connection and try again.")} onRetry={loadSummary} /> : null}

      {summary && <>
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {kpis.map(([label,value,tone]) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-600">{label}</p><p className={`mt-2 text-3xl font-bold ${tone}`}>{value.toLocaleString("en-US")}</p></div>)}
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <ChartCard title={t("اتجاه التذاكر", "Ticket trend")} empty={trendData.length === 0}><div className="mb-2 flex gap-2 print:hidden">{(["day","week","month"] as const).map((g)=><button key={g} onClick={()=>setTrendGroup(g)} className={`rounded px-2 py-1 text-xs ${trendGroup===g?"bg-indigo-600 text-white":"border"}`}>{g === "day" ? t("يومي", "Daily") : g === "week" ? t("أسبوعي", "Weekly") : t("شهري", "Monthly")}</button>)}</div><div className="h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={trendData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis /><Tooltip /><Line type="monotone" dataKey="created" name={t("تم إنشاؤها", "Created")} stroke="#2563eb" /><Line type="monotone" dataKey="resolved" name={t("تم حلها", "Resolved")} stroke="#16a34a" /></LineChart></ResponsiveContainer></div></ChartCard>
          <ChartCard title={t("التذاكر حسب الحالة", "Tickets by status")} empty={statusData.length === 0}><Donut data={statusData.map((x,i)=>({...x,value:x.count,color:["#2563eb","#f59e0b","#16a34a","#dc2626","#64748b"][i%5]}))} /></ChartCard>
          <ChartCard title={t("التذاكر حسب الأولوية", "Tickets by priority")} empty={priorityData.length===0}><Bars data={priorityData.map((x)=>({name:x.name,value:x.count}))} color="#f59e0b" /></ChartCard>
          <ChartCard title={t("التذاكر حسب الفئة", "Tickets by category")} empty={categoryData.length===0}><Bars data={categoryData.map((x)=>({name:x.name,value:x.count}))} color="#6366f1" /></ChartCard>
          <ChartCard title={t("التذاكر حسب الفرع", "Tickets by branch")} empty={branchData.length===0}><Bars data={branchData.map((x)=>({name:x.name,value:x.count}))} horizontal color="#0ea5e9" /></ChartCard>
          <ChartCard title={t("مقاييس الأداء", "Performance metrics")} empty={false}>
            <div className="grid grid-cols-2 gap-3 text-sm xl:grid-cols-3">
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("متوسط Gross", "Gross average")}</p><p className="mt-1 text-xl font-bold" title={summary.performance.resolutionMetrics.gross.averageMinutes == null ? undefined : `${Number(summary.performance.resolutionMetrics.gross.averageMinutes).toFixed(2)} min`}>{summary.performance.resolutionMetrics.gross.averageMinutes == null ? t("غير متاح", "Unavailable") : formatCompactDurationMinutes(Number(summary.performance.resolutionMetrics.gross.averageMinutes), isEnglish)}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("متوسط Net النشط", "Active Net average")}</p><p className="mt-1 text-xl font-bold" title={summary.performance.resolutionMetrics.net.averageMinutes == null ? undefined : `${Number(summary.performance.resolutionMetrics.net.averageMinutes).toFixed(2)} min`}>{summary.performance.resolutionMetrics.net.averageMinutes == null ? t("غير متاح", "Unavailable") : formatCompactDurationMinutes(Number(summary.performance.resolutionMetrics.net.averageMinutes), isEnglish)}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("وسيط Gross", "Gross median")}</p><p className="mt-1 text-xl font-bold" title={summary.performance.resolutionMetrics.gross.medianMinutes == null ? undefined : `${Number(summary.performance.resolutionMetrics.gross.medianMinutes).toFixed(2)} min`}>{summary.performance.resolutionMetrics.gross.medianMinutes == null ? t("غير متاح", "Unavailable") : formatCompactDurationMinutes(Number(summary.performance.resolutionMetrics.gross.medianMinutes), isEnglish)}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("وسيط Net", "Net median")}</p><p className="mt-1 text-xl font-bold" title={summary.performance.resolutionMetrics.net.medianMinutes == null ? undefined : `${Number(summary.performance.resolutionMetrics.net.medianMinutes).toFixed(2)} min`}>{summary.performance.resolutionMetrics.net.medianMinutes == null ? t("غير متاح", "Unavailable") : formatCompactDurationMinutes(Number(summary.performance.resolutionMetrics.net.medianMinutes), isEnglish)}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("التذاكر المحتسبة", "Included tickets")}</p><p className="mt-1 text-xl font-bold">{summary.performance.resolutionMetrics.includedCount.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("مستبعدة لغياب resolvedAt", "Excluded without resolvedAt")}</p><p className="mt-1 text-xl font-bold">{summary.performance.resolutionMetrics.excludedMissingResolvedAtCount.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("مستبعدة لتواريخ غير منطقية", "Excluded with invalid timestamps")}</p><p className="mt-1 text-xl font-bold">{summary.performance.resolutionMetrics.excludedInvalidTimestampCount.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("تاريخ كامل / تقديري", "Complete / estimated history")}</p><p className="mt-1 text-xl font-bold">{summary.performance.resolutionMetrics.historyCompleteCount.toLocaleString(isEnglish ? "en-US" : "ar-EG")} / {summary.performance.resolutionMetrics.historyEstimatedCount.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("تراكم التذاكر المفتوحة", "Open ticket backlog")}</p><p className="mt-1 text-xl font-bold">{summary.performance.openBacklog.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("امتثال الاستجابة", "Response compliance")}</p><p className="mt-1 text-xl font-bold">{summary.performance.sla.responseCompliant.percent ?? t("غير متاح", "Unavailable")}{summary.performance.sla.responseCompliant.percent != null ? "%" : ""}</p></div>
              <div className="rounded-lg border p-3"><p className="text-slate-500">{t("امتثال الحل", "Resolution compliance")}</p><p className="mt-1 text-xl font-bold">{summary.performance.sla.resolutionCompliant.percent ?? t("غير متاح", "Unavailable")}{summary.performance.sla.resolutionCompliant.percent != null ? "%" : ""}</p></div>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-600">
              {t("Gross يحسب من الإنشاء إلى الحل النهائي. Net يجمع فترات العمل النشطة ويستبعد الانتظار؛ السجلات غير المكتملة تستخدم وقت الانتظار المسجل كتقدير. تُفلتر المقاييس حسب resolvedAt بتوقيت UTC.", "Gross is measured from creation to final resolution. Net sums active work periods and excludes waiting time; incomplete history uses recorded waiting time as an estimate. Metrics are filtered by resolvedAt in UTC.")}
            </p>
          </ChartCard>
        </section>

        <ChartCard title={t("أداء الفنيين", "Technician performance")} empty={summary.technicians.length === 0}>
          {summary.technicians.length === 0 ? <EmptyState title={t("لا توجد بيانات فنيين للفلاتر الحالية", "No technician data matches the current filters")} /> : <div className="overflow-x-auto"><table className="min-w-full text-sm"><thead><tr className="border-b text-start"><th className="px-3 py-2">{t("الفني", "Technician")}</th><th>{t("المسندة", "Assigned")}</th><th>{t("المحلولة", "Resolved")}</th><th>{t("متوسط Net النشط", "Active Net average")}</th></tr></thead><tbody>{summary.technicians.map((t)=><tr key={t.id} className="border-b"><td className="px-3 py-2">{t.name}</td><td>{t.assigned}</td><td>{t.resolved}</td><td>{t.averageResolutionMinutes == null ? "—" : formatCompactDurationMinutes(t.averageResolutionMinutes, isEnglish)}</td></tr>)}</tbody></table></div>}
        </ChartCard>
      </>}

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 print:hidden"><h2 className="font-semibold">{t("تفاصيل التذاكر", "Ticket details")}</h2><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder={t("بحث بالعنوان أو الموظف", "Search by title or employee")} aria-label={t("بحث في التذاكر", "Search tickets")} className="h-10 w-full max-w-sm rounded-lg border border-slate-200 px-3 text-sm" /></div>
        {tableLoading ? <Skeleton className="m-4 h-64" /> : !table || table.total === 0 ? <EmptyState title={t("لا توجد تذاكر مطابقة", "No matching tickets")} /> : <><div className="overflow-x-auto"><table className="min-w-full text-sm"><thead><tr className="border-b"><th className="px-3 py-3">{t("رقم التذكرة", "Ticket number")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("الحالة", "Status")}</th><th>{t("الأولوية", "Priority")}</th><th>{t("الفئة", "Category")}</th><th>{t("الفرع", "Branch")}</th><th>{t("الفني", "Technician")}</th><th>{t("تاريخ الإنشاء", "Created")}</th></tr></thead><tbody>{table.items.map((row)=><tr key={row.id} className="border-b hover:bg-slate-50"><td className="px-3 py-3"><button onClick={()=>openTicket(row.id)} className="font-medium text-blue-700" dir="ltr">#{row.ticketNumber}</button></td><td>{row.title}</td><td>{statusLabels[row.status]}</td><td>{priorityLabels[row.priority]}</td><td>{categoryLabels[row.category]}</td><td>{row.branch}</td><td>{row.assignedAdminName ?? t("غير مسندة", "Unassigned")}</td><td dir="ltr">{new Date(row.createdAt).toLocaleString(isEnglish ? "en-GB" : "ar-EG")}</td></tr>)}</tbody></table></div><Pagination page={table.page} pageCount={table.pageCount} pageSize={table.pageSize} total={table.total} from={(table.page-1)*table.pageSize+1} to={Math.min(table.page*table.pageSize,table.total)} onPage={setPage} onPageSize={setPageSize} /></>}
      </section>

      {selectedLoading && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/30"><Skeleton className="h-24 w-48" /></div>}
      {selected && <div className="ticket-analytics-backdrop fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-sm" onClick={(e)=>{if(e.target===e.currentTarget)setSelected(null)}}><div role="dialog" aria-modal="true" aria-label={t("تفاصيل التذكرة", "Ticket details")} className="ticket-analytics-dialog mx-auto max-h-[calc(100dvh-2rem)] w-full max-w-4xl overflow-y-auto rounded-2xl border border-white/80 bg-white p-4 shadow-2xl"><div className="mb-3 flex justify-end border-b border-slate-200 pb-3"><button onClick={()=>setSelected(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-800 transition hover:border-indigo-200 hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">{t("إغلاق", "Close")}</button></div><TicketDetails ticket={selected} /></div></div>}
    </div>
  );
}
