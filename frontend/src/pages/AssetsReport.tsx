import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AssetReport, AssetType, Ticket, assetsApi, windowsAgentApi } from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { ticketsApi } from "../lib/ticketsApi";
import { TicketReportDialog } from "../components/tickets/TicketReportDialog";
import { FileText } from "lucide-react";

type ChartValue = {
  label: string;
  value: number;
  color: string;
};

function StatusChart({ title, values, isEnglish }: { title: string; values: ChartValue[]; isEnglish: boolean }) {
  const maximum = Math.max(1, ...values.map(({ value }) => value));
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="font-semibold">{title}</h2>
      <div className="mt-4 space-y-4">
        {values.map(({ label, value, color }) => (
          <div key={label}>
            <div className="mb-1 flex items-center justify-between gap-3 text-sm">
              <span>{label}</span>
              <b dir="ltr">{value.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</b>
            </div>
            <div className="h-3 rounded-full bg-slate-100" role="img" aria-label={`${label}: ${value}`}>
              <div className={`h-3 rounded-full ${color}`} style={{ width: `${Math.max(value ? 2 : 0, (value / maximum) * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(value: string) {
  return escapeXml(value);
}

function downloadReportFile(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  PRINTER: "طابعة",
  SCANNER: "ماسح ضوئي",
  PC: "كمبيوتر",
  MONITOR: "شاشة",
  OTHER: "أخرى",
};

const ASSET_TYPE_LABELS_EN: Record<AssetType, string> = {
  PRINTER: "Printer",
  SCANNER: "Scanner",
  PC: "Computer",
  MONITOR: "Monitor",
  OTHER: "Other",
};

function formatDate(value: string | null, isEnglish: boolean) {
  return value ? new Date(value).toLocaleDateString(isEnglish ? "en-US" : "ar-EG") : "—";
}

export function AssetsReport() {
  const { isEnglish } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const requestedReport = searchParams.get("report");
  const activeReport = requestedReport === "tickets" || requestedReport === "devices"
    ? requestedReport
    : "assets";
  const setActiveReport = (report: "assets" | "tickets" | "devices") => {
    const next = new URLSearchParams(searchParams);
    next.set("report", report);
    setSearchParams(next);
  };
  const [report, setReport] = useState<AssetReport | null>(null);
  const [ticketStatus, setTicketStatus] = useState<{
    open: number;
    inProgress: number;
    waitingUser: number;
  } | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<{
    online: number;
    offline: number;
    disabled: number;
  } | null>(null);
  const [ticketRows, setTicketRows] = useState<Ticket[]>([]);
  const [ticketReportOpen, setTicketReportOpen] = useState(false);
  const [ticketReportLoading, setTicketReportLoading] = useState(false);
  const [ticketReportError, setTicketReportError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const frequentAssetsPages = usePagination(report?.frequentMaintenanceAssets ?? [], {
    storageKey: "asset-report-frequent-maintenance",
    defaultSize: 10,
    queryKey: "reportFrequentAssets",
  });
  const recurringIssuesPages = usePagination(report?.recurringIssues ?? [], {
    storageKey: "asset-report-recurring-issues",
    defaultSize: 10,
    queryKey: "reportRecurringIssues",
  });

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [assetResult, ticketResult, agentResult] = await Promise.all([
        assetsApi.report(),
        ticketsApi.adminDashboard(),
        windowsAgentApi.list(),
      ]);
      const enabledAgents = agentResult.data.filter((agent) => agent.isEnabled);
      setReport(assetResult.data);
      setTicketStatus({
        open: ticketResult.data.open,
        inProgress: ticketResult.data.inProgress,
        waitingUser: ticketResult.data.waitingUser,
      });
      setDeviceStatus({
        online: enabledAgents.filter((agent) => agent.online).length,
        offline: enabledAgents.filter((agent) => !agent.online).length,
        disabled: agentResult.data.length - enabledAgents.length,
      });
    } catch {
      setError("تعذر تحميل تقرير حالة الأجهزة.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const openTicketReport = async () => {
    setTicketReportLoading(true);
    setTicketReportError("");
    try {
      const firstPage = await ticketsApi.list({
        skip: 0,
        take: 100,
        sortBy: "ticketNumber",
        sortOrder: "desc",
      });
      const allTickets = [...firstPage.data.data];
      for (let offset = 100; offset < firstPage.data.total; offset += 400) {
        const pageCount = Math.min(4, Math.ceil((firstPage.data.total - offset) / 100));
        const pages = await Promise.all(
          Array.from({ length: pageCount }, (_, index) =>
            ticketsApi.list({
              skip: offset + index * 100,
              take: 100,
              sortBy: "ticketNumber",
              sortOrder: "desc",
            }),
          ),
        );
        pages.forEach(({ data }) => allTickets.push(...data.data));
      }
      setTicketRows(allTickets);
      setTicketReportOpen(true);
    } catch {
      setTicketReportError(t("تعذر تحميل بيانات تقرير التيكتس. حاول مرة أخرى.", "Could not load ticket report data. Please try again."));
    } finally {
      setTicketReportLoading(false);
    }
  };

  const exportCsv = () => {
    if (!report) return;
    const escape = (value: string | number) => {
      let text = String(value);
      if (/^\s*[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = [
      [t("القسم", "Section"), t("الجهاز / البيان", "Device / Description"), t("النوع أو الوصف", "Type or Description"), t("المكان / عدد الأجهزة", "Location / Device Count"), t("عدد السجلات", "Record Count"), t("آخر صيانة / التوصية", "Last Maintenance / Recommendation")],
      [t("ملخص", "Summary"), t("إجمالي الأصول", "Total assets"), "", report.totalAssets, "", ""],
      [t("ملخص", "Summary"), t("أصول لها صيانات", "Assets with maintenance"), "", report.assetsWithMaintenance, "", ""],
      [t("ملخص", "Summary"), t("أصول بدون صيانات مسجلة", "Assets without maintenance"), "", report.assetsWithoutMaintenance, "", ""],
      [t("ملخص", "Summary"), t("إجمالي سجلات الصيانة", "Total maintenance records"), "", report.totalMaintenanceRecords, "", ""],
      ...(ticketStatus ? [
        [t("حالة التذاكر", "Ticket status"), t("مفتوحة", "Open"), "", ticketStatus.open, "", ""],
        [t("حالة التذاكر", "Ticket status"), t("قيد التنفيذ", "In progress"), "", ticketStatus.inProgress, "", ""],
        [t("حالة التذاكر", "Ticket status"), t("بانتظار المستخدم", "Waiting for user"), "", ticketStatus.waitingUser, "", ""],
      ] : []),
      ...(deviceStatus ? [
        [t("حالة الأجهزة الحالية", "Current device status"), t("متصلة", "Online"), "", deviceStatus.online, "", ""],
        [t("حالة الأجهزة الحالية", "Current device status"), t("غير متصلة", "Offline"), "", deviceStatus.offline, "", ""],
        [t("حالة الأجهزة الحالية", "Current device status"), t("معطلة", "Disabled"), "", deviceStatus.disabled, "", ""],
      ] : []),
      ...report.frequentMaintenanceAssets.map((asset) => [
        t("صيانة متكررة", "Frequent maintenance"),
        asset.assetCode,
        `${isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type]} - ${asset.modelName}`,
        asset.branch ?? asset.location,
        asset.maintenanceCount,
        asset.lastMaintenanceDate ? new Date(asset.lastMaintenanceDate).toISOString() : "",
      ]),
      ...report.recurringIssues.map((issue) => [
        t("ملخصات متكررة", "Recurring summaries"),
        issue.summary,
        "",
        issue.assetCount,
        issue.count,
        "",
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(escape).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "assets-maintenance-report.csv";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportExcel = () => {
    if (!report || !ticketStatus || !deviceStatus) return;
    const summaryRows: Array<Array<string | number>> = [
      [t("المؤشر", "Metric"), t("القيمة", "Value")],
      [t("إجمالي الأصول", "Total assets"), report.totalAssets],
      [t("أصول لها صيانات", "Assets with maintenance"), report.assetsWithMaintenance],
      [t("أصول بدون صيانات مسجلة", "Assets without maintenance"), report.assetsWithoutMaintenance],
      [t("سجلات الصيانة", "Maintenance records"), report.totalMaintenanceRecords],
      [t("تذاكر مفتوحة", "Open tickets"), ticketStatus.open],
      [t("تذاكر قيد التنفيذ", "In-progress tickets"), ticketStatus.inProgress],
      [t("تذاكر بانتظار المستخدم", "Tickets waiting for user"), ticketStatus.waitingUser],
      [t("أجهزة Agent متصلة", "Agents online"), deviceStatus.online],
      [t("أجهزة Agent غير متصلة", "Agents offline"), deviceStatus.offline],
      [t("أجهزة Agent معطّلة", "Disabled Agents"), deviceStatus.disabled],
    ];
    const assetRows: Array<Array<string | number>> = [
      [t("رقم الأصل", "Asset ID"), t("النوع", "Type"), t("الموديل", "Model"), t("المكان", "Location"), t("عدد الصيانات", "Maintenance count"), t("آخر صيانة", "Last maintenance")],
      ...report.frequentMaintenanceAssets.map((asset) => [
        asset.assetCode,
        isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type],
        asset.modelName,
        asset.branch ?? asset.location,
        asset.maintenanceCount,
        asset.lastMaintenanceDate ? new Date(asset.lastMaintenanceDate).toISOString() : "",
      ]),
    ];
    const issueRows: Array<Array<string | number>> = [
      [t("ملخص الصيانة المتكرر", "Recurring maintenance summary"), t("عدد الأصول", "Asset count"), t("عدد التكرار", "Occurrences")],
      ...report.recurringIssues.map((issue) => [issue.summary, issue.assetCount, issue.count]),
    ];
    const spreadsheetRow = (row: Array<string | number>) =>
      `<Row>${row.map((cell) => `<Cell><Data ss:Type="${typeof cell === "number" ? "Number" : "String"}">${escapeXml(String(cell))}</Data></Cell>`).join("")}</Row>`;
    const worksheet = (name: string, rows: Array<Array<string | number>>) =>
      `<Worksheet ss:Name="${escapeXml(name)}"><Table>${rows.map(spreadsheetRow).join("")}</Table></Worksheet>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${worksheet(t("ملخص", "Summary"), summaryRows)}
${worksheet(t("الأصول", "Assets"), assetRows)}
${worksheet(t("الصيانة المتكررة", "Recurring maintenance"), issueRows)}
</Workbook>`;
    downloadReportFile(xml, "application/vnd.ms-excel;charset=utf-8", "itam-status-report.xls");
  };

  const exportHtml = () => {
    if (!report || !ticketStatus || !deviceStatus) return;
    const rows = [
      [t("إجمالي الأصول", "Total assets"), report.totalAssets],
      [t("أصول لها صيانة", "Assets with maintenance"), report.assetsWithMaintenance],
      [t("أصول بدون صيانة", "Assets without maintenance"), report.assetsWithoutMaintenance],
      [t("تذاكر مفتوحة", "Open tickets"), ticketStatus.open],
      [t("تذاكر قيد التنفيذ", "In-progress tickets"), ticketStatus.inProgress],
      [t("تذاكر بانتظار المستخدم", "Tickets waiting for user"), ticketStatus.waitingUser],
      [t("أجهزة Agent متصلة", "Agents online"), deviceStatus.online],
      [t("أجهزة Agent غير متصلة", "Agents offline"), deviceStatus.offline],
      [t("أجهزة Agent معطّلة", "Disabled Agents"), deviceStatus.disabled],
    ];
    const renderChart = (title: string, values: ChartValue[]) => {
      const maximum = Math.max(1, ...values.map(({ value }) => value));
      return `<section><h2>${escapeHtml(title)}</h2>${values.map(({ label, value, color }) =>
        `<div class="chart-row"><span>${escapeHtml(label)}</span><div class="track" role="img" aria-label="${escapeHtml(`${label}: ${value}`)}"><div class="bar" style="width:${(value / maximum) * 100}%;background:${color}"></div></div><b>${value}</b></div>`,
      ).join("")}</section>`;
    };
    const charts = [
      renderChart(t("حالة التذاكر الحالية", "Current ticket status"), [
        { label: t("مفتوحة", "Open"), value: ticketStatus.open, color: "#2563eb" },
        { label: t("قيد التنفيذ", "In progress"), value: ticketStatus.inProgress, color: "#f59e0b" },
        { label: t("بانتظار المستخدم", "Waiting for user"), value: ticketStatus.waitingUser, color: "#9333ea" },
      ]),
      renderChart(t("حالة أجهزة Agent الحالية", "Current Windows Agent status"), [
        { label: t("متصلة", "Online"), value: deviceStatus.online, color: "#059669" },
        { label: t("غير متصلة", "Offline"), value: deviceStatus.offline, color: "#64748b" },
        { label: t("معطّلة", "Disabled"), value: deviceStatus.disabled, color: "#dc2626" },
      ]),
    ].join("");
    const html = `<!doctype html>
<html lang="${isEnglish ? "en" : "ar"}" dir="${isEnglish ? "ltr" : "rtl"}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(t("تقرير حالة الأصول والأجهزة", "Asset and device status report"))}</title>
<style>
body{font:16px Arial,sans-serif;line-height:1.5;max-width:1100px;margin:32px auto;padding:0 20px;color:#0f172a}
h1,h2{color:#1e3a8a}.chart-row{display:grid;grid-template-columns:minmax(130px,1fr) 3fr auto;align-items:center;gap:12px;margin:12px 0}
.track{height:12px;border-radius:999px;background:#e2e8f0;overflow:hidden}.bar{height:100%;border-radius:999px}
table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid #cbd5e1;padding:8px;text-align:start}th{background:#eff6ff}
footer{margin-top:24px;color:#475569;font-size:13px}
@media(max-width:600px){.chart-row{grid-template-columns:1fr auto}.track{grid-column:1/-1;grid-row:2}}
</style>
</head>
<body>
<h1>${escapeHtml(t("تقرير حالة الأصول والأجهزة", "Asset and device status report"))}</h1>
<p>${escapeHtml(t("تاريخ إنشاء التقرير", "Generated at"))}: ${escapeHtml(new Date().toLocaleString(isEnglish ? "en-US" : "ar-EG"))}</p>
<h2>${escapeHtml(t("ملخص", "Summary"))}</h2>
<table><tbody>${rows.map(([label, value]) => `<tr><th>${escapeHtml(String(label))}</th><td>${escapeHtml(String(value))}</td></tr>`).join("")}</tbody></table>
${charts}
<h2>${escapeHtml(t("الأجهزة كثيرة الصيانة", "Devices with frequent maintenance"))}</h2>
<table><thead><tr>${[t("رقم الأصل", "Asset ID"), t("النوع والموديل", "Type and model"), t("المكان", "Location"), t("عدد الصيانات", "Maintenance count"), t("آخر صيانة", "Last maintenance")].map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead>
<tbody>${report.frequentMaintenanceAssets.map((asset) => `<tr><td>${escapeHtml(asset.assetCode)}</td><td>${escapeHtml(`${isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type]} · ${asset.modelName}`)}</td><td>${escapeHtml(asset.branch ?? asset.location)}</td><td>${asset.maintenanceCount}</td><td>${escapeHtml(formatDate(asset.lastMaintenanceDate, isEnglish))}</td></tr>`).join("")}</tbody></table>
<h2>${escapeHtml(t("ملخصات الصيانة المتكررة", "Recurring maintenance summaries"))}</h2>
<table><thead><tr>${[t("الملخص", "Summary"), t("عدد الأصول", "Asset count"), t("عدد التكرار", "Occurrences")].map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead>
<tbody>${report.recurringIssues.map((issue) => `<tr><td>${escapeHtml(issue.summary)}</td><td>${issue.assetCount}</td><td>${issue.count}</td></tr>`).join("")}</tbody></table>
<footer>${escapeHtml(t("تقرير داخلي", "Internal report"))}</footer>
</body></html>`;
    downloadReportFile(html, "text/html;charset=utf-8", "itam-status-report.html");
  };

  if (loading) return <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل التقرير...", "Loading report...")} /></div>;
  if (error) return <ErrorState description={t(error, "Could not load the device status report.")} onRetry={() => void loadReport()} />;
  if (!report) return null;

  return (
    <section className="report-page print-report space-y-6">
      <PageHeader
        title={t("تقارير الأصول والتذاكر والأجهزة", "Asset, Ticket, and Device Reports")}
        description={t("اختر القسم لعرض تقرير الأصول أو التيكتس أو الأجهزة والصيانة.", "Choose a section to view the asset, ticket, or device and maintenance report.")}
        actions={<>
          <Link to="/assets" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-center font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" data-print-hidden="true">{t("العودة إلى سجل الأصول", "Back to the asset register")}</Link>
          <Link to="/assets/maintenance" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-700 px-4 py-2 text-center font-medium text-blue-700 transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" data-print-hidden="true">
            {t("سجل الصيانات والتحركات", "Maintenance and Movement History")}
          </Link>
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 font-medium transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" data-print-hidden="true">
            {t("طباعة / PDF", "Print / PDF")}
          </button>
          <button type="button" onClick={exportCsv} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" data-print-hidden="true">
            {t("تصدير CSV", "Export CSV")}
          </button>
          <button type="button" onClick={exportExcel} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-4 py-2 font-medium text-white transition hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700" data-print-hidden="true">
            {t("تصدير Excel", "Export Excel")}
          </button>
          <button type="button" onClick={exportHtml} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 font-medium transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" data-print-hidden="true">
            {t("تصدير HTML", "Export HTML")}
          </button>
        </>}
      />
      <p className="text-sm text-slate-500">{t("تاريخ إنشاء التقرير: ", "Report generated: ")}{new Date().toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p>

      <div className="flex flex-wrap gap-2 border-b border-slate-200" role="tablist" aria-label={t("أقسام التقارير", "Report sections")}>
        {([
          ["assets", t("تقرير الأصول", "Asset report")],
          ["tickets", t("تقرير التيكتس", "Ticket report")],
          ["devices", t("تقرير الأجهزة والصيانة", "Device and maintenance report")],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            id={`report-tab-${key}`}
            type="button"
            role="tab"
            aria-selected={activeReport === key}
            aria-controls={`report-panel-${key}`}
            onClick={() => setActiveReport(key)}
            className={`min-h-11 rounded-t-lg border-b-2 px-4 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              activeReport === key
                ? "border-blue-700 text-blue-800"
                : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeReport === "assets" && (
        <section id="report-panel-assets" role="tabpanel" aria-labelledby="report-tab-assets" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ReportCard title={t("إجمالي الأصول", "Total assets")} value={report.totalAssets} isEnglish={isEnglish} />
            <ReportCard title={t("أصول لها صيانات", "Assets with maintenance")} value={report.assetsWithMaintenance} isEnglish={isEnglish} />
            <ReportCard title={t("أصول بدون صيانات مسجلة", "Assets without maintenance")} value={report.assetsWithoutMaintenance} isEnglish={isEnglish} />
          </div>
          <p className="text-sm text-slate-600">{t("ملخص إجمالي سجل الأصول وحالة تسجيل الصيانة لكل أصل.", "Summary of the asset register and maintenance coverage.")}</p>
        </section>
      )}

      {activeReport === "tickets" && ticketStatus && (
        <section id="report-panel-tickets" role="tabpanel" aria-labelledby="report-tab-tickets" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <h2 className="font-semibold">{t("التقرير التفصيلي للتيكتس", "Detailed ticket report")}</h2>
              <p className="mt-1 text-sm text-slate-600">{t("اعرض الرسوم والتفاصيل وصدّر النتائج المطابقة لصلاحيات حسابك.", "View charts and ticket details, then export results within your account permissions.")}</p>
            </div>
            <button type="button" onClick={() => void openTicketReport()} disabled={ticketReportLoading} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60">
              <FileText className="h-4 w-4" aria-hidden="true" />
              {ticketReportLoading ? t("جارٍ إعداد التقرير...", "Preparing report...") : t("فتح تقرير التيكتس", "Open ticket report")}
            </button>
            {ticketReportError && <p role="alert" className="w-full rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{ticketReportError}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <ReportCard title={t("التذاكر المفتوحة", "Open tickets")} value={ticketStatus.open} isEnglish={isEnglish} />
            <ReportCard title={t("التذاكر قيد التنفيذ", "Tickets in progress")} value={ticketStatus.inProgress} isEnglish={isEnglish} />
            <ReportCard title={t("بانتظار الموظف", "Waiting for employee")} value={ticketStatus.waitingUser} isEnglish={isEnglish} />
          </div>
          <StatusChart
            title={t("حالة التيكتس", "Ticket status")}
            isEnglish={isEnglish}
            values={[
              { label: t("مفتوحة", "Open"), value: ticketStatus.open, color: "bg-blue-600" },
              { label: t("قيد التنفيذ", "In progress"), value: ticketStatus.inProgress, color: "bg-amber-500" },
              { label: t("بانتظار الموظف", "Waiting for employee"), value: ticketStatus.waitingUser, color: "bg-purple-600" },
            ]}
          />
        </section>
      )}

      {activeReport === "devices" && deviceStatus && (
        <section id="report-panel-devices" role="tabpanel" aria-labelledby="report-tab-devices" className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ReportCard title={t("إجمالي سجلات الصيانة", "Maintenance records")} value={report.totalMaintenanceRecords} isEnglish={isEnglish} />
            <ReportCard title={t("أجهزة Agent المتصلة", "Agents online")} value={deviceStatus.online} isEnglish={isEnglish} />
            <ReportCard title={t("أجهزة Agent غير المتصلة", "Agents offline")} value={deviceStatus.offline} isEnglish={isEnglish} />
            <ReportCard title={t("أجهزة Agent المعطّلة", "Disabled Agents")} value={deviceStatus.disabled} isEnglish={isEnglish} />
          </div>
          <StatusChart
            title={t("حالة الأجهزة المُدارة", "Managed device status")}
            isEnglish={isEnglish}
            values={[
              { label: t("متصلة", "Online"), value: deviceStatus.online, color: "bg-emerald-600" },
              { label: t("غير متصلة", "Offline"), value: deviceStatus.offline, color: "bg-slate-500" },
              { label: t("معطّلة", "Disabled"), value: deviceStatus.disabled, color: "bg-red-600" },
            ]}
          />
        </section>
      )}

      {activeReport === "devices" && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        {isEnglish
          ? `A device appears in the review list after ${report.frequentMaintenanceThreshold} or more maintenance records over its lifetime. This is a recommendation to review repair costs and device condition, not an automatic replacement decision. The report is based on maintenance summaries entered by users.`
          : `الجهاز يظهر في قائمة المراجعة عند تسجيل ${report.frequentMaintenanceThreshold} صيانات أو أكثر طوال عمره المسجل. هذه توصية بمراجعة تكلفة الأعطال وحالة الجهاز، وليست قرار استبدال تلقائيًا. التقرير يعتمد على ملخصات الصيانة التي يُدخلها المستخدمون.`}
      </div>}

      {activeReport === "devices" && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-xl font-semibold">{t("الأجهزة كثيرة الصيانة والتوصيات", "Devices with Frequent Maintenance and Recommendations")}</h2>
        {report.frequentMaintenanceAssets.length === 0 ? (
          <EmptyState title={t("لا توجد أجهزة وصلت إلى حد الصيانة المتكررة حاليًا", "No devices have reached the frequent-maintenance threshold.")} />
        ) : (
          <>
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 print:hidden">
            <ResizableTable storageKey="assets-report-maintenance" className="w-full min-w-[54rem] text-start text-sm">
              <thead className="sticky top-0 bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="p-3">{t("الجهاز", "Device")}</th>
                  <th scope="col" className="p-3">{t("النوع والموديل", "Type and model")}</th>
                  <th scope="col" className="p-3">{t("المكان", "Location")}</th>
                  <th scope="col" className="p-3">{t("عدد الصيانات", "Maintenance count")}</th>
                  <th scope="col" className="p-3">{t("آخر صيانة", "Last maintenance")}</th>
                  <th scope="col" className="p-3">{t("التوصية", "Recommendation")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {frequentAssetsPages.pageItems.map((asset) => (
                  <tr key={asset.id} className="align-top hover:bg-slate-50">
                    <td className="p-3 font-mono" dir="ltr">
                      <Link to={`/assets/${asset.id}`} className="font-semibold text-blue-700 hover:underline">{asset.assetCode}</Link>
                    </td>
                    <td className="p-3">{isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type]} · {asset.modelName}</td>
                    <td className="p-3">{asset.branch ?? asset.location}</td>
                    <td className="p-3 font-semibold">{asset.maintenanceCount}</td>
                    <td className="p-3">{formatDate(asset.lastMaintenanceDate, isEnglish)}</td>
                    <td className="p-3">
                      {asset.maintenanceCount >= 5
                        ? t("مراجعة عاجلة لتكلفة الإصلاح وجدوى الاستبدال.", "Urgently review repair costs and whether replacement is justified.")
                        : t("مراجعة الحالة وتكلفة الإصلاح قبل الصيانة القادمة.", "Review the condition and repair costs before the next maintenance visit.")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResizableTable>
          </div>
          <div className="mt-4 hidden overflow-x-auto print:block">
            <table className="w-full text-start text-sm">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="p-3">{t("الجهاز", "Device")}</th>
                  <th scope="col" className="p-3">{t("النوع والموديل", "Type and model")}</th>
                  <th scope="col" className="p-3">{t("المكان", "Location")}</th>
                  <th scope="col" className="p-3">{t("عدد الصيانات", "Maintenance count")}</th>
                  <th scope="col" className="p-3">{t("آخر صيانة", "Last maintenance")}</th>
                  <th scope="col" className="p-3">{t("التوصية", "Recommendation")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {report.frequentMaintenanceAssets.map((asset) => (
                  <tr key={asset.id} className="align-top">
                    <td className="p-3 font-mono" dir="ltr"><Link to={`/assets/${asset.id}`} className="font-semibold text-blue-700">{asset.assetCode}</Link></td>
                    <td className="p-3">{isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type]} · {asset.modelName}</td>
                    <td className="p-3">{asset.branch ?? asset.location}</td>
                    <td className="p-3 font-semibold">{asset.maintenanceCount}</td>
                    <td className="p-3">{formatDate(asset.lastMaintenanceDate, isEnglish)}</td>
                    <td className="p-3">{asset.maintenanceCount >= 5
                      ? t("مراجعة عاجلة لتكلفة الإصلاح وجدوى الاستبدال.", "Urgently review repair costs and whether replacement is justified.")
                      : t("مراجعة الحالة وتكلفة الإصلاح قبل الصيانة القادمة.", "Review the condition and repair costs before the next maintenance visit.")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {frequentAssetsPages.total > 0 && <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 print:hidden">
            <Pagination {...frequentAssetsPages} onPage={frequentAssetsPages.setPage} onPageSize={frequentAssetsPages.setPageSize} />
          </div>}
          </>
        )}
      </section>}

      {activeReport === "devices" && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-xl font-semibold">{t("أكثر الأعطال أو ملخصات الصيانة تكرارًا", "Most Frequent Issues or Maintenance Summaries")}</h2>
        <p className="mt-1 text-sm text-slate-600">{t("تُجمع السجلات ذات الملخص المتطابق بعد توحيد حالة الأحرف والمسافات.", "Records with matching summaries are grouped after normalizing letter case and whitespace.")}</p>
        {report.recurringIssues.length === 0 ? (
          <EmptyState title={t("لا توجد ملخصات صيانة مسجلة بعد", "No maintenance summaries have been recorded yet.")} />
        ) : (
          <>
          <ol className="mt-4 divide-y print:hidden">
            {recurringIssuesPages.pageItems.map((issue, index) => (
              <li key={`${issue.summary}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <span className="me-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-800">{(recurringIssuesPages.page - 1) * recurringIssuesPages.pageSize + index + 1}</span>
                  <span className="font-medium">{issue.summary}</span>
                  <p className="ms-9 mt-1 text-xs text-slate-600">{isEnglish ? `Reported for ${issue.assetCount} devices` : `ظهر في ${issue.assetCount} جهاز`}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-sm">{isEnglish ? `${issue.count} occurrences` : `${issue.count} مرة`}</span>
              </li>
            ))}
          </ol>
          <ol className="mt-4 hidden divide-y print:block">
            {report.recurringIssues.map((issue, index) => (
              <li key={`${issue.summary}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <span className="me-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-800">{index + 1}</span>
                  <span className="font-medium">{issue.summary}</span>
                  <p className="ms-9 mt-1 text-xs text-slate-600">{isEnglish ? `Reported for ${issue.assetCount} devices` : `ظهر في ${issue.assetCount} جهاز`}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-sm">{isEnglish ? `${issue.count} occurrences` : `${issue.count} مرة`}</span>
              </li>
            ))}
          </ol>
          {recurringIssuesPages.total > 0 && <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 print:hidden">
            <Pagination {...recurringIssuesPages} onPage={recurringIssuesPages.setPage} onPageSize={recurringIssuesPages.setPageSize} />
          </div>}
          </>
        )}
      </section>}
      <TicketReportDialog
        open={ticketReportOpen}
        onClose={() => setTicketReportOpen(false)}
        tickets={ticketRows}
        filters={[t("كل التيكتس التي يسمح بها حسابك", "All tickets visible to your account")]}
        generatedBy={t("مسؤول النظام", "System administrator")}
        isEnglish={isEnglish}
      />
    </section>
  );
}

function ReportCard({ title, value, isEnglish }: { title: string; value: number; isEnglish: boolean }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-sm text-slate-600">{title}</h2>
      <p className="mt-2 text-3xl font-bold">{value.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p>
    </article>
  );
}
