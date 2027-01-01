import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  HelpCircle,
  Percent,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  softwareComplianceApi,
  type SoftwareComplianceFreshness,
  type SoftwareComplianceReportResponse,
  type SoftwareComplianceReportRow,
  type SoftwareComplianceState,
  type SoftwareCriticality,
} from "../../lib/api";
import { EmptyState, ErrorState, Skeleton } from "../Ui";
import { Pagination } from "../ui/Pagination";
import { ResizableTable } from "../ui/ResizableTable";
import { SoftwareComplianceBadge } from "../software/SoftwareComplianceBadge";
import { useLanguage } from "../../lib/locale";
import { usePermissions } from "../../lib/permissions";
import { usePagination } from "../../hooks/usePagination";
import { card } from "../analytics/Charts";
import {
  complianceReasonLabel,
  criticalityBadgeClass,
  criticalityLabel,
  formatCompliancePercent,
  freshnessLabel,
  softwareComplianceReportParams,
  type SoftwareComplianceReportFilters,
} from "../../lib/softwareComplianceHelpers";

const STATES: SoftwareComplianceState[] = ["CRITICAL", "ERROR", "UNKNOWN", "COMPLIANT", "EXEMPT"];
const CRITICALITIES: SoftwareCriticality[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const FRESHNESS: SoftwareComplianceFreshness[] = ["FRESH", "STALE", "NEVER"];

const fieldClass = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function formatDate(value: string | null, isEnglish: boolean) {
  return value ? new Date(value).toLocaleString(isEnglish ? "en-GB" : "ar-EG") : "—";
}

function Metric({
  label,
  value,
  hint,
  tone,
  icon,
  onClick,
}: {
  label: string;
  value: string | number;
  hint: string;
  tone: string;
  icon: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm text-slate-600">{label}</span>
        <span className={`rounded-lg bg-slate-50 p-1.5 ${tone}`}>{icon}</span>
      </span>
      <span className={`mt-2 block text-2xl font-bold ${tone}`} dir="ltr">{value}</span>
      <span className="mt-1 block text-xs text-slate-500">{hint}</span>
    </>
  );
  if (!onClick) return <article className={`${card} min-w-0 text-start`}>{body}</article>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${card} min-w-0 text-start transition hover:border-indigo-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700`}
    >
      {body}
    </button>
  );
}

/**
 * Software compliance report section inside the centralized Reports Center.
 *
 * Every figure comes from `GET /software-compliance/report` (or the CSV export)
 * so the compliance rules stay in one place on the backend. The section only
 * renders, filters and paginates the returned rows.
 */
export function SoftwareComplianceReportSection() {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => (isEnglish ? en : ar);
  const { hasPermission } = usePermissions();
  const canExport = hasPermission("software.compliance.export");
  // Mirrors the backend gate: the assigned user is only returned to actors who
  // may open the device inventory list.
  const canSeeAssignedUser = hasPermission("inventory.view") && hasPermission("inventory.devices.view");

  const [params, setParams] = useSearchParams();
  // URL values are validated so a hand-edited link cannot send an invalid
  // filter that the backend DTO would reject.
  const rawPolicyId = params.get("policyId") ?? "";
  const policyId = UUID_V4.test(rawPolicyId) ? rawPolicyId : "";
  const rawState = params.get("state") ?? "";
  const state = (STATES as readonly string[]).includes(rawState) ? (rawState as SoftwareComplianceState) : "";
  const rawCriticality = params.get("criticality") ?? "";
  const criticality = (CRITICALITIES as readonly string[]).includes(rawCriticality)
    ? (rawCriticality as SoftwareCriticality)
    : "";
  const rawFreshness = params.get("freshness") ?? "";
  const freshness = (FRESHNESS as readonly string[]).includes(rawFreshness)
    ? (rawFreshness as SoftwareComplianceFreshness)
    : "";
  const branch = params.get("branch") ?? "";
  const department = params.get("department") ?? "";
  const device = params.get("device") ?? "";

  const [branchInput, setBranchInput] = useState(branch);
  const [departmentInput, setDepartmentInput] = useState(department);
  const [deviceInput, setDeviceInput] = useState(device);

  const [data, setData] = useState<SoftwareComplianceReportResponse | null>(null);
  const [policies, setPolicies] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const filters = useMemo<SoftwareComplianceReportFilters>(
    () => ({ policyId, state, criticality, freshness, branch, department, device }),
    [policyId, state, criticality, freshness, branch, department, device],
  );
  const filterKey = JSON.stringify(filters);

  const pagination = usePagination<SoftwareComplianceReportRow>([], {
    storageKey: "reports-software-compliance",
    defaultSize: 10,
    serverSide: true,
    total: data?.pagination.total ?? 0,
    resetKey: filterKey,
    queryKey: "software",
  });

  const breakdown = data?.software ?? [];
  const breakdownPagination = usePagination(breakdown, {
    storageKey: "reports-software-compliance-breakdown",
    defaultSize: 10,
    syncToUrl: false,
    resetKey: filterKey,
  });

  const setFilter = useCallback((key: string, value: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }, [setParams]);

  // Free-text filters are debounced so a full evaluation is not requested on
  // every keystroke.
  useEffect(() => {
    const handle = window.setTimeout(() => {
      const nextBranch = branchInput.trim();
      const nextDepartment = departmentInput.trim();
      const nextDevice = deviceInput.trim();
      if (nextBranch === branch && nextDepartment === department && nextDevice === device) return;
      setParams((current) => {
        const next = new URLSearchParams(current);
        const apply = (key: string, value: string) => {
          if (value) next.set(key, value);
          else next.delete(key);
        };
        apply("branch", nextBranch);
        apply("department", nextDepartment);
        apply("device", nextDevice);
        return next;
      }, { replace: true });
    }, 400);
    return () => window.clearTimeout(handle);
  }, [branchInput, departmentInput, deviceInput, branch, department, device, setParams]);

  useEffect(() => {
    let active = true;
    softwareComplianceApi.policies()
      .then(({ data: response }) => {
        if (active) setPolicies(response.map((policy) => ({ id: policy.id, name: policy.name })));
      })
      .catch(() => {
        if (active) setPolicies([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await softwareComplianceApi.report(
        softwareComplianceReportParams(filters, pagination.page, pagination.pageSize),
      );
      setData(response.data);
    } catch {
      setError(t("تعذر تحميل تقرير توافق البرامج.", "Unable to load the software compliance report."));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, pagination.page, pagination.pageSize, isEnglish]);

  useEffect(() => {
    void load();
  }, [load, retry]);

  const exportCsv = async () => {
    setExporting(true);
    setExportError("");
    try {
      const { data: blob } = await softwareComplianceApi.exportReport(softwareComplianceReportParams(filters));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "software-compliance.csv";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(t("تعذر تصدير التقرير.", "Unable to export the report."));
    } finally {
      setExporting(false);
    }
  };

  const resetFilters = () => {
    setBranchInput("");
    setDepartmentInput("");
    setDeviceInput("");
    const next = new URLSearchParams(params);
    ["policyId", "state", "criticality", "freshness", "branch", "department", "device", "softwarePage"].forEach((key) =>
      next.delete(key),
    );
    setParams(next, { replace: true });
  };

  const summary = data?.summary;
  const activeFilterCount = [policyId, state, criticality, freshness, branch, department, device].filter(Boolean).length;


  return (
    <section className="space-y-5" dir={isEnglish ? "ltr" : "rtl"}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("توافق البرامج", "Software compliance")}</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            {t(
              "يقارن كل جهاز بالبرامج المطلوبة والإصدارات المعتمدة على الخادم من آخر جرد مسجل. نطاق التاريخ أعلى الصفحة لا يُطبّق على هذا القسم.",
              "Each device is compared with the required software and approved versions on the server, using its latest recorded inventory. The date range above does not apply to this section.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t("تحديث", "Refresh")}
          </button>
          {canExport && (
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={exporting}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {exporting ? t("جارٍ التصدير...", "Exporting...") : t("تصدير CSV", "Export CSV")}
            </button>
          )}
        </div>
      </header>

      {exportError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{exportError}</p>
      )}
      {error && <ErrorState description={error} onRetry={() => setRetry((value) => value + 1)} />}

      {loading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-28" />)}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <Metric
            label={t("نسبة التوافق الإجمالية", "Overall compliance")}
            value={formatCompliancePercent(summary?.compliancePercent ?? null, isEnglish)}
            hint={t("دون احتساب غير المعروف والمستثنى", "excluding unknown and exempt")}
            tone="text-blue-700"
            icon={<Percent className="h-4 w-4" />}
          />
          <Metric
            label={t("حرج", "Critical")}
            value={summary?.critical ?? "—"}
            hint={t("برنامج إلزامي مفقود", "mandatory software missing")}
            tone="text-red-700"
            icon={<AlertTriangle className="h-4 w-4" />}
            onClick={() => setFilter("state", "CRITICAL")}
          />
          <Metric
            label={t("يتطلب تحديثًا", "Update required")}
            value={summary?.outdated ?? "—"}
            hint={t("إصدار مثبت أقدم من المعتمد", "installed version below approved")}
            tone="text-orange-700"
            icon={<ArrowUpCircle className="h-4 w-4" />}
            onClick={() => setFilter("state", "ERROR")}
          />
          <Metric
            label={t("متوافق", "Compliant")}
            value={summary?.compliant ?? "—"}
            hint={t("نتائج قابلة للتقييم", "evaluable results")}
            tone="text-green-700"
            icon={<CheckCircle2 className="h-4 w-4" />}
            onClick={() => setFilter("state", "COMPLIANT")}
          />
          <Metric
            label={t("غير معروف", "Unknown")}
            value={summary?.unknown ?? "—"}
            hint={t("جرد غير متوفر أو قديم", "no inventory or stale inventory")}
            tone="text-slate-700"
            icon={<HelpCircle className="h-4 w-4" />}
            onClick={() => setFilter("state", "UNKNOWN")}
          />
          <Metric
            label={t("مستثنى", "Exempt")}
            value={summary?.exempt ?? "—"}
            hint={t("خارج النطاق أو باستثناء معتمد", "out of scope or approved exemption")}
            tone="text-slate-600"
            icon={<HelpCircle className="h-4 w-4" />}
          />
        </div>
      )}


      <section className={`${card} print:hidden`} aria-label={t("فلاتر تقرير توافق البرامج", "Software compliance report filters")}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("البرنامج", "Software")}</span>
            <select
              className={fieldClass}
              value={policyId}
              onChange={(event) => setFilter("policyId", event.target.value)}
            >
              <option value="">{t("كل البرامج", "All software")}</option>
              {policies.map((policy) => <option key={policy.id} value={policy.id}>{policy.name}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("حالة التوافق", "Compliance status")}</span>
            <select
              className={fieldClass}
              value={state}
              onChange={(event) => setFilter("state", event.target.value)}
            >
              <option value="">{t("كل الحالات", "All states")}</option>
              {STATES.map((value) => (
                <option key={value} value={value}>
                  {value === "CRITICAL" ? t("حرج", "Critical")
                    : value === "ERROR" ? t("يتطلب تحديثًا", "Update required")
                      : value === "UNKNOWN" ? t("غير معروف", "Unknown")
                        : value === "COMPLIANT" ? t("متوافق", "Compliant")
                          : t("مستثنى", "Exempt")}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("الأهمية", "Criticality")}</span>
            <select
              className={fieldClass}
              value={criticality}
              onChange={(event) => setFilter("criticality", event.target.value)}
            >
              <option value="">{t("كل المستويات", "All levels")}</option>
              {CRITICALITIES.map((value) => (
                <option key={value} value={value}>{criticalityLabel(value, isEnglish)}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("حداثة الجرد", "Inventory freshness")}</span>
            <select
              className={fieldClass}
              value={freshness}
              onChange={(event) => setFilter("freshness", event.target.value)}
            >
              <option value="">{t("الكل", "All")}</option>
              {FRESHNESS.map((value) => (
                <option key={value} value={value}>{freshnessLabel(value, isEnglish)}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("الفرع", "Branch")}</span>
            <input
              className={fieldClass}
              value={branchInput}
              onChange={(event) => setBranchInput(event.target.value)}
              placeholder={t("اسم الفرع", "Branch name")}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("الإدارة", "Department")}</span>
            <input
              className={fieldClass}
              value={departmentInput}
              onChange={(event) => setDepartmentInput(event.target.value)}
              placeholder={t("اسم الإدارة", "Department name")}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-700">{t("الجهاز", "Device")}</span>
            <span className="relative block">
              <Search className="ui-inline-start-icon h-4 w-4 text-slate-400" />
              <input
                className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-start text-sm"
                value={deviceInput}
                onChange={(event) => setDeviceInput(event.target.value)}
                placeholder={t("اسم الجهاز أو الرقم التسلسلي", "Device name or serial")}
              />
            </span>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              disabled={activeFilterCount === 0 && !branchInput && !departmentInput && !deviceInput}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {t("مسح الفلاتر", "Reset filters")}
            </button>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {t(
            "الأرقام أعلاه نتائج تقييم (برنامج × جهاز) ضمن النطاق المفلتر، ولا يُحتسب غير المعروف والمستثنى في نسبة التوافق. عتبة تقادم الجرد: ",
            "The figures above are evaluation results (software × device) in the filtered scope; unknown and exempt results are excluded from the compliance rate. Inventory staleness threshold: ",
          )}
          <b dir="ltr">{summary?.staleAfterHours ?? 168}</b>
          {t(" ساعة.", " hours.")}
        </p>
      </section>


      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <h3 className="font-semibold">{t("توزيع التوافق حسب البرنامج", "Compliance by required software")}</h3>
          <p className="text-xs text-slate-500">
            {t("عدد الأجهزة في كل حالة لكل برنامج", "Device count per state for each required software")}
          </p>
        </div>
        {loading && !data ? (
          <div className="p-4"><Skeleton label={t("جارٍ التحميل...", "Loading...")} /></div>
        ) : breakdown.length === 0 ? (
          <EmptyState title={t("لا توجد برامج مطابقة للفلاتر", "No required software matches the filters")} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <ResizableTable storageKey="reports-software-compliance-breakdown" className="w-full min-w-[820px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t("البرنامج المطلوب", "Required software")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المعتمد", "Approved version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الأهمية", "Criticality")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("متوافق", "Compliant")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("يتطلب تحديثًا", "Update required")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("مفقود", "Missing")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("غير معروف", "Unknown")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {breakdownPagination.pageItems.map((row) => (
                    <tr key={row.policyId} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/software/compliance/${row.policyId}`} className="font-medium text-blue-700 hover:underline">
                          {row.name}
                        </Link>
                        {row.isMandatory && (
                          <span className="ms-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                            {t("إلزامي", "Mandatory")}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3" dir="ltr">{row.approvedVersion ?? row.requiredVersion ?? "—"}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${criticalityBadgeClass(row.criticality)}`}>
                          {criticalityLabel(row.criticality, isEnglish)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-green-700" dir="ltr">{row.compliant}</td>
                      <td className="px-4 py-3 font-semibold text-orange-700" dir="ltr">{row.outdated}</td>
                      <td className="px-4 py-3 font-semibold text-red-700" dir="ltr">{row.missing}</td>
                      <td className="px-4 py-3 font-semibold text-slate-700" dir="ltr">{row.unknown}</td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            </div>
            <Pagination
              page={breakdownPagination.page}
              pageCount={breakdownPagination.pageCount}
              pageSize={breakdownPagination.pageSize}
              total={breakdownPagination.total}
              from={breakdownPagination.from}
              to={breakdownPagination.to}
              onPage={breakdownPagination.setPage}
              onPageSize={breakdownPagination.setPageSize}
              sizes={[10, 20, 30, 50]}
            />
          </>
        )}
      </section>


      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <h3 className="font-semibold">{t("توافق الأجهزة", "Device-level compliance")}</h3>
          <p className="text-xs text-slate-500">
            {t("الأكثر خطورة أولًا", "Most critical first")}
            {data ? ` · ${data.pagination.total.toLocaleString(isEnglish ? "en-US" : "ar-EG")} ${t("نتيجة", "results")}` : ""}
          </p>
        </div>
        {loading && !data ? (
          <div className="p-4"><Skeleton label={t("جارٍ تحميل النتائج...", "Loading results...")} /></div>
        ) : (data?.data.length ?? 0) === 0 ? (
          <EmptyState
            title={activeFilterCount > 0 ? t("لا توجد نتائج مطابقة للفلاتر", "No results match the filters") : t("لا توجد نتائج توافق بعد", "No compliance results yet")}
            description={activeFilterCount > 0
              ? t("جرّب توسيع الفلاتر أو مسحها.", "Try widening or resetting the filters.")
              : t("تظهر النتائج بعد تعريف سياسات البرامج ووصول جرد الأجهزة.", "Results appear after software policies are defined and device inventory is received.")}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <ResizableTable storageKey="reports-software-compliance-devices" className="w-full min-w-[1200px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t("الجهاز", "Device")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الرقم التسلسلي", "Serial number")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الفرع", "Branch")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإدارة", "Department")}</th>
                    {canSeeAssignedUser && (
                      <th scope="col" className="px-4 py-3 text-start">{t("المستخدم المسند", "Assigned user")}</th>
                    )}
                    <th scope="col" className="px-4 py-3 text-start">{t("البرنامج المطلوب", "Required software")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المثبت", "Installed version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المعتمد", "Approved version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("حالة التوافق", "Compliance status")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("آخر جرد", "Last inventory")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.data ?? []).map((row) => (
                    <tr key={`${row.policyId}:${row.deviceId}`} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/devices/${row.deviceId}`} className="font-medium text-blue-700 hover:underline" dir="ltr">
                          {row.computerName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600" dir="ltr">{row.serialNumber ?? "—"}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{row.branch ?? "—"}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{row.department ?? "—"}</td>
                      {canSeeAssignedUser && (
                        <td className="px-4 py-3 text-xs text-slate-700">{row.assignedUser ?? "—"}</td>
                      )}
                      <td className="px-4 py-3">
                        <Link to={`/software/compliance/${row.policyId}`} className="hover:underline">{row.policyName}</Link>
                        <p className="text-xs text-slate-500">
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${criticalityBadgeClass(row.criticality)}`}>
                            {criticalityLabel(row.criticality, isEnglish)}
                          </span>
                        </p>
                      </td>
                      <td className="px-4 py-3" dir="ltr">{row.installedVersion ?? "—"}</td>
                      <td className="px-4 py-3" dir="ltr">{row.approvedVersion ?? row.requiredVersion ?? "—"}</td>
                      <td className="px-4 py-3">
                        <SoftwareComplianceBadge state={row.state} />
                        <p className="mt-1 text-xs text-slate-500">{complianceReasonLabel(row.reason, isEnglish)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span dir="ltr">{formatDate(row.lastInventoryAt, isEnglish)}</span>
                        <p className="text-slate-500">{freshnessLabel(row.freshness, isEnglish)}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            </div>
            <Pagination
              page={pagination.page}
              pageCount={pagination.pageCount}
              pageSize={pagination.pageSize}
              total={data?.pagination.total ?? 0}
              from={pagination.from}
              to={pagination.to}
              onPage={pagination.setPage}
              onPageSize={pagination.setPageSize}
              sizes={[10, 20, 30, 50]}
            />
          </>
        )}
      </section>
    </section>
  );
}

