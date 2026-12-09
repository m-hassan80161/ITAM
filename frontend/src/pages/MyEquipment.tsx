import { useEffect, useState } from "react";
import { Laptop, Package } from "lucide-react";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { inventoryApi, MyEquipmentResponse } from "../lib/api";
import { useLanguage } from "../lib/locale";

type DeviceRow = MyEquipmentResponse["devices"]["data"][number];
type AssetRow = MyEquipmentResponse["assets"]["data"][number];

export function MyEquipment() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [deviceTotal, setDeviceTotal] = useState(0);
  const [assetTotal, setAssetTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const devicePages = usePagination(devices, {
    storageKey: "my-equipment-devices",
    defaultSize: 10,
    total: deviceTotal,
    serverSide: true,
    queryKey: "myDevices",
  });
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
          deviceSkip: (devicePages.page - 1) * devicePages.pageSize,
          deviceTake: devicePages.pageSize,
          assetSkip: (assetPages.page - 1) * assetPages.pageSize,
          assetTake: assetPages.pageSize,
        });
        if (!active) return;
        setDevices(data.devices.data);
        setDeviceTotal(data.devices.total);
        setAssets(data.assets.data);
        setAssetTotal(data.assets.total);
        setLoaded(true);
      } catch {
        if (active) setError(t("تعذر تحميل أجهزتك وأصولك.", "Unable to load your devices and assets."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadEquipment();
    return () => {
      active = false;
    };
  }, [devicePages.page, devicePages.pageSize, assetPages.page, assetPages.pageSize, retry, isEnglish]);

  return (
    <section className="space-y-6">
      <PageHeader
        title={t("أجهزتي ومعداتي", "My Devices & Equipment")}
        description={t("الأجهزة المسندة إليك والملحقات المسجلة باسمك.", "Devices assigned to you and equipment registered under your account.")}
      />

      {error && <ErrorState description={error} onRetry={() => setRetry((value) => value + 1)} />}
      {loading && !loaded && <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل أجهزتك ومعداتك...", "Loading your devices and equipment...")} /></div>}

      {(devices.length > 0 || (loading && loaded)) && (
        <section className="ui-card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
            <span className="rounded-lg bg-indigo-50 p-2 text-indigo-700"><Laptop className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{t("أجهزة الكمبيوتر المسندة إليك", "Computers assigned to you")}</h2>
            </div>
          </div>
          {devices.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("اسم الجهاز", "Device name")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("نوع الجهاز", "Device type")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("نظام التشغيل", "Operating system")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("آخر اتصال", "Last seen")}</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((device) => (
                    <tr key={device.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900" dir="ltr">{device.computerName}</td>
                      <td className="px-4 py-3">{device.formFactor === "LAPTOP" ? t("كمبيوتر محمول", "Laptop") : device.formFactor === "PC" ? t("كمبيوتر مكتبي", "Desktop PC") : t("غير محدد", "Unspecified")}</td>
                      <td className="px-4 py-3">{[device.osName, device.osVersion].filter(Boolean).join(" ") || "—"}</td>
                      <td className="px-4 py-3" dir="ltr">{new Date(device.lastSeenAt).toLocaleString("en-GB")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : loading ? (
            <div className="p-5"><Skeleton label={t("جارٍ تحديث قائمة الأجهزة...", "Updating device list...")} /></div>
          ) : (
            <EmptyState title={t("لا توجد أجهزة مسندة إليك", "No devices assigned to you")} description={t("إذا كان هذا غير متوقع، تواصل مع مسؤول الفرع.", "If this is unexpected, contact your branch administrator.")} />
          )}
          <Pagination {...devicePages} onPage={devicePages.setPage} onPageSize={devicePages.setPageSize} />
        </section>
      )}
      {!loading && loaded && devices.length === 0 && deviceTotal === 0 && (
        <section className="ui-card p-4">
          <EmptyState title={t("لا توجد أجهزة مسندة إليك", "No devices assigned to you")} description={t("إذا كان هذا غير متوقع، تواصل مع مسؤول الفرع.", "If this is unexpected, contact your branch administrator.")} />
        </section>
      )}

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
                      <td className="px-4 py-3">{asset.type === "PRINTER" ? t("طابعة", "Printer") : asset.type === "SCANNER" ? t("ماسح ضوئي", "Scanner") : asset.type === "MONITOR" ? t("شاشة", "Monitor") : asset.type === "PC" ? t("كمبيوتر", "Computer") : t("أخرى", "Other")}</td>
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
            <EmptyState title={t("لا توجد أصول أخرى مسجلة باسمك", "No other assets registered to you")} description={t("تظهر هنا الأصول التي أسندها المسؤول إلى بريد حسابك في سجل الأصول. إذا أضاف المسؤول الأصل دون اختيار بريدك، اطلب منه تحديث بيانات الموظف للأصل.", "This list shows assets assigned to your account email in the asset register. If an asset was added without selecting your email, ask the administrator to update its employee assignment.")} />
          )}
          <Pagination {...assetPages} onPage={assetPages.setPage} onPageSize={assetPages.setPageSize} />
        </section>
      )}
      {!loading && loaded && assets.length === 0 && assetTotal === 0 && (
        <section className="ui-card p-4">
          <EmptyState title={t("لا توجد أصول أخرى مسجلة باسمك", "No other assets registered to you")} description={t("تظهر هنا الأصول التي أسندها المسؤول إلى بريد حسابك في سجل الأصول. إذا أضاف المسؤول الأصل دون اختيار بريدك، اطلب منه تحديث بيانات الموظف للأصل.", "This list shows assets assigned to your account email in the asset register. If an asset was added without selecting your email, ask the administrator to update its employee assignment.")} />
        </section>
      )}

      {loading && loaded && <span className="sr-only" role="status">{t("جارٍ تحديث البيانات...", "Updating equipment...")}</span>}
    </section>
  );
}
