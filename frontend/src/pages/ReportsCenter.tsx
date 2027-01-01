import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { Activity, AlertTriangle, ArrowUpCircle, BarChart3, Boxes, CalendarDays, Cpu, HelpCircle, Percent, RotateCcw, ShieldCheck, Ticket as TicketIcon } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AppUser,
  AssetAnalyticsSummary,
  SoftwareComplianceOverviewResponse,
  WindowsAgentAnalyticsSummary,
  assetAnalyticsApi,
  softwareComplianceApi,
  windowsAgentApi,
} from "../lib/api";
import { LogEntry, logsApi } from "../lib/logsApi";
import { TicketAnalyticsSummary, ticketsApi } from "../lib/ticketsApi";
import { Bars, ChartCard, Donut } from "../components/analytics/Charts";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { AssetMaintenanceReportLauncher } from "../components/reports/AssetMaintenanceReportLauncher";
import { InventoryAgentReport } from "../components/reports/InventoryAgentReport";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { formatCompliancePercent } from "../lib/softwareComplianceHelpers";

const AssetAnalytics = lazy(() => import("./AssetAnalytics").then(({ AssetAnalytics: Component }) => ({ default: Component })));
const TicketAnalytics = lazy(() => import("./TicketAnalytics").then(({ TicketAnalytics: Component }) => ({ default: Component })));
const SystemLogs = lazy(() => import("./SystemLogs").then(({ SystemLogs: Component }) => ({ default: Component })));
const SoftwareComplianceReportSection = lazy(() =>
  import("../components/reports/SoftwareComplianceReportSection").then(({ SoftwareComplianceReportSection: Component }) => ({ default: Component })),
);

type ReportTab = "overview" | "assets" | "tickets" | "inventory" | "activity" | "software";
type ReportFilters = Partial<Record<"from" | "to" | "status" | "type" | "state", string>>;

const ticketStatusNames: Record<string, [string, string]> = {
  OPEN: ["مفتوحة", "Open"],
  IN_PROGRESS: ["قيد المعالجة", "In progress"],
  CLOSED: ["مغلقة", "Closed"],
};
const ticketPriorityNames: Record<string, [string, string]> = {
  LOW: ["منخفضة", "Low"],
  MEDIUM: ["متوسطة", "Medium"],
  HIGH: ["عالية", "High"],
  URGENT: ["عاجلة", "Urgent"],
};
const ticketCategoryNames: Record<string, [string, string]> = {
  HARDWARE: ["أجهزة", "Hardware"],
  SOFTWARE: ["برامج", "Software"],
  NETWORK: ["شبكة", "Network"],
  PRINTER: ["طابعة", "Printer"],
  OTHER: ["أخرى", "Other"],
};
const chartColors = ["#4f46e5", "#0891b2", "#16a34a", "#d97706", "#db2777", "#7c3aed", "#475569", "#ea580c"];

function translatedLabel(
  key: string,
  labels: Record<string, [string, string]>,
  isEnglish: boolean,
) {
  const pair = labels[key];
  return pair ? pair[isEnglish ? 1 : 0] : key;
}

function formattedDate(value: string, isEnglish: boolean) {
  return new Date(value).toLocaleString(isEnglish ? "en-GB" : "ar-EG");
}

function numberLabel(value: number, isEnglish: boolean) {
  return value.toLocaleString(isEnglish ? "en-US" : "ar-EG");
}

function SummaryCard({
  label,
  value,
  description,
  tone,
  icon,
  onClick,
}: {
  label: string;
  value: string | number;
  description: string;
  tone: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group min-h-32 rounded-xl border border-slate-200 bg-white p-4 text-start shadow-sm transition hover:border-indigo-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 sm:p-5"
    >
      <span className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-slate-600">{label}</span>
        <span className={`rounded-lg bg-slate-50 p-2 ${tone}`}>{icon}</span>
      </span>
      <span className={`mt-3 block text-3xl font-bold ${tone}`} dir="auto">{value}</span>
      <span className="mt-1 block text-xs text-slate-500">{description}</span>
    </button>
  );
}

