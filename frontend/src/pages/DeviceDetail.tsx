import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { inventoryApi, softwareComplianceApi, type SoftwareDeviceComplianceResponse } from "../lib/api";
import { ArrowLeft, Search } from "lucide-react";
import { ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { SoftwareComplianceBadge } from "../components/software/SoftwareComplianceBadge";
import { complianceReasonLabel } from "../lib/softwareComplianceHelpers";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { shortDeviceBarcode } from "../lib/deviceBarcode";
import { printAssetLabels } from "../lib/assetPrinting";
import {
  capacitySourceLabel,
  diskCapacityText,
  formatDecimalCapacity,
  effectiveStorageInterface,
  formatLegacyGibibytes,
  linkedStorageVolumeRows,
  storageCollectionNotice,
  storageDisplayLabel,
  storageFormFactorLabel,
  storageInterfaceLabel,
  storageTypeLabel,
  volumeAssociationLabel,
  volumeDriveLabel,
  volumeFreePercent,
  volumeFreeText,
  volumeUsedText,
  type StorageDiskLike,
} from "../lib/storageLabels";
import { ipv4AddressesForDisplay } from "../lib/ipAddressDisplay";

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
  const requestedTab = searchParams.get("tab");
  const activeTab: "overview" | "software" | "compliance" =
    requestedTab === "software" ? "software" : requestedTab === "compliance" ? "compliance" : "overview";
  const [device, setDevice] = useState<any>(null);
  const [compliance, setCompliance] = useState<SoftwareDeviceComplianceResponse | null>(null);
  const [complianceLoading, setComplianceLoading] = useState(false);
  const [complianceError, setComplianceError] = useState("");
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
  const compliancePagination = usePagination(compliance?.results ?? [], {
    storageKey: `device:${id ?? "unknown"}:compliance`,
    defaultSize: 10,
    queryKey: "compliance",
    resetKey: compliance?.generatedAt,
  });
  // The volume table shows only disk-linked volumes; device-level unassociated
  // observations remain stored but are not displayed as duplicate partitions.
  const storageDisks = (device?.disks ?? []) as StorageDiskLike[];
  const storageVolumes = linkedStorageVolumeRows(storageDisks);
  const storageNotice = storageCollectionNotice(device?.storageCollectionStatus, isEnglish);
  const volumePagination = usePagination(storageVolumes, {
    storageKey: `device:${id ?? "unknown"}:storage-volumes`,
    defaultSize: 10,
    queryKey: "volumes",
    resetKey: storageVolumes.length,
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

  useEffect(() => {
    if (activeTab !== "compliance" || !id) return;
    let active = true;
    setComplianceLoading(true);
    setComplianceError("");
    softwareComplianceApi.device(id)
      .then(({ data }) => {
        if (active) setCompliance(data);
      })
      .catch((loadError: { response?: { status?: number } }) => {
        if (!active) return;
        setCompliance(null);
        setComplianceError(
          loadError.response?.status === 403
            ? t("لا تملك صلاحية عرض توافق البرامج.", "You are not allowed to view software compliance.")
            : t("تعذر تحميل توافق البرامج لهذا الجهاز.", "Unable to load software compliance for this device."),
        );
      })
      .finally(() => {
        if (active) setComplianceLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, id, isEnglish]);

  if (loading) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><div className="ui-card p-4 sm:p-5"><Skeleton label={t("جارٍ تحميل بيانات الجهاز...", "Loading device details...")} /></div></div>;
  if (error) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><ErrorState description={localizeStoredText(error, isEnglish)} onRetry={() => setRetry((current) => current + 1)} /></div>;
  if (!device) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><ErrorState title={t("الجهاز غير موجود", "Device not found")} description={t("تعذر العثور على بيانات هذا الجهاز.", "The device details could not be found.")} /></div>;

  const selectTab = (tab: "overview" | "software" | "compliance") => {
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
        <button
          type="button"
          role="tab"
          id="device-compliance-tab"
          aria-selected={activeTab === "compliance"}
          aria-controls="device-compliance-panel"
          onClick={() => selectTab("compliance")}
          className={`min-h-11 shrink-0 rounded-lg px-4 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${activeTab === "compliance" ? "bg-indigo-700 text-white" : "bg-white text-slate-800 hover:bg-slate-100"}`}
        >
          {t("توافق البرامج", "Software Compliance")}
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
              <span className="font-mono" dir="ltr">{ipv4AddressesForDisplay(device.ipAddresses).join(", ") || "—"}</span>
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

        {/* Storage: physical disks first, then their logical volumes */}
        {(storageDisks.length > 0 || storageVolumes.length > 0) && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="mb-1 text-xl font-semibold">{t("وحدات التخزين", "Storage")}</h2>
            <p className="mb-3 text-xs text-slate-500">
              {t(
                "الأقراص الفيزيائية منفصلة عن وحدات التخزين المنطقية (الأقسام). السعة المنطقية تُعرض بوحدة GB العشرية فقط عند تأكيدها من القرص الفيزيائي، وإلا تُعرض سعة النظام بوحدة GiB.",
                "Physical disks are listed separately from logical volumes (partitions). A nominal decimal GB capacity is shown only when it is confirmed from the physical device; otherwise the OS capacity is shown in GiB.",
              )}
            </p>
            {storageNotice && (
              <p role="status" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                {storageNotice}
              </p>
            )}
            {storageDisks.length > 0 && (
              <div className="space-y-3">
                {storageDisks.map((disk, index) => {
                  const label = storageDisplayLabel(disk, isEnglish);
                  const model = disk.model?.trim() || disk.manufacturer?.trim() || "";
                  const capacity = diskCapacityText(disk, isEnglish);
                  const linkedVolumes = disk.volumes ?? [];
                  const aggregateFree = linkedVolumes.length === 0
                    ? formatLegacyGibibytes(disk.freeSpaceGb)
                    : null;
                  const attributes = [
                    { key: "type", title: t("النوع", "Type"), value: storageTypeLabel(disk.type, isEnglish) },
                    {
                      key: "interface",
                      title: t("الواجهة", "Interface"),
                      value: storageInterfaceLabel(effectiveStorageInterface(disk), isEnglish),
                    },
                    { key: "form", title: t("عامل الشكل", "Form factor"), value: storageFormFactorLabel(disk.formFactor, isEnglish) },
                  ];
                  return (
                    <div key={disk.id ?? index} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                        <bdi dir="ltr" className="break-words font-semibold text-slate-900">
                          {model || label}
                        </bdi>
                        <span className="shrink-0 text-sm font-medium text-slate-800" dir="ltr">
                          {capacity?.text ?? "—"}
                        </span>
                      </div>
                      {capacity && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          {capacitySourceLabel(capacity.source, isEnglish)}
                        </p>
                      )}
                      <p className="mt-1 text-sm text-slate-700">
                        <bdi dir="ltr">{label}</bdi>
                      </p>
                      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-3">
                        {attributes.map((attribute) => (
                          <div key={attribute.key} className="flex flex-wrap items-baseline gap-1">
                            <dt className="font-medium">{attribute.title}:</dt>
                            <dd>
                              <bdi dir="ltr">{attribute.value}</bdi>
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {(disk.serialNumber || disk.firmwareRevision) && (
                        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 text-xs text-slate-500">
                          {disk.serialNumber && (
                            <span>
                              {t("الرقم التسلسلي: ", "Serial number: ")}
                              <bdi dir="ltr">{disk.serialNumber}</bdi>
                            </span>
                          )}
                          {disk.firmwareRevision && (
                            <span>
                              {t("البرنامج الثابت: ", "Firmware: ")}
                              <bdi dir="ltr">{disk.firmwareRevision}</bdi>
                            </span>
                          )}
                        </p>
                      )}
                      {disk.associationStatus === "UNASSOCIATED" && (
                        <p className="mt-1 text-xs text-slate-600">
                          {t(
                            "قرص فيزيائي لا يعرضه نظام التشغيل كقرص مستقل؛ لا توجد له أقسام معروفة.",
                            "Physical device that the operating system does not expose as its own disk; no volumes are known for it.",
                          )}
                        </p>
                      )}
                      {aggregateFree && (
                        <p className="mt-1 text-xs text-slate-600">
                          {t("المتاح (قيمة تجميعية بوحدة GiB): ", "Free (aggregate, GiB): ")}
                          <bdi dir="ltr">{aggregateFree}</bdi>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <h3 className="mb-2 mt-5 text-base font-semibold">{t("وحدات التخزين المنطقية", "Volumes / Partitions")}</h3>
            {storageVolumes.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <ResizableTable storageKey="device-storage-volumes" className="w-full min-w-[980px] text-start text-sm">
                    <thead className="sticky top-0 bg-slate-100">
                      <tr>
                        <th scope="col" className="px-4 py-3 text-start">{t("القرص", "Drive")}</th>
                        <th scope="col" className="px-4 py-3 text-start">{t("القرص الفيزيائي", "Physical disk")}</th>
                        <th scope="col" className="px-4 py-3 text-start">{t("الارتباط", "Association")}</th>
                        <th scope="col" className="px-4 py-3 text-start">{t("نظام الملفات", "Filesystem")}</th>
                        <th scope="col" className="px-4 py-3 text-start">{t("سعة وحدة التخزين", "Volume capacity")}</th>
                        <th scope="col" className="px-4 py-3 text-start">{t("المستخدم", "Used")}</th>
                        <th scope="col" className="px-4 py-3 text-start">{t("المتاح", "Free")}</th>
                        <th scope="col" className="px-4 py-3 text-start">{t("نسبة المتاح", "Free %")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {volumePagination.pageItems.map(({ disk, volume }, index) => {
                        const percent = volumeFreePercent(volume);
                        const association = volumeAssociationLabel(volume, isEnglish);
                        const freeText = volumeFreeText(volume);
                        const unknownText = t("غير معروف", "Unknown");
                        return (
                          <tr key={`${volume.driveLetter ?? "volume"}-${index}`} className="transition-colors hover:bg-slate-50">
                            <td className="px-4 py-2 font-medium" dir="ltr">{volumeDriveLabel(volume) ?? "—"}</td>
                            <td className="px-4 py-2 text-slate-700">
                              {disk ? (
                                <bdi dir="ltr">{disk.model?.trim() || storageDisplayLabel(disk, isEnglish)}</bdi>
                              ) : (
                                <span className="text-slate-500">{t("غير مرتبط بقرص", "Not linked to a disk")}</span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-slate-600">{association ?? "—"}</td>
                            <td className="px-4 py-2" dir="ltr">{volume.fileSystem || "—"}</td>
                            <td className="px-4 py-2" dir="ltr">{formatDecimalCapacity(volume.capacityBytes) ?? unknownText}</td>
                            <td className="px-4 py-2" dir="ltr">{volumeUsedText(volume) ?? unknownText}</td>
                            <td className="px-4 py-2" dir="ltr">{freeText ?? unknownText}</td>
                            <td className="px-4 py-2" dir="ltr">{percent === null ? unknownText : `${percent}%`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </ResizableTable>
                </div>
                <Pagination
                  page={volumePagination.page}
                  pageCount={volumePagination.pageCount}
                  pageSize={volumePagination.pageSize}
                  total={volumePagination.total}
                  from={volumePagination.from}
                  to={volumePagination.to}
                  onPage={volumePagination.setPage}
                  onPageSize={volumePagination.setPageSize}
                  sizes={[10, 20, 30, 50]}
                />
              </>
            ) : (
              <p className="text-sm text-slate-600">
                {t(
                  "لا توجد بيانات وحدات تخزين منطقية لهذا الجهاز.",
                  "No logical volume data is recorded for this device.",
                )}
              </p>
            )}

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

      {activeTab === "compliance" && (
        <section id="device-compliance-panel" role="tabpanel" aria-labelledby="device-compliance-tab" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">{t("توافق البرامج", "Software Compliance")}</h2>
              <p className="text-sm text-slate-600">
                {t(
                  "حرج = برنامج إلزامي غير مثبت، ويتطلب تحديثًا = الإصدار أقدم من المعتمد.",
                  "Critical = mandatory software missing, update required = installed version is older than approved.",
                )}
              </p>
            </div>
            {compliance && (
              <p className="text-sm text-slate-700" aria-live="polite">
                {t("ضمن النطاق", "Evaluated")}: <b dir="ltr">{compliance.summary.total}</b>
                {" · "}{t("متوافق", "Compliant")}: <b className="text-green-700" dir="ltr">{compliance.summary.compliant}</b>
                {" · "}{t("حرج", "Critical")}: <b className="text-red-700" dir="ltr">{compliance.summary.critical}</b>
                {" · "}{t("يتطلب تحديثًا", "Update")}: <b className="text-orange-700" dir="ltr">{compliance.summary.outdated}</b>
              </p>
            )}
          </div>

          {complianceLoading && <Skeleton label={t("جارٍ احتساب توافق البرامج...", "Evaluating software compliance...")} />}
          {!complianceLoading && complianceError && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{complianceError}</p>
          )}
          {!complianceLoading && !complianceError && compliance && compliance.results.length === 0 && (
            <p className="py-6 text-center text-slate-700">
              {t("لا توجد سياسات برامج نشطة لتقييم هذا الجهاز.", "No active software policies apply to this device.")}
            </p>
          )}
          {!complianceLoading && !complianceError && compliance && compliance.results.length > 0 && (
            <>
              <div className="overflow-x-auto">
                <ResizableTable storageKey="device-software-compliance" className="w-full min-w-[760px] text-start text-sm">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>
                      <th scope="col" className="px-4 py-3 text-start">{t("البرنامج المطلوب", "Required software")}</th>
                      <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المثبت", "Installed version")}</th>
                      <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المعتمد", "Approved version")}</th>
                      <th scope="col" className="px-4 py-3 text-start">{t("الحالة", "Status")}</th>
                      <th scope="col" className="px-4 py-3 text-start">{t("آخر جرد", "Last inventory")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {compliancePagination.pageItems.map((result) => (
                      <tr key={result.policyId}>
                        <td className="px-4 py-3">
                          <span className="font-medium">{result.softwareName}</span>
                          {result.isMandatory && (
                            <span className="ms-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                              {t("إلزامي", "Mandatory")}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2" dir="ltr">{result.installedVersion ?? "—"}</td>
                        <td className="px-4 py-2" dir="ltr">{result.requiredVersion ?? "—"}</td>
                        <td className="px-4 py-2">
                          <SoftwareComplianceBadge state={result.state} />
                          <p className="mt-1 text-xs text-slate-500">{complianceReasonLabel(result.reason, isEnglish)}</p>
                        </td>
                        <td className="px-4 py-2 text-xs text-slate-600" dir="ltr">
                          {result.lastInventoryAt ? new Date(result.lastInventoryAt).toLocaleString(isEnglish ? "en-GB" : "ar-EG") : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </ResizableTable>
              </div>
              <Pagination
                page={compliancePagination.page}
                pageCount={compliancePagination.pageCount}
                pageSize={compliancePagination.pageSize}
                total={compliancePagination.total}
                from={compliancePagination.from}
                to={compliancePagination.to}
                onPage={compliancePagination.setPage}
                onPageSize={compliancePagination.setPageSize}
                sizes={[10, 20, 30, 50]}
              />
            </>
          )}
        </section>
      )}
    </div>
  );
}
