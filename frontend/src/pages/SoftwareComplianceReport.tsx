import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Download, Search } from "lucide-react";
import {
  softwareComplianceApi,
  type SoftwareComplianceReportRow,
  type SoftwareComplianceState,
} from "../lib/api";
import { Button, EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { SoftwareComplianceBadge } from "../components/software/SoftwareComplianceBadge";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { complianceReasonLabel } from "../lib/softwareComplianceHelpers";

const STATES: SoftwareComplianceState[] = ["CRITICAL", "ERROR", "UNKNOWN", "COMPLIANT", "EXEMPT"];

function formatDate(value: string | null, isEnglish: boolean) {
  return value ? new Date(value).toLocaleString(isEnglish ? "en-GB" : "ar-EG") : "—";
}

export function SoftwareComplianceReport() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => (isEnglish ? english : arabic);
  const { hasPermission } = usePermissions();
  const canExport = hasPermission("software.compliance.export");

  const [policyId, setPolicyId] = useState("");
  const [state, setState] = useState<SoftwareComplianceState | "">("");
  const [branch, setBranch] = useState("");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [policies, setPolicies] = useState<Array<{ id: string; name: string }>>([]);
  const [rows, setRows] = useState<SoftwareComplianceReportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const filterKey = `${policyId}|${state}|${branch.trim()}|${appliedSearch}`;
  const pagination = usePagination<SoftwareComplianceReportRow>([], {
    storageKey: "software-compliance-report",
    defaultSize: 10,
    serverSide: true,
    total,
    resetKey: filterKey,
  });

  useEffect(() => {
    softwareComplianceApi.policies()
      .then(({ data }) => setPolicies(data.map((policy) => ({ id: policy.id, name: policy.name }))))
      .catch(() => setPolicies([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await softwareComplianceApi.report({
        policyId: policyId || undefined,
        state: state || undefined,
        branch: branch.trim() || undefined,
        search: appliedSearch || undefined,
        page: pagination.page,
        pageSize: pagination.pageSize,
      });
      setRows(data.data);
      setTotal(data.pagination.total);
    } catch {
      setError(t("تعذر تحميل تقرير توافق البرامج.", "Unable to load the software compliance report."));
    } finally {
      setLoading(false);
    }
  }, [policyId, state, branch, appliedSearch, pagination.page, pagination.pageSize, isEnglish]);

  useEffect(() => { void load(); }, [load]);

  const exportCsv = async () => {
    setExporting(true);
    setExportError("");
    try {
      const { data } = await softwareComplianceApi.exportReport({
        policyId: policyId || undefined,
        state: state || undefined,
        branch: branch.trim() || undefined,
        search: appliedSearch || undefined,
      });
      const url = URL.createObjectURL(data);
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

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-5 p-3 sm:p-5 lg:p-6">
      <Link to="/software/compliance" className="inline-flex min-h-10 items-center gap-2 rounded px-2 text-sm text-blue-700 hover:bg-blue-50">
        <ArrowLeft className={`h-4 w-4 ${isEnglish ? "" : "rotate-180"}`} aria-hidden="true" />
        {t("العودة إلى توافق البرامج", "Back to software compliance")}
      </Link>
      <PageHeader
        title={t("تقرير توافق البرامج", "Software compliance report")}
        description={t(
          "اعرض الأجهزة غير المتوافقة حسب البرنامج والفرع، وصدّر كل النتائج المطابقة.",
          "Review non-compliant devices by software and branch, and export every matching row.",
        )}
        actions={
          canExport ? (
            <Button variant="primary" loading={exporting} onClick={() => void exportCsv()}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {t("تصدير CSV", "Export CSV")}
            </Button>
          ) : undefined
        }
      />

      {error && <ErrorState description={error} onRetry={() => void load()} />}
      {exportError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{exportError}</p>}

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-700">{t("البرنامج", "Software")}</span>
          <select
            value={policyId}
            onChange={(event) => { setPolicyId(event.target.value); pagination.setPage(1); }}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
          >
            <option value="">{t("كل البرامج", "All software")}</option>
            {policies.map((policy) => <option key={policy.id} value={policy.id}>{policy.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-700">{t("الحالة", "Status")}</span>
          <select
            value={state}
            onChange={(event) => { setState(event.target.value as SoftwareComplianceState | ""); pagination.setPage(1); }}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm"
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
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-700">{t("الفرع", "Branch")}</span>
          <input
            value={branch}
            onChange={(event) => { setBranch(event.target.value); pagination.setPage(1); }}
            placeholder={t("اسم الفرع", "Branch name")}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
          />
        </label>
        <label className="relative block xl:col-span-2">
          <span className="mb-1 block text-xs font-medium text-slate-700">{t("بحث", "Search")}</span>
          <Search className="ui-inline-start-icon top-[2.35rem] h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setAppliedSearch(search.trim());
                pagination.setPage(1);
              }
            }}
            onBlur={() => setAppliedSearch(search.trim())}
            placeholder={t("اسم الجهاز أو البرنامج", "Device or software name")}
            className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-start text-sm"
          />
        </label>
      </div>

      {loading && rows.length === 0 ? (
        <div className="ui-card p-4"><Skeleton label={t("جارٍ تحميل التقرير...", "Loading the report...")} /></div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            {rows.length === 0 ? (
              <EmptyState title={t("لا توجد نتائج مطابقة", "No matching results")} />
            ) : (
              <ResizableTable storageKey="software-compliance-report" className="w-full min-w-[980px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t("الجهاز", "Device")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("البرنامج", "Software")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الحالة", "Status")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المثبت", "Installed version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المطلوب", "Required version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("آخر جرد", "Last inventory")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <tr key={`${row.policyId}:${row.deviceId}`} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/devices/${row.deviceId}`} className="font-medium text-blue-700 hover:underline" dir="ltr">
                          {row.computerName}
                        </Link>
                        <p className="text-xs text-slate-500">{row.branch ?? "—"}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Link to={`/software/compliance/${row.policyId}`} className="hover:underline">{row.policyName}</Link>
                        <p className="text-xs text-slate-500">{row.category ?? "—"}</p>
                      </td>
                      <td className="px-4 py-3">
                        <SoftwareComplianceBadge state={row.state} />
                        <p className="mt-1 text-xs text-slate-500">{complianceReasonLabel(row.reason, isEnglish)}</p>
                      </td>
                      <td className="px-4 py-3" dir="ltr">{row.installedVersion ?? "—"}</td>
                      <td className="px-4 py-3" dir="ltr">{row.requiredVersion ?? "—"}</td>
                      <td className="px-4 py-3 text-xs text-slate-600" dir="ltr">{formatDate(row.lastInventoryAt, isEnglish)}</td>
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
            total={total}
            from={pagination.from}
            to={pagination.to}
            onPage={pagination.setPage}
            onPageSize={pagination.setPageSize}
            sizes={[10, 20, 30, 50]}
          />
        </div>
      )}
    </section>
  );
}

