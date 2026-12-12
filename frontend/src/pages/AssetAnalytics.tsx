import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Printer, RotateCcw, Search } from "lucide-react";
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  AssetAnalyticsFilters, AssetAnalyticsStatus, AssetAnalyticsSummary, AssetAnalyticsTable, AssetEmployee, AssetTypeOption,
  assetAnalyticsApi, assetsApi, lookupsApi,
} from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { useLanguage } from "../lib/locale";
import { getAssetTypeName } from "../lib/assetTypeLabels";
import { Bars, ChartCard, Donut, PALETTE, card, field } from "../components/analytics/Charts";
import { MaintenanceAnalytics } from "../components/analytics/MaintenanceAnalytics";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

const STATUS_COLORS: Record<AssetAnalyticsStatus, string> = { ASSIGNED: "#2563eb", AVAILABLE: "#16a34a", RETIRED: "#dc2626" };
const AGE_LABELS: Record<string, [string, string]> = {
  UNDER_1: ["أقل من سنة", "Under 1 year"], "1_TO_3": ["1–3 سنوات", "1–3 years"],
  "3_TO_5": ["3–5 سنوات", "3–5 years"], OVER_5: ["أكثر من 5 سنوات", "Over 5 years"],
};
const STATUS_LABELS: Record<AssetAnalyticsStatus, [string, string]> = {
  ASSIGNED: ["مُسلَّم لموظف", "Assigned"], AVAILABLE: ["متاح", "Available"], RETIRED: ["مُهلَك", "Retired"],
};
const FILTER_KEYS = ["from", "to", "type", "status", "branch", "department", "employeeId"] as const;
const SORTABLE = ["assetCode", "modelName", "category", "serialNumber", "status", "employee", "department", "location", "createdAt"] as const;
const PAGE_SIZE_KEY = "pageSize:asset-analytics";

