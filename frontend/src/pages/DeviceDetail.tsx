import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { inventoryApi } from "../lib/api";
import { ArrowLeft, Search } from "lucide-react";
import { ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { shortDeviceBarcode } from "../lib/deviceBarcode";
import { printAssetLabels } from "../lib/assetPrinting";

const DETAIL_ERROR_TRANSLATIONS: Record<string, string> = {
  "رقم الجهاز غير موجود.": "Device ID is missing.",
  "تعذر تحميل بيانات الجهاز.": "Unable to load device details.",
  "نوع المكوّن واسمه مطلوبان.": "Component type and name are required.",
  "تعذر حفظ هذا المكوّن.": "Could not save this component.",
  "تعذر إزالة هذا المكوّن.": "Could not remove this component.",
};

function localizeStoredText(value: string, isEnglish: boolean) {
  if (isEnglish) return DETAIL_ERROR_TRANSLATIONS[value] ?? value;
  return Object.entries(DETAIL_ERROR_TRANSLATIONS).find(([, english]) => english === value)?.[0] ?? value;
}

export function DeviceDetail() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") === "software" ? "software" : "overview";
  const [device, setDevice] = useState<any>(null);
  const barcode = device?.linkedAsset?.assetCode ?? shortDeviceBarcode(device?.barcodeNumber);
  const barcodeRef = useRef<SVGSVGElement>(null);
  const [barcodeReady, setBarcodeReady] = useState(false);
  const [barcodeError, setBarcodeError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [softwareSearch, setSoftwareSearch] = useState("");
  const installedSoftware = (device?.installedSoftware ?? device?.software ?? []) as Array<{
    id?: string;
    name: string;
    version?: string | null;
    publisher?: string | null;
    installDate?: string | null;
  }>;
  const filteredSoftware = installedSoftware.filter((software) =>
    software.name.toLocaleLowerCase().includes(softwareSearch.trim().toLocaleLowerCase()),
  );
  const softwarePagination = usePagination(filteredSoftware, {
    storageKey: `device:${id ?? "unknown"}:software`,
    defaultSize: 10,
    queryKey: "software",
    resetKey: softwareSearch.trim(),
  });
  useEffect(() => {
    let active = true;
    const loadDevice = async () => {
      setLoading(true);
      setError("");
      if (!id) {
        setError(t("رقم الجهاز غير موجود.", "Device ID is missing."));
        setLoading(false);
        return;
      }
      try {
        const res = await inventoryApi.detail(id);
        if (active) {
          setDevice(res.data);
        }
      } catch {
        if (active) setError(t("تعذر تحميل بيانات الجهاز.", "Unable to load device details."));
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadDevice();
    return () => {
      active = false;
    };
  }, [id, retry, isEnglish]);

  useEffect(() => {
    if (!device || !id || !barcode || !barcodeRef.current) return;
    let active = true;
    setBarcodeReady(false);
    setBarcodeError(false);
    void import("jsbarcode").then(({ default: JsBarcode }) => {
      if (!active || !barcodeRef.current) return;
      JsBarcode(barcodeRef.current, barcode, {
        format: "CODE128", displayValue: false, height: 48, width: 1.6,
        margin: 0, background: "#ffffff", lineColor: "#000000",
      });
      setBarcodeReady(true);
    }).catch(() => {
      if (active) setBarcodeError(true);
    });
    return () => { active = false; };
  }, [device?.id, id, barcode]);

  if (loading) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><div className="ui-card p-4 sm:p-5"><Skeleton label={t("جارٍ تحميل بيانات الجهاز...", "Loading device details...")} /></div></div>;
  if (error) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><ErrorState description={localizeStoredText(error, isEnglish)} onRetry={() => setRetry((current) => current + 1)} /></div>;
  if (!device) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><ErrorState title={t("الجهاز غير موجود", "Device not found")} description={t("تعذر العثور على بيانات هذا الجهاز.", "The device details could not be found.")} /></div>;

  const selectTab = (tab: "overview" | "software") => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (tab === "overview") next.delete("tab");
      else next.set("tab", tab);
      return next;
    }, { replace: false });
  };

  return (
    <div className="mx-auto w-full max-w-screen-2xl space-y-5 p-3 sm:p-5 lg:p-6">
      <button
        type="button"
        onClick={() => navigate("/devices")}
        className="inline-flex min-h-10 items-center gap-2 rounded px-2 text-blue-700 hover:bg-blue-50 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        <ArrowLeft className={`w-4 h-4 ${isEnglish ? "" : "rotate-180"}`} />
        {t("العودة إلى الأجهزة", "Back to Devices")}
      </button>

      <PageHeader title={device.computerName} description={t("تفاصيل الجهاز ومكوناته وبرامجه المثبتة.", "Device details, components, and installed software.")} actions={
        <button type="button" disabled={!barcodeReady} onClick={printAssetLabels} className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50">
          {t("طباعة باركود الجهاز", "Print device barcode")}
        </button>
      } />
      {(barcodeError || !barcode) && <p role="alert" className="text-sm text-red-700">{t("تعذر تجهيز باركود الجهاز للطباعة.", "Unable to prepare the device barcode.")}</p>}
      {id && createPortal(
        <div className="asset-label-print-root hidden" aria-hidden="true">
          <div className="print-label text-center">
            <p className="max-w-full truncate text-xs">
              {device.formFactor === "LAPTOP" ? t("كمبيوتر محمول", "Laptop") : device.formFactor === "PC" ? t("كمبيوتر", "Computer") : t("جهاز", "Device")}
              {" · "}<bdi dir="ltr">{device.computerName}</bdi>
            </p>
            <svg ref={barcodeRef} className="asset-print-barcode mx-auto mt-1 h-12 max-w-full" aria-label={t("باركود جهاز الجرد", "Inventory device barcode")} />
            {device?.linkedAsset?.assetCode ? (
              <p className="text-[11px] text-slate-700">{t("باركود الأصل المرتبط", "Linked asset barcode")}</p>
            ) : (
              <p className="text-[11px] text-slate-700">{t("باركود جرد مؤقت حتى ربط الأصل", "Temporary inventory barcode until asset linking")}</p>
            )}
            <p className="font-mono text-lg font-bold tracking-wider" dir="ltr">{barcode}</p>
          </div>
        </div>,
        document.body,
      )}

      <div role="tablist" aria-label={t("أقسام تفاصيل الجهاز", "Device detail sections")} className="sticky top-0 z-10 flex gap-2 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
        <button
          type="button"
          role="tab"
          id="device-overview-tab"
          aria-selected={activeTab === "overview"}
          aria-controls="device-overview-panel"
          onClick={() => selectTab("overview")}
          className={`min-h-11 shrink-0 rounded-lg px-4 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${activeTab === "overview" ? "bg-indigo-700 text-white" : "bg-white text-slate-800 hover:bg-slate-100"}`}
        >
          {t("نظرة عامة", "Overview")}
        </button>
        <button
          type="button"
          role="tab"
          id="device-software-tab"
          aria-selected={activeTab === "software"}
          aria-controls="device-software-panel"
          onClick={() => selectTab("software")}
          className={`min-h-11 shrink-0 rounded-lg px-4 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${activeTab === "software" ? "bg-indigo-700 text-white" : "bg-white text-slate-800 hover:bg-slate-100"}`}
        >
          {t("البرامج المثبتة", "Installed Software")}
        </button>
      </div>

      {activeTab === "overview" && (
      <div id="device-overview-panel" role="tabpanel" aria-labelledby="device-overview-tab">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Hardware Info */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-xl font-semibold mb-4">{t("مكونات الجهاز", "Hardware")}</h2>
          <div className="space-y-3 text-sm">
            <div>
              <strong>{t("المستخدم:", "User:")}</strong> {device.loggedInUser || "—"}
            </div>
            <div>
              <strong>{t("نظام التشغيل:", "OS:")}</strong> {device.osName} {device.osVersion || ""}
            </div>
            <div>
              <strong>{t("النطاق:", "Domain:")}</strong> {device.domain || t("مجموعة عمل", "Workgroup")}
            </div>
            <div>
              <strong>{t("عنوان IP:", "IP address:")}</strong>{" "}
              <span className="font-mono" dir="ltr">{(device.ipAddresses ?? []).join(", ") || "—"}</span>
            </div>
            <div>
              <strong>{t("نوع الجهاز:", "Device type:")}</strong>{" "}
              {device.formFactor === "LAPTOP"
                ? t("كمبيوتر محمول", "Laptop")
                : device.formFactor === "PC"
                  ? "PC"
                  : t("غير معروف", "Unknown")}
            </div>
            <div>
              <strong>{t("كود الأصل المرتبط:", "Linked asset code:")}</strong>{" "}
              <span className="font-mono" dir="ltr">{device.linkedAsset?.assetCode || "—"}</span>
            </div>
            <div>
              <strong>{t("السيريال المُصنّع:", "Manufacturer serial:")}</strong>{" "}
              <span className="font-mono" dir="ltr">{device.computerSerialNumber || "—"}</span>
            </div>
            {device.cpu && (
              <>
                <div>
                  <strong>{t("المعالج:", "CPU:")}</strong> {device.cpu.model}
                </div>
                <div className="text-slate-700 ms-4">
                  {t(
                    `${device.cpu.cores} نواة / ${device.cpu.threads} خيط معالجة @ ${device.cpu.clockSpeedMhz} MHz`,
                    `${device.cpu.cores} cores / ${device.cpu.threads} threads @ ${device.cpu.clockSpeedMhz} MHz`,
                  )}
                </div>
              </>
            )}
            {device.motherboard && (
              <div>
                <strong>{t("اللوحة الأم:", "Motherboard:")}</strong> {device.motherboard.manufacturer}{" "}
                {device.motherboard.model}
              </div>
            )}
            {device.ramModules?.length > 0 && (
              <div>
                <strong>{t("الذاكرة:", "RAM:")}</strong>{" "}
                {device.ramModules.reduce((sum: number, r: any) => sum + r.capacityGb, 0)} GB
              </div>
            )}
          </div>
        </div>

        {/* Disks */}
        {device.disks?.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-xl font-semibold mb-4">{t("وحدات التخزين", "Storage")}</h2>
            <div className="space-y-3">
              {device.disks.map((disk: any, i: number) => (
                <div key={i} className="border-b border-slate-100 pb-2 text-sm last:border-b-0">
                  <div className="font-medium">
                    {disk.type} - {disk.totalSpaceGb} GB
                  </div>
                  <div className="text-slate-600">
                    {t("المتاح: ", "Free: ")}{disk.freeSpaceGb} GB ({((disk.freeSpaceGb / disk.totalSpaceGb) * 100).toFixed(1)}%)
                  </div>
                  {disk.serialNumber && (
                    <div className="text-xs text-slate-500">{t("الرقم التسلسلي: ", "S/N: ")}<span dir="ltr">{disk.serialNumber}</span></div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      </div>
      )}

      {/* Software */}
      {activeTab === "software" && (
      <section id="device-software-panel" role="tabpanel" aria-labelledby="device-software-tab" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-semibold">{t("البرامج المثبتة", "Installed Software")}</h2>
          <label className="relative block sm:w-80">
            <Search className="ui-inline-start-icon h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={softwareSearch}
              onChange={(event) => {
                setSoftwareSearch(event.target.value);
                softwarePagination.setPage(1);
              }}
              placeholder={t("ابحث في برامج هذا الجهاز...", "Search this device's software...")}
              aria-label={t("البحث في برامج هذا الجهاز", "Search this device's software")}
              className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
            />
          </label>
        </div>
        {installedSoftware.length > 0 ? (
          <div className="overflow-x-auto">
            <ResizableTable storageKey="device-installed-software" className="w-full min-w-[720px] text-start text-sm">
              <thead className="sticky top-0 bg-slate-100">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start">{t("الاسم", "Name")}</th>
                  <th scope="col" className="px-4 py-3 text-start">{t("الإصدار", "Version")}</th>
                  <th scope="col" className="px-4 py-3 text-start">{t("الناشر", "Publisher")}</th>
                  <th scope="col" className="px-4 py-3 text-start">{t("تاريخ التثبيت", "Install date")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {softwarePagination.pageItems.map((software, index) => (
                  <tr key={software.id ?? `${software.name}-${index}`} className="transition-colors hover:bg-slate-50">
                    <td className="px-4 py-3">{software.name}</td>
                    <td dir="ltr" className="px-4 py-2 text-start">{software.version || "—"}</td>
                    <td className="px-4 py-2 text-slate-700">{software.publisher || "—"}</td>
                    <td dir="ltr" className="px-4 py-2 text-start">
                      {software.installDate
                        ? new Date(software.installDate).toLocaleDateString("en-GB")
                        : "—"}
                    </td>
                  </tr>
                ))}
                {filteredSoftware.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-700">
                      {t("لم يتم العثور على برامج مطابقة على هذا الجهاز.", "No matching software found on this device.")}
                    </td>
                  </tr>
                )}
              </tbody>
            </ResizableTable>
          </div>
        ) : (
          <p className="py-6 text-center text-slate-700">{t("لا توجد برامج مسجلة لهذا الجهاز.", "No software is recorded for this device.")}</p>
        )}
        {installedSoftware.length > 0 && (
          <Pagination
            page={softwarePagination.page}
            pageCount={softwarePagination.pageCount}
            pageSize={softwarePagination.pageSize}
            total={softwarePagination.total}
            from={softwarePagination.from}
            to={softwarePagination.to}
            onPage={softwarePagination.setPage}
            onPageSize={softwarePagination.setPageSize}
            sizes={[10, 20, 30, 50]}
          />
        )}
      </section>
      )}
    </div>
  );
}
