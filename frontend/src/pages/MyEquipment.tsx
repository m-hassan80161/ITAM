import { useEffect, useState } from "react";
import { Package } from "lucide-react";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { inventoryApi, MyEquipmentResponse } from "../lib/api";
import { useLanguage } from "../lib/locale";
import { getAssetTypeName } from "../lib/assetTypeLabels";

type AssetRow = MyEquipmentResponse["assets"]["data"][number];

export function MyEquipment() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [assetTotal, setAssetTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const assetPages = usePagination(assets, {
    storageKey: "my-equipment-assets",
    defaultSize: 10,
    total: assetTotal,
    serverSide: true,
    queryKey: "myAssets",
  });

  useEffect(() => {
    let active = true;
    const loadEquipment = async () => {
      setLoading(true);
      setError("");
      try {
        const { data } = await inventoryApi.myEquipment({
          deviceSkip: 0,
          deviceTake: 1,
          assetSkip: (assetPages.page - 1) * assetPages.pageSize,
          assetTake: assetPages.pageSize,
        });
        if (!active) return;
        setAssets(data.assets.data);
        setAssetTotal(data.assets.total);
        setLoaded(true);
      } catch {
        if (active) setError(t("تعذر تحميل أصولك.", "Unable to load your assets."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadEquipment();
    return () => {
      active = false;
    };
  }, [assetPages.page, assetPages.pageSize, retry, isEnglish]);

  return (
    <section className="space-y-6">
      <PageHeader
        title={t("أجهزتي ومعداتي", "My Devices & Equipment")}
        description={t("الأصول المسجلة باسمك في سجل الأصول.", "Assets registered to you in the asset register.")}
      />

      {error && <ErrorState description={error} onRetry={() => setRetry((value) => value + 1)} />}
      {loading && !loaded && <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل أصولك...", "Loading your assets...")} /></div>}

      {(assets.length > 0 || (loading && loaded)) && (
        <section className="ui-card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
            <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700"><Package className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{t("الملحقات والأصول المسجلة باسمك", "Equipment registered to you")}</h2>
              <p className="text-sm text-slate-600">{t("مثل الطابعات والأقراص الخارجية وغيرها من الأصول.", "Printers, external drives, and other assigned assets.")}</p>
            </div>
          </div>
          {assets.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("كود الأصل", "Asset code")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("النوع", "Type")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("الموديل", "Model")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("الرقم التسلسلي", "Serial number")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("الموقع", "Location")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("الفرع / القسم", "Branch / department")}</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((asset) => (
                    <tr key={asset.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium" dir="ltr">{asset.assetCode}</td>
                      <td className="px-4 py-3">{getAssetTypeName(asset.type, asset.typeOption, isEnglish)}</td>
                      <td className="px-4 py-3">{asset.modelName}</td>
                      <td className="px-4 py-3" dir="ltr">{asset.serialNumber || "—"}</td>
                      <td className="px-4 py-3">{asset.location}</td>
                      <td className="px-4 py-3">{[asset.branch, asset.department].filter(Boolean).join(" / ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : loading ? (
            <div className="p-5"><Skeleton label={t("جارٍ تحديث قائمة الأصول...", "Updating asset list...")} /></div>
          ) : (
            <EmptyState title={t("لا توجد أصول مسجلة باسمك", "No assets registered to you")} description={t("تظهر هنا الأصول التي أسندها المسؤول إلى بريد حسابك في سجل الأصول. إذا أضاف المسؤول الأصل دون اختيار بريدك، اطلب منه تحديث بيانات الموظف للأصل.", "This list shows assets assigned to your account email in the asset register. If an asset was added without selecting your email, ask the administrator to update its employee assignment.")} />
          )}
          <Pagination {...assetPages} onPage={assetPages.setPage} onPageSize={assetPages.setPageSize} />
        </section>
      )}
      {!loading && loaded && assets.length === 0 && assetTotal === 0 && (
        <section className="ui-card p-4">
          <EmptyState title={t("لا توجد أصول مسجلة باسمك", "No assets registered to you")} description={t("تظهر هنا الأصول التي أسندها المسؤول إلى بريد حسابك في سجل الأصول. إذا أضاف المسؤول الأصل دون اختيار بريدك، اطلب منه تحديث بيانات الموظف للأصل.", "This list shows assets assigned to your account email in the asset register. If an asset was added without selecting your email, ask the administrator to update its employee assignment.")} />
        </section>
      )}

      {loading && loaded && <span className="sr-only" role="status">{t("جارٍ تحديث البيانات...", "Updating equipment...")}</span>}
    </section>
  );
}