export function AssetAnalytics() {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => (isEnglish ? en : ar);
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => {
    const value: AssetAnalyticsFilters = {};
    for (const key of FILTER_KEYS) {
      const raw = params.get(key);
      if (raw) (value as Record<string, string>)[key] = raw;
    }
    return value;
  }, [params]);
  const filterKey = JSON.stringify(filters);
  const view: "assets" | "maintenance" = params.get("view") === "maintenance" ? "maintenance" : "assets";
  const setView = (next: "assets" | "maintenance") => {
    const nextParams = new URLSearchParams(params);
    if (next === "maintenance") nextParams.set("view", next); else nextParams.delete("view");
    setParams(nextParams, { replace: true });
  };
  const [trendGroup, setTrendGroup] = useState<"month" | "year">("month");
  const [summary, setSummary] = useState<AssetAnalyticsSummary | null>(null);
  const [summaryError, setSummaryError] = useState("");
  const [loading, setLoading] = useState(true);
  const [types, setTypes] = useState<AssetTypeOption[]>([]);
  const [branches, setBranches] = useState<CentralizedSelectOption[]>([]);
  const [departments, setDepartments] = useState<CentralizedSelectOption[]>([]);
  const [filterOptionsLoading, setFilterOptionsLoading] = useState(true);
  const [filterOptionsError, setFilterOptionsError] = useState("");
  const [filterOptionsRetry, setFilterOptionsRetry] = useState(0);
  const [employees, setEmployees] = useState<AssetEmployee[]>([]);
  const [tab, setTab] = useState("unassigned");

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<string>("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    try { const saved = Number(localStorage.getItem(PAGE_SIZE_KEY)); if ([10, 25, 50, 100].includes(saved)) return saved; } catch { /* storage unavailable */ }
    return 25;
  });
  const [table, setTable] = useState<AssetAnalyticsTable | null>(null);
  const [tableError, setTableError] = useState("");
  const [tableLoading, setTableLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    setFilterOptionsLoading(true);
    setFilterOptionsError("");
    Promise.all([
      assetsApi.types(),
      assetsApi.branches(true),
      assetsApi.options(),
      lookupsApi.list("DEPARTMENT", true),
    ])
      .then(([typeResponse, branchResponse, optionsResponse, departmentResponse]) => {
        if (!active) return;
        setTypes(typeResponse.data);
        setBranches(branchResponse.data.map(({ name }) => ({ value: name, label: name })));
        setEmployees(optionsResponse.data.employees);
        setDepartments(departmentResponse.data.map(({ name }) => ({ value: name, label: name })));
      })
      .catch(() => {
        if (active) setFilterOptionsError(t("تعذر تحميل مرشحات التصنيفات المركزية.", "Could not load the centralized category filters."));
      })
      .finally(() => {
        if (active) setFilterOptionsLoading(false);
      });
    return () => { active = false; };
  }, [filterOptionsRetry, isEnglish]);

  useEffect(() => {
    const handle = window.setTimeout(() => setQuery(search.trim()), 350);
    return () => window.clearTimeout(handle);
  }, [search]);

  const loadSummary = useCallback(() => {
    if (view !== "assets") return;
    setLoading(true);
    setSummaryError("");
    assetAnalyticsApi.summary({ ...JSON.parse(filterKey), trendGroup })
      .then((r) => setSummary(r.data))
      .catch(() => setSummaryError(t("تعذر تحميل تحليلات الأصول.", "Could not load asset analytics.")))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, trendGroup, view]);
  useEffect(loadSummary, [loadSummary]);

  useEffect(() => { setPage(1); }, [filterKey, query, sortBy, sortDir, pageSize]);

  useEffect(() => {
    if (view !== "assets") return undefined;
    let active = true;
    setTableLoading(true);
    assetAnalyticsApi.table({ ...JSON.parse(filterKey), search: query, sortBy, sortDir, page, pageSize })
      .then((r) => { if (active) { setTable(r.data); setTableError(""); } })
      .catch(() => { if (active) setTableError(t("تعذر تحميل جدول الأصول.", "Could not load the assets table.")); })
      .finally(() => { if (active) setTableLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, query, sortBy, sortDir, page, pageSize, view]);

  const setFilter = (key: (typeof FILTER_KEYS)[number], value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  const activeFilters = Object.keys(filters).length;

  const toggleSort = (key: string) => {
    if (sortBy === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortBy(key); setSortDir("asc"); }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const response = await assetAnalyticsApi.exportCsv({ ...filters, search: query, sortBy, sortDir });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = "assets-analytics.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setTableError(t("تعذر تصدير الملف.", "Export failed."));
    } finally {
      setExporting(false);
    }
  };

  const fmtDate = (value: string) => new Date(value).toLocaleDateString("en-GB");
  const num = (value: number) => value.toLocaleString("en-US");
  const unknown = t("غير محدد", "Unspecified");

  const kpis = summary && [
    { label: t("إجمالي الأصول", "Total assets"), count: summary.kpis.total, percent: null as number | null, tone: "text-slate-900" },
    { label: t("مُسلَّمة لموظفين", "Assigned"), ...summary.kpis.assigned, tone: "text-blue-700" },
    { label: t("متاحة", "Available"), ...summary.kpis.available, tone: "text-green-700" },
    { label: t("صيانة خلال آخر 30 يومًا", "Maintained in last 30 days"), ...summary.kpis.maintainedLast30Days, tone: "text-amber-700" },
    { label: t("مُهلَكة", "Retired"), ...summary.kpis.retired, tone: "text-red-700" },
  ];

  const trendData = summary?.trend.map((row) => {
    const d = new Date(row.period);
    return { name: summary.trendGroup === "year" ? String(d.getUTCFullYear()) : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, value: row.count };
  }) ?? [];

  const assetLink = (id: string, code: string) => <Link to={`/assets/${id}`} className="font-medium text-blue-700 hover:underline" dir="ltr">{code}</Link>;
  const assetList = (items: AssetAnalyticsSummary["insights"]["unassigned"]["items"]) =>
    items.length === 0 ? <EmptyState title={t("لا توجد أصول في هذه الفئة", "No assets in this group")} /> : (
      <ul className="divide-y divide-slate-100">
        {items.map((asset) => (
          <li key={asset.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="flex items-center gap-3">{assetLink(asset.id, asset.assetCode)}<span>{asset.modelName || "—"}</span></span>
            <span className="text-slate-600">{asset.branch || asset.location || unknown} · {fmtDate(asset.createdAt)}</span>
          </li>
        ))}
      </ul>
    );

  const tabs: Array<{ id: string; label: string; count?: number; body: () => React.ReactNode }> = summary ? [
    { id: "unassigned", label: t("غير مُسلَّمة", "Unassigned"), count: summary.insights.unassigned.count, body: () => assetList(summary.insights.unassigned.items) },
    { id: "noLocation", label: t("بدون موقع", "No location"), count: summary.insights.withoutLocation.count, body: () => assetList(summary.insights.withoutLocation.items) },
    { id: "noSerial", label: t("بدون رقم تسلسلي", "No serial"), count: summary.insights.withoutSerial.count, body: () => assetList(summary.insights.withoutSerial.items) },
    {
      id: "dupes", label: t("أرقام تسلسلية مكررة", "Duplicate serials"), count: summary.insights.duplicateSerials.groups,
      body: () => summary.insights.duplicateSerials.items.length === 0 ? <EmptyState title={t("لا توجد أرقام تسلسلية مكررة", "No duplicate serial numbers")} /> : (
        <ul className="divide-y divide-slate-100">
          {summary.insights.duplicateSerials.items.map((group) => (
            <li key={group.serialNumber} className="py-2 text-sm">
              <p><b dir="ltr">{group.serialNumber}</b> — {t(`مكرر ${group.count} مرات`, `${group.count} assets`)}</p>
              <p className="mt-1 flex flex-wrap gap-3">{group.assets.map((a) => <span key={a.id}>{assetLink(a.id, a.assetCode)}</span>)}</p>
            </li>
          ))}
          {summary.insights.duplicateSerials.capped && <li className="py-2 text-xs text-slate-600">{t("تم عرض أول 200 مجموعة مكررة فقط.", "Only the first 200 duplicate groups are counted.")}</li>}
        </ul>
      ),
    },
    { id: "recent", label: t("أُضيفت مؤخرًا", "Recently added"), body: () => assetList(summary.insights.recentlyAdded.items) },
    { id: "retired", label: t("المُهلَكة", "Retired"), count: summary.insights.retired.count, body: () => assetList(summary.insights.retired.items) },
    {
      id: "moves", label: t("حركة الأصول", "Movements"), count: summary.insights.movements.count,
      body: () => summary.insights.movements.items.length === 0 ? <EmptyState title={t("لا توجد حركات", "No movements")} /> : (
        <ul className="divide-y divide-slate-100">
          {summary.insights.movements.items.map((m) => (
            <li key={m.id} className="py-2 text-sm">
              <p>{assetLink(m.assetId, m.asset.assetCode)} <span className="text-slate-600">{m.asset.modelName}</span></p>
              <p className="text-slate-700">{m.fromLocation || "—"} ← {m.toLocation}{m.toEmployeeName ? ` · ${m.toEmployeeName}` : ""}</p>
              <p className="text-xs text-slate-600">{m.changedByName} · {fmtDate(m.changedAt)}</p>
            </li>
          ))}
        </ul>
      ),
    },
    {
      id: "employees", label: t("حسب الموظف", "By employee"),
      body: () => summary.insights.byEmployee.length === 0 ? <EmptyState title={t("لا توجد أصول مُسلَّمة", "No assigned assets")} /> : (
        <ul className="divide-y divide-slate-100">
          {summary.insights.byEmployee.map((row, index) => (
            <li key={row.employee?.id ?? index} className="flex items-center justify-between py-2 text-sm">
              <span>{row.employee?.name ?? unknown}</span><b dir="ltr">{row.count}</b>
            </li>
          ))}
        </ul>
      ),
    },
  ] : [];

  const columns: Array<{ key: (typeof SORTABLE)[number]; label: string }> = [
    { key: "assetCode", label: t("كود الأصل", "Asset tag") }, { key: "modelName", label: t("الاسم / الموديل", "Name / model") },
    { key: "category", label: t("الفئة", "Category") }, { key: "serialNumber", label: t("الرقم التسلسلي", "Serial") },
    { key: "status", label: t("الحالة", "Status") }, { key: "employee", label: t("الموظف", "Employee") },
    { key: "department", label: t("الإدارة", "Department") }, { key: "location", label: t("الموقع", "Location") },
    { key: "createdAt", label: t("تاريخ التسجيل", "Registered") },
  ];

  const reportTitle = view === "maintenance" ? t("تقرير تحليلات الصيانة", "Maintenance analytics report") : t("تقرير تحليلات الأصول", "Asset analytics report");
  const filterSummary = [
    filters.from && `${t("من", "From")} ${filters.from}`,
    filters.to && `${t("إلى", "To")} ${filters.to}`,
    filters.type && `${t("الفئة", "Category")}: ${getAssetTypeName(filters.type, types.find((x) => x.id === filters.type), isEnglish)}`,
    filters.status && `${t("الحالة", "Status")}: ${t(...STATUS_LABELS[filters.status])}`,
    filters.branch && `${t("الفرع", "Branch")}: ${filters.branch}`,
    filters.department && `${t("الإدارة", "Department")}: ${filters.department}`,
    filters.employeeId && `${t("الموظف", "Employee")}: ${employees.find((x) => x.id === filters.employeeId)?.name ?? ""}`,
  ].filter(Boolean).join(" · ") || t("بدون مرشحات", "No filters");

  return (
    <div className="print-report space-y-6">
      <div className="hidden print:block">
        <h1 className="text-xl font-bold">{reportTitle}</h1>
        <p className="mt-1 text-xs">{new Date().toLocaleString("en-GB")} · {filterSummary}</p>
      </div>
      <div className="print:hidden">
        <PageHeader
          title={t("تحليلات الأصول", "Asset analytics")}
          description={view === "maintenance"
            ? t("تحليل سجلات الصيانة الفعلية. المرشحات تطبَّق على تاريخ الصيانة.", "Analysis of real maintenance records. Dates filter the maintenance date.")
            : t("مؤشرات ورسوم بيانية من سجل الأصول الفعلي. العمر محسوب من تاريخ التسجيل.", "Live indicators from the asset register. Age is measured from the registration date.")}
          actions={<>
            <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              <Printer className="h-4 w-4" aria-hidden /> {t("تصدير PDF", "Export PDF")}
            </button>
            <Link to="/assets" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">{t("سجل الأصول", "Asset register")}</Link>
          </>}
        />
        <div role="tablist" className="mt-4 inline-flex rounded-xl border border-slate-200 bg-white p-1">
          {(["assets", "maintenance"] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${view === id ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
              {id === "assets" ? t("تحليلات الأصول", "Assets") : t("تحليلات الصيانة", "Maintenance")}
            </button>
          ))}
        </div>
      </div>

      <section className={`${card} print:hidden`} aria-label={t("المرشحات", "Filters")}>
        {filterOptionsError && (
          <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <span>{filterOptionsError}</span>
            <button type="button" onClick={() => setFilterOptionsRetry((value) => value + 1)} className="font-semibold underline underline-offset-2">{t("إعادة المحاولة", "Retry")}</button>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">{t("من تاريخ", "From")}<input type="date" className={field} value={filters.from ?? ""} onChange={(e) => setFilter("from", e.target.value)} /></label>
          <label className="text-sm">{t("إلى تاريخ", "To")}<input type="date" className={field} value={filters.to ?? ""} onChange={(e) => setFilter("to", e.target.value)} /></label>
          <CentralizedSelect
            id="asset-analytics-type"
            mode="single"
            label={t("الفئة", "Category")}
            value={filters.type ?? ""}
            onChange={(value) => setFilter("type", value)}
            options={types.map((type) => ({
              value: type.id,
              label: getAssetTypeName(type.id, type, isEnglish),
              secondaryLabel: type.codePrefix,
            }))}
            placeholder={t("الكل", "All")}
            emptyMessage={t("لا توجد أنواع مطابقة.", "No matching asset types.")}
            loadingMessage={t("جارٍ تحميل أنواع الأصول...", "Loading asset types...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة النوع.", "Unable to add an asset type.")}
            requiredMessage={t("اختر نوعًا من القائمة.", "Choose a type from the list.")}
            selectedLabel={t("الأنواع المحددة", "Selected types")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            loading={filterOptionsLoading}
            error={filterOptionsError}
            onRetry={() => setFilterOptionsRetry((value) => value + 1)}
          />
          <label className="text-sm">{t("الحالة", "Status")}
            <select className={field} value={filters.status ?? ""} onChange={(e) => setFilter("status", e.target.value)}>
              <option value="">{t("الكل", "All")}</option>
              {(Object.keys(STATUS_LABELS) as AssetAnalyticsStatus[]).map((s) => <option key={s} value={s}>{t(...STATUS_LABELS[s])}</option>)}
            </select>
          </label>
          <CentralizedSelect
            id="asset-analytics-branch"
            mode="single"
            label={t("الفرع / الموقع", "Branch")}
            value={filters.branch ?? ""}
            onChange={(value) => setFilter("branch", value)}
            options={branches}
            placeholder={t("الكل", "All")}
            emptyMessage={t("لا توجد فروع مطابقة.", "No matching branches.")}
            loadingMessage={t("جارٍ تحميل الفروع...", "Loading branches...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة الفرع.", "Unable to add a branch.")}
            requiredMessage={t("اختر فرعًا من القائمة.", "Choose a branch from the list.")}
            selectedLabel={t("الفروع المحددة", "Selected branches")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            loading={filterOptionsLoading}
            error={filterOptionsError}
            onRetry={() => setFilterOptionsRetry((value) => value + 1)}
          />
          <CentralizedSelect
            id="asset-analytics-department"
            mode="single"
            label={t("الإدارة", "Department")}
            value={filters.department ?? ""}
            onChange={(value) => setFilter("department", value)}
            options={departments}
            placeholder={t("الكل", "All")}
            emptyMessage={t("لا توجد إدارات مطابقة.", "No matching departments.")}
            loadingMessage={t("جارٍ تحميل الإدارات...", "Loading departments...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة الإدارة.", "Unable to add a department.")}
            requiredMessage={t("اختر إدارة من القائمة.", "Choose a department from the list.")}
            selectedLabel={t("الإدارات المحددة", "Selected departments")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            loading={filterOptionsLoading}
            error={filterOptionsError}
            onRetry={() => setFilterOptionsRetry((value) => value + 1)}
          />
          <label className="text-sm">{t("الموظف", "Employee")}
            <select className={field} value={filters.employeeId ?? ""} onChange={(e) => setFilter("employeeId", e.target.value)}>
              <option value="">{t("الكل", "All")}</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
          <div className="flex items-end">
            <button type="button" disabled={activeFilters === 0} onClick={() => setParams(view === "maintenance" ? { view } : {}, { replace: true })}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
              <RotateCcw className="h-4 w-4" aria-hidden /> {t("إعادة ضبط المرشحات", "Reset filters")}
            </button>
          </div>
        </div>
      </section>

      {view === "maintenance" ? <MaintenanceAnalytics filters={filters} /> : summaryError ? <ErrorState description={summaryError} onRetry={loadSummary} /> : loading && !summary ? (
        <div className="space-y-4"><Skeleton /><Skeleton /><Skeleton /></div>
      ) : summary && (
        <div className={loading ? "space-y-6 opacity-70 transition-opacity" : "space-y-6"} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {kpis?.map((kpi) => (
              <div key={kpi.label} className={card}>
                <p className="text-sm text-slate-600">{kpi.label}</p>
                <p className={`mt-2 text-3xl font-bold ${kpi.tone}`} dir="ltr">{num(kpi.count)}</p>
                {kpi.percent !== null && <p className="mt-1 text-xs text-slate-600" dir="ltr">{kpi.percent}% {t("من الإجمالي", "of total")}</p>}
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
            <ChartCard title={t("الأصول حسب الفئة", "Assets by category")} empty={summary.byCategory.length === 0}>
              <Donut data={summary.byCategory.map((c, i) => ({ name: isEnglish ? c.nameEn : c.nameAr, value: c.count, percent: c.percent, color: PALETTE[i % PALETTE.length] }))} />
            </ChartCard>
            <ChartCard title={t("الأصول حسب الحالة", "Assets by status")} note={t("الحالة مشتقة: مُهلَك، مُسلَّم لموظف، أو متاح.", "Derived: retired, assigned or available.")} empty={summary.kpis.total === 0}>
              <Donut data={summary.byStatus.map((s) => ({ name: t(...STATUS_LABELS[s.key]), value: s.count, percent: s.percent, color: STATUS_COLORS[s.key] }))} />
            </ChartCard>
            <ChartCard title={t("الأصول حسب الفرع / الموقع", "Assets by branch")} empty={summary.byBranch.length === 0}>
              <Bars horizontal data={summary.byBranch.map((b) => ({ name: b.name || unknown, value: b.count }))} />
            </ChartCard>
            <ChartCard title={t("الأصول حسب الإدارة", "Assets by department")} empty={summary.byDepartment.length === 0}>
              <Bars data={summary.byDepartment.map((d) => ({ name: d.name || unknown, value: d.count }))} color="#0891b2" />
            </ChartCard>
            <ChartCard title={t("اتجاه تسجيل الأصول", "Registration trend")} empty={trendData.length === 0}>
              <div className="mb-3 flex gap-2" dir={isEnglish ? "ltr" : "rtl"}>
                {(["month", "year"] as const).map((g) => (
                  <button key={g} type="button" onClick={() => setTrendGroup(g)} aria-pressed={trendGroup === g}
                    className={`rounded-lg border px-3 py-1 text-sm ${trendGroup === g ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white"}`}>
                    {g === "month" ? t("شهري", "Monthly") : t("سنوي", "Yearly")}
                  </button>
                ))}
              </div>
              <div className="h-64">
                <ResponsiveContainer>
                  <LineChart data={trendData} margin={{ right: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis allowDecimals={false} /><Tooltip />
                    <Line type="monotone" dataKey="value" stroke="#4f46e5" strokeWidth={2} dot isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
            <ChartCard title={t("توزيع عمر الأصول", "Asset age distribution")} note={t("محسوب من تاريخ تسجيل الأصل لعدم وجود تاريخ شراء.", "Based on registration date; no purchase date is stored.")} empty={summary.kpis.total === 0}>
              <Bars data={summary.age.buckets.map((b) => ({ name: t(...AGE_LABELS[b.key]), value: b.count }))} color="#d97706" />
            </ChartCard>
          </div>

          <section className={`${card} hidden print:block`}>
            <h2 className="mb-2 font-semibold">{t("مؤشرات إدارة الأصول", "Asset management insights")}</h2>
            {tabs.map((item) => (
              <div key={item.id} className="mb-3 break-inside-avoid">
                <h3 className="text-sm font-semibold">{item.label}{item.count !== undefined && ` (${item.count})`}</h3>
                {item.body()}
              </div>
            ))}
          </section>
          <section className={`${card} print:hidden`}>
            <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-2">
              {tabs.map((item) => (
                <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}
                  className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${tab === item.id ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
                  {item.label}{item.count !== undefined && <span className="ms-1" dir="ltr">({item.count})</span>}
                </button>
              ))}
            </div>
            <div className="mt-3" role="tabpanel">{tabs.find((item) => item.id === tab)?.body()}</div>
          </section>
        </div>
      )}

      <section className={`${view === "assets" ? "" : "hidden"} rounded-xl border border-slate-200 bg-white shadow-sm print:hidden`} aria-label={t("جدول الأصول", "Assets table")}>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="font-semibold">{t("تفاصيل الأصول", "Asset details")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-slate-500" aria-hidden />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("بحث…", "Search…")}
                aria-label={t("بحث في الأصول", "Search assets")} className={`${field} ps-9 sm:w-64`} />
            </div>
            <button type="button" onClick={exportCsv} disabled={exporting}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
              <Download className="h-4 w-4" aria-hidden /> {exporting ? t("جارٍ التصدير…", "Exporting…") : t("تصدير CSV", "Export CSV")}
            </button>
          </div>
        </div>
        {tableError ? <div className="p-4"><ErrorState description={tableError} onRetry={() => setPage((p) => p)} /></div> : !table ? (
          <div className="p-4"><Skeleton /></div>
        ) : table.total === 0 ? (
          <div className="p-4"><EmptyState title={t("لا توجد أصول مطابقة", "No matching assets")} /></div>
        ) : (
          <>
            <div className={`overflow-x-auto ${tableLoading ? "opacity-70" : ""}`}>
              <table className="w-full min-w-[960px] text-sm">
                <thead className="sticky top-0 bg-slate-50 text-start">
                  <tr>
                    {columns.map((col) => (
                      <th key={col.key} className="px-3 py-2 text-start font-semibold" aria-sort={sortBy === col.key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
                        <button type="button" onClick={() => toggleSort(col.key)} className="inline-flex items-center gap-1">
                          {col.label}
                          {sortBy === col.key ? (sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />) : <ArrowUpDown className="h-3 w-3 text-slate-400" aria-hidden />}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {table.items.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">{assetLink(row.id, row.assetCode)}</td>
                      <td className="px-3 py-2">{row.modelName || "—"}</td>
                      <td className="px-3 py-2">{row.category ? (isEnglish ? row.category.nameEn : row.category.nameAr) : "—"}</td>
                      <td className="px-3 py-2" dir="ltr">{row.serialNumber || "—"}</td>
                      <td className="px-3 py-2"><span className="rounded-full px-2 py-0.5 text-xs font-medium text-white" style={{ background: STATUS_COLORS[row.status] }}>{t(...STATUS_LABELS[row.status])}</span></td>
                      <td className="px-3 py-2">{row.employee?.name ?? "—"}</td>
                      <td className="px-3 py-2">{row.department || "—"}</td>
                      <td className="px-3 py-2">{row.location || "—"}</td>
                      <td className="px-3 py-2" dir="ltr">{fmtDate(row.registeredAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={table.page} pageCount={table.pageCount} pageSize={pageSize} total={table.total}
              from={(table.page - 1) * pageSize + 1} to={Math.min(table.page * pageSize, table.total)}
              onPage={setPage}
              onPageSize={(n) => { setPageSize(n); try { localStorage.setItem(PAGE_SIZE_KEY, String(n)); } catch { /* ignore */ } }}
            />
          </>
        )}
      </section>
    </div>
  );
}
