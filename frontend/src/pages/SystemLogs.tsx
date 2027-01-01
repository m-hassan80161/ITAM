import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { AgentUpdateOverview, LogAnalytics, LogEntry, LogFilters, logsApi } from "../lib/logsApi";
import { ErrorState, PageHeader } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { usePagination } from "../hooks/usePagination";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

type LogCategory = "ALL" | "HEARTBEAT" | "BACKEND_ERRORS" | "BOTTLENECKS" | "AGENT_UPDATES";

const emptyAnalytics: LogAnalytics = {
  errors24h: 0,
  requestCount24h: 0,
  errorRate24h: 0,
  averageApiResponseTime: null,
  databasePerformance: {
    slowOperations: 0,
    errors24h: 0,
    averageOperationTime: null,
  },
  sampleSize: 0,
  slowEndpoints: [],
  errorRateByEndpoint: [],
  responseTimeTrend: [],
};

function csvCell(value: string | number | null) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportLogs(logs: LogEntry[]) {
  const rows = [
    ["Timestamp", "Level", "Source", "User", "Endpoint", "Status", "Response ms", "Message", "Stack trace"],
    ...logs.map((log) => [
      log.timestamp,
      log.level,
      log.source,
      log.userId,
      log.endpoint,
      log.statusCode,
      log.responseTime,
      log.message,
      log.stackTrace,
    ]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "system-logs.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SystemLogs() {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [analytics, setAnalytics] = useState(emptyAnalytics);
  const [agentUpdates, setAgentUpdates] = useState<AgentUpdateOverview>({ statusCounts: [], recentAgents: [] });
  const [level, setLevel] = useState<LogFilters["level"] | "">("");
  const [source, setSource] = useState<LogFilters["source"] | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [userId, setUserId] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<LogCategory>("ALL");
  const [showAgentUpdates, setShowAgentUpdates] = useState(() => {
    try {
      return localStorage.getItem("system-logs-agent-updates") !== "hidden";
    } catch {
      return true;
    }
  });
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const pagination = usePagination(logs, {
    storageKey: "system-logs",
    defaultSize: 10,
    total,
    serverSide: true,
    queryKey: "systemLogs",
  });
  const skip = (pagination.page - 1) * pagination.pageSize;

  const load = useCallback(async () => {
    setError("");
    setLoadError("");
    const filters: LogFilters = {
      ...(level ? { level } : {}),
      ...(source ? { source } : {}),
      ...(from ? { from: new Date(from).toISOString() } : {}),
      ...(to ? { to: new Date(to).toISOString() } : {}),
      ...(userId.trim() ? { userId: userId.trim() } : {}),
      ...(endpoint.trim() ? { endpoint: endpoint.trim() } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      skip,
      take: pagination.pageSize,
    };
    try {
      const [logsResponse, analyticsResponse, updatesResponse] = await Promise.all([
        logsApi.list(filters),
        logsApi.analytics(),
        showAgentUpdates ? logsApi.agentUpdates() : Promise.resolve(null),
      ]);
      setLogs(logsResponse.data.data);
      setTotal(logsResponse.data.total);
      setAnalytics(analyticsResponse.data);
      if (updatesResponse) setAgentUpdates(updatesResponse.data);
      setLastUpdated(new Date());
    } catch {
      setLoadError(localize(isEnglishRef.current, "تعذر تحميل السجلات أو مؤشرات الأداء.", "Unable to load logs or performance metrics."));
    } finally {
      setLoading(false);
    }
  }, [endpoint, from, level, pagination.pageSize, search, showAgentUpdates, skip, source, to, userId]);

  const retryLoad = () => {
    setLoading(true);
    void load();
  };

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(interval);
  }, [load]);

  const maxTrend = Math.max(1, ...analytics.responseTimeTrend.map((item) => item.averageResponseTime ?? 0));
  const chartWidth = 640;
  const chartHeight = 150;
  const points = analytics.responseTimeTrend.map((item, index) => {
    const x = analytics.responseTimeTrend.length <= 1
      ? chartWidth / 2
      : (index / (analytics.responseTimeTrend.length - 1)) * chartWidth;
    const y = chartHeight - ((item.averageResponseTime ?? 0) / maxTrend) * chartHeight;
    return `${x},${y}`;
  }).join(" ");
  const updateStatusLabels: Record<string, string> = {
    IDLE: localize(isEnglish, "لم يبدأ الفحص", "Not checked"),
    CURRENT: localize(isEnglish, "محدّث", "Up to date"),
    AVAILABLE: localize(isEnglish, "تحديث متاح", "Update available"),
    DOWNLOADING: localize(isEnglish, "جارٍ التنزيل", "Downloading"),
    VERIFYING: localize(isEnglish, "جارٍ التحقق", "Verifying"),
    INSTALLING: localize(isEnglish, "جارٍ التثبيت", "Installing"),
    FAILED: localize(isEnglish, "فشل التحديث", "Update failed"),
  };
  const updateStatusColors: Record<string, string> = {
    IDLE: "bg-slate-400",
    CURRENT: "bg-emerald-500",
    AVAILABLE: "bg-blue-500",
    DOWNLOADING: "bg-cyan-500",
    VERIFYING: "bg-violet-500",
    INSTALLING: "bg-amber-500",
    FAILED: "bg-red-500",
  };
  const updateTotal = agentUpdates.statusCounts.reduce((sum, item) => sum + item.count, 0);
  const agentUpdatesPagination = usePagination(agentUpdates.recentAgents, {
    storageKey: "system-logs-agent-update-status",
    defaultSize: 10,
    queryKey: "systemLogAgentUpdates",
  });
  const slowEndpointPagination = usePagination(analytics.slowEndpoints, {
    storageKey: "system-logs-slow-endpoints",
    defaultSize: 10,
    queryKey: "slowEndpoints",
  });
  const errorRatePagination = usePagination(analytics.errorRateByEndpoint, {
    storageKey: "system-logs-error-rates",
    defaultSize: 10,
    queryKey: "errorRateEndpoints",
  });

  const exportAllFiltered = async () => {
    setError("");
    try {
      const exported: LogEntry[] = [];
      for (let pageSkip = 0; pageSkip < total; pageSkip += 100) {
        const { data } = await logsApi.list({
          ...(level ? { level } : {}),
          ...(source ? { source } : {}),
          ...(from ? { from: new Date(from).toISOString() } : {}),
          ...(to ? { to: new Date(to).toISOString() } : {}),
          ...(userId.trim() ? { userId: userId.trim() } : {}),
          ...(endpoint.trim() ? { endpoint: endpoint.trim() } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          skip: pageSkip,
          take: 100,
        });
        exported.push(...data.data);
      }
      exportLogs(exported);
    } catch {
      setError(localize(isEnglish, "تعذر تصدير كل السجلات المطابقة.", "Unable to export all matching logs."));
    }
  };

  const applyCategory = (nextCategory: LogCategory) => {
    setCategory(nextCategory);
    setLevel("");
    setSource("");
    setEndpoint("");
    if (nextCategory === "HEARTBEAT") {
      setEndpoint("windows-agent/heartbeat");
    } else if (nextCategory === "BACKEND_ERRORS") {
      setLevel("ERROR");
    } else if (nextCategory === "BOTTLENECKS") {
      setSource("API");
    } else if (nextCategory === "AGENT_UPDATES") {
      setSource("BACKEND");
      setEndpoint("Agent update");
    }
    pagination.setPage(1);
  };

  const toggleAgentUpdates = () => {
    setShowAgentUpdates((current) => {
      const next = !current;
      try {
        localStorage.setItem("system-logs-agent-updates", next ? "visible" : "hidden");
      } catch {
        // Keep the control usable when browser storage is unavailable.
      }
      return next;
    });
  };

  const categories: Array<{ id: LogCategory; label: [string, string] }> = [
    { id: "ALL", label: ["كل السجلات", "All logs"] },
    { id: "HEARTBEAT", label: ["نبض الاتصال (Heartbeat)", "Heartbeats"] },
    { id: "BACKEND_ERRORS", label: ["أخطاء الخادم", "Backend errors"] },
    { id: "BOTTLENECKS", label: ["نقاط البطء", "Bottlenecks"] },
    { id: "AGENT_UPDATES", label: ["تحديثات Agent", "Agent updates"] },
  ];

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title={localize(isEnglish, "سجلات النظام والأداء", "System Logs and Performance")}
        description={localize(
          isEnglish,
          `تحديث تلقائي كل 10 ثوانٍ${lastUpdated ? ` · آخر تحديث ${lastUpdated.toLocaleTimeString("ar")}` : ""}`,
          `Auto-refresh every 10 seconds${lastUpdated ? ` · Last updated ${lastUpdated.toLocaleTimeString("en-US")}` : ""}`,
        )}
        actions={
          <>
            <button type="button" onClick={retryLoad} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
              {localize(isEnglish, "تحديث الآن", "Refresh Now")}
            </button>
            <button type="button" onClick={() => void exportAllFiltered()} disabled={!hasPermission("logs.view") || !total} className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
              {localize(isEnglish, "تصدير CSV", "Export CSV")}
            </button>
          </>
        }
      />
      {loadError && <ErrorState description={loadError} onRetry={retryLoad} />}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{error}</p>}

      <nav aria-label={localize(isEnglish, "تصنيف السجلات", "Log categories")} className="flex flex-wrap gap-2">
        {categories.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={category === id}
            onClick={() => applyCategory(id)}
            className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
              category === id
                ? "border-indigo-700 bg-indigo-700 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {localize(isEnglish, label[0], label[1])}
          </button>
        ))}
      </nav>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [localize(isEnglish, "أخطاء آخر 24 ساعة", "Errors in the Last 24 Hours"), analytics.errors24h],
          [localize(isEnglish, "الطلبات آخر 24 ساعة", "Requests in the Last 24 Hours"), analytics.requestCount24h],
          [localize(isEnglish, "معدل الأخطاء", "Error Rate"), `${analytics.errorRate24h}%`],
          [localize(isEnglish, "متوسط استجابة API", "Average API Response"), analytics.averageApiResponseTime === null ? "—" : `${analytics.averageApiResponseTime} ms`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-bold text-blue-800">{value}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 text-lg font-semibold">{localize(isEnglish, "صحة قاعدة البيانات", "Database Health")}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <p>{localize(isEnglish, "أخطاء آخر 24 ساعة:", "Errors in the last 24 hours:")} <b>{analytics.databasePerformance.errors24h}</b></p>
            <p>{localize(isEnglish, "عمليات بطيئة (>1s):", "Slow operations (>1s):")} <b>{analytics.databasePerformance.slowOperations}</b></p>
            <p>{localize(isEnglish, "متوسط العملية:", "Average operation time:")} <b>{analytics.databasePerformance.averageOperationTime === null ? "—" : `${analytics.databasePerformance.averageOperationTime} ms`}</b></p>
          </div>
          <p className="mt-2 text-xs text-slate-500">{localize(isEnglish, "تُسجّل عمليات Prisma البطيئة والفاشلة دون حفظ نص الاستعلام أو بياناته.", "Slow and failed Prisma operations are recorded without storing query text or data.")}</p>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 text-lg font-semibold">{localize(isEnglish, "اتجاه متوسط زمن الاستجابة (24 ساعة)", "Average Response Time Trend (24 Hours)")}</h2>
          {analytics.responseTimeTrend.length ? (
            <>
              <svg role="img" aria-label={localize(isEnglish, "مخطط متوسط زمن استجابة API خلال آخر 24 ساعة", "Chart of average API response time over the last 24 hours")} viewBox={`0 0 ${chartWidth} ${chartHeight + 30}`} className="h-48 w-full">
                <line x1="0" y1={chartHeight} x2={chartWidth} y2={chartHeight} stroke="#cbd5e1" />
                <polyline points={points} fill="none" stroke="#1d4ed8" strokeWidth="3" />
                {analytics.responseTimeTrend.map((item, index) => {
                  const x = analytics.responseTimeTrend.length <= 1 ? chartWidth / 2 : (index / (analytics.responseTimeTrend.length - 1)) * chartWidth;
                  return <text key={item.timestamp} x={x} y={chartHeight + 22} textAnchor="middle" fontSize="11" fill="#64748b">{new Date(item.timestamp).getHours()}:00</text>;
                })}
              </svg>
              <p className="text-xs text-slate-500">{localize(isEnglish, `متوسط أزمنة العينة المتاحة: ${analytics.sampleSize} سجل`, `Average response time across the available sample: ${analytics.sampleSize} records`)}</p>
            </>
          ) : <p className="text-slate-500">{localize(isEnglish, "لا توجد قياسات استجابة خلال الفترة.", "No response-time measurements are available for this period.")}</p>}
        </section>
      </div>

      <div className="flex justify-end">
        <button type="button" onClick={toggleAgentUpdates} aria-expanded={showAgentUpdates} aria-controls="agent-update-status-section" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
          {showAgentUpdates
            ? <EyeOff className="h-4 w-4" aria-hidden="true" />
            : <Eye className="h-4 w-4" aria-hidden="true" />}
          {showAgentUpdates
            ? localize(isEnglish, "إخفاء حالة تحديثات Agent", "Hide Agent update status")
            : localize(isEnglish, "عرض حالة تحديثات Agent", "Show Agent update status")}
        </button>
      </div>

      {showAgentUpdates && <section id="agent-update-status-section" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">{localize(isEnglish, "حالة تحديثات Agent", "Agent Update Status")}</h2>
          </div>
          <p className="mt-1 text-sm text-slate-500">{localize(isEnglish, "آخر حالة أبلغ عنها كل جهاز؛ حالة التثبيت لا تُعتبر ناجحة إلا بعد اتصال النسخة الجديدة.", "The latest status reported by each device. An installation is only considered successful after the new version checks in.")}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {agentUpdates.statusCounts.map(({ status, count }) => (
            <div key={status} className="rounded border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm">{updateStatusLabels[status] ?? status}</span>
                <b>{count}</b>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded bg-slate-100">
                <div className={`h-full ${updateStatusColors[status] ?? "bg-slate-500"}`} style={{ width: `${updateTotal ? Math.max(2, (count / updateTotal) * 100) : 0}%` }} />
              </div>
            </div>
          ))}
          {!agentUpdates.statusCounts.length && <p className="text-sm text-slate-500">{localize(isEnglish, "لا توجد أجهزة مسجلة.", "No devices are registered.")}</p>}
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <ResizableTable storageKey="system-log-analytics" className="w-full min-w-[980px] text-start text-sm">
            <thead className="sticky top-0 bg-slate-100"><tr><th scope="col" className="p-3 text-start">{localize(isEnglish, "الجهاز", "Device")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "الحالة", "Status")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "الإصدار الحالي", "Current Version")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "الإصدار المطلوب", "Target Version")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "آخر تحديث للحالة", "Last Status Update")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "آخر اتصال", "Last Check-in")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "التفاصيل", "Details")}</th></tr></thead>
            <tbody className="divide-y">
              {agentUpdatesPagination.pageItems.map((agent) => (
                <tr key={agent.id} className={agent.updateStatus === "FAILED" ? "bg-red-50" : ""}>
                  <td className="whitespace-nowrap p-3" dir="ltr">{agent.computerName}</td>
                  <td className="whitespace-nowrap p-3">
                    {updateStatusLabels[agent.updateStatus] ?? agent.updateStatus}
                    {Date.now() - new Date(agent.lastSeenAt).getTime() > 5 * 60_000 && (
                      <span className="mt-1 block text-xs text-slate-500">{localize(isEnglish, "آخر اتصال قديم؛ قد تكون الحالة غير محدثة", "Last check-in is stale; the status may be out of date.")}</span>
                    )}
                  </td>
                  <td className="p-3" dir="ltr">{agent.agentVersion}</td>
                  <td className="p-3" dir="ltr">{agent.updateTargetVersion ?? "—"}</td>
                  <td className="whitespace-nowrap p-3">{agent.updateStatusAt ? new Date(agent.updateStatusAt).toLocaleString(isEnglish ? "en-US" : "ar") : "—"}</td>
                  <td className="whitespace-nowrap p-3">{new Date(agent.lastSeenAt).toLocaleString(isEnglish ? "en-US" : "ar")}</td>
                  <td className="max-w-sm p-3">{agent.updateMessage ?? "—"}</td>
                </tr>
              ))}
              {!agentUpdates.recentAgents.length && <tr><td colSpan={7} className="p-4 text-slate-500">{localize(isEnglish, "لا توجد تقارير تحديث من الأجهزة.", "No device update reports are available.")}</td></tr>}
            </tbody>
          </ResizableTable>
        </div>
        <Pagination {...agentUpdatesPagination} onPage={agentUpdatesPagination.setPage} onPageSize={agentUpdatesPagination.setPageSize} />
      </section>}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 text-lg font-semibold">{localize(isEnglish, "نقاط API البطيئة (>1000ms)", "Slow API Endpoints (>1000 ms)")}</h2>
          <ResizableTable storageKey="system-log-slow-endpoints" className="w-full min-w-[440px] text-start text-sm">
            <thead className="bg-slate-100"><tr><th scope="col" className="p-2 text-start">Endpoint</th><th scope="col" className="p-2 text-start">{localize(isEnglish, "المتوسط", "Average")}</th><th scope="col" className="p-2 text-start">{localize(isEnglish, "الطلبات", "Requests")}</th></tr></thead>
            <tbody className="divide-y">
              {slowEndpointPagination.pageItems.map((item) => <tr key={item.endpoint}><td className="p-2 font-mono">{item.endpoint}</td><td className="p-2">{item.averageResponseTime} ms</td><td className="p-2">{item.requestCount}</td></tr>)}
              {!analytics.slowEndpoints.length && <tr><td colSpan={3} className="p-3 text-slate-500">{localize(isEnglish, "لا توجد نقاط بطيئة في العينة.", "No slow endpoints were found in the sample.")}</td></tr>}
            </tbody>
          </ResizableTable>
          <Pagination {...slowEndpointPagination} onPage={slowEndpointPagination.setPage} onPageSize={slowEndpointPagination.setPageSize} />
        </section>
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 text-lg font-semibold">{localize(isEnglish, "معدل الأخطاء حسب Endpoint", "Error Rate by Endpoint")}</h2>
          <ResizableTable storageKey="system-log-error-rates" className="w-full min-w-[440px] text-start text-sm">
            <thead className="bg-slate-100"><tr><th scope="col" className="p-2 text-start">Endpoint</th><th scope="col" className="p-2 text-start">{localize(isEnglish, "المعدل", "Rate")}</th><th scope="col" className="p-2 text-start">{localize(isEnglish, "أخطاء/طلبات", "Errors/Requests")}</th></tr></thead>
            <tbody className="divide-y">
              {errorRatePagination.pageItems.map((item) => <tr key={item.endpoint}><td className="p-2 font-mono">{item.endpoint}</td><td className="p-2">{item.errorRate}%</td><td className="p-2">{item.errorCount}/{item.requestCount}</td></tr>)}
              {!analytics.errorRateByEndpoint.length && <tr><td colSpan={3} className="p-3 text-slate-500">{localize(isEnglish, "لا توجد بيانات.", "No data available.")}</td></tr>}
            </tbody>
          </ResizableTable>
          <Pagination {...errorRatePagination} onPage={errorRatePagination.setPage} onPageSize={errorRatePagination.setPageSize} />
        </section>
      </div>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">{localize(isEnglish, `عارض السجلات (${total}) ${loading ? "(جارٍ التحديث...)" : ""}`, `Log Viewer (${total}) ${loading ? "(Refreshing...)" : ""}`)}</h2>
            <p className="mt-1 text-sm text-slate-500">{localize(isEnglish, "اختار تصنيفًا بالأعلى؛ نقاط البطء تعرض سجلات API ويمكن تضييقها بنقطة محددة.", "Choose a category above. Bottlenecks show API logs and can be narrowed to a specific slow endpoint.")}</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select aria-label={localize(isEnglish, "مستوى السجل", "Log Level")} value={level} onChange={(event) => { pagination.setPage(1); setLevel(event.target.value as LogFilters["level"] | ""); }} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
            <option value="">{localize(isEnglish, "كل المستويات", "All Levels")}</option>
            {["INFO", "WARNING", "ERROR", "DEBUG"].map((item) => <option key={item}>{item}</option>)}
          </select>
          <select aria-label={localize(isEnglish, "مصدر السجل", "Log Source")} value={source} onChange={(event) => { pagination.setPage(1); setSource(event.target.value as LogFilters["source"] | ""); }} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
            <option value="">{localize(isEnglish, "كل المصادر", "All Sources")}</option>
            {["FRONTEND", "BACKEND", "DATABASE", "API"].map((item) => <option key={item}>{item}</option>)}
          </select>
          <label htmlFor="logs-from" className="text-sm text-slate-700">{localize(isEnglish, "من", "From")}
            <input id="logs-from" type="datetime-local" value={from} onChange={(event) => { pagination.setPage(1); setFrom(event.target.value); }} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600" />
          </label>
          <label htmlFor="logs-to" className="text-sm text-slate-700">{localize(isEnglish, "إلى", "To")}
            <input id="logs-to" type="datetime-local" value={to} onChange={(event) => { pagination.setPage(1); setTo(event.target.value); }} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600" />
          </label>
          <input aria-label={localize(isEnglish, "معرف المستخدم", "User ID")} value={userId} onChange={(event) => { pagination.setPage(1); setUserId(event.target.value); }} placeholder="User ID" className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600" dir="ltr" />
          {category === "BOTTLENECKS" ? (
            <label className="text-sm text-slate-700">
              {localize(isEnglish, "نقطة بطيئة مسجلة", "Recorded slow endpoint")}
              <select aria-label={localize(isEnglish, "نقطة API", "Endpoint")} value={endpoint} onChange={(event) => { pagination.setPage(1); setEndpoint(event.target.value); }} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
                <option value="">{localize(isEnglish, "كل طلبات API", "All API requests")}</option>
                {analytics.slowEndpoints.map((item) => <option key={item.endpoint} value={item.endpoint}>{item.endpoint}</option>)}
              </select>
            </label>
          ) : (
            <input aria-label={localize(isEnglish, "نقطة API", "Endpoint")} value={endpoint} onChange={(event) => { pagination.setPage(1); setEndpoint(event.target.value); }} placeholder="Endpoint" className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600" dir="ltr" />
          )}
          <input aria-label={localize(isEnglish, "بحث في الرسائل", "Search Messages")} value={search} onChange={(event) => { pagination.setPage(1); setSearch(event.target.value); }} placeholder={localize(isEnglish, "بحث في الرسائل أو Endpoint", "Search messages or endpoint")} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 sm:col-span-2" />
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200" aria-busy={loading}>
          <ResizableTable storageKey="system-logs" className="w-full min-w-[1100px] text-start text-sm">
            <thead className="sticky top-0 bg-slate-100 text-slate-700"><tr><th scope="col" className="p-3 text-start">{localize(isEnglish, "الوقت", "Time")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "المستوى", "Level")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "المصدر", "Source")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "المستخدم", "User")}</th><th scope="col" className="p-3 text-start">Endpoint</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "الحالة", "Status")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "الزمن", "Duration")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "الرسالة", "Message")}</th></tr></thead>
            <tbody className="divide-y">
              {logs.map((log) => (
                <tr key={log.id} className={log.level === "ERROR" ? "bg-red-50" : ""}>
                  <td className="whitespace-nowrap p-3">{new Date(log.timestamp).toLocaleString(isEnglish ? "en-US" : "ar")}</td>
                  <td className="p-3" dir="ltr">{log.level}</td>
                  <td className="p-3" dir="ltr">{log.source}</td>
                  <td className="max-w-28 truncate p-3" title={log.userId ?? ""} dir="ltr">{log.userId ?? "—"}</td>
                  <td className="p-3 font-mono" dir="ltr">{log.endpoint ?? "—"}</td>
                  <td className="p-3">{log.statusCode ?? "—"}</td>
                  <td className="p-3">{log.responseTime === null ? "—" : `${log.responseTime} ms`}</td>
                  <td className="max-w-sm p-3">
                    {log.message}
                    {log.stackTrace && <details className="mt-1"><summary className="cursor-pointer text-blue-700">Stack trace</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs">{log.stackTrace}</pre></details>}
                  </td>
                </tr>
              ))}
              {!logs.length && <tr><td colSpan={8} className="p-6 text-center text-slate-500">{localize(isEnglish, "لا توجد سجلات تطابق عوامل التصفية.", "No logs match the selected filters.")}</td></tr>}
            </tbody>
          </ResizableTable>
        </div>
        <Pagination
          {...pagination}
          onPage={pagination.setPage}
          onPageSize={pagination.setPageSize}
        />
      </section>
    </section>
  );
}
