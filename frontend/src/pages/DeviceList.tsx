import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppUser, BranchOption, InventoryListItem, inventoryApi } from "../lib/api";
import { downloadHardwareInventoryXlsx } from "../lib/hardwareInventoryReport";
import { ipv4AddressesForDisplay } from "../lib/ipAddressDisplay";
import { ChevronRight, Download, MoreHorizontal, Search, Trash2, X } from "lucide-react";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { PageHeader } from "../components/Ui";
import { BarcodeCameraScanner } from "../components/BarcodeCameraScanner";
import { deviceIdFromBarcode, isShortDeviceBarcode } from "../lib/deviceBarcode";
import axios from "axios";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";
import { FloatingPanel } from "../components/ui/FloatingPanel";

interface DeviceListProps {
  user: AppUser;
}

function DeviceRowActions({
  open,
  onOpenChange,
  onDelete,
  deleting,
  labels,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  deleting: boolean;
  labels: { actions: string; deleteLabel: string; deletingLabel: string };
}) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  return (
    <span className="relative inline-flex">
      <button
        ref={anchorRef}
        type="button"
        aria-label={labels.actions}
        aria-expanded={open}
        aria-haspopup="menu"
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => onOpenChange(!open)}
        className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
      </button>
      <FloatingPanel
        open={open}
        anchorRef={anchorRef}
        placement="bottom-end"
        offsetPx={4}
        onDismiss={() => onOpenChange(false)}
        className="min-w-36 rounded-lg border border-slate-200 bg-white p-1 text-start shadow-lg"
      >
        <div role="menu" aria-label={labels.actions}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onOpenChange(false);
              onDelete();
            }}
            disabled={deleting}
            className="flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {deleting ? labels.deletingLabel : labels.deleteLabel}
          </button>
        </div>
      </FloatingPanel>
    </span>
  );
}

const DEVICE_ERROR_TRANSLATIONS: Record<string, string> = {
  "تعذر تحميل الأجهزة.": "Unable to load devices.",
  "تعذر تحميل قواعد ربط الأجهزة بالفروع.": "Unable to load device-to-branch rules.",
  "تعذر تحميل قائمة الفروع.": "Unable to load the branch list.",
  "تعذر تصدير الأجهزة. تحقق من صلاحيات الفرع واتصال الخادم.": "Unable to export devices. Check branch permissions and your server connection.",
  "تعذر حذف الجهاز.": "Unable to delete device.",
};

function localizeStoredText(value: string, isEnglish: boolean) {
  if (isEnglish) return DEVICE_ERROR_TRANSLATIONS[value] ?? value;
  return Object.entries(DEVICE_ERROR_TRANSLATIONS).find(([, english]) => english === value)?.[0] ?? value;
}

