import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AssetType, TrackedAsset, assetsApi } from "../lib/api";
import { BarcodeCameraScanner } from "../components/BarcodeCameraScanner";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";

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

export function Assets() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [assets, setAssets] = useState<TrackedAsset[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const pagination = usePagination(assets, {
    storageKey: "asset-register",
    defaultSize: 10,
    resetKey: search.trim(),
  });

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
          if (active) setError("تعذر تحميل سجل الأجهزة.");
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
          <Link to="/assets/report" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-700 px-4 py-2 text-center font-medium text-blue-700 transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("التقارير", "Reports")}</Link>
          <Link to="/assets/new" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("تسجيل جهاز جديد", "Register a Device")}</Link>
        </>}
      />

      {error && <ErrorState description={isEnglish ? "Could not load the asset register." : error} onRetry={() => setRetry((current) => current + 1)} />}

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
        <div className="mt-2"><BarcodeCameraScanner onDetected={setSearch} /></div>
      </div>

      {loading ? <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل الأجهزة...", "Loading devices...")} /></div> : assets.length === 0 ? (
        <EmptyState title={t("لا توجد أجهزة مطابقة", "No matching devices found")} description={t("جرّب تغيير كلمات البحث أو امسحها لعرض جميع النتائج.", "Try changing or clearing your search to see all results.")} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <ResizableTable storageKey="assets-register" className="w-full min-w-[48rem] text-start text-sm">
            <thead className="sticky top-0 bg-slate-100 text-slate-700">
              <tr>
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
                  <td className="p-3 font-mono font-semibold" dir="ltr">
                    <Link to={`/assets/${asset.id}`} className="text-blue-700 hover:underline">{asset.assetCode}</Link>
                  </td>
                  <td className="p-3">{isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type]}</td>
                  <td className="p-3">{asset.modelName}</td>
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
    </section>
  );
}
