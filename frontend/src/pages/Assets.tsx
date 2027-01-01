import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { TrackedAsset, assetsApi } from "../lib/api";
import { BarcodeCameraScanner } from "../components/BarcodeCameraScanner";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { getAssetTypeName } from "../lib/assetTypeLabels";
import { retirementReasonLabel } from "../lib/assetRetirement";
import { printAssetLabels } from "../lib/assetPrinting";

export function Assets() {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [assets, setAssets] = useState<TrackedAsset[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [selectedAssets, setSelectedAssets] = useState<Map<string, TrackedAsset>>(() => new Map());
  const [barcodesReady, setBarcodesReady] = useState(false);
  const selectedAssetsList = useMemo(
    () => [...selectedAssets.values()].sort((left, right) => left.assetCode.localeCompare(right.assetCode)),
    [selectedAssets],
  );
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "retired">("all");
  const visibleAssets = useMemo(
    () => assets.filter((asset) => statusFilter === "all" || (statusFilter === "retired") === Boolean(asset.retiredAt)),
    [assets, statusFilter],
  );
  const pagination = usePagination(visibleAssets, {
    storageKey: "asset-register",
    defaultSize: 10,
    resetKey: `${search.trim()}|${statusFilter}`,
  });

  useEffect(() => {
    setBarcodesReady(false);
    if (!selectedAssetsList.length) return;
    let active = true;
    void import("jsbarcode").then(({ default: JsBarcode }) => {
      if (!active) return;
      document.querySelectorAll<SVGSVGElement>(".asset-print-barcode[data-asset-code]").forEach((barcode) => {
        const code = barcode.dataset.assetCode;
        if (!code) return;
        JsBarcode(barcode, code, {
          format: "CODE128",
          displayValue: false,
          height: 48,
          width: 1.6,
          margin: 0,
          background: "#ffffff",
          lineColor: "#000000",
        });
      });
      setBarcodesReady(true);
    }).catch(() => {
      if (active) {
        setError(t("تعذر تجهيز الباركود للطباعة.", "Could not prepare barcodes for printing."));
      }
    });
    return () => {
      active = false;
    };
  }, [isEnglish, selectedAssetsList]);

  const selectCurrentPage = () => {
    const pageAssets = pagination.pageItems;
    const allSelected = pageAssets.length > 0 && pageAssets.every((asset) => selectedAssets.has(asset.id));
    setSelectedAssets((current) => {
      const next = new Map(current);
      pageAssets.forEach((asset) => {
        if (allSelected) next.delete(asset.id);
        else next.set(asset.id, asset);
      });
      return next;
    });
  };

  const toggleAssetSelection = (asset: TrackedAsset) => {
    setSelectedAssets((current) => {
      const next = new Map(current);
      if (next.has(asset.id)) next.delete(asset.id);
      else next.set(asset.id, asset);
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      assetsApi.list(search)
        .then(({ data }) => {
          if (!active) return;
          setAssets(data.data);
          setTotal(data.total);
        })
        .catch(() => {
          if (active) setError("تعذر تحميل سجل الأصول. إذا بدأت المشكلة بعد التحديث، تأكد من اكتمال نشر تحديث قاعدة البيانات.");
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

  return (
    <section className="space-y-6">
      <PageHeader
        title={t("سجل الأصول والأجهزة", "Assets and Devices")}
        description={t("أنشئ رقمًا فريدًا لكل جهاز وتابع مكانه وصيانته.", "Assign each device a unique ID and track its location and maintenance.")}
        actions={<>
          <Link to="/assets/maintenance" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-700 px-4 py-2 text-center font-medium text-blue-700 transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("سجل الصيانات والتحركات", "Maintenance and Movement History")}</Link>
          <Link to="/reports?tab=assets" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-700 px-4 py-2 text-center font-medium text-blue-700 transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("مركز التقارير", "Reports Center")}</Link>
          {hasPermission("assets.create") && (<Link to="/assets/new" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("تسجيل جهاز جديد", "Register a Device")}</Link>)}
        </>}
      />

      {error && <ErrorState description={isEnglish ? "Could not load the asset register. If this started after an update, confirm the database migration completed successfully." : error} onRetry={() => setRetry((current) => current + 1)} />}

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <label className="block text-sm font-medium">
          {t("بحث برقم الجهاز أو السيريال أو الموديل أو المكان", "Search by asset ID, serial number, model, or location")}
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={200}
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder={t("مثال: PRN-000001 أو الرقم التسلسلي", "e.g. PRN-000001 or a serial number")}
          />
        </label>
        <label className="mt-3 block text-sm font-medium sm:max-w-xs">
          {t("حالة الأصل", "Asset status")}
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "all" | "active" | "retired")} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2">
            <option value="all">{t("الكل", "All")}</option>
            <option value="active">{t("في الخدمة", "In service")}</option>
            <option value="retired">{t("مُهلَك", "Retired")}</option>
          </select>
        </label>
        <div className="mt-2"><BarcodeCameraScanner onDetected={setSearch} /></div>
      </div>

      {assets.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={pagination.pageItems.length > 0 && pagination.pageItems.every((asset) => selectedAssets.has(asset.id))}
              onChange={selectCurrentPage}
              className="h-5 w-5 rounded border-slate-300 text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            />
            {t("تحديد أصول الصفحة الحالية", "Select current page")}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-600">
              {t(`تم تحديد ${selectedAssets.size} أصل`, `${selectedAssets.size} assets selected`)}
            </span>
            {selectedAssets.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={printAssetLabels}
                  disabled={!barcodesReady}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                >
                  {barcodesReady
                    ? t(`طباعة البطاقات (${selectedAssets.size})`, `Print labels (${selectedAssets.size})`)
                    : t("جارٍ تجهيز الباركود...", "Preparing barcodes...")}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedAssets(new Map())}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                >
                  {t("مسح التحديد", "Clear selection")}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {loading ? <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل الأجهزة...", "Loading devices...")} /></div> : visibleAssets.length === 0 ? (
        <EmptyState title={t("لا توجد أجهزة مطابقة", "No matching devices found")} description={t("جرّب تغيير كلمات البحث أو امسحها لعرض جميع النتائج.", "Try changing or clearing your search to see all results.")} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <ResizableTable storageKey="assets-register" className="w-full min-w-[48rem] text-start text-sm">
            <thead className="sticky top-0 bg-slate-100 text-slate-700">
              <tr>
                <th scope="col" className="w-12 p-3">
                  <span className="sr-only">{t("تحديد الأصل", "Select asset")}</span>
                </th>
                <th scope="col" className="p-3">{t("ID الجهاز", "Asset ID")}</th>
                <th scope="col" className="p-3">{t("النوع", "Type")}</th>
                <th scope="col" className="p-3">{t("الموديل", "Model")}</th>
                <th scope="col" className="p-3">{t("الفرع / الإدارة / الموظف", "Branch / Department / Employee")}</th>
                <th scope="col" className="p-3">{t("التفاصيل", "Details")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {pagination.pageItems.map((asset) => (
                <tr key={asset.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                  <td className="p-3">
                    <input
                      type="checkbox"
                      checked={selectedAssets.has(asset.id)}
                      onChange={() => toggleAssetSelection(asset)}
                      aria-label={t(`تحديد الأصل ${asset.assetCode}`, `Select asset ${asset.assetCode}`)}
                      className="h-5 w-5 rounded border-slate-300 text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                    />
                  </td>
                  <td className="p-3 font-mono font-semibold" dir="ltr">
                    <Link to={`/assets/${asset.id}`} className="text-blue-700 hover:underline">{asset.assetCode}</Link>
                  </td>
                  <td className="p-3">{getAssetTypeName(asset.type, asset.typeOption, isEnglish)}</td>
                  <td className="p-3">
                    {asset.modelName}
                    {asset.retiredAt && <span className="ms-2 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900" title={retirementReasonLabel(asset.retirementReason, isEnglish)}>{t("مُهلَك", "Retired")}</span>}
                  </td>
                  <td className="p-3">
                    <div>{asset.branch ?? asset.location}{asset.department ? ` · ${asset.department}` : ""}</div>
                    {asset.employee && <div className="text-xs text-slate-500">{asset.employee.name}{asset.employee.email ? <> · <span dir="ltr">{asset.employee.email}</span></> : ""}</div>}
                  </td>
                  <td className="p-3"><Link to={`/assets/${asset.id}`} className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 px-3 py-2 text-blue-700 transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("عرض التفاصيل", "View details")}</Link></td>
                </tr>
              ))}
            </tbody>
          </ResizableTable>
          {total > assets.length && <p className="p-3 text-sm text-slate-500">{isEnglish ? `Showing the first ${assets.length} of ${total} results. Use search to narrow the results.` : `يتم عرض أول ${assets.length} نتيجة من أصل ${total}. استخدم البحث لتضييق النتائج.`}</p>}
          <Pagination {...pagination} onPage={pagination.setPage} onPageSize={pagination.setPageSize} />
        </div>
      )}
      {selectedAssetsList.length > 0 && createPortal(
        <div className="asset-label-print-root hidden" aria-hidden="true">
          {selectedAssetsList.map((asset) => (
            <div key={asset.id} className="print-label text-center">
              <p className="max-w-full truncate text-xs">{getAssetTypeName(asset.type, asset.typeOption, isEnglish)} · {asset.modelName}</p>
              <svg
                className="asset-print-barcode mx-auto mt-1 h-12 max-w-full"
                data-asset-code={asset.assetCode}
                aria-label={`${t("باركود الجهاز", "Device barcode")} ${asset.assetCode}`}
              />
              <p className="font-mono text-lg font-bold tracking-wider" dir="ltr">{asset.assetCode}</p>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </section>
  );
}