function ReportOverview({
  user: _user,
  filters,
  onNavigate,
}: {
  user: AppUser;
  filters: Pick<ReportFilters, "from" | "to">;
  onNavigate: (tab: ReportTab, filters?: ReportFilters) => void;
}) {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const { hasPermission } = usePermissions();
  const showAssets = hasPermission("reports.assets.view");
  const showTickets = hasPermission("reports.tickets.view");
  const showAgents = hasPermission("reports.inventory.view");
  const showActivity = hasPermission("reports.activity.view");
  const showSoftware = hasPermission("software.compliance.view");
  const [assets, setAssets] = useState<AssetAnalyticsSummary | null>(null);
  const [tickets, setTickets] = useState<TicketAnalyticsSummary | null>(null);
  const [agents, setAgents] = useState<WindowsAgentAnalyticsSummary | null>(null);
  const [softwareSummary, setSoftwareSummary] = useState<SoftwareComplianceOverviewResponse["summary"] | null>(null);
  const [activities, setActivities] = useState<LogEntry[]>([]);
  const [assetLoading, setAssetLoading] = useState(false);
  const [ticketLoading, setTicketLoading] = useState(false);
  const [agentLoading, setAgentLoading] = useState(false);
  const [softwareLoading, setSoftwareLoading] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [ticketError, setTicketError] = useState("");
  const [agentError, setAgentError] = useState("");
  const [softwareError, setSoftwareError] = useState("");
  const [activityError, setActivityError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    if (showAssets) {
      setAssets(null);
      setAssetLoading(true);
      setAssetError("");
      assetAnalyticsApi.summary({
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
        trendGroup: "month",
      }).then(({ data }) => {
        if (active) setAssets(data);
      }).catch(() => {
        if (active) setAssetError(t("تعذر تحميل ملخص الأصول.", "Could not load the asset summary."));
      }).finally(() => {
        if (active) setAssetLoading(false);
      });
    }

    if (showTickets) {
      setTickets(null);
      const ticketFilters = {
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
        trendGroup: "month" as const,
      };
      setTicketLoading(true);
      setTicketError("");
      ticketsApi.analyticsSummary(ticketFilters).then(({ data }) => {
        if (active) setTickets(data);
      }).catch(() => {
        if (active) setTicketError(t("تعذر تحميل ملخص التذاكر.", "Could not load the ticket summary."));
      }).finally(() => {
        if (active) setTicketLoading(false);
      });
    }
    if (showActivity) {
      setActivities([]);
      setActivityLoading(true);
      setActivityError("");
      logsApi.list({
        skip: 0,
        take: 6,
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
      }).then(({ data }) => {
        if (active) setActivities(data.data);
      }).catch(() => {
        if (active) setActivityError(t("تعذر تحميل الأنشطة المسجلة.", "Could not load recorded activities."));
      }).finally(() => {
        if (active) setActivityLoading(false);
      });
    }

    return () => {
      active = false;
    };
  }, [filters.from, filters.to, isEnglish, retry, showActivity, showAssets, showTickets]);

  useEffect(() => {
    if (!showAgents) return undefined;
    let active = true;
    setAgents(null);
    setAgentLoading(true);
    setAgentError("");
    windowsAgentApi.analytics().then(({ data }) => {
      if (active) setAgents(data);
    }).catch(() => {
      if (active) setAgentError(t("تعذر تحميل ملخص Agent والجرد.", "Could not load Agent and inventory summary."));
    }).finally(() => {
      if (active) setAgentLoading(false);
    });
    return () => {
      active = false;
    };
  }, [isEnglish, retry, showAgents]);

  // Software compliance metrics come from the existing backend summary; no
  // compliance rule is recalculated in the browser.
  useEffect(() => {
    if (!showSoftware) return undefined;
    let active = true;
    setSoftwareSummary(null);
    setSoftwareLoading(true);
    setSoftwareError("");
    softwareComplianceApi.overview({ status: "ENABLED", page: 1, pageSize: 10 })
      .then(({ data }) => {
        if (active) setSoftwareSummary(data.summary);
      })
      .catch(() => {
        if (active) setSoftwareError(t("تعذر تحميل ملخص توافق البرامج.", "Could not load the software compliance summary."));
      })
      .finally(() => {
        if (active) setSoftwareLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isEnglish, retry, showSoftware]);

  const assetCategoryData = assets?.byCategory.map((row, index) => ({
    name: isEnglish ? row.nameEn : row.nameAr,
    value: row.count,
    percent: row.percent,
    color: chartColors[index % chartColors.length],
  })) ?? [];
  const ticketStatusData = tickets?.byStatus.map((row, index) => ({
    name: translatedLabel(row.key, ticketStatusNames, isEnglish),
    value: row.count,
    percent: row.percent,
    color: chartColors[index % chartColors.length],
  })) ?? [];
  const priorityData = tickets?.byPriority.map((row) => ({
    name: translatedLabel(row.key, ticketPriorityNames, isEnglish),
    value: row.count,
  })) ?? [];
  const categoryData = tickets?.byCategory.map((row) => ({
    name: translatedLabel(row.key, ticketCategoryNames, isEnglish),
    value: row.count,
  })) ?? [];
  const trendData = tickets?.trend.map((row) => ({
    period: new Date(row.period).toLocaleDateString(isEnglish ? "en-GB" : "ar-EG", { month: "short", year: "numeric" }),
    created: row.created,
    resolved: row.resolved,
  })) ?? [];
  const branchData = assets?.byBranch.slice(0, 8).map((row) => ({
    name: row.name ?? t("غير محدد", "Unspecified"),
    value: row.count,
  })) ?? [];
  const emptyDescription = t("لا توجد بيانات للفلاتر المحددة.", "No data is available for the selected filters.");
  const refresh = () => setRetry((value) => value + 1);

  return (
    <section className="space-y-5" dir={isEnglish ? "ltr" : "rtl"}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("نظرة عامة", "Overview")}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {t("تعرض المؤشرات البيانات المسموح بها لدورك. فترة الأصول حسب تاريخ التسجيل، والتذاكر حسب الإنشاء، ومقاييس الحل حسب تاريخ الحل.", "Metrics are limited to your role. Asset filters use registration date, ticket volume uses creation date, and resolution metrics use resolution date.")}
          </p>
        </div>
        <button type="button" onClick={refresh} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50 print:hidden">
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {t("تحديث البيانات", "Refresh data")}
        </button>
      </div>

      {showAssets && (
        <section className="space-y-3">
          <h3 className="font-semibold">{t("ملخص الأصول", "Asset summary")}</h3>
          {assetError && <ErrorState description={assetError} onRetry={refresh} />}
          {assetLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>
          ) : assets ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard label={t("إجمالي الأصول", "Total assets")} value={numberLabel(assets.kpis.total, isEnglish)} description={t("حسب تاريخ التسجيل والفلاتر المحددة", "By registration date and selected filters")} tone="text-indigo-700" icon={<Boxes className="h-5 w-5" />} onClick={() => onNavigate("assets")} />
              <SummaryCard label={t("أصول مُسلَّمة", "Assigned assets")} value={numberLabel(assets.kpis.assigned.count, isEnglish)} description={`${assets.kpis.assigned.percent}% ${t("من الأصول", "of assets")}`} tone="text-blue-700" icon={<Boxes className="h-5 w-5" />} onClick={() => onNavigate("assets", { status: "ASSIGNED" })} />
              <SummaryCard label={t("أصول متاحة", "Available assets")} value={numberLabel(assets.kpis.available.count, isEnglish)} description={`${assets.kpis.available.percent}% ${t("من الأصول", "of assets")}`} tone="text-green-700" icon={<Boxes className="h-5 w-5" />} onClick={() => onNavigate("assets", { status: "AVAILABLE" })} />
              <SummaryCard label={t("أصول مُحالة للتقاعد", "Retired assets")} value={numberLabel(assets.kpis.retired.count, isEnglish)} description={t("سجلات محفوظة دون حذف", "Preserved records; nothing is deleted")} tone="text-red-700" icon={<Boxes className="h-5 w-5" />} onClick={() => onNavigate("assets", { status: "RETIRED" })} />
              <SummaryCard label={t("أصول خضعت لصيانة خلال 30 يومًا", "Assets maintained in the last 30 days")} value={numberLabel(assets.kpis.maintainedLast30Days.count, isEnglish)} description={`${assets.kpis.maintainedLast30Days.percent}% ${t("من الأصول", "of assets")}`} tone="text-amber-700" icon={<Activity className="h-5 w-5" />} onClick={() => onNavigate("assets")} />
            </div>
          ) : !assetError ? <EmptyState title={emptyDescription} /> : null}
        </section>
      )}

      {showTickets && (
        <section className="space-y-3">
          <h3 className="font-semibold">{t("ملخص التذاكر واتفاقية الخدمة", "Ticket & SLA summary")}</h3>
          {ticketError && <ErrorState description={ticketError} onRetry={refresh} />}
          {ticketLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>
          ) : tickets ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard label={t("إجمالي التذاكر", "Total tickets")} value={numberLabel(tickets.kpis.total, isEnglish)} description={t("تذاكر أُنشئت في الفترة المحددة", "Tickets created in the selected period")} tone="text-indigo-700" icon={<TicketIcon className="h-5 w-5" />} onClick={() => onNavigate("tickets")} />
              <SummaryCard label={t("مفتوحة", "Open")} value={numberLabel(tickets.kpis.open, isEnglish)} description={t("الحالة الحالية: مفتوحة", "Current status: Open")} tone="text-blue-700" icon={<TicketIcon className="h-5 w-5" />} onClick={() => onNavigate("tickets", { status: "OPEN" })} />
              <SummaryCard label={t("مغلقة", "Closed")} value={numberLabel(tickets.kpis.closed, isEnglish)} description={t("الحالة الحالية: مغلقة", "Current status: Closed")} tone="text-slate-700" icon={<TicketIcon className="h-5 w-5" />} onClick={() => onNavigate("tickets", { status: "CLOSED" })} />
              <SummaryCard label={t("قيد المعالجة", "In progress")} value={numberLabel(tickets.kpis.inProgress, isEnglish)} description={t("الحالة الحالية", "Current status")} tone="text-amber-700" icon={<TicketIcon className="h-5 w-5" />} onClick={() => onNavigate("tickets", { status: "IN_PROGRESS" })} />
              <SummaryCard label={t("متأخرة", "Overdue")} value={numberLabel(tickets.kpis.overdue, isEnglish)} description={t("حسب سياسة SLA ووقت الاستحقاق", "Based on SLA policy and due timestamps")} tone="text-red-700" icon={<ShieldCheck className="h-5 w-5" />} onClick={() => onNavigate("tickets")} />
              <SummaryCard label={t("التزام SLA للاستجابة", "Response SLA compliance")} value={tickets.performance.sla.responseCompliant.percent === null ? "—" : `${tickets.performance.sla.responseCompliant.percent}%`} description={`${numberLabel(tickets.performance.sla.responseCompliant.compliant, isEnglish)} / ${numberLabel(tickets.performance.sla.responseCompliant.total, isEnglish)} ${t("تذكرة مؤهلة", "eligible tickets")}`} tone="text-teal-700" icon={<ShieldCheck className="h-5 w-5" />} onClick={() => onNavigate("tickets")} />
              <SummaryCard label={t("التزام SLA للحل", "Resolution SLA compliance")} value={tickets.performance.sla.resolutionCompliant.percent === null ? "—" : `${tickets.performance.sla.resolutionCompliant.percent}%`} description={`${numberLabel(tickets.performance.sla.resolutionCompliant.compliant, isEnglish)} / ${numberLabel(tickets.performance.sla.resolutionCompliant.total, isEnglish)} ${t("تذكرة مؤهلة", "eligible tickets")}`} tone="text-teal-700" icon={<ShieldCheck className="h-5 w-5" />} onClick={() => onNavigate("tickets")} />
            </div>
          ) : !ticketError ? <EmptyState title={emptyDescription} /> : null}
        </section>
      )}

      {showAgents && (
        <section className="space-y-3">
          <h3 className="font-semibold">{t("اتصال Agent ومزامنة المخزون", "Agent connectivity & inventory sync")}</h3>
          {agentError && <ErrorState description={agentError} onRetry={refresh} />}
          {agentLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>
          ) : agents ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard label={t("Agents متصلة", "Agents online")} value={numberLabel(agents.online, isEnglish)} description={t("heartbeat خلال آخر 5 دقائق", "Heartbeat within the last 5 minutes")} tone="text-green-700" icon={<Cpu className="h-5 w-5" />} onClick={() => onNavigate("inventory")} />
              <SummaryCard label={t("Agents غير متصلة", "Agents offline")} value={numberLabel(agents.offline, isEnglish)} description={t("من الأجهزة المفعّلة", "Among enabled devices")} tone="text-amber-700" icon={<Cpu className="h-5 w-5" />} onClick={() => onNavigate("inventory")} />
              <SummaryCard label={t("لم تتم مزامنته مطلقًا", "Never synchronized")} value={numberLabel(agents.neverSynced, isEnglish)} description={t("لا يوجد lastInventoryAt مسجل", "No lastInventoryAt recorded")} tone="text-red-700" icon={<Cpu className="h-5 w-5" />} onClick={() => onNavigate("inventory")} />
              <SummaryCard label={t("مزامنة آخر 24 ساعة", "Synced in the last 24 hours")} value={numberLabel(agents.syncedWithin24Hours, isEnglish)} description={t("نافذة متحركة؛ ليست تصنيفًا للتقادم", "Rolling window; not a stale-data classification")} tone="text-indigo-700" icon={<Cpu className="h-5 w-5" />} onClick={() => onNavigate("inventory")} />
            </div>
          ) : !agentError ? <EmptyState title={emptyDescription} /> : null}
        </section>
      )}

      {showSoftware && (
        <section className="space-y-3">
          <h3 className="font-semibold">{t("توافق البرامج", "Software compliance")}</h3>
          <p className="text-sm text-slate-600">
            {t(
              "مقارنة جرد كل جهاز بالبرامج المطلوبة والإصدارات المعتمدة. القيم نتائج تقييم (برنامج × جهاز) محسوبة على الخادم.",
              "Every device inventory is compared with the required software and approved versions. Values are server-side evaluation results (software × device).",
            )}
          </p>
          {softwareError && <ErrorState description={softwareError} onRetry={refresh} />}
          {softwareLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>
          ) : softwareSummary ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard label={t("نسبة التوافق الإجمالية", "Overall compliance rate")} value={formatCompliancePercent(softwareSummary.compliancePercent, isEnglish)} description={t("دون احتساب غير المعروف والمستثنى", "Excluding unknown and exempt results")} tone="text-blue-700" icon={<Percent className="h-5 w-5" />} onClick={() => onNavigate("software")} />
              <SummaryCard label={t("أجهزة حرجة", "Critical devices")} value={numberLabel(softwareSummary.criticalDevices, isEnglish)} description={t("برنامج إلزامي مفقود (برنامج × جهاز)", "Mandatory software missing (software × device)")} tone="text-red-700" icon={<AlertTriangle className="h-5 w-5" />} onClick={() => onNavigate("software", { state: "CRITICAL" })} />
              <SummaryCard label={t("تتطلب تحديثًا", "Update required")} value={numberLabel(softwareSummary.updateRequiredDevices, isEnglish)} description={t("إصدار مثبت أقدم من المعتمد", "Installed version below the approved version")} tone="text-orange-700" icon={<ArrowUpCircle className="h-5 w-5" />} onClick={() => onNavigate("software", { state: "ERROR" })} />
              <SummaryCard label={t("غير معروف", "Unknown")} value={numberLabel(softwareSummary.unknownDevices, isEnglish)} description={t("جرد غير متوفر أو قديم لا يُحتسب كمتوافق", "No or stale inventory; never counted as compliant")} tone="text-slate-700" icon={<HelpCircle className="h-5 w-5" />} onClick={() => onNavigate("software", { state: "UNKNOWN" })} />
            </div>
          ) : !softwareError ? <EmptyState title={emptyDescription} /> : null}
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {showAssets && (
          <>
            <ChartCard title={t("الأصول حسب الفئة", "Assets by category")} empty={assetCategoryData.length === 0 && !assetLoading}>
              {assetLoading ? <Skeleton className="h-56" /> : <Donut data={assetCategoryData} />}
            </ChartCard>
            <ChartCard title={t("الأصول حسب الفرع", "Assets by branch")} empty={branchData.length === 0 && !assetLoading}>
              {assetLoading ? <Skeleton className="h-56" /> : <Bars data={branchData} horizontal color="#0891b2" />}
            </ChartCard>
          </>
        )}
        {showTickets && (
          <>
            <ChartCard title={t("التذاكر حسب الحالة", "Tickets by status")} empty={ticketStatusData.length === 0 && !ticketLoading}>
              {ticketLoading ? <Skeleton className="h-56" /> : <Donut data={ticketStatusData} />}
            </ChartCard>
            <ChartCard title={t("التذاكر حسب الأولوية", "Tickets by priority")} empty={priorityData.length === 0 && !ticketLoading}>
              {ticketLoading ? <Skeleton className="h-56" /> : <Bars data={priorityData} color="#d97706" />}
            </ChartCard>
            <ChartCard title={t("التذاكر حسب التصنيف", "Tickets by category")} empty={categoryData.length === 0 && !ticketLoading}>
              {ticketLoading ? <Skeleton className="h-56" /> : <Bars data={categoryData} horizontal color="#6366f1" />}
            </ChartCard>
            <ChartCard title={t("التذاكر المنشأة مقابل المحلولة", "Tickets created vs resolved")} empty={trendData.length === 0 && !ticketLoading}>
              {ticketLoading ? <Skeleton className="h-56" /> : <div className="h-64" dir="ltr"><ResponsiveContainer><LineChart data={trendData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="period" /><YAxis allowDecimals={false} /><Tooltip /><Line type="monotone" dataKey="created" name={t("تم إنشاؤها", "Created")} stroke="#2563eb" isAnimationActive={false} /><Line type="monotone" dataKey="resolved" name={t("تم حلها", "Resolved")} stroke="#16a34a" isAnimationActive={false} /></LineChart></ResponsiveContainer></div>}
            </ChartCard>
          </>
        )}
      </div>

      {showActivity && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{t("أحدث الأنشطة المسجلة", "Recent recorded activities")}</h3>
            <button type="button" onClick={() => onNavigate("activity")} className="min-h-10 rounded-lg px-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">{t("عرض سجل النشاط", "Open activity log")}</button>
          </div>
          {activityLoading ? <Skeleton className="h-36" /> : activityError ? (
            <ErrorState description={activityError} onRetry={refresh} />
          ) : activities.length === 0 ? (
            <EmptyState title={t("لا توجد أنشطة مسجلة في الفترة.", "No activities recorded in this period.")} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {activities.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
                  <span className="min-w-0 flex-1">{entry.message}</span>
                  <span className="shrink-0 text-xs text-slate-500">{formattedDate(entry.timestamp, isEnglish)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

    </section>
  );
}

function ReportsContentLoading({ isEnglish }: { isEnglish: boolean }) {
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <Skeleton className="h-12" label={isEnglish ? "Loading report section..." : "جارٍ تحميل قسم التقارير..."} />
      <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
    </div>
  );
}

export function ReportsCenter({ user }: { user: AppUser }) {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const [params, setParams] = useSearchParams();
  const { hasPermission } = usePermissions();
  const canOverview = hasPermission("reports.overview.view");
  const canAssets = hasPermission("reports.assets.view");
  const canTickets = hasPermission("reports.tickets.view");
  const canInventory = hasPermission("reports.inventory.view");
  const canActivity = hasPermission("reports.activity.view");
  const canSoftware = hasPermission("software.compliance.view");
  const allowedTabs = useMemo(() => [
    ...(canOverview ? [{ id: "overview" as const, label: t("نظرة عامة", "Overview"), icon: <BarChart3 className="h-4 w-4" /> }] : []),
    ...(canAssets ? [{ id: "assets" as const, label: t("الأصول والصيانة", "Assets"), icon: <Boxes className="h-4 w-4" /> }] : []),
    ...(canTickets ? [{ id: "tickets" as const, label: t("التذاكر", "Tickets"), icon: <TicketIcon className="h-4 w-4" /> }] : []),
    ...(canInventory ? [{ id: "inventory" as const, label: t("الجرد وAgents", "Inventory & Agents"), icon: <Cpu className="h-4 w-4" /> }] : []),
    ...(canSoftware ? [{ id: "software" as const, label: t("توافق البرامج", "Software compliance"), icon: <ShieldCheck className="h-4 w-4" /> }] : []),
    ...(canActivity ? [{ id: "activity" as const, label: t("النشاط والتدقيق", "Activity & Audit"), icon: <Activity className="h-4 w-4" /> }] : []),
  ], [canActivity, canAssets, canInventory, canOverview, canSoftware, canTickets, isEnglish]);
  const rawTab = params.get("tab") ?? allowedTabs[0]?.id ?? "overview";
  const activeTab = (allowedTabs.some((tab) => tab.id === rawTab) ? rawTab : allowedTabs[0]?.id ?? "overview") as ReportTab;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";

  useEffect(() => {
    if (rawTab === activeTab) return;
    const next = new URLSearchParams(params);
    next.set("tab", activeTab);
    setParams(next, { replace: true });
  }, [activeTab, params, rawTab, setParams]);

  const navigateToTab = (tab: ReportTab, filters: ReportFilters = {}) => {
    const next = new URLSearchParams();
    next.set("tab", tab);
    if (from) next.set("from", from);
    if (to) next.set("to", to);
    Object.entries(filters).forEach(([key, value]) => {
      if (value) next.set(key, value);
    });
    setParams(next);
  };
  const setDateFilter = (key: "from" | "to", value: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", activeTab);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const setRange = (days: number | null) => {
    const next = new URLSearchParams(params);
    next.set("tab", activeTab);
    if (days === null) {
      next.delete("from");
      next.delete("to");
    } else {
      const today = new Date();
      const start = new Date(today);
      start.setDate(today.getDate() - days + 1);
      next.set("from", start.toISOString().slice(0, 10));
      next.set("to", today.toISOString().slice(0, 10));
    }
    setParams(next, { replace: true });
  };
  const isRangeActive = (days: number | null) => {
    if (days === null) return !from && !to;
    if (!from || !to) return false;
    const today = new Date();
    const start = new Date(today);
    start.setDate(today.getDate() - days + 1);
    return from === start.toISOString().slice(0, 10) && to === today.toISOString().slice(0, 10);
  };
  const resetFilters = () => setParams({ tab: activeTab }, { replace: true });

  return (
    <div className="space-y-5 print-report" dir={isEnglish ? "ltr" : "rtl"}>
      <PageHeader
        title={t("مركز التقارير", "Reports Center")}
        description={t("لوحة موحدة للتقارير والتحليلات المتاحة حسب صلاحيات حسابك.", "A unified home for analytics available to your permissions.")}
        actions={(
          <Link to="/manager/dashboard" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50">
            {t("لوحة التشغيل", "Operations dashboard")}
          </Link>
        )}
      />

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:hidden" aria-label={t("فلاتر التقارير", "Report filters")}>
        <div className="flex flex-wrap gap-2">
          {([
            [null, t("كل الفترات", "All time")],
            [1, t("اليوم", "Today")],
            [7, t("آخر 7 أيام", "Last 7 days")],
            [30, t("آخر 30 يومًا", "Last 30 days")],
            [90, t("آخر 90 يومًا", "Last 90 days")],
          ] as Array<[number | null, string]>).map(([days, label]) => (
            <button
              key={String(days)}
              type="button"
              onClick={() => setRange(days === null ? null : Number(days))}
              className={`min-h-10 rounded-lg border px-3 text-sm ${isRangeActive(days) ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
          <label className="text-sm font-medium">
            {t("من تاريخ", "From")}
            <input type="date" value={from} onChange={(event) => setDateFilter("from", event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" />
          </label>
          <label className="text-sm font-medium">
            {t("إلى تاريخ", "To")}
            <input type="date" value={to} onChange={(event) => setDateFilter("to", event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" />
          </label>
          <button type="button" onClick={resetFilters} className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50">
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t("مسح الفلاتر", "Reset filters")}
          </button>
        </div>
        {(from || to) && (
          <p className="text-xs text-slate-600">
            <CalendarDays className="me-1 inline h-3.5 w-3.5" aria-hidden="true" />
            {t("نطاق التاريخ يُطبّق على تاريخ التسجيل للأصول، وتاريخ الإنشاء لمعظم مقاييس التذاكر، وتاريخ الحل لمقاييس أزمنة الحل.", "Date scope applies to asset registration, ticket creation for volume metrics, and ticket resolution timestamps for resolution-time metrics.")}
          </p>
        )}
      </section>

      <nav className="flex gap-2 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 print:hidden" role="tablist" aria-label={t("أقسام التقارير", "Report sections")}>
        {allowedTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => navigateToTab(tab.id)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 ${activeTab === tab.id ? "bg-indigo-700 text-white" : "text-slate-700 hover:bg-slate-100"}`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </nav>

      <Suspense fallback={<ReportsContentLoading isEnglish={isEnglish} />}>
        {activeTab === "overview" && (
          <ReportOverview
            user={user}
            filters={{ ...(from ? { from } : {}), ...(to ? { to } : {}) }}
            onNavigate={navigateToTab}
          />
        )}
        {activeTab === "assets" && canAssets && (
          <section className="space-y-4">
            <div className="flex justify-end"><AssetMaintenanceReportLauncher /></div>
            <AssetAnalytics />
          </section>
        )}
        {activeTab === "tickets" && canTickets && <TicketAnalytics user={user} />}
        {activeTab === "inventory" && canInventory && <InventoryAgentReport />}
        {activeTab === "software" && canSoftware && <SoftwareComplianceReportSection />}
        {activeTab === "activity" && canActivity && <SystemLogs />}
      </Suspense>
    </div>
  );
}

export function ReportsCenterRedirect({ tab }: { tab: ReportTab }) {
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  search.set("tab", tab);
  return <Navigate to={{ pathname: "/reports", search: `?${search.toString()}` }} replace />;
}
