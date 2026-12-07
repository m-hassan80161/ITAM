import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AssetEmployee, AssetMaintenance, AssetType, TrackedAsset, assetsApi } from "../lib/api";
import { ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { ChevronDown, ChevronUp, Pencil, Trash2 } from "lucide-react";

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

const ENGLISH_MESSAGES: Record<string, string> = {
  "رقم الجهاز غير موجود.": "Device ID is missing.",
  "تعذر تحميل بيانات الجهاز.": "Could not load device details.",
  "تعذر تحميل خيارات الفروع والموظفين.": "Could not load branch and employee options.",
  "تم تحديث مكان الجهاز وبيانات الموظف وإضافة الحركة إلى السجل.": "The device location and employee details were updated, and the movement was added to the history.",
  "تعذر تحديث بيانات الموقع أو الموظف. راجع البيانات وحاول مرة أخرى.": "Could not update the location or employee details. Check the information and try again.",
  "تم تسجيل الصيانة والفواتير وربطها بالجهاز.": "Maintenance and invoices were recorded and linked to the device.",
  "تعذر تسجيل الصيانة.": "Could not record maintenance.",
  "تم حفظ الصورة بتاريخها ومكان الجهاز وبيانات الموظف وقت التصوير.": "The photo was saved with the device location and employee details recorded at the time it was taken.",
  "تعذر رفع الصورة. استخدم صورة PNG أو JPEG حتى 10MB.": "Could not upload the photo. Use a PNG or JPEG image up to 10 MB.",
  "تعذر فتح فاتورة الصيانة.": "Could not open the maintenance invoice.",
  "تعذر فتح صورة الجهاز.": "Could not open the device photo.",
  "تم تحديث سجل الصيانة.": "The maintenance record was updated.",
  "تعذر تحديث سجل الصيانة. راجع البيانات وحاول مرة أخرى.": "Could not update the maintenance record. Check the information and try again.",
  "تعذر حذف الأصل. أعد تحميل الصفحة وحاول مرة أخرى.": "Could not delete the asset. Reload the page and try again.",
};

function translateMessage(message: string, isEnglish: boolean) {
  return isEnglish ? ENGLISH_MESSAGES[message] ?? message : message;
}

function localDateInputValue() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function dateInputValue(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return localDateInputValue();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function formatDate(value: string, isEnglish: boolean) {
  return new Date(value).toLocaleString(isEnglish ? "en-US" : "ar-EG");
}

type AssetAttachmentPreview = {
  url: string;
  fileName: string;
  mimeType: string;
};

export function AssetDetail() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const barcodeRef = useRef<SVGSVGElement>(null);
  const [asset, setAsset] = useState<TrackedAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<AssetAttachmentPreview | null>(null);
  const [notice, setNotice] = useState(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [branches, setBranches] = useState<Array<{ name: string }>>([]);
  const [employees, setEmployees] = useState<AssetEmployee[]>([]);
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [isNewEmployee, setIsNewEmployee] = useState(false);
  const [employeeName, setEmployeeName] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [summary, setSummary] = useState("");
  const [details, setDetails] = useState("");
  const [invoiceFiles, setInvoiceFiles] = useState<File[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoCaption, setPhotoCaption] = useState("");
  const [maintenanceDate, setMaintenanceDate] = useState(localDateInputValue);
  const [savingLocation, setSavingLocation] = useState(false);
  const [savingMaintenance, setSavingMaintenance] = useState(false);
  const [editingMaintenance, setEditingMaintenance] = useState<AssetMaintenance | null>(null);
  const [editMaintenanceDate, setEditMaintenanceDate] = useState("");
  const [editMaintenanceSummary, setEditMaintenanceSummary] = useState("");
  const [editMaintenanceDetails, setEditMaintenanceDetails] = useState("");
  const [savingMaintenanceEdit, setSavingMaintenanceEdit] = useState(false);
  const [expandedMaintenanceIds, setExpandedMaintenanceIds] = useState<string[]>([]);
  const [deleteAssetOpen, setDeleteAssetOpen] = useState(false);
  const [deletingAsset, setDeletingAsset] = useState(false);
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);
  const movementPages = usePagination(asset?.locationHistory ?? [], {
    storageKey: `asset-${id}-movement`,
    defaultSize: 10,
    queryKey: "assetMovement",
    resetKey: id,
  });
  const maintenancePages = usePagination(asset?.maintenance ?? [], {
    storageKey: `asset-${id}-maintenance`,
    defaultSize: 10,
    queryKey: "assetMaintenance",
    resetKey: id,
  });
  const photoPages = usePagination(asset?.photos ?? [], {
    storageKey: `asset-${id}-photos`,
    defaultSize: 10,
    queryKey: "assetPhotos",
    resetKey: id,
  });

  const loadAsset = useCallback(async () => {
    if (!id) {
      setError("رقم الجهاز غير موجود.");
      setLoading(false);
      return;
    }
    try {
      setError("");
      const { data } = await assetsApi.detail(id);
      setAsset(data);
      setBranch(data.branch ?? data.location);
      setDepartment(data.department ?? "");
      setEmployeeId(data.employee?.id ?? "");
      setIsNewEmployee(false);
      setEmployeeName("");
      setEmployeeEmail("");
    } catch {
      setError("تعذر تحميل بيانات الجهاز.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadAsset();
  }, [loadAsset]);

  useEffect(() => {
    assetsApi.options()
      .then(({ data }) => {
        setBranches(data.branches);
        setEmployees(data.employees);
      })
      .catch(() => setError("تعذر تحميل خيارات الفروع والموظفين."));
  }, []);

  useEffect(() => {
    if (!asset || !barcodeRef.current) return;
    JsBarcode(barcodeRef.current, asset.assetCode, {
      format: "CODE128",
      displayValue: false,
      height: 48,
      width: 1.6,
      margin: 0,
      background: "#ffffff",
      lineColor: "#000000",
    });
  }, [asset?.assetCode]);

  const updateAssignment = async (event: FormEvent) => {
    event.preventDefault();
    if (!id) return;
    setSavingLocation(true);
    setError("");
    setNotice("");
    try {
      const { data } = await assetsApi.updateAssignment(id, {
        branch,
        ...(department.trim() ? { department: department.trim() } : {}),
        ...(employeeId
          ? { employeeId }
          : isNewEmployee
            ? { employeeName: employeeName.trim(), employeeEmail: employeeEmail.trim() }
            : {}),
      });
      setAsset(data);
      setNotice("تم تحديث مكان الجهاز وبيانات الموظف وإضافة الحركة إلى السجل.");
    } catch {
      setError("تعذر تحديث بيانات الموقع أو الموظف. راجع البيانات وحاول مرة أخرى.");
    } finally {
      setSavingLocation(false);
    }
  };

  const addMaintenance = async (event: FormEvent) => {
    event.preventDefault();
    if (!id) return;
    setSavingMaintenance(true);
    setError("");
    setNotice("");
    try {
      await assetsApi.addMaintenance(id, {
        maintenanceDate: new Date(`${maintenanceDate}T12:00:00`).toISOString(),
        summary: summary.trim(),
        ...(details.trim() ? { details: details.trim() } : {}),
        ...(invoiceFiles.length ? { files: invoiceFiles } : {}),
      });
      setSummary("");
      setDetails("");
      setInvoiceFiles([]);
      await loadAsset();
      setNotice("تم تسجيل الصيانة والفواتير وربطها بالجهاز.");
    } catch {
      setError("تعذر تسجيل الصيانة.");
    } finally {
      setSavingMaintenance(false);
    }
  };

  const beginMaintenanceEdit = (record: AssetMaintenance) => {
    setEditingMaintenance(record);
    setEditMaintenanceDate(dateInputValue(record.maintenanceDate));
    setEditMaintenanceSummary(record.summary);
    setEditMaintenanceDetails(record.details ?? "");
    setError("");
  };

  const saveMaintenanceEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!id || !editingMaintenance) return;
    setSavingMaintenanceEdit(true);
    setError("");
    setNotice("");
    try {
      await assetsApi.updateMaintenance(id, editingMaintenance.id, {
        maintenanceDate: new Date(`${editMaintenanceDate}T12:00:00`).toISOString(),
        summary: editMaintenanceSummary.trim(),
        details: editMaintenanceDetails.trim() || null,
      });
      setEditingMaintenance(null);
      await loadAsset();
      setNotice("تم تحديث سجل الصيانة.");
    } catch {
      setError("تعذر تحديث سجل الصيانة. راجع البيانات وحاول مرة أخرى.");
    } finally {
      setSavingMaintenanceEdit(false);
    }
  };

  const deleteAsset = async () => {
    if (!id) return;
    setDeletingAsset(true);
    setError("");
    try {
      await assetsApi.delete(id);
      navigate("/assets");
    } catch {
      setError("تعذر حذف الأصل. أعد تحميل الصفحة وحاول مرة أخرى.");
      setDeleteAssetOpen(false);
    } finally {
      setDeletingAsset(false);
    }
  };

  const addPhoto = async (event: FormEvent) => {
    event.preventDefault();
    if (!id || !photoFile) return;
    setError("");
    setNotice("");
    try {
      await assetsApi.addPhoto(id, photoFile, photoCaption);
      setPhotoFile(null);
      setPhotoCaption("");
      await loadAsset();
      setNotice("تم حفظ الصورة بتاريخها ومكان الجهاز وبيانات الموظف وقت التصوير.");
    } catch {
      setError("تعذر رفع الصورة. استخدم صورة PNG أو JPEG حتى 10MB.");
    }
  };

  const openFileData = (fileUrl: string, fileName: string, mimeType: string, inline = false) => {
    const [, encoded] = fileUrl.split(",", 2);
    if (!encoded) throw new Error("Invalid asset attachment response");
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    if (inline || mimeType.startsWith("image/") || mimeType.startsWith("video/") || mimeType === "application/pdf") {
      setPreview({ url, fileName, mimeType });
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = url;
    if (!inline) anchor.download = fileName;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const downloadInvoice = async (maintenanceId: string, invoiceId: string) => {
    if (!id) return;
    try {
      const { data } = await assetsApi.invoice(id, maintenanceId, invoiceId);
      openFileData(data.fileUrl, data.fileName, data.mimeType);
    } catch {
      setError("تعذر فتح فاتورة الصيانة.");
    }
  };

  const openPhoto = async (photoId: string) => {
    if (!id) return;
    try {
      const { data } = await assetsApi.photo(id, photoId);
      openFileData(data.fileUrl, data.fileName, data.mimeType, true);
    } catch {
      setError("تعذر فتح صورة الجهاز.");
    }
  };

  if (loading) return <div className="ui-card p-5"><Skeleton label={t("جارٍ تحميل بيانات الجهاز...", "Loading device details...")} /></div>;
  if (error && !asset) return <ErrorState description={translateMessage(error, isEnglish)} onRetry={() => void loadAsset()} />;
  if (!asset) return <EmptyState title={t("الجهاز غير موجود", "Device not found")} />;

  return (
    <section className="space-y-6">
      <style>{`@media print { body * { visibility: hidden !important; } .asset-label, .asset-label * { visibility: visible !important; } .asset-label { position: fixed; inset: 0 auto auto 0; width: 64mm; padding: 2mm; color: #000; background: #fff; } }`}</style>
      <div className="print:hidden">
        <Link to="/assets" className="text-sm text-blue-700 hover:underline">{t("العودة إلى سجل الأصول", "Back to the asset register")}</Link>
        <p className="mb-2 font-mono text-lg font-semibold text-blue-800" dir="ltr">{asset.assetCode}</p>
        <PageHeader
          title={asset.modelName}
          description={`${isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type]} · ${asset.location}`}
          actions={<div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setDeleteAssetOpen(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-300 px-4 py-2 text-center font-medium text-red-800 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t("حذف الأصل", "Delete asset")}
            </button>
            <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("طباعة ملصق الجهاز", "Print device label")}</button>
          </div>}
        />
        {asset.manufacturerSerialNumber && <p className="mt-2 text-sm text-slate-600">{t("السيريال الأصلي للجهاز: ", "Manufacturer serial number: ")}<span className="font-mono" dir="ltr">{asset.manufacturerSerialNumber}</span></p>}
        {notice && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">{translateMessage(notice, isEnglish)}</p>}
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{translateMessage(error, isEnglish)}</p>}
      </div>

      <div className="asset-label print-label hidden rounded border border-slate-300 bg-white p-3 text-center print:block">
        <p className="text-xs">{isEnglish ? ASSET_TYPE_LABELS_EN[asset.type] : ASSET_TYPE_LABELS[asset.type]} · {asset.modelName}</p>
        <svg ref={barcodeRef} className="mx-auto mt-1 h-12 max-w-full" aria-label={`${t("باركود الجهاز", "Device barcode")} ${asset.assetCode}`} />
        <p className="font-mono text-lg font-bold tracking-wider" dir="ltr">{asset.assetCode}</p>
        <p className="mt-1 text-xs">{asset.location}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 print:hidden">
        <form onSubmit={(event) => void updateAssignment(event)} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-xl font-semibold">{t("الموقع والموظف المسؤول", "Location and Assigned Employee")}</h2>
          <label className="block text-sm font-medium">{t("الفرع", "Branch")}
            <select required value={branch} onChange={(event) => setBranch(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              <option value="">{t("اختر الفرع", "Select a branch")}</option>
              {branches.map(({ name }) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">{t("الإدارة (اختياري)", "Department (optional)")}
            <input value={department} onChange={(event) => setDepartment(event.target.value)} maxLength={160} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <label className="block text-sm font-medium">{t("الموظف المرتبط بالجهاز (اختياري)", "Assigned employee (optional)")}
            <select value={employeeId || (isNewEmployee ? "new" : "")} onChange={(event) => { setIsNewEmployee(event.target.value === "new"); setEmployeeId(event.target.value === "new" ? "" : event.target.value); setEmployeeName(""); setEmployeeEmail(""); }} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
              <option value="">{t("بدون موظف مرتبط", "No employee assigned")}</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}{employee.email ? ` — \u2066${employee.email}\u2069` : ""}</option>)}
              <option value="new">{t("تسجيل موظف جديد", "Register a new employee")}</option>
            </select>
          </label>
          {isNewEmployee && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium">{t("اسم الموظف", "Employee name")}
                <input required value={employeeName} onChange={(event) => setEmployeeName(event.target.value)} maxLength={160} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
              </label>
              <label className="block text-sm font-medium">{t("البريد الإلكتروني", "Email address")}
                <input required type="email" value={employeeEmail} onChange={(event) => setEmployeeEmail(event.target.value)} maxLength={254} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" dir="ltr" />
              </label>
              <p className="text-xs text-slate-500 sm:col-span-2">{t("إذا كان البريد مسجلًا من قبل، سيتم ربط الموظف الموجود بدل إنشاء نسخة جديدة.", "If the email is already registered, the existing employee will be linked instead of creating a duplicate.")}</p>
            </div>
          )}
          <button disabled={savingLocation || !branch || (isNewEmployee && (!employeeName.trim() || !employeeEmail.trim()))} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            {savingLocation ? t("جارٍ الحفظ...", "Saving...") : t("حفظ ونقل الجهاز", "Save and Move Device")}
          </button>
        </form>

        <form onSubmit={(event) => void addMaintenance(event)} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-xl font-semibold">{t("تسجيل صيانة", "Record Maintenance")}</h2>
          <label className="block text-sm font-medium">
            {t("تاريخ الصيانة", "Maintenance date")}
            <input required type="date" value={maintenanceDate} onChange={(event) => setMaintenanceDate(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <label className="block text-sm font-medium">
            {t("ملخص الصيانة", "Maintenance summary")}
            <input required value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={200} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" placeholder={t("مثال: تغيير خرطوشة الحبر", "e.g. Replace toner cartridge")} />
          </label>
          <label className="block text-sm font-medium">
            {t("تفاصيل إضافية", "Additional details")}
            <textarea value={details} onChange={(event) => setDetails(event.target.value)} maxLength={4000} rows={3} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <label className="block text-sm font-medium">
            {t("فواتير الصيانة (PDF أو PNG/JPEG، حتى 5 ملفات، 10MB لكل ملف)", "Maintenance invoices (PDF or PNG/JPEG, up to 5 files, 10 MB each)")}
            <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={(event) => setInvoiceFiles(Array.from(event.target.files ?? []))} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
          </label>
          <button disabled={savingMaintenance} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            {savingMaintenance ? t("جارٍ التسجيل...", "Saving...") : t("إضافة سجل الصيانة", "Add maintenance record")}
          </button>
        </form>
      </div>

      <form onSubmit={(event) => void addPhoto(event)} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 print:hidden">
        <h2 className="text-xl font-semibold">{t("إضافة صورة لحالة الجهاز", "Add a Device Condition Photo")}</h2>
        <p className="text-sm text-slate-600">{t("يُحفظ تاريخ الصورة والفرع والإدارة والموظف كما هي وقت رفعها.", "The photo date, branch, department, and employee details are saved as they were at upload time.")}</p>
        <label className="block text-sm font-medium">
          {t("صورة PNG أو JPEG (10MB كحد أقصى)", "PNG or JPEG image (up to 10 MB)")}
          <input required type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
        </label>
        <label className="block text-sm font-medium">{t("وصف (اختياري)", "Caption (optional)")}
          <input value={photoCaption} onChange={(event) => setPhotoCaption(event.target.value)} maxLength={300} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
        </label>
        <button disabled={!photoFile} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{t("حفظ الصورة", "Save photo")}</button>
      </form>

      <div className="grid gap-6 lg:grid-cols-2 print:hidden">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-4 text-xl font-semibold">{t("سجل تحركات الجهاز", "Device Movement History")}</h2>
          {!asset.locationHistory?.length ? <p className="text-slate-500">{t("لا توجد حركات مسجلة.", "No movement records.")}</p> : (
            <ol className="space-y-3">
              {movementPages.pageItems.map((change) => (
                <li key={change.id} className="border-s-2 border-blue-200 ps-3">
                  <p className="font-medium">{change.fromLocation ? `${t("من", "From")} ${change.fromLocation} ${t("إلى", "to")} ${change.toLocation}` : `${t("تم تسجيل الجهاز في", "Device registered at")} ${change.toLocation}`}</p>
                  {(change.fromDepartment || change.toDepartment) && <p className="text-sm text-slate-600">{t("الإدارة: ", "Department: ")}{change.fromDepartment || "—"} ← {change.toDepartment || "—"}</p>}
                  {(change.fromEmployeeName || change.toEmployeeName) && <p className="text-sm text-slate-600">{t("الموظف: ", "Employee: ")}{change.fromEmployeeName || "—"} ← {change.toEmployeeName || "—"}</p>}
                  <p className="mt-1 text-sm text-slate-500">{formatDate(change.changedAt, isEnglish)} · {change.changedByName}</p>
                </li>
              ))}
            </ol>
          )}
          {movementPages.total > 0 && <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
            <Pagination {...movementPages} onPage={movementPages.setPage} onPageSize={movementPages.setPageSize} sizes={[10, 20, 30, 50]} />
          </div>}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="mb-4 text-xl font-semibold">{t("سجل الصيانات", "Maintenance History")}</h2>
          {!asset.maintenance?.length ? <p className="text-slate-500">{t("لا توجد صيانات مسجلة.", "No maintenance records.")}</p> : (
            <ol className="space-y-3">
              {maintenancePages.pageItems.map((record) => (
                <li key={record.id} className="border-s-2 border-emerald-200 ps-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{record.summary}</p>
                      <p className="mt-1 text-sm text-slate-500">{formatDate(record.maintenanceDate, isEnglish)} · {t("سجلها", "Recorded by")} {record.createdByName}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        aria-expanded={expandedMaintenanceIds.includes(record.id)}
                        onClick={() => setExpandedMaintenanceIds((current) =>
                          current.includes(record.id)
                            ? current.filter((value) => value !== record.id)
                            : [...current, record.id],
                        )}
                        className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                      >
                        {expandedMaintenanceIds.includes(record.id)
                          ? <ChevronUp className="h-4 w-4" aria-hidden="true" />
                          : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                        {t("عرض التفاصيل", "View details")}
                      </button>
                      <button type="button" onClick={() => beginMaintenanceEdit(record)} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-blue-300 px-3 py-2 text-sm text-blue-800 hover:bg-blue-50">
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        {t("تعديل", "Edit")}
                      </button>
                    </div>
                  </div>
                  {expandedMaintenanceIds.includes(record.id) && (
                    <p className="mt-2 whitespace-pre-wrap text-slate-700">
                      {record.details || t("لا توجد تفاصيل إضافية لهذا السجل.", "No additional details for this record.")}
                    </p>
                  )}
                  {!!record.invoices?.length && <ul className="mt-2 flex flex-wrap gap-2">{record.invoices.map((invoice) => <li key={invoice.id}><button type="button" onClick={() => void downloadInvoice(record.id, invoice.id)} className="rounded border px-2 py-1 text-sm text-blue-700 hover:bg-blue-50">{invoice.fileName}</button></li>)}</ul>}
                </li>
              ))}
            </ol>
          )}
          {maintenancePages.total > 0 && <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
            <Pagination {...maintenancePages} onPage={maintenancePages.setPage} onPageSize={maintenancePages.setPageSize} sizes={[10, 20, 30, 50]} />
          </div>}
          <Modal
            open={editingMaintenance !== null}
            title={t("تعديل سجل الصيانة", "Edit maintenance record")}
            onClose={() => setEditingMaintenance(null)}
            closeDisabled={savingMaintenanceEdit}
            className="max-w-2xl"
          >
            <form onSubmit={(event) => void saveMaintenanceEdit(event)} className="space-y-4">
              <label className="block text-sm font-medium">
                {t("تاريخ الصيانة", "Maintenance date")}
                <input required type="date" value={editMaintenanceDate} onChange={(event) => setEditMaintenanceDate(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="block text-sm font-medium">
                {t("ملخص الصيانة", "Maintenance summary")}
                <input required maxLength={200} value={editMaintenanceSummary} onChange={(event) => setEditMaintenanceSummary(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="block text-sm font-medium">
                {t("التفاصيل", "Details")}
                <textarea maxLength={4000} rows={5} value={editMaintenanceDetails} onChange={(event) => setEditMaintenanceDetails(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">{translateMessage(error, isEnglish)}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" disabled={savingMaintenanceEdit} onClick={() => setEditingMaintenance(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 disabled:opacity-50">{t("إلغاء", "Cancel")}</button>
                <button type="submit" disabled={savingMaintenanceEdit || !editMaintenanceSummary.trim()} className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-medium text-white disabled:opacity-50">{savingMaintenanceEdit ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التعديلات", "Save changes")}</button>
              </div>
            </form>
          </Modal>
          <ConfirmDialog
            open={deleteAssetOpen}
            title={t("تأكيد حذف الأصل", "Confirm asset deletion")}
            description={t(
              `سيتم حذف الأصل ${asset.assetCode} نهائيًا مع سجل الصيانة والتحركات والصور والفواتير المرتبطة به. لن يُعاد استخدام رقم الأصل.`,
              `Asset ${asset.assetCode} will be permanently deleted together with its maintenance history, movements, photos, and invoices. Its asset number will not be reused.`,
            )}
            confirmLabel={t("حذف الأصل نهائيًا", "Delete asset permanently")}
            busy={deletingAsset}
            onConfirm={() => void deleteAsset()}
            onCancel={() => setDeleteAssetOpen(false)}
          />
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-2">
          <h2 className="mb-4 text-xl font-semibold">{t("صور حالة الجهاز", "Device Condition Photos")} ({asset.photos?.length ?? 0})</h2>
          {!asset.photos?.length ? <p className="text-slate-500">{t("لا توجد صور مسجلة.", "No photos uploaded.")}</p> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {photoPages.pageItems.map((photo) => (
                <button key={photo.id} type="button" onClick={() => void openPhoto(photo.id)} className="min-h-11 rounded-xl border border-slate-200 p-3 text-start transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
                  <span className="block font-medium">{photo.caption || photo.fileName}</span>
                  <span className="mt-1 block text-sm text-slate-600">{t("المكان وقت التصوير: ", "Location when taken: ")}{photo.location}{photo.department ? ` · ${photo.department}` : ""}</span>
                  {photo.employeeName && <span className="block text-sm text-slate-600">{photo.employeeName}{photo.employeeEmail ? <> · <span dir="ltr">{photo.employeeEmail}</span></> : ""}</span>}
                  <span className="mt-1 block text-xs text-slate-500">{formatDate(photo.createdAt, isEnglish)} · {t("أضافها", "Added by")} {photo.uploadedByName}</span>
                  <span className="mt-2 block text-sm text-blue-700">{t("فتح الصورة", "Open photo")}</span>
                </button>
              ))}
            </div>
          )}
          {photoPages.total > 0 && <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
            <Pagination {...photoPages} onPage={photoPages.setPage} onPageSize={photoPages.setPageSize} sizes={[10, 20, 30, 50]} />
          </div>}
        </section>
      </div>
      {preview && (
        <Modal open title={preview.fileName} onClose={() => setPreview(null)} className="max-w-5xl">
          <div className="flex min-h-[50vh] items-center justify-center">
            {preview.mimeType.startsWith("image/") ? (
              <img src={preview.url} alt={preview.fileName} className="max-h-[70vh] max-w-full object-contain" />
            ) : preview.mimeType.startsWith("video/") ? (
              <video src={preview.url} controls className="max-h-[70vh] w-full" aria-label={preview.fileName} />
            ) : preview.mimeType === "application/pdf" ? (
              <iframe src={preview.url} title={preview.fileName} className="h-[70vh] w-full rounded-lg border border-slate-200" />
            ) : (
              <p className="text-slate-600">{t("نوع الملف غير مدعوم للمعاينة.", "This file type cannot be previewed.")}</p>
            )}
          </div>
          <a href={preview.url} download={preview.fileName} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2 text-sm text-blue-800 hover:bg-blue-50">
            {t("تنزيل المرفق", "Download attachment")}
          </a>
        </Modal>
      )}
    </section>
  );
}