export function DeviceList({ user }: DeviceListProps) {
  const { isEnglish } = useLanguage();
  const { hasPermission, isSuperAdmin } = usePermissions();
  const canScan = hasPermission("inventory.manage_scans");
  const canExport = hasPermission("inventory.export");
  const canDelete = hasPermission("inventory.delete");
  const canViewAllDevices = isSuperAdmin || hasPermission("inventory.devices.view_all");
  const canChooseAnyBranch = canViewAllDevices;
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const navigate = useNavigate();
  const [devices, setDevices] = useState<InventoryListItem[]>([]);
  const [totalDevices, setTotalDevices] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [scannedCode, setScannedCode] = useState("");
  const [scanError, setScanError] = useState<"invalid" | "notFound" | "request" | null>(null);
  const [resolvingBarcode, setResolvingBarcode] = useState(false);
  const resolvingBarcodeRef = useRef(false);
  const [reloadDevices, setReloadDevices] = useState(0);
  const [softwareName, setSoftwareName] = useState("");
  const [computerName, setComputerName] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchLoadError, setBranchLoadError] = useState("");
  const [branchRetry, setBranchRetry] = useState(0);
  const [selectedBranch, setSelectedBranch] = useState(user.role === "ADMIN" ? user.branch ?? "" : "");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const canRequestScans = canScan;
  const canChooseExportBranch = canChooseAnyBranch;
  const canChooseDeviceBranch = canChooseAnyBranch;
  const branchOptions: CentralizedSelectOption[] = branches.map(({ name }) => ({ value: name, label: name }));
  const normalizedSoftwareName = softwareName.trim().toLocaleLowerCase();
  const filtersKey = JSON.stringify([softwareName, computerName, selectedBranch]);
  const pagination = usePagination(devices, {
    storageKey: "managed-devices",
    defaultSize: 10,
    total: totalDevices,
    serverSide: true,
    resetKey: filtersKey,
    queryKey: "managedDevices",
  });
  const openScannedDevice = useCallback(async (value: string) => {
    if (resolvingBarcodeRef.current) return;
    setScannedCode(value);
    const trimmed = value.trim().toUpperCase();
    const id = deviceIdFromBarcode(trimmed);
    if (id) {
      setScanError(null);
      navigate(`/devices/${id}`);
      return;
    }
    const isAssetCode = /^[A-Z0-9]{2,10}-[0-9]{6,10}$/.test(trimmed);
    if (!isShortDeviceBarcode(trimmed) && !isAssetCode) {
      setScanError("invalid");
      return;
    }
    resolvingBarcodeRef.current = true;
    setResolvingBarcode(true);
    setScanError(null);
    try {
      const response = await inventoryApi.resolveBarcode(trimmed);
      navigate(`/devices/${response.data.id}`);
    } catch (error) {
      setScanError(axios.isAxiosError(error) && error.response?.status === 404 ? "notFound" : "request");
    } finally {
      resolvingBarcodeRef.current = false;
      setResolvingBarcode(false);
    }
  }, [navigate]);
  useEffect(() => {
    let active = true;

    const loadDevices = async () => {
      try {
        setLoading(true);
        setError("");
        const skip = (pagination.page - 1) * pagination.pageSize;
        const { data } = await inventoryApi.list(skip, pagination.pageSize, softwareName, computerName, selectedBranch);
        if (active) {
          setDevices(data.data);
          setTotalDevices(data.total);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : t("تعذر تحميل الأجهزة.", "Unable to load devices."));
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadDevices();
    return () => {
      active = false;
    };
  }, [pagination.page, pagination.pageSize, softwareName, computerName, selectedBranch, isEnglish, reloadDevices]);

  useEffect(() => {
    if (!canChooseExportBranch) return;
    setBranchesLoading(true);
    setBranchLoadError("");
    inventoryApi.branches(true)
      .then(({ data }) => setBranches(data))
      .catch(() => setBranchLoadError(t("تعذر تحميل قائمة الفروع.", "Unable to load the branch list.")))
      .finally(() => setBranchesLoading(false));
  }, [branchRetry, canChooseExportBranch, isEnglish]);

  const exportByBranch = async () => {
    if (!canExport) return;
    setExporting(true);
    setExportError("");
    try {
      const { data } = await inventoryApi.exportHardwareInventory({
        branch: selectedBranch || undefined,
        softwareName,
        computerName,
        lang: isEnglish ? "en" : "ar",
      });
      downloadHardwareInventoryXlsx(data);
    } catch {
      setExportError(t("تعذر تصدير تقرير جرد العتاد. تحقق من صلاحيات الفرع واتصال الخادم.", "Unable to export the hardware inventory report. Check branch permissions and your server connection."));
    } finally {
      setExporting(false);
    }
  };

  const deleteDevice = async (device: InventoryListItem) => {
    if (!window.confirm(t(
      `هل تريد حذف الجهاز "${device.computerName}" ومخزونه؟`,
      `Delete device "${device.computerName}" and its inventory?`,
    ))) {
      return;
    }

    try {
      setDeletingId(device.id);
      setError("");
      await inventoryApi.remove(device.id);
      const remainingDevices = devices.filter((item) => item.id !== device.id);
      setDevices(remainingDevices);
      setTotalDevices((total) => Math.max(0, total - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("تعذر حذف الجهاز.", "Unable to delete device."));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-screen-2xl space-y-5 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title={t("الأجهزة المُدارة", "Managed Devices")}
        description={t("استعرض أجهزة المؤسسة ومواصفاتها.", "Browse managed devices and their inventory details.")}
        actions={canRequestScans ? (
          <button
            type="button"
            onClick={() => navigate("/devices/scans")}
            className="inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800"
          >
            {t("فحص مواصفات الأجهزة", "Scan device specifications")}
          </button>
        ) : undefined}
      />

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 p-4 text-red-900">
          <span>{localizeStoredText(error, isEnglish)}</span>
          <button type="button" onClick={() => setReloadDevices((current) => current + 1)} className="min-h-11 rounded-lg border border-red-300 bg-white px-3 py-2 font-medium hover:bg-red-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600">
            {t("إعادة المحاولة", "Retry")}
          </button>
        </div>
      )}
      {exportError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{localizeStoredText(exportError, isEnglish)}</div>}
      {branchLoadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <span>{localizeStoredText(branchLoadError, isEnglish)}</span>
          <button type="button" onClick={() => setBranchRetry((current) => current + 1)} className="min-h-10 rounded-lg border border-amber-300 px-3 font-semibold">{t("إعادة المحاولة", "Retry")}</button>
        </div>
      )}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="font-semibold">{t("فتح جهاز بباركود الجرد", "Open an inventory device by barcode")}</h2>
        <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); openScannedDevice(scannedCode); }}>
          <label className="block min-w-0 flex-1 text-sm font-medium">
            {t("امسح الباركود أو أدخل كود الجرد/الأصل", "Scan the inventory/asset barcode or enter the code")}
            <input dir="ltr" value={scannedCode} onChange={(event) => { setScannedCode(event.target.value); setScanError(null); }} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 text-start" />
          </label>
          <button type="submit" disabled={resolvingBarcode} className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 disabled:opacity-50">{resolvingBarcode ? t("جارٍ البحث...", "Searching...") : t("عرض الجهاز", "View device")}</button>
          <BarcodeCameraScanner onDetected={openScannedDevice} />
        </form>
        {scanError && <p role="alert" className="mt-2 text-sm text-red-700">{
          scanError === "invalid" ? t("الباركود غير صالح. استخدم كود DEV أو كود أصل مثل PC-000001.", "Invalid barcode. Use a DEV code or an asset code such as PC-000001.") :
          scanError === "notFound" ? t("لم يُعثر على جهاز بهذا الباركود.", "No device was found for this barcode.") :
          t("تعذر البحث عن الجهاز. تحقق من الاتصال وحاول مجددًا.", "Unable to look up the device. Check your connection and try again.")
        }</p>}
      </section>
      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="text-sm font-medium">
          {t("تصدير مواصفات الأجهزة حسب الفرع", "Export device specifications by branch")}
          {canChooseExportBranch ? (
            <CentralizedSelect
              id="device-export-branch"
              className="mt-1 sm:min-w-56"
              mode="single"
              label={t("فرع التصدير", "Export branch")}
              value={selectedBranch}
              onChange={setSelectedBranch}
              options={branchOptions}
              placeholder={t("كل الفروع", "All branches")}
              emptyMessage={t("لا توجد فروع مطابقة.", "No matching branches.")}
              loadingMessage={t("جارٍ تحميل الفروع...", "Loading branches...")}
              retryLabel={t("إعادة المحاولة", "Retry")}
              createErrorFallback={t("تعذر إضافة الفرع.", "Unable to add a branch.")}
              requiredMessage={t("اختر فرعًا من القائمة.", "Choose a branch from the list.")}
              selectedLabel={t("الفروع المحددة", "Selected branches")}
              removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
              loading={branchesLoading}
              error={branchLoadError}
              onRetry={() => setBranchRetry((current) => current + 1)}
            />
          ) : (
            <span className="mt-1 block rounded border bg-slate-50 px-3 py-2">{user.branch ?? t("لم يتم تعيين فرع", "No branch assigned")}</span>
          )}
        </div>
        <button onClick={() => void exportByBranch()} disabled={!canExport || exporting || (user.role === "ADMIN" && !user.branch)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
          <Download className="h-4 w-4" />
          {exporting ? t("جارٍ تصدير Excel...", "Exporting Excel...") : t("تصدير Excel (XLSX)", "Export Excel (XLSX)")}
        </button>
        <p className="w-full text-xs text-slate-500">{t("تقرير Excel يتضمن اسم الجهاز والشاشة وSSD وHDD وRAM واللوحة الأم والمعالج، مع سعات الأقراص الفيزيائية فقط.", "The Excel report includes device name, screen, SSD, HDD, RAM, motherboard, and processor, using physical disk capacities only.")}</p>
      </section>

      <div className="flex flex-col items-stretch gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:flex-wrap sm:items-end sm:p-5">
      <label className="relative block min-w-0 max-w-md flex-1 sm:min-w-64">
        <Search className="ui-inline-start-icon h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={computerName}
          onChange={(event) => {
            setComputerName(event.target.value);
            pagination.setPage(1);
          }}
          placeholder={t("ابحث باسم الجهاز...", "Search by device name...")}
          aria-label={t("البحث باسم الجهاز", "Search by device name")}
          className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        />
      </label>
      <label className="block min-w-0 max-w-md flex-1 sm:min-w-64">
        <span className="mb-1 block text-sm font-medium">{t("البحث باسم البرنامج", "Search by software name")}</span>
        <input
          type="search"
          value={softwareName}
          onChange={(event) => {
            setSoftwareName(event.target.value);
            pagination.setPage(1);
          }}
          placeholder={t("ابحث عن برنامج لمقارنة وجوده على الأجهزة...", "Search for software to compare across devices...")}
          aria-label={t("البحث باسم البرنامج", "Search by software name")}
          className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        />
      </label>
      <div className="block min-w-0 text-sm font-medium sm:min-w-48">
        {t("فرع الأجهزة", "Device branch")}
        {canChooseDeviceBranch ? (
          <CentralizedSelect
            id="device-list-branch"
            className="mt-1"
            mode="single"
            label={t("فرع الأجهزة", "Device branch")}
            value={selectedBranch}
            onChange={(value) => { setSelectedBranch(value); pagination.setPage(1); }}
            options={branchOptions}
            placeholder={t("كل الفروع", "All branches")}
            emptyMessage={t("لا توجد فروع مطابقة.", "No matching branches.")}
            loadingMessage={t("جارٍ تحميل الفروع...", "Loading branches...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة الفرع.", "Unable to add a branch.")}
            requiredMessage={t("اختر فرعًا من القائمة.", "Choose a branch from the list.")}
            selectedLabel={t("الفروع المحددة", "Selected branches")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            loading={branchesLoading}
            error={branchLoadError}
            onRetry={() => setBranchRetry((current) => current + 1)}
          />
        ) : <span className="mt-1 block rounded border bg-slate-50 px-3 py-2">{user.branch ?? t("لم يتم تعيين فرع", "No branch assigned")}</span>}
      </div>
      </div>

      {(computerName || softwareName || (canChooseDeviceBranch && selectedBranch)) && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-700">{t("عوامل التصفية:", "Active filters:")}</span>
          {computerName && <span className="rounded-full bg-slate-100 px-3 py-1">{t("الجهاز:", "Device:")} {computerName}</span>}
          {softwareName && <span className="rounded-full bg-slate-100 px-3 py-1">{t("البرنامج:", "Software:")} {softwareName}</span>}
          {canChooseDeviceBranch && selectedBranch && <span className="rounded-full bg-slate-100 px-3 py-1">{t("الفرع:", "Branch:")} {selectedBranch}</span>}
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-blue-800 hover:bg-blue-50"
            onClick={() => {
              setComputerName("");
              setSoftwareName("");
              if (canChooseDeviceBranch) setSelectedBranch("");
              pagination.setPage(1);
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            {t("مسح الكل", "Clear all")}
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm" aria-busy={loading}>
        <ResizableTable storageKey="managed-device-inventory" className="w-full min-w-[1280px] text-start">
          <thead className="sticky top-0 border-b bg-slate-100 text-slate-700">
            <tr>
              <th scope="col" className="px-6 py-3 text-start">{t("اسم الجهاز", "Computer name")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("عنوان IP", "IP address")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("نوع الجهاز", "Device type")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("الفرع", "Branch")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("المستخدم", "User")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("الموظف المسؤول", "Assigned employee")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("نظام التشغيل", "Operating system")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("البرنامج / الإصدار", "Software / version")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("آخر ظهور", "Last seen")}</th>
              <th scope="col" className="px-6 py-3 text-start">{t("الإجراءات", "Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((device) => {
              const matchingSoftware = (device.installedSoftware ?? device.software ?? [])
                .filter((item) =>
                  item.name.toLocaleLowerCase().includes(normalizedSoftwareName),
                );
              return (
              <tr key={device.id} className="border-b transition-colors hover:bg-slate-50">
                <td className="px-6 py-4 font-medium">{device.computerName}</td>
                <td className="px-6 py-4 font-mono text-sm" dir="ltr">
                  {ipv4AddressesForDisplay(device.ipAddresses).join(", ") || "—"}
                </td>
                <td className="px-6 py-4 text-sm">
                  {device.formFactor === "LAPTOP"
                    ? t("كمبيوتر محمول", "Laptop")
                    : device.formFactor === "PC"
                      ? t("كمبيوتر مكتبي", "Desktop PC")
                      : t("غير محدد", "Unspecified")}
                </td>
                <td className="px-6 py-4 text-sm">{device.branch ?? t("غير محدد", "Unspecified")}</td>
                <td className="px-6 py-4 text-sm text-slate-600">
                  {device.loggedInUser || "—"}
                </td>
                <td className="px-6 py-4 text-sm">
                  {device.owner ? (
                    <>
                      <span className="block font-medium">{device.owner.fullName}</span>
                      <span className="block text-xs text-slate-600" dir="ltr">{device.owner.username}</span>
                    </>
                  ) : device.linkedAsset?.employee?.name ? (
                    <div>
                      <span className="block font-medium">{device.linkedAsset.employee.name}</span>
                      <span className="block text-xs text-slate-600">
                        {t("من سجل الأصول", "From the asset register")}
                        {device.linkedAsset.employee.email && (
                          <span dir="ltr" className="ms-1">({device.linkedAsset.employee.email})</span>
                        )}
                      </span>
                    </div>
                  ) : <span className="text-slate-500">{t("غير مسند", "Unassigned")}</span>}
                </td>
                <td className="px-6 py-4 text-sm">
                  {device.osName} {device.osVersion ? `(${device.osVersion})` : ""}
                </td>
                <td className="px-6 py-4 text-sm">
                  {normalizedSoftwareName
                    ? matchingSoftware.length
                      ? matchingSoftware.map((item) => (
                          <div key={item.id} className="whitespace-nowrap">
                            <span className="font-medium">{item.name}</span>
                            <span dir="ltr" className="ms-2 text-slate-700">{item.version}</span>
                          </div>
                        ))
                      : <span className="font-medium text-amber-700">{t("غير مثبت على هذا الجهاز", "Not installed on this device")}</span>
                    : <span className="text-slate-400">{t("ابحث عن برنامج لمقارنة الإصدارات", "Search for a program to compare versions")}</span>}
                </td>
                <td className="px-6 py-4 text-sm text-slate-500">
                  {new Date(device.lastSeenAt).toLocaleDateString("en-GB")}
                </td>
                <td className="px-6 py-4 text-center">
                  <div className="inline-flex items-center gap-2">
                    <button
                      onClick={() => navigate(`/devices/${device.id}`)}
                      className="inline-flex min-h-10 items-center gap-1 rounded px-2 text-blue-700 hover:bg-blue-50 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                    >
                      {t("عرض", "View")}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    {canDelete && (
                      <DeviceRowActions
                        open={openActionMenuId === device.id}
                        onOpenChange={(menuOpen) => setOpenActionMenuId(menuOpen ? device.id : null)}
                        onDelete={() => void deleteDevice(device)}
                        deleting={deletingId === device.id}
                        labels={{
                          actions: t(`إجراءات ${device.computerName}`, `Actions for ${device.computerName}`),
                          deleteLabel: t("حذف", "Delete"),
                          deletingLabel: t("جارٍ الحذف...", "Deleting..."),
                        }}
                      />
                    )}
                  </div>
                </td>
              </tr>
              );
            })}
            {loading && devices.length === 0 && (
              <tr>
                <td colSpan={10} className="px-6 py-8 text-center text-slate-500">
                  <div className="ui-skeleton mx-auto h-5 w-full max-w-sm" role="status" aria-label={t("جارٍ تحميل الأجهزة...", "Loading devices...")} />
                </td>
              </tr>
            )}
            {!loading && devices.length === 0 && (
              <tr>
                <td colSpan={10} className="px-6 py-8 text-center text-slate-500">
                  {computerName || softwareName
                    ? t("لا توجد أجهزة مطابقة لخيارات البحث.", "No devices match the selected filters.")
                    : t("لا توجد أجهزة مسجلة.", "No devices have been registered.")}
                </td>
              </tr>
            )}
          </tbody>
        </ResizableTable>
      </div>

      <Pagination {...pagination} onPage={pagination.setPage} onPageSize={pagination.setPageSize} />
    </div>
  );
}