import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppUser, BranchPattern, ExportDevice, InventoryListItem, inventoryApi } from "../lib/api";
import { ChevronRight, Download, MoreHorizontal, Search, Trash2, X } from "lucide-react";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { PageHeader } from "../components/Ui";

interface DeviceListProps {
  user: AppUser;
}

const DEVICE_ERROR_TRANSLATIONS: Record<string, string> = {
  "تعذر تحميل الأجهزة.": "Unable to load devices.",
  "تعذر تحميل قواعد ربط الأجهزة بالفروع.": "Unable to load device-to-branch rules.",
  "تعذر تصدير الأجهزة. تحقق من صلاحيات الفرع واتصال الخادم.": "Unable to export devices. Check branch permissions and your server connection.",
  "تعذر حذف الجهاز.": "Unable to delete device.",
};

function localizeStoredText(value: string, isEnglish: boolean) {
  if (isEnglish) return DEVICE_ERROR_TRANSLATIONS[value] ?? value;
  return Object.entries(DEVICE_ERROR_TRANSLATIONS).find(([, english]) => english === value)?.[0] ?? value;
}

function csvCell(value: string | number | null | undefined) {
  let text = String(value ?? "");
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportDevicesCsv(devices: ExportDevice[]) {
  const rows = [
    [
      "اسم الجهاز", "عناوين IP", "نوع الجهاز", "النطاق", "الفرع", "نظام التشغيل", "إصدار النظام", "بنية النظام",
      "المعالج", "أنوية المعالج", "مسارات المعالجة", "سرعة المعالج MHz", "معمارية المعالج",
      "الشركة المصنّعة للوحة الأم", "طراز اللوحة الأم", "الرقم التسلسلي للوحة الأم", "الذاكرة", "وحدات التخزين",
      "الشاشات", "آخر ظهور",
    ],
    ...devices.map((device) => [
      device.computerName,
      device.ipAddresses.join("; "),
      device.formFactor,
      device.domain,
      device.branch,
      device.osName,
      device.osVersion,
      device.osBuild,
      device.cpu?.model,
      device.cpu?.cores,
      device.cpu?.threads,
      device.cpu?.clockSpeedMhz,
      device.cpu?.architecture,
      device.motherboard?.manufacturer,
      device.motherboard?.model,
      device.motherboard?.serialNumber,
      device.ramModules.map((ram) => `${ram.capacityGb}GB ${ram.speedMhz}MHz${ram.slot ? ` (${ram.slot})` : ""}`).join("; "),
      device.disks.map((disk) => `${disk.type} ${disk.totalSpaceGb}GB (free ${disk.freeSpaceGb}GB)`).join("; "),
      device.components.map((monitor) =>
        [monitor.name, monitor.manufacturer, monitor.model, monitor.sizeInches ? `${monitor.sizeInches}"` : "", monitor.details]
          .filter(Boolean)
          .join(" "),
      ).join("; "),
      new Date(device.lastSeenAt).toISOString(),
    ]),
  ];
  const content = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "devices-by-branch.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DeviceList({ user }: DeviceListProps) {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const navigate = useNavigate();
  const [devices, setDevices] = useState<InventoryListItem[]>([]);
  const [totalDevices, setTotalDevices] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadDevices, setReloadDevices] = useState(0);
  const [softwareName, setSoftwareName] = useState("");
  const [computerName, setComputerName] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [branchPatterns, setBranchPatterns] = useState<BranchPattern[]>([]);
  const [selectedBranch, setSelectedBranch] = useState(user.role === "ADMIN" ? user.branch ?? "" : "");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const canRequestScans = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const canChooseExportBranch = user.role === "SUPER_ADMIN";
  const canChooseDeviceBranch = user.role === "SUPER_ADMIN";
  const branchNames = [...new Set(branchPatterns.map((rule) => rule.branch))].sort();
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
    inventoryApi.branchPatterns()
      .then(({ data }) => setBranchPatterns(data))
      .catch(() => setExportError(t("تعذر تحميل قواعد ربط الأجهزة بالفروع.", "Unable to load device-to-branch rules.")));
  }, [canChooseExportBranch, isEnglish]);

  const exportByBranch = async () => {
    setExporting(true);
    setExportError("");
    try {
      const { data } = await inventoryApi.exportDevices(
        selectedBranch || undefined,
        softwareName,
        computerName,
      );
      exportDevicesCsv(data);
    } catch {
      setExportError(t("تعذر تصدير الأجهزة. تحقق من صلاحيات الفرع واتصال الخادم.", "Unable to export devices. Check branch permissions and your server connection."));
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
      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <label className="text-sm font-medium">
          {t("تصدير مواصفات الأجهزة حسب الفرع", "Export device specifications by branch")}
          {canChooseExportBranch ? (
            <select aria-label={t("فرع التصدير", "Export branch")} value={selectedBranch} onChange={(event) => setSelectedBranch(event.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 sm:w-auto sm:min-w-56">
              <option value="">{t("كل الفروع", "All branches")}</option>
              {branchNames.map((branch) => <option key={branch}>{branch}</option>)}
            </select>
          ) : (
            <span className="mt-1 block rounded border bg-slate-50 px-3 py-2">{user.branch ?? t("لم يتم تعيين فرع", "No branch assigned")}</span>
          )}
        </label>
        <button onClick={() => void exportByBranch()} disabled={exporting || (user.role === "ADMIN" && !user.branch)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
          <Download className="h-4 w-4" />
          {exporting ? t("جارٍ التصدير...", "Exporting...") : t("تصدير CSV لبرنامج Excel", "Export CSV for Excel")}
        </button>
        <p className="w-full text-xs text-slate-500">{t("التصدير يحتوي المواصفات والرام والتخزين والشاشات المرتبطة فقط، دون قائمة البرامج.", "The export includes specifications, memory, storage, and connected displays, but not the software list.")}</p>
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
      <label className="block min-w-0 text-sm font-medium sm:min-w-48">
        {t("فرع الأجهزة", "Device branch")}
        {canChooseDeviceBranch ? (
          <select aria-label={t("فرع الأجهزة", "Device branch")} value={selectedBranch} onChange={(event) => { setSelectedBranch(event.target.value); pagination.setPage(1); }} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
            <option value="">{t("كل الفروع", "All branches")}</option>
            {branchNames.map((branch) => <option key={branch}>{branch}</option>)}
          </select>
        ) : <span className="mt-1 block rounded border bg-slate-50 px-3 py-2">{user.branch ?? t("لم يتم تعيين فرع", "No branch assigned")}</span>}
      </label>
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
                  {(device.ipAddresses ?? []).join(", ") || "—"}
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
                    <details className="relative">
                      <summary
                        aria-label={t(`إجراءات ${device.computerName}`, `Actions for ${device.computerName}`)}
                        className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 [&::-webkit-details-marker]:hidden"
                      >
                        <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
                      </summary>
                      <div className="absolute end-0 z-10 mt-1 min-w-36 rounded-lg border border-slate-200 bg-white p-1 text-start shadow-lg">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.currentTarget.closest("details")?.removeAttribute("open");
                            void deleteDevice(device);
                          }}
                          disabled={deletingId === device.id}
                          className="flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          {deletingId === device.id ? t("جارٍ الحذف...", "Deleting...") : t("حذف", "Delete")}
                        </button>
                      </div>
                    </details>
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