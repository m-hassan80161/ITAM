import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpCircle,
  ArrowUpDown,
  CheckCircle2,
  Download,
  HelpCircle,
  Percent,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  softwareComplianceApi,
  type SoftwareComplianceOverviewResponse,
  type SoftwareComplianceOverviewRow,
  type SoftwareCriticality,
  type SoftwarePolicyStatusFilter,
} from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { SoftwarePolicyDialog } from "../components/software/SoftwarePolicyDialog";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import {
  criticalityBadgeClass,
  criticalityLabel,
  formatCompliancePercent,
} from "../lib/softwareComplianceHelpers";

const SORT_OPTIONS = [
  { value: "name", ar: "اسم البرنامج", en: "Software name" },
  { value: "criticality", ar: "الأهمية", en: "Criticality" },
  { value: "installed", ar: "الأجهزة المثبتة", en: "Installed devices" },
  { value: "compliant", ar: "المتوافقة", en: "Compliant" },
  { value: "critical", ar: "الحرجة", en: "Critical" },
  { value: "outdated", ar: "المتأخرة", en: "Update required" },
  { value: "compliancePercent", ar: "نسبة التوافق", en: "Compliance %" },
];

/** Stable identity for the empty category list (keeps the dialog props stable). */
const EMPTY_CATEGORIES: string[] = [];

