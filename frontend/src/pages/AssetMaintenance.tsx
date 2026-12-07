import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AssetMaintenanceReportAsset, TrackedAsset, assetsApi } from "../lib/api";
import { BarcodeCameraScanner } from "../components/BarcodeCameraScanner";
import { AssetMaintenanceReportDialog } from "../components/AssetMaintenanceReportDialog";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { FileText } from "lucide-react";

function formatDate(value: string, isEnglish: boolean) {
  return new Date(value).toLocaleString(isEnglish ? "en-US" : "ar-EG");
}

export function AssetMaintenance() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [assets, setAssets] = useState<TrackedAsset[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportAssets, setReportAssets] = useState<AssetMaintenanceReportAsset[]>([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reportRetry, setReportRetry] = useState(0);
  const pagination = usePagination(assets, {
    storageKey: "asset-maintenance",
    defaultSize: 10,
    resetKey: search,
    queryKey: "maintenanceAssets",
  });
  const updateSearch = (value: string) => {
    if (value === search) return;
    setSearch(value);
    setLoading(true);
    setError("");
  };
  const openReport = () => {
    setReportAssets([]);
    setReportError("");
    setReportLoading(true);
    setReportOpen(true);
  };

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      assetsApi.maintenanceTimeline(search)
        .then(({ data }) => {
          if (active) setAssets(data);
        })
        .catch(() => {
          if (active) setError("تعذر تحميل سجل الصيانات والتحركات.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [retry, search]);

  useEffect(() => {
    if (!reportOpen) return;
    let active = true;
    setReportAssets([]);
    setReportError("");
    setReportLoading(true);

    const loadReport = async () => {
      const pageSize = 100;
      const firstPage = await assetsApi.maintenanceReport(search, 0, pageSize);
      const reportResults = [...firstPage.data.data];
      for (let offset = pageSize; offset < firstPage.data.total; offset += pageSize * 4) {
        const pageCount = Math.min(4, Math.ceil((firstPage.data.total - offset) / pageSize));
        const pages = await Promise.all(
          Array.from({ length: pageCount }, (_, index) =>
            assetsApi.maintenanceReport(search, offset + index * pageSize, pageSize),
          ),
        );
        pages.forEach(({ data }) => reportResults.push(...data.data));
      }
      if (active) setReportAssets(reportResults);
    };

    void loadReport()
      .catch(() => {
        if (active) {
          setReportError(isEnglish ? "Could not load all report data." : "تعذر تحميل بيانات التقرير بالكامل.");
        }
      })
      .finally(() => {
        if (active) setReportLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isEnglish, reportOpen, reportRetry, search]);

  return (
    <section className="space-y-6">
      <PageHeader
        title={t("الصيانات وتحركات الأجهزة", "Device Maintenance and Movement")}
        description={t("ابحث برقم الباركود أو الرقم التسلسلي أو الموديل لعرض تاريخ الجهاز.", "Search by barcode, serial number, or model to view a device's history.")}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openReport}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-2 text-center font-medium text-white transition hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {t("تقرير", "Report")}
            </button>
            <Link to="/assets" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-center font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("العودة إلى سجل الأصول", "Back to the asset register")}</Link>
          </div>
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <label className="block text-sm font-medium">
          {t("بحث عن جهاز", "Search for a device")}
          <input
            type="search"
            value={search}
            onChange={(event) => updateSearch(event.target.value)}
            maxLength={200}
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder={t("امسح الباركود أو اكتب الرقم التسلسلي أو الموديل", "Scan a barcode or enter a serial number or model")}
          />
        </label>
        <div className="mt-2"><BarcodeCameraScanner onDetected={updateSearch} /></div>
      </div>

      {error && <ErrorState description={isEnglish ? "Could not load maintenance and movement history." : error} onRetry={() => setRetry((current) => current + 1)} />}
      {loading ? <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل سجل الصيانات والتحركات...", "Loading maintenance and movement history...")} /></div> : assets.length === 0 ? (
        <EmptyState title={t("لا توجد أجهزة مطابقة للبحث", "No matching devices found")} description={t("جرّب تغيير كلمات البحث أو امسحها لعرض جميع النتائج.", "Try changing or clearing your search to see all results.")} />
      ) : (
        <div className="space-y-4">
          {pagination.pageItems.map((asset) => (
            <article key={asset.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Link to={`/assets/${asset.id}`} className="font-mono text-lg font-semibold text-blue-700 hover:underline" dir="ltr">{asset.assetCode}</Link>
                  <h2 className="mt-1 text-xl font-semibold">{asset.modelName}</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {t("الفرع: ", "Branch: ")}{asset.branch ?? asset.location}
                    {asset.department ? ` · ${t("الإدارة: ", "Department: ")}${asset.department}` : ""}
                    {asset.employee ? <> · {t("الموظف: ", "Employee: ")}{asset.employee.name}{asset.employee.email ? <> (<span dir="ltr">{asset.employee.email}</span>)</> : ""}</> : ""}
                  </p>
                </div>
                <Link to={`/assets/${asset.id}`} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-700 px-3 py-2 text-center text-sm text-blue-700 transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("عرض تفاصيل الجهاز", "View device details")}</Link>
              </header>
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                <section>
                  <h3 className="mb-2 font-semibold">{t("آخر صيانتين", "Latest maintenance records")}</h3>
                  {!asset.maintenance?.length ? <p className="text-sm text-slate-500">{t("لا توجد صيانات مسجلة.", "No maintenance records.")}</p> : (
                    <ul className="space-y-2">
                      {asset.maintenance.slice(0, 2).map((record) => (
                        <li key={record.id} className="border-s-2 border-emerald-200 ps-3 text-sm">
                          <p className="font-medium">{record.summary}</p>
                          <p className="mt-1 text-xs text-slate-500">{formatDate(record.maintenanceDate, isEnglish)} · {record.createdByName}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section>
                  <h3 className="mb-2 font-semibold">{t("آخر حركتين", "Latest movements")}</h3>
                  {!asset.locationHistory?.length ? <p className="text-sm text-slate-500">{t("لا توجد تحركات مسجلة.", "No movement records.")}</p> : (
                    <ul className="space-y-2">
                      {asset.locationHistory.slice(0, 2).map((change) => (
                        <li key={change.id} className="border-s-2 border-blue-200 ps-3 text-sm">
                          <p>{change.fromLocation ? `${t("من", "From")} ${change.fromLocation} ${t("إلى", "to")} ${change.toLocation}` : `${t("تم تسجيل الجهاز في", "Device registered at")} ${change.toLocation}`}</p>
                          <p className="mt-1 text-xs text-slate-500">{formatDate(change.changedAt, isEnglish)} · {change.changedByName}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
              <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">{t("يتم عرض أحدث حركتين وأحدث صيانتين فقط هنا؛ باقي السجل في تفاصيل الجهاز.", "Only the two latest movements and maintenance records are shown here. View the device details for the full history.")}</p>
            </article>
          ))}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <Pagination {...pagination} onPage={pagination.setPage} onPageSize={pagination.setPageSize} />
          </div>
        </div>
      )}
      <AssetMaintenanceReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        assets={reportAssets}
        search={search}
        isEnglish={isEnglish}
        loading={reportLoading}
        error={reportError}
        onRetry={() => setReportRetry((current) => current + 1)}
      />
    </section>
  );
}
