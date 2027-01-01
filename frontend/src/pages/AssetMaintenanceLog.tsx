import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, ExternalLink, RotateCcw } from "lucide-react";
import { AssetMaintenanceLogRecord, assetsApi } from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { MaintenanceDatePreset, maintenanceDateRange } from "../lib/maintenanceDateRanges";

const DATE_PRESETS: Array<[MaintenanceDatePreset, string, string]> = [
  ["all", "كل الفترات", "All time"],
  ["today", "اليوم", "Today"],
  ["last7", "آخر 7 أيام", "Last 7 days"],
  ["last30", "آخر شهر", "Last 30 days"],
  ["lastYear", "آخر سنة", "Last year"],
];

export function AssetMaintenanceLog() {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const [params, setParams] = useSearchParams();
  const [records, setRecords] = useState<AssetMaintenanceLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [branches, setBranches] = useState<CentralizedSelectOption[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [searchInput, setSearchInput] = useState(params.get("search") ?? "");
  const [itemNameInput, setItemNameInput] = useState(params.get("itemName") ?? "");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [branchError, setBranchError] = useState("");
  const [exportError, setExportError] = useState("");
  const [retry, setRetry] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filters = useMemo(() => ({
    ...(params.get("from") ? { from: params.get("from")! } : {}),
    ...(params.get("to") ? { to: params.get("to")! } : {}),
    ...(params.get("branch") ? { branch: params.get("branch")! } : {}),
    ...(params.get("itemName") ? { itemName: params.get("itemName")! } : {}),
    ...(params.get("search") ? { search: params.get("search")! } : {}),
  }), [params]);
  const filterKey = JSON.stringify(filters);
  const pagination = usePagination(records, {
    storageKey: "maintenance-log",
    defaultSize: 25,
    resetKey: filterKey,
    total,
    serverSide: true,
    queryKey: "maintenanceLog",
    sizes: [10, 25, 50, 100],
  });
  const selectedPreset = params.get("period") || (filters.from || filters.to ? "custom" : "all");

  const updateParams = (updates: Record<string, string | null>) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      Object.entries(updates).forEach(([key, value]) => {
        if (value) next.set(key, value);
        else next.delete(key);
      });
      return next;
    }, { replace: true });
  };

  useEffect(() => {
    setSearchInput(params.get("search") ?? "");
    setItemNameInput(params.get("itemName") ?? "");
  }, [params]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const value = searchInput.trim();
      if (value === (params.get("search") ?? "")) return;
      updateParams({ search: value || null, maintenanceLogPage: null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, params]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const value = itemNameInput.trim();
      if (value === (params.get("itemName") ?? "")) return;
      updateParams({ itemName: value || null, maintenanceLogPage: null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [itemNameInput, params]);

  useEffect(() => {
    let active = true;
    setBranchesLoading(true);
    assetsApi.branches(true).then(({ data }) => {
      if (active) {
        setBranches(data.map((branch) => ({ value: branch.name, label: branch.name })));
        setBranchError("");
      }
    }).catch(() => {
      if (active) setBranchError(t("تعذر تحميل قائمة الفروع.", "Could not load the branch list."));
    }).finally(() => {
      if (active) setBranchesLoading(false);
    });
    return () => {
      active = false;
    };
  }, [retry, isEnglish]);

  const load = useCallback(() => {
    let active = true;
    setLoading(true);
    setError("");
    assetsApi.maintenanceLog({ ...filters, page: pagination.page, pageSize: pagination.pageSize })
      .then(({ data }) => {
        if (!active) return;
        setRecords(data.records);
        setTotal(data.pagination.total);
      })
      .catch(() => {
        if (active) setError(t("تعذر تحميل سجل الصيانات.", "Could not load the maintenance log."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filterKey, pagination.page, pagination.pageSize, retry, isEnglish]);

  useEffect(load, [load]);

  useEffect(() => {
    if (total > 0 && pagination.page > pagination.pageCount) pagination.setPage(pagination.pageCount);
  }, [pagination.page, pagination.pageCount, total]);

  const setFilter = (key: string, value: string) => {
    updateParams({
      [key]: value || null,
      ...(key === "from" || key === "to" ? { period: "custom" } : {}),
      maintenanceLogPage: null,
    });
  };

  const choosePreset = (preset: MaintenanceDatePreset | "custom") => {
    if (preset === "custom") {
      updateParams({ period: "custom", maintenanceLogPage: null });
      return;
    }
    const range = maintenanceDateRange(preset);
    updateParams({
      period: preset === "all" ? null : preset,
      from: range.from ?? null,
      to: range.to ?? null,
      maintenanceLogPage: null,
    });
  };

  const exportCsv = async () => {
    setExporting(true);
    setExportError("");
    try {
      const { data } = await assetsApi.exportMaintenanceLog(filters);
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = "maintenance-log.csv";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(t("تعذر تصدير سجل الصيانة.", "Could not export the maintenance log."));
    } finally {
      setExporting(false);
    }
  };

  const money = (value: string) => Number(value).toLocaleString(isEnglish ? "en-US" : "ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const date = (value: string) => new Date(value).toLocaleString(isEnglish ? "en-GB" : "ar-EG");
  const activeFilters = Boolean(filters.from || filters.to || filters.branch || filters.itemName || filters.search);
  const pendingSearch = searchInput.trim() !== (params.get("search") ?? "")
    || itemNameInput.trim() !== (params.get("itemName") ?? "");

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("سجل الصيانات", "Maintenance Log")}
        description={t("استعرض عمليات الصيانة وتكاليفها، وابحث وصدّر النتائج حسب المرشحات.", "Review maintenance operations and costs, then search and export the filtered results.")}
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void exportCsv()} disabled={!hasPermission("maintenance.export") || exporting || pendingSearch}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              <Download className="h-4 w-4" aria-hidden />
              {exporting ? t("جارٍ تجهيز التصدير...", "Preparing export...") : t("تصدير النتائج", "Export results")}
            </button>
            <Link to="/assets/maintenance" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50">
              {t("الصيانات والتحركات", "Maintenance & movements")}
            </Link>
          </div>
        }
      />

      {exportError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{exportError}</p>}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label={t("مرشحات سجل الصيانة", "Maintenance log filters")}>
        <div>
          <p className="mb-2 text-sm font-medium">{t("الفترة الزمنية", "Time period")}</p>
          <div className="flex flex-wrap gap-2">
            {DATE_PRESETS.map(([preset, ar, en]) => (
              <button key={preset} type="button" onClick={() => choosePreset(preset)} aria-pressed={selectedPreset === preset}
                className={`min-h-10 rounded-lg border px-3 text-sm font-medium ${selectedPreset === preset ? "border-indigo-700 bg-indigo-700 text-white" : "border-slate-300 bg-white hover:bg-slate-50"}`}>
                {t(ar, en)}
              </button>
            ))}
            <button type="button" onClick={() => choosePreset("custom")} aria-pressed={selectedPreset === "custom"}
              className={`min-h-10 rounded-lg border px-3 text-sm font-medium ${selectedPreset === "custom" ? "border-indigo-700 bg-indigo-700 text-white" : "border-slate-300 bg-white hover:bg-slate-50"}`}>
              {t("فترة مخصصة", "Custom range")}
            </button>
          </div>
        </div>
        {selectedPreset === "custom" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{t("من تاريخ", "From")}
              <input type="date" value={params.get("from") ?? ""} onChange={(event) => setFilter("from", event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" />
            </label>
            <label className="text-sm">{t("إلى تاريخ", "To")}
              <input type="date" value={params.get("to") ?? ""} onChange={(event) => setFilter("to", event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" />
            </label>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-medium">{t("البحث بالجهاز أو الرقم التسلسلي", "Search asset or serial number")}
            <input type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} maxLength={200}
              placeholder={t("كود الجهاز أو الموديل أو الرقم التسلسلي", "Asset code, model, or serial number")}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-start" />
          </label>
          <CentralizedSelect
            id="maintenance-log-branch"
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
            onRetry={() => setRetry((current) => current + 1)}
          />
          <label className="text-sm font-medium">{t("بند الصيانة", "Maintenance item")}
            <input type="search" value={itemNameInput} onChange={(event) => setItemNameInput(event.target.value)} maxLength={160}
              placeholder={t("ابحث باسم البند", "Search item name")}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-start" />
          </label>
          <div className="flex items-end">
            <button type="button" disabled={!activeFilters} onClick={() => {
              setSearchInput("");
              setItemNameInput("");
              updateParams({
                from: null,
                to: null,
                period: null,
                branch: null,
                itemName: null,
                search: null,
                maintenanceLogPage: null,
              });
            }} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-4 font-medium hover:bg-slate-50 disabled:opacity-50">
              <RotateCcw className="h-4 w-4" aria-hidden />{t("مسح المرشحات", "Clear filters")}
            </button>
          </div>
        </div>
      </section>

      {error && <ErrorState description={error} onRetry={() => setRetry((value) => value + 1)} />}
      {loading && records.length === 0 ? <Skeleton label={t("جارٍ تحميل سجل الصيانات...", "Loading maintenance log...")} /> : records.length === 0 && !error ? (
        <EmptyState title={t("لا توجد عمليات صيانة مطابقة", "No matching maintenance operations")} description={t("غيّر المرشحات أو امسحها لعرض عمليات أخرى.", "Change or clear the filters to see other operations.")} />
      ) : records.length > 0 ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-busy={loading}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1500px] text-start text-sm">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="px-3 py-3">{t("الجهاز", "Asset")}</th>
                  <th className="px-3 py-3">{t("الرقم التسلسلي", "Serial number")}</th>
                  <th className="px-3 py-3">{t("الفرع", "Branch")}</th>
                  <th className="px-3 py-3">{t("تاريخ الصيانة", "Maintenance date")}</th>
                  <th className="px-3 py-3">{t("البنود والكميات", "Items and quantities")}</th>
                  <th className="px-3 py-3">{t("تكلفة كل بند", "Item costs")}</th>
                  <th className="px-3 py-3">{t("العمالة", "Labor")}</th>
                  <th className="px-3 py-3">{t("الإجمالي", "Total")}</th>
                  <th className="px-3 py-3">{t("المسؤول", "Recorded by")}</th>
                  <th className="px-3 py-3">{t("الملاحظات", "Notes")}</th>
                  <th className="px-3 py-3">{t("التفاصيل", "Details")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagination.pageItems.map((record) => {
                  const serial = record.asset.serialNumber ?? record.asset.manufacturerSerialNumber;
                  const itemSummary = record.items.map((item) => `${item.itemName} (${item.quantity})`).join("، ");
                  const itemCostSummary = record.items.map((item) =>
                    `${item.itemName}: ${item.quantity} × ${money(item.unitPrice)} = ${money(item.totalPrice)}`,
                  ).join("؛ ");
                  const expanded = expandedId === record.id;
                  return (
                    <Fragment key={record.id}>
                      <tr className="align-top hover:bg-slate-50">
                        <td className="px-3 py-3">
                          <Link to={`/assets/${record.asset.id}`} className="font-medium text-blue-700 hover:underline" dir="ltr">{record.asset.assetCode}</Link>
                          <p className="mt-1 text-slate-600">{record.asset.modelName}</p>
                        </td>
                        <td className="px-3 py-3" dir="ltr">{serial || "—"}</td>
                        <td className="px-3 py-3">{record.asset.branch || "—"}</td>
                        <td className="px-3 py-3 whitespace-nowrap">{date(record.maintenanceDate)}</td>
                        <td className="px-3 py-3">{itemSummary || "—"}</td>
                        <td className="max-w-64 px-3 py-3">{itemCostSummary || "—"}</td>
                        <td className="px-3 py-3" dir="ltr">{record.costRecorded ? money(record.laborCost) : "—"}</td>
                        <td className="px-3 py-3 font-semibold" dir="ltr">{record.costRecorded ? money(record.totalCost) : "—"}</td>
                        <td className="px-3 py-3">{record.createdByName}</td>
                        <td className="max-w-64 px-3 py-3">{record.details || record.summary || "—"}</td>
                        <td className="px-3 py-3">
                          <button type="button" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : record.id)}
                            className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-300 px-3 font-medium hover:bg-slate-50">
                            {expanded ? t("إخفاء", "Hide") : t("فتح", "Open")}
                          </button>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-slate-50">
                          <td colSpan={11} className="px-4 py-4">
                            <div className="grid gap-4 md:grid-cols-2">
                              <div>
                                <h3 className="font-semibold">{t("تفاصيل عملية الصيانة", "Maintenance operation details")}</h3>
                                <p className="mt-2">{record.summary || "—"}</p>
                                <p className="mt-1 text-sm text-slate-600">{record.details || t("لا توجد ملاحظات إضافية.", "No additional notes.")}</p>
                              </div>
                              <div>
                                <h3 className="font-semibold">{t("تحليل الجهاز", "Asset analysis")}</h3>
                                <p className="mt-2">{t("نوع الجهاز: ", "Asset type: ")}{isEnglish ? record.asset.typeOption?.nameEn : record.asset.typeOption?.nameAr || "—"}</p>
                                <Link to={`/assets/${record.asset.id}`} className="mt-2 inline-flex min-h-10 items-center gap-2 font-medium text-blue-700 hover:underline">
                                  <ExternalLink className="h-4 w-4" aria-hidden />{t("فتح سجل الجهاز وتحليله", "Open asset history and analysis")}
                                </Link>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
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
            sizes={[10, 25, 50, 100]}
          />
        </section>
      ) : null}
    </div>
  );
}