export function SoftwareCompliance() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => (isEnglish ? english : arabic);
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission("software.policies.create");

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [criticality, setCriticality] = useState<SoftwareCriticality | "">("");
  const [status, setStatus] = useState<SoftwarePolicyStatusFilter>("ENABLED");
  const [sortBy, setSortBy] = useState("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [data, setData] = useState<SoftwareComplianceOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);

  const filterKey = `${search.trim()}|${category}|${criticality}|${status}|${sortBy}|${sortDir}`;
  const pagination = usePagination<SoftwareComplianceOverviewRow>([], {
    storageKey: "software-compliance-overview",
    defaultSize: 10,
    serverSide: true,
    total: data?.pagination.total ?? 0,
    resetKey: filterKey,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await softwareComplianceApi.overview({
        search: search.trim() || undefined,
        category: category || undefined,
        criticality: criticality || undefined,
        status,
        sortBy,
        sortDir,
        page: pagination.page,
        pageSize: pagination.pageSize,
      });
      setData(response.data);
    } catch {
      setError(t("تعذر تحميل بيانات توافق البرامج.", "Unable to load software compliance data."));
    } finally {
      setLoading(false);
    }
  }, [search, category, criticality, status, sortBy, sortDir, pagination.page, pagination.pageSize, isEnglish]);

  useEffect(() => {
    void load();
  }, [load, retry]);

  const summary = data?.summary;
  const categories = useMemo(() => data?.categories ?? EMPTY_CATEGORIES, [data?.categories]);
  const cards = useMemo(
    () => [
      {
        key: "policies",
        label: t("سياسات البرامج المُدارة", "Managed software policies"),
        value: summary ? `${summary.activePolicies} / ${summary.totalPolicies}` : "—",
        hint: t("نشطة / إجمالي", "active / total"),
        icon: ShieldCheck,
        tone: "text-indigo-700 bg-indigo-50",
      },
      {
        key: "compliant",
        label: t("نتائج متوافقة", "Compliant results"),
        value: summary?.compliantDevices ?? "—",
        hint: t("برنامج × جهاز", "software × device"),
        icon: CheckCircle2,
        tone: "text-green-700 bg-green-50",
      },
      {
        key: "critical",
        label: t("برامج إلزامية مفقودة", "Mandatory software missing"),
        value: summary?.criticalDevices ?? "—",
        hint: t("حرج", "critical"),
        icon: AlertTriangle,
        tone: "text-red-700 bg-red-50",
      },
      {
        key: "outdated",
        label: t("تحتاج تحديثًا", "Update required"),
        value: summary?.updateRequiredDevices ?? "—",
        hint: t("إصدار أقدم من المعتمد", "older than approved"),
        icon: ArrowUpCircle,
        tone: "text-orange-700 bg-orange-50",
      },
      {
        key: "unknown",
        label: t("جرد غير معروف", "Unknown inventory"),
        value: summary?.unknownDevices ?? "—",
        hint: t("لم يُجمع أو قديم", "never collected or stale"),
        icon: HelpCircle,
        tone: "text-slate-700 bg-slate-100",
      },
      {
        key: "percent",
        label: t("نسبة التوافق الإجمالية", "Overall compliance"),
        value: formatCompliancePercent(summary?.compliancePercent ?? null, isEnglish),
        hint: t("دون احتساب غير المعروف والمستثنى", "excluding unknown and exempt"),
        icon: Percent,
        tone: "text-blue-700 bg-blue-50",
      },
    ],
    [summary, isEnglish],
  );

  const resetPage = () => pagination.setPage(1);

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title={t("إدارة توافق البرامج", "Software Compliance Management")}
        description={t(
          "حدد البرامج الإلزامية والإصدار المعتمد وقارنها مع جرد Windows Agent لكل جهاز.",
          "Define mandatory software and approved versions, then compare them with the Windows Agent inventory of every device.",
        )}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/software/compliance/report"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {t("تقرير وتصدير", "Report & export")}
            </Link>
            {canCreate && (
              <button
                type="button"
                onClick={() => setDialogOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("سياسة برنامج جديدة", "New software policy")}
              </button>
            )}
          </div>
        }
      />

      {error && <ErrorState description={error} onRetry={() => setRetry((current) => current + 1)} />}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <article key={card.key} className="ui-card flex items-center gap-3 p-4">
              <span className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.tone}`}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm text-slate-600">{card.label}</p>
                <p className="text-xl font-bold text-slate-900" dir="ltr">{card.value}</p>
                <p className="truncate text-xs text-slate-500">{card.hint}</p>
              </div>
            </article>
          );
        })}
      </div>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-6">
        <label className="relative block xl:col-span-2">
          <Search className="ui-inline-start-icon h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              resetPage();
            }}
            placeholder={t("ابحث باسم البرنامج أو الناشر", "Search by software or publisher")}
            aria-label={t("البحث في سياسات البرامج", "Search software policies")}
            className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-start"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-700">{t("الفئة", "Category")}</span>
          <select
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              resetPage();
            }}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
          >
            <option value="">{t("كل الفئات", "All categories")}</option>
            {categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-700">{t("الأهمية", "Criticality")}</span>
          <select
            value={criticality}
            onChange={(event) => {
              setCriticality(event.target.value as SoftwareCriticality | "");
              resetPage();
            }}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
          >
            <option value="">{t("كل المستويات", "All levels")}</option>
            <option value="CRITICAL">{t("حرجة", "Critical")}</option>
            <option value="HIGH">{t("عالية", "High")}</option>
            <option value="MEDIUM">{t("متوسطة", "Medium")}</option>
            <option value="LOW">{t("منخفضة", "Low")}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-700">{t("الحالة", "Status")}</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as SoftwarePolicyStatusFilter);
              resetPage();
            }}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
          >
            <option value="ENABLED">{t("مفعّلة", "Enabled")}</option>
            <option value="DISABLED">{t("معطّلة", "Disabled")}</option>
            <option value="ALL">{t("الكل", "All")}</option>
          </select>
        </label>
        <div className="flex items-end gap-1">
          <label className="block flex-1">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("الترتيب", "Sort by")}</span>
            <select
              value={sortBy}
              onChange={(event) => {
                setSortBy(event.target.value);
                resetPage();
              }}
              className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{isEnglish ? option.en : option.ar}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setSortDir((current) => (current === "asc" ? "desc" : "asc"))}
            aria-label={sortDir === "asc" ? t("ترتيب تنازلي", "Sort descending") : t("ترتيب تصاعدي", "Sort ascending")}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>


      {loading && !data ? (
        <div className="ui-card p-4 sm:p-5"><Skeleton label={t("جارٍ تحميل سياسات البرامج...", "Loading software policies...")} /></div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            {(data?.data.length ?? 0) === 0 ? (
              <EmptyState
                title={search || category || criticality
                  ? t("لا توجد سياسات مطابقة", "No matching policies")
                  : t("لا توجد سياسات برامج بعد", "No software policies yet")}
                description={canCreate
                  ? t("أنشئ سياسة برنامج لتحديد الإصدار المعتمد ومتابعة التوافق.", "Create a software policy to define the approved version and track compliance.")
                  : undefined}
              />
            ) : (
              <ResizableTable storageKey="software-compliance" className="w-full min-w-[900px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t("البرنامج", "Software")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المعتمد", "Approved version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الأجهزة المثبتة", "Installed devices")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("متوافق", "Compliant")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("حرج", "Critical")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("يتطلب تحديثًا", "Update required")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.data ?? []).map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/software/compliance/${row.id}`} className="font-semibold text-blue-700 hover:underline">
                            {row.name}
                          </Link>
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${criticalityBadgeClass(row.criticality)}`}>
                            {criticalityLabel(row.criticality, isEnglish)}
                          </span>
                          {row.isMandatory && (
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                              {t("إلزامي", "Mandatory")}
                            </span>
                          )}
                          {!row.isActive && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {t("معطّلة", "Disabled")}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {[row.publisher, row.category].filter(Boolean).join(" · ") || "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3" dir="ltr">{row.approvedVersion ?? row.minimumVersion ?? "—"}</td>
                      <td className="px-4 py-3" dir="ltr">{row.evaluated ? row.installedDevices : "—"}</td>
                      <td className="px-4 py-3 font-semibold text-green-700" dir="ltr">{row.evaluated ? row.counts.compliant : "—"}</td>
                      <td className="px-4 py-3 font-semibold text-red-700" dir="ltr">{row.evaluated ? row.counts.critical : "—"}</td>
                      <td className="px-4 py-3 font-semibold text-orange-700" dir="ltr">{row.evaluated ? row.counts.outdated : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            )}
          </div>
          <Pagination
            page={pagination.page}
            pageCount={pagination.pageCount}
            pageSize={pagination.pageSize}
            total={pagination.total}
            from={pagination.from}
            to={pagination.to}
            onPage={pagination.setPage}
            onPageSize={pagination.setPageSize}
            sizes={[10, 20, 30, 50]}
          />
        </div>
      )}

      <SoftwarePolicyDialog
        open={dialogOpen}
        policy={null}
        categories={categories}
        onClose={() => setDialogOpen(false)}
        onSaved={() => {
          setDialogOpen(false);
          setRetry((current) => current + 1);
        }}
      />
    </section>
  );
}

