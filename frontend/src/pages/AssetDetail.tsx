import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppUser, AssetMaintenance, AssetMaintenanceCostHistory, BranchOption, MaintenanceCatalogItem, TrackedAsset, assetsApi, inventoryApi, lookupsApi } from "../lib/api";
import { ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { ChevronDown, ChevronUp, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { CpanelEmployeePicker } from "../components/CpanelEmployeePicker";
import { RETIREMENT_REASONS, retirementReasonLabel } from "../lib/assetRetirement";
import { AssetRetirementReason } from "../lib/api";
import { getAssetTypeName } from "../lib/assetTypeLabels";
import { printAssetLabels } from "../lib/assetPrinting";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";
import { ipv4AddressesForDisplay } from "../lib/ipAddressDisplay";

const ENGLISH_MESSAGES: Record<string, string> = {
  "رقم الجهاز غير موجود.": "Device ID is missing.",
  "تعذر تحميل بيانات الجهاز.": "Could not load device details.",
  "تعذر تحميل خيارات الفروع والإدارات.": "Could not load branch and department options.",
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

function formatMoney(value: string | number, isEnglish: boolean) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat(isEnglish ? "en-US" : "ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function parseDecimalUnits(value: string, decimalPlaces: number): bigint | null {
  const match = /^(\d*)(?:\.(\d*))?$/.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || (match[2]?.length ?? 0) > decimalPlaces) return null;
  const scale = BigInt(10) ** BigInt(decimalPlaces);
  const whole = BigInt(match[1] || "0");
  const fraction = BigInt((match[2] || "").padEnd(decimalPlaces, "0") || "0");
  return whole * scale + fraction;
}

function formatCents(cents: bigint, isEnglish: boolean) {
  const locale = isEnglish ? "en-US" : "ar-EG";
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(cents / BigInt(100));
  const fraction = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2, useGrouping: false })
    .format(Number(cents % BigInt(100)));
  const decimalSeparator = new Intl.NumberFormat(locale)
    .formatToParts(1.1)
    .find((part) => part.type === "decimal")?.value ?? ".";
  return `${whole}${decimalSeparator}${fraction}`;
}

function storedPageSize(key: string, fallback: number, options: number[]) {
  try {
    const saved = Number(localStorage.getItem(key));
    if (options.includes(saved)) return saved;
  } catch {
    // URL pagination continues to work when storage is unavailable.
  }
  return fallback;
}

type MaintenanceDraftItem = {
  key: string;
  catalogItemId?: string;
  itemName: string;
  quantity: string;
  unitPrice: string;
};

type AssetAttachmentPreview = {
  url: string;
  fileName: string;
  mimeType: string;
};

export function AssetDetail({ user: _user }: { user: AppUser }) {
  const { hasPermission, isSuperAdmin } = usePermissions();
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const barcodeRef = useRef<SVGSVGElement>(null);
  const [asset, setAsset] = useState<TrackedAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<AssetAttachmentPreview | null>(null);
  const [notice, setNotice] = useState(
    (location.state as { notice?: string } | null)?.notice ?? "",
  );
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [departments, setDepartments] = useState<CentralizedSelectOption[]>([]);
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [employeeName, setEmployeeName] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [summary, setSummary] = useState("");
  const [catalog, setCatalog] = useState<MaintenanceCatalogItem[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogPageCount, setCatalogPageCount] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [selectedMaintenanceItems, setSelectedMaintenanceItems] = useState<MaintenanceDraftItem[]>([]);
  const [newCatalogName, setNewCatalogName] = useState("");
  const [addingCatalogItem, setAddingCatalogItem] = useState(false);
  const [laborCost, setLaborCost] = useState("");
  const [maintenanceHistory, setMaintenanceHistory] = useState<AssetMaintenanceCostHistory | null>(null);
  const [maintenanceHistoryLoading, setMaintenanceHistoryLoading] = useState(true);
  const [maintenanceHistoryError, setMaintenanceHistoryError] = useState("");
  const [maintenanceHistoryRetry, setMaintenanceHistoryRetry] = useState(0);
  const [maintenanceHistoryRefresh, setMaintenanceHistoryRefresh] = useState(0);
  const maintenanceFrom = searchParams.get("maintenanceFrom") ?? "";
  const maintenanceTo = searchParams.get("maintenanceTo") ?? "";
  const maintenancePage = Math.max(1, Number(searchParams.get("maintenancePage") ?? 1) || 1);
  const requestedMaintenancePageSize = Number(searchParams.get("maintenancePageSize") ?? storedPageSize(`pageSize:asset-${id}-maintenance-costs`, 15, [10, 15, 25, 50, 100]));
  const maintenancePageSize = [10, 15, 25, 50, 100].includes(requestedMaintenancePageSize)
    ? requestedMaintenancePageSize
    : 15;
  const requestedCatalogPage = Math.max(1, Number(searchParams.get("maintenanceCatalogPage") ?? 1) || 1);
  const requestedCatalogPageSize = Number(searchParams.get("maintenanceCatalogPageSize") ?? storedPageSize(`pageSize:asset-${id}-maintenance-catalog`, 15, [10, 15, 25, 50, 100]));
  const maintenanceCatalogPageSize = [10, 15, 25, 50, 100].includes(requestedCatalogPageSize)
    ? requestedCatalogPageSize
    : 15;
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
  const [retireOpen, setRetireOpen] = useState(false);
  const [retireReason, setRetireReason] = useState<AssetRetirementReason>("BROKEN");
  const [retireNotes, setRetireNotes] = useState("");
  const [retiring, setRetiring] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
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
      setEmployeeName(data.employee?.name ?? "");
      setEmployeeEmail(data.employee?.email ?? "");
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
    const timer = window.setTimeout(() => setCatalogQuery(catalogSearch.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [catalogSearch]);

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    setCatalogError("");
    assetsApi.maintenanceCatalog({
      page: requestedCatalogPage,
      pageSize: maintenanceCatalogPageSize,
      ...(catalogQuery ? { search: catalogQuery } : {}),
    }).then(({ data }) => {
      if (!active) return;
      setCatalog(data.items);
      setCatalogTotal(data.total);
      setCatalogPageCount(data.pageCount);
    }).catch(() => {
      if (active) setCatalogError(isEnglish ? "Could not load maintenance items. Please retry." : "تعذر تحميل بنود الصيانة. أعد المحاولة.");
    }).finally(() => {
      if (active) setCatalogLoading(false);
    });
    return () => {
      active = false;
    };
  }, [catalogQuery, catalogRetry, isEnglish, maintenanceCatalogPageSize, requestedCatalogPage]);

  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    setMaintenanceHistoryLoading(true);
    setMaintenanceHistoryError("");
    assetsApi.maintenanceCostHistory(id, {
      ...(maintenanceFrom ? { from: maintenanceFrom } : {}),
      ...(maintenanceTo ? { to: maintenanceTo } : {}),
      page: maintenancePage,
      pageSize: maintenancePageSize,
    }).then(({ data }) => {
      if (active) setMaintenanceHistory(data);
    }).catch(() => {
      if (active) setMaintenanceHistoryError(isEnglish ? "Could not load this device's maintenance analysis." : "تعذر تحميل تحليل الصيانة لهذا الجهاز.");
    }).finally(() => {
      if (active) setMaintenanceHistoryLoading(false);
    });
    return () => {
      active = false;
    };
  }, [id, isEnglish, maintenanceFrom, maintenanceHistoryRefresh, maintenanceHistoryRetry, maintenancePage, maintenancePageSize, maintenanceTo]);

  useEffect(() => {
    if (maintenanceHistory && maintenancePage > maintenanceHistory.pagination.pageCount) {
      setMaintenancePage(maintenanceHistory.pagination.pageCount);
    }
  }, [maintenanceHistory, maintenancePage]);

  useEffect(() => {
    if (catalogPageCount > 0 && requestedCatalogPage > catalogPageCount) {
      setCatalogPage(catalogPageCount);
    }
  }, [catalogPageCount, requestedCatalogPage]);

  useEffect(() => {
    Promise.all([assetsApi.branches(), lookupsApi.list("DEPARTMENT")])
      .then(([{ data: branchData }, { data: departmentData }]) => {
        setBranches(branchData);
        setDepartments(departmentData.map((option) => ({ value: option.name, label: option.name })));
      })
      .catch(() => setError("تعذر تحميل خيارات الفروع والإدارات."));
  }, []);

  const updateQueryParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    setSearchParams(next, { replace: true });
  };

  const setMaintenanceFilter = (key: "maintenanceFrom" | "maintenanceTo", value: string) => {
    updateQueryParams({ [key]: value || null, maintenancePage: "1" });
  };

  const setMaintenancePage = (page: number) => {
    updateQueryParams({ maintenancePage: String(page) });
  };

  const setMaintenancePageSize = (pageSize: number) => {
    try {
      localStorage.setItem(`pageSize:asset-${id}-maintenance-costs`, String(pageSize));
    } catch {
      // Storage is optional; the URL still preserves this choice.
    }
    updateQueryParams({ maintenancePageSize: String(pageSize), maintenancePage: "1" });
  };

  const setCatalogPage = (page: number) => {
    updateQueryParams({ maintenanceCatalogPage: String(page) });
  };

  const setCatalogPageSize = (pageSize: number) => {
    try {
      localStorage.setItem(`pageSize:asset-${id}-maintenance-catalog`, String(pageSize));
    } catch {
      // Storage is optional; the URL still preserves this choice.
    }
    updateQueryParams({ maintenanceCatalogPageSize: String(pageSize), maintenanceCatalogPage: "1" });
  };

  const addCatalogItemToDraft = (item: MaintenanceCatalogItem) => {
    setSelectedMaintenanceItems((current) => current.some((selected) => selected.catalogItemId === item.id)
      ? current
      : [...current, {
          key: item.id,
          catalogItemId: item.id,
          itemName: item.name,
          quantity: "1",
          unitPrice: "",
        }]);
  };

  const updateDraftItem = (key: string, updates: Partial<Pick<MaintenanceDraftItem, "quantity" | "unitPrice">>) => {
    setSelectedMaintenanceItems((current) => current.map((item) =>
      item.key === key ? { ...item, ...updates } : item,
    ));
  };

  const addCatalogItem = async () => {
    if (!newCatalogName.trim()) return;
    setAddingCatalogItem(true);
    setCatalogError("");
    try {
      const { data } = await assetsApi.createMaintenanceCatalogItem({
        name: newCatalogName.trim(),
        unitPrice: 0,
      });
      addCatalogItemToDraft(data);
      setNewCatalogName("");
      setCatalogRetry((value) => value + 1);
      setNotice(t("تمت إضافة البند إلى قائمة الصيانة واختياره للسجل الحالي.", "The item was added to the catalog and selected for this maintenance record."));
    } catch {
      setCatalogError(t("تعذر إضافة البند. تأكد من عدم وجود بند بالاسم نفسه.", "Could not add the item. Check that the name is not already in the catalog."));
    } finally {
      setAddingCatalogItem(false);
    }
  };

  const canCreateCatalogValues = hasPermission("lookups.manage");
  const canCreateBranch = isSuperAdmin;
  const addDepartment = async (name: string) => {
    try {
      const { data } = await lookupsApi.create("DEPARTMENT", name);
      const option = { value: data.name, label: data.name };
      setDepartments((current) =>
        current.some((item) => item.value === option.value)
          ? current
          : [...current, option].sort((a, b) => a.label.localeCompare(b.label)),
      );
      return option;
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } }).response?.status;
      throw new Error(status === 400
        ? t("الإدارة موجودة بالفعل أو أن الاسم غير صالح.", "The department already exists or the name is invalid.")
        : t("تعذر إضافة الإدارة.", "Unable to add the department."));
    }
  };

  const addBranch = async (name: string) => {
    try {
      const { data } = await inventoryApi.createBranch(name);
      const option = { value: data.name, label: data.name };
      setBranches((current) =>
        current.some((item) => item.name === data.name)
          ? current
          : [...current, { name: data.name, isActive: true }].sort((a, b) => a.name.localeCompare(b.name)),
      );
      return option;
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } }).response?.status;
      throw new Error(status === 400
        ? t("الفرع موجود بالفعل أو أن الاسم غير صالح.", "The branch already exists or the name is invalid.")
        : t("تعذر إضافة الفرع.", "Unable to add the branch."));
    }
  };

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
        ...(employeeEmail.trim() && employeeName.trim()
          ? { employeeName: employeeName.trim(), employeeEmail: employeeEmail.trim() }
          : employeeId
            ? { employeeId }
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
    const maintenanceItems = selectedMaintenanceItems.map((item) => ({
      ...(item.catalogItemId?.trim() ? { catalogItemId: item.catalogItemId.trim() } : {}),
      itemName: (item.itemName ?? "").trim(),
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
    }));
    if (maintenanceItems.some((item) => item.itemName.length < 2)) {
      setError(t("يوجد بند صيانة بدون اسم. احذفه وأضفه مرة أخرى.", "A maintenance item has no name. Remove it and add it again."));
      return;
    }
    setSavingMaintenance(true);
    setError("");
    setNotice("");
    const maintenanceDetails = [
      selectedItemsDetails,
      details.trim(),
    ].filter(Boolean).join("\n\n");
    try {
      await assetsApi.addMaintenance(id, {
        maintenanceDate: new Date(`${maintenanceDate}T12:00:00`).toISOString(),
        summary: summary.trim(),
        ...(maintenanceDetails ? { details: maintenanceDetails } : {}),
        ...(laborCost.trim() ? { laborCost: Number(laborCost) } : {}),
        ...(maintenanceItems.length ? { items: maintenanceItems } : {}),
        ...(invoiceFiles.length ? { files: invoiceFiles } : {}),
      });
      setSummary("");
      setDetails("");
      setInvoiceFiles([]);
      setSelectedMaintenanceItems([]);
      setLaborCost("");
      await loadAsset();
      setMaintenanceHistoryRefresh((value) => value + 1);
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
      setMaintenanceHistoryRefresh((value) => value + 1);
      setNotice("تم تحديث سجل الصيانة.");
    } catch {
      setError("تعذر تحديث سجل الصيانة. راجع البيانات وحاول مرة أخرى.");
    } finally {
      setSavingMaintenanceEdit(false);
    }
  };

  const retireAsset = async (event: FormEvent) => {
    event.preventDefault();
    if (!id) return;
    setRetiring(true);
    setError("");
    try {
      const { data } = await assetsApi.retire(id, { reason: retireReason, notes: retireNotes.trim() || undefined });
      setAsset((current) => current ? { ...current, ...data } : data);
      setRetireOpen(false);
      setRetireNotes("");
      setNotice(t("تم إهلاك الأصل.", "Asset retired."));
    } catch {
      setError("تعذر إهلاك الأصل. أعد تحميل الصفحة وحاول مرة أخرى.");
    } finally {
      setRetiring(false);
    }
  };

  const restoreAsset = async () => {
    if (!id) return;
    setRetiring(true);
    setError("");
    try {
      const { data } = await assetsApi.restore(id);
      setAsset((current) => current ? { ...current, ...data } : data);
      setNotice(t("تمت إعادة الأصل للخدمة.", "Asset returned to service."));
    } catch {
      setError("تعذرت إعادة الأصل للخدمة.");
    } finally {
      setRetiring(false);
      setRestoreOpen(false);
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

  const maintenanceLineBreakdown = selectedMaintenanceItems.map((item) => {
    const quantityMillis = parseDecimalUnits(item.quantity, 3);
    const unitPriceCents = parseDecimalUnits(item.unitPrice, 2);
    return {
      item,
      unitPriceCents,
      totalCents: quantityMillis !== null && unitPriceCents !== null
        ? (quantityMillis * unitPriceCents + BigInt(500)) / BigInt(1000)
        : null,
    };
  });
  const laborCostCents = laborCost.trim() ? parseDecimalUnits(laborCost, 2) : BigInt(0);
  const maintenanceItemsSubtotalCents = maintenanceLineBreakdown.every((line) => line.totalCents !== null)
    ? maintenanceLineBreakdown.reduce((sum, line) => sum + (line.totalCents ?? BigInt(0)), BigInt(0))
    : null;
  const maintenanceTotalCents = maintenanceItemsSubtotalCents !== null && laborCostCents !== null
    ? maintenanceItemsSubtotalCents + laborCostCents
    : null;
  const selectedItemsDetails = selectedMaintenanceItems.length || laborCost.trim()
    ? [
        ...(maintenanceLineBreakdown.length ? [
          `${t("بنود الصيانة", "Maintenance items")}:`,
          ...maintenanceLineBreakdown.map(({ item, unitPriceCents, totalCents }) =>
            `- ${item.itemName} | ${t(`الكمية: ${item.quantity}`, `Quantity: ${item.quantity}`)} | ${t("سعر الوحدة", "Unit price")}: ${unitPriceCents === null ? "—" : formatCents(unitPriceCents, isEnglish)} | ${t("إجمالي البند", "Line total")}: ${totalCents === null ? "—" : formatCents(totalCents, isEnglish)}`,
          ),
        ] : []),
        `${t("إجمالي البنود", "Items subtotal")}: ${maintenanceItemsSubtotalCents === null ? "—" : formatCents(maintenanceItemsSubtotalCents, isEnglish)}`,
        `${t("العمالة", "Labor")}: ${laborCostCents === null ? "—" : formatCents(laborCostCents, isEnglish)}`,
        `${t("الإجمالي الكلي", "Grand total")}: ${maintenanceTotalCents === null ? "—" : formatCents(maintenanceTotalCents, isEnglish)}`,
      ].join("\n")
    : "";

  return (
    <section className="space-y-6">
      <div className="print:hidden">
        <Link to="/assets" className="text-sm text-blue-700 hover:underline">{t("العودة إلى سجل الأصول", "Back to the asset register")}</Link>
        <p className="mb-2 font-mono text-lg font-semibold text-blue-800" dir="ltr">{asset.assetCode}</p>
        <PageHeader
          title={asset.modelName}
          description={`${getAssetTypeName(asset.type, asset.typeOption, isEnglish)} · ${asset.location}`}
          actions={<div className="flex flex-wrap gap-2">
            {asset.retiredAt ? (
              <button type="button" onClick={() => setRestoreOpen(true)} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-emerald-300 px-4 py-2 text-center font-medium text-emerald-800 transition hover:bg-emerald-50">
                {t("إعادة للخدمة", "Return to service")}
              </button>
            ) : (
              <button type="button" onClick={() => setRetireOpen(true)} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-amber-400 px-4 py-2 text-center font-medium text-amber-900 transition hover:bg-amber-50">
                {t("إهلاك الأصل", "Retire asset")}
              </button>
            )}
            <button type="button" onClick={() => setDeleteAssetOpen(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-300 px-4 py-2 text-center font-medium text-red-800 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t("حذف الأصل", "Delete asset")}
            </button>
            <button type="button" onClick={printAssetLabels} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("طباعة ملصق الجهاز", "Print device label")}</button>
          </div>}
        />
        {asset.manufacturerSerialNumber && <p className="mt-2 text-sm text-slate-600">{t("السيريال الأصلي للجهاز: ", "Manufacturer serial number: ")}<span className="font-mono" dir="ltr">{asset.manufacturerSerialNumber}</span></p>}
        {asset.retiredAt && (
          <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
            <p className="font-semibold">{t("هذا الأصل مُهلَك وخارج الخدمة", "This asset is retired and out of service")}</p>
            <p className="mt-1 text-sm">
              {retirementReasonLabel(asset.retirementReason, isEnglish)} · {formatDate(asset.retiredAt, isEnglish)}
              {asset.retiredByName ? ` · ${asset.retiredByName}` : ""}
            </p>
            {asset.retirementNotes && <p className="mt-1 whitespace-pre-wrap text-sm">{asset.retirementNotes}</p>}
          </div>
        )}
        {notice && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">{translateMessage(notice, isEnglish)}</p>}
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{translateMessage(error, isEnglish)}</p>}
      </div>

      {createPortal(
        <div className="asset-label-print-root hidden" aria-hidden="true">
          <div className="print-label text-center">
            <p className="max-w-full truncate text-xs">{getAssetTypeName(asset.type, asset.typeOption, isEnglish)} · {asset.modelName}</p>
            <svg ref={barcodeRef} className="asset-print-barcode mx-auto mt-1 h-12 max-w-full" aria-label={`${t("باركود الجهاز", "Device barcode")} ${asset.assetCode}`} />
            <p className="font-mono text-lg font-bold tracking-wider" dir="ltr">{asset.assetCode}</p>
          </div>
        </div>,
        document.body,
      )}

      {asset.device && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 print:hidden">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">{t("بيانات الجهاز الآلي", "Automated device data")}</h2>
            <Link to={`/devices/${asset.device.id}`} className="text-sm text-blue-700 hover:underline">{t("عرض صفحة الجهاز", "View device page")}</Link>
          </div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {[
              [t("اسم الجهاز", "Computer name"), asset.device.computerName, true],
              [t("المستخدم", "User"), asset.device.loggedInUser, true],
              [t("نظام التشغيل", "OS"), [asset.device.osName, asset.device.osVersion, asset.device.osBuild].filter(Boolean).join(" "), true],
              [t("النطاق", "Domain"), asset.device.domain, true],
              [t("عنوان IP", "IP address"), ipv4AddressesForDisplay(asset.device.ipAddresses).join("، "), true],
              [t("نوع الجهاز", "Device type"), asset.device.formFactor === "LAPTOP" ? t("كمبيوتر محمول", "Laptop") : asset.device.formFactor === "PC" ? t("كمبيوتر", "Computer") : t("جهاز", "Device"), false],
              [t("الشركة المصنعة", "Manufacturer"), [asset.device.computerManufacturer, asset.device.computerModel].filter(Boolean).join(" "), true],
              [t("السيريال المُصنّع", "Manufacturer serial"), asset.device.computerSerialNumber, true],
              [t("المعالج", "CPU"), asset.device.cpu ? `${asset.device.cpu.model} — ${asset.device.cpu.cores}/${asset.device.cpu.threads} @ ${asset.device.cpu.clockSpeedMhz} MHz` : null, true],
              [t("اللوحة الأم", "Motherboard"), asset.device.motherboard ? `${asset.device.motherboard.manufacturer} ${asset.device.motherboard.model}` : null, true],
              [t("الذاكرة", "RAM"), asset.device.ramModules.length ? `${asset.device.ramModules.reduce((sum, module) => sum + module.capacityGb, 0)} GB` : null, true],
              [t("آخر ظهور", "Last seen"), formatDate(asset.device.lastSeenAt, isEnglish), false],
            ].map(([label, value, ltr]) => (
              <div key={String(label)}>
                <dt className="text-slate-500">{label}</dt>
                <dd className="font-medium text-slate-900" dir={ltr ? "ltr" : undefined}><span className="block text-start">{value || "—"}</span></dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2 print:hidden">
        <form onSubmit={(event) => void updateAssignment(event)} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-xl font-semibold">{t("الموقع والموظف المسؤول", "Location and Assigned Employee")}</h2>
          <CentralizedSelect
            id="asset-detail-branch"
            mode="single"
            label={t("الفرع", "Branch")}
            value={branch}
            onChange={setBranch}
            options={branches.map(({ name }) => ({ value: name, label: name }))}
            placeholder={t("ابحث عن الفرع", "Search branches")}
            emptyMessage={t("لا توجد فروع مطابقة.", "No matching branches.")}
            loadingMessage={t("جارٍ تحميل الفروع...", "Loading branches...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
            selectedLabel={t("الفروع المحددة", "Selected branches")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            canCreate={canCreateBranch}
            onCreate={canCreateBranch ? addBranch : undefined}
            createLabel={(name) => t(`إضافة فرع «${name}»`, `Add branch “${name}”`)}
          />
          <CentralizedSelect
            id="asset-detail-department"
            mode="single"
            label={t("الإدارة (اختياري)", "Department (optional)")}
            value={department}
            onChange={setDepartment}
            options={departments}
            placeholder={t("ابحث عن الإدارة", "Search departments")}
            emptyMessage={t("لا توجد إدارات مطابقة.", "No matching departments.")}
            loadingMessage={t("جارٍ تحميل الإدارات...", "Loading departments...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
            selectedLabel={t("الإدارات المحددة", "Selected departments")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            canCreate={canCreateCatalogValues}
            onCreate={canCreateCatalogValues ? addDepartment : undefined}
            createLabel={(name) => t(`إضافة إدارة «${name}»`, `Add department “${name}”`)}
          />
          <CpanelEmployeePicker
            email={employeeEmail}
            displayName={employeeName}
            onChange={(email, displayName) => {
              setEmployeeEmail(email);
              setEmployeeName(displayName);
              if (email || employeeEmail) setEmployeeId("");
            }}
          />
          <button disabled={savingLocation || !branch || (Boolean(employeeEmail.trim()) && employeeName.trim().length < 2)} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-center text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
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
            <input required value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={200} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" placeholder={t("مثال: صيانة الطابعة وتغيير الحبر", "e.g. Printer service and toner replacement")} />
          </label>
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3" aria-label={t("بنود الصيانة", "Maintenance items")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{t("بنود الصيانة", "Maintenance items")}</h3>
              <span className="text-xs text-slate-600">{t("يمكن اختيار عدة بنود", "Select multiple items")}</span>
            </div>
            <p className="text-sm text-slate-600">{t("سعر الوحدة يُحدد لكل عملية صيانة، ولا يُحفظ كسعر ثابت للبند.", "Set the unit price for each maintenance record; it is not stored as a fixed item price.")}</p>
            <label className="block text-sm font-medium">
              {t("البحث في البنود", "Search maintenance items")}
              <span className="relative mt-1 block">
                <Search className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={catalogSearch}
                  onChange={(event) => {
                    setCatalogSearch(event.target.value);
                    setCatalogPage(1);
                  }}
                  maxLength={200}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white ps-9 pe-3 text-start"
                  placeholder={t("اكتب اسم بند الصيانة", "Search by maintenance item")}
                />
              </span>
            </label>
            {catalogError && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <span>{catalogError}</span>
                <button type="button" onClick={() => setCatalogRetry((value) => value + 1)} className="min-h-10 rounded-lg border border-red-300 px-3 font-medium">
                  {t("إعادة المحاولة", "Retry")}
                </button>
              </div>
            )}
            {catalogLoading && !catalog.length ? <Skeleton label={t("جارٍ تحميل بنود الصيانة...", "Loading maintenance items...")} /> : catalog.length ? (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                {catalog.map((item) => {
                  const checked = selectedMaintenanceItems.some((selected) => selected.catalogItemId === item.id);
                  return (
                    <li key={item.id}>
                      <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 p-3 hover:bg-slate-50">
                        <span className="flex min-w-0 items-center gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => {
                              if (event.target.checked) addCatalogItemToDraft(item);
                              else setSelectedMaintenanceItems((current) => current.filter((selected) => selected.catalogItemId !== item.id));
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                          />
                          <span className="truncate font-medium">{item.name}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            ) : !catalogError ? (
              <p className="rounded-lg border border-dashed border-slate-300 bg-white p-3 text-sm text-slate-600">
                {catalogQuery ? t("لا توجد بنود مطابقة؛ أضف بندًا جديدًا أدناه.", "No matching items. Add a new item below.") : t("لا توجد بنود مسجلة بعد؛ أضف أول بند أدناه.", "No catalog items yet. Add the first item below.")}
              </p>
            ) : null}
            {catalogTotal > 0 && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <Pagination
                  page={requestedCatalogPage}
                  pageCount={catalogPageCount}
                  pageSize={maintenanceCatalogPageSize}
                  total={catalogTotal}
                  from={(requestedCatalogPage - 1) * maintenanceCatalogPageSize + 1}
                  to={Math.min(requestedCatalogPage * maintenanceCatalogPageSize, catalogTotal)}
                  onPage={setCatalogPage}
                  onPageSize={setCatalogPageSize}
                />
              </div>
            )}
            <div className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className="text-sm font-medium">
                {t("إضافة بند للقائمة", "Add item to catalog")}
                <input value={newCatalogName} onChange={(event) => setNewCatalogName(event.target.value)} maxLength={160} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" placeholder={t("اسم البند", "Item name")} />
              </label>
              <button type="button" disabled={addingCatalogItem || newCatalogName.trim().length < 2} onClick={() => void addCatalogItem()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-3 text-sm font-medium text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">
                <Plus className="h-4 w-4" aria-hidden="true" />
                {addingCatalogItem ? t("جارٍ الإضافة...", "Adding...") : t("إضافة للقائمة", "Add to catalog")}
              </button>
            </div>
            {selectedMaintenanceItems.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold">{t("البنود المختارة", "Selected items")}</h4>
                <ul className="space-y-2">
                  {selectedMaintenanceItems.map((item, index) => {
                    const lineTotalCents = maintenanceLineBreakdown[index].totalCents;
                    return (
                      <li key={item.key} className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_8rem_auto] sm:items-end">
                        <p className="min-w-0 break-words font-medium">{item.itemName}</p>
                        <label className="text-xs font-medium text-slate-600">
                          {t("الكمية", "Quantity")}
                          <input required type="number" min="0.001" step="0.001" value={item.quantity} onChange={(event) => updateDraftItem(item.key, { quantity: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-2 text-start text-sm text-slate-900" dir="ltr" />
                        </label>
                        <label className="text-xs font-medium text-slate-600">
                          {t("سعر الوحدة", "Unit price")}
                          <input required type="number" min="0" step="0.01" value={item.unitPrice} onChange={(event) => updateDraftItem(item.key, { unitPrice: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-2 text-start text-sm text-slate-900" dir="ltr" />
                        </label>
                        <p className="text-xs font-semibold text-slate-700 sm:pb-3" dir="auto">
                          {t("إجمالي البند", "Line total")}:{" "}
                          {lineTotalCents === null ? "—" : formatCents(lineTotalCents, isEnglish)}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" aria-label={t(`حذف ${item.itemName} من البنود المختارة`, `Remove ${item.itemName}`)} onClick={() => setSelectedMaintenanceItems((current) => current.filter((selected) => selected.key !== item.key))} className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50">
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <label className="block text-sm font-medium">
              {t("تكلفة العمالة أو المصنعية (اختياري)", "Labor / workmanship cost (optional)")}
              <input type="number" min="0" step="0.01" value={laborCost} onChange={(event) => setLaborCost(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-start" dir="ltr" />
            </label>
            {(selectedMaintenanceItems.length > 0 || laborCost.trim()) && (
              <dl className="grid gap-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-slate-600">{t("إجمالي البنود", "Items subtotal")}</dt>
                  <dd className="mt-1 font-semibold text-slate-900" dir="ltr">
                    {maintenanceItemsSubtotalCents === null ? "—" : formatCents(maintenanceItemsSubtotalCents, isEnglish)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-600">{t("العمالة", "Labor")}</dt>
                  <dd className="mt-1 font-semibold text-slate-900" dir="ltr">
                    {laborCostCents === null ? "—" : formatCents(laborCostCents, isEnglish)}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold text-indigo-900">{t("الإجمالي الكلي", "Grand total")}</dt>
                  <dd className="mt-1 text-lg font-bold text-indigo-900" dir="ltr">
                    {maintenanceTotalCents === null
                      ? t("أدخل الأسعار والكميات", "Enter prices and quantities")
                      : formatCents(maintenanceTotalCents, isEnglish)}
                  </dd>
                </div>
              </dl>
            )}
          </section>
          {(selectedMaintenanceItems.length > 0 || laborCost.trim()) && (
            <label className="block text-sm font-medium">
              {t("تفاصيل التكلفة (تُضاف تلقائيًا)", "Cost details (added automatically)")}
              <textarea
                readOnly
                value={selectedItemsDetails}
                rows={Math.min(8, selectedMaintenanceItems.length + 4)}
                className="mt-2 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-start text-slate-700"
              />
              <span className="mt-1 block text-xs text-slate-600">{t("تتحدث تفاصيل البنود والمجموع تلقائيًا عند تغيير الأسعار أو الكميات.", "Item costs and totals update automatically when prices or quantities change.")}</span>
            </label>
          )}
          <label className="block text-sm font-medium">
            {t("ملاحظات إضافية (اختياري)", "Additional notes (optional)")}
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
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">{t("من تاريخ", "From")}
              <input type="date" value={maintenanceFrom} onChange={(event) => setMaintenanceFilter("maintenanceFrom", event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" />
            </label>
            <label className="text-sm font-medium">{t("إلى تاريخ", "To")}
              <input type="date" value={maintenanceTo} onChange={(event) => setMaintenanceFilter("maintenanceTo", event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" />
            </label>
          </div>
          {(maintenanceFrom || maintenanceTo) && (
            <button type="button" onClick={() => updateQueryParams({ maintenanceFrom: null, maintenanceTo: null, maintenancePage: "1" })} className="mb-4 min-h-10 rounded-lg border border-slate-300 px-3 text-sm hover:bg-slate-50">
              {t("مسح الفترة", "Clear date range")}
            </button>
          )}
          {maintenanceHistoryError && <ErrorState description={maintenanceHistoryError} onRetry={() => setMaintenanceHistoryRetry((value) => value + 1)} />}
          {maintenanceHistoryLoading && !maintenanceHistory ? <Skeleton label={t("جارٍ تحميل تحليل الصيانة...", "Loading maintenance analysis...")} /> : maintenanceHistory && (
            <>
              <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <article className="rounded-xl border border-emerald-100 bg-emerald-50 p-4">
                  <p className="text-sm text-slate-600">{t("إجمالي التكلفة المسجلة", "Recorded maintenance cost")}</p>
                  <p className="mt-2 text-2xl font-bold text-emerald-800" dir="ltr">{formatMoney(maintenanceHistory.kpis.totalCost, isEnglish)}</p>
                </article>
                <article className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-sm text-slate-600">{t("عمليات الصيانة", "Maintenance operations")}</p>
                  <p className="mt-2 text-2xl font-bold text-slate-900" dir="ltr">{maintenanceHistory.kpis.recordCount.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p>
                </article>
                <article className="rounded-xl border border-indigo-100 bg-indigo-50 p-4">
                  <p className="text-sm text-slate-600">{t("متوسط تكلفة العملية المسجلة", "Average cost per costed operation")}</p>
                  <p className="mt-2 text-2xl font-bold text-indigo-800" dir="ltr">{formatMoney(maintenanceHistory.kpis.averageCost, isEnglish)}</p>
                  <p className="mt-1 text-xs text-slate-600">{t("من", "From")} {maintenanceHistory.kpis.costedRecordCount.toLocaleString(isEnglish ? "en-US" : "ar-EG")} {t("عملية لها تكلفة", "costed operations")}</p>
                </article>
              </div>
              <section className="mb-5 rounded-xl border border-slate-200 p-3 sm:p-4">
                <h3 className="mb-3 font-semibold">{t("تكلفة الصيانة عبر الزمن", "Maintenance cost over time")}</h3>
                {maintenanceHistory.trend.length ? (
                  <div className="h-56" dir="ltr">
                    <ResponsiveContainer>
                      <LineChart data={maintenanceHistory.trend.map((row) => ({
                        period: new Date(row.period).toLocaleDateString(isEnglish ? "en-US" : "ar-EG", { month: "short", year: "numeric" }),
                        cost: Number(row.cost),
                      }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip formatter={(value) => formatMoney(String(value), isEnglish)} />
                        <Line type="monotone" dataKey="cost" name={t("التكلفة", "Cost")} stroke="#059669" strokeWidth={2} dot isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : <EmptyState title={t("لا توجد تكاليف مسجلة في هذه الفترة", "No recorded costs in this period")} />}
              </section>
              {maintenanceHistoryLoading && <p role="status" className="mb-3 text-sm text-slate-500">{t("جارٍ تحديث النتائج...", "Updating results...")}</p>}
              {!maintenanceHistory.records.length ? <EmptyState title={t("لا توجد صيانات مسجلة في هذه الفترة.", "No maintenance records in this period.")} /> : (
                <ol className="space-y-3">
              {maintenanceHistory.records.map((record) => (
                <li key={record.id} className="border-s-2 border-emerald-200 ps-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{record.summary}</p>
                      <p className="mt-1 text-sm text-slate-500">{formatDate(record.maintenanceDate, isEnglish)} · {t("سجلها", "Recorded by")} {record.createdByName}</p>
                      <p className="mt-1 text-sm font-semibold text-emerald-800">
                        {t("إجمالي العملية: ", "Operation total: ")}
                        {record.costRecorded ? formatMoney(record.totalCost ?? "0.00", isEnglish) : t("التكلفة غير مسجلة", "Cost not recorded")}
                      </p>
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
                    <div className="mt-3 space-y-3">
                      <p className="whitespace-pre-wrap text-slate-700">
                        {record.details || t("لا توجد تفاصيل إضافية لهذا السجل.", "No additional details for this record.")}
                      </p>
                      {!!record.items?.length && (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full min-w-[560px] text-start text-sm">
                            <thead className="bg-slate-50 text-slate-700">
                              <tr>
                                <th className="px-3 py-2">{t("البند", "Item")}</th>
                                <th className="px-3 py-2">{t("الكمية", "Quantity")}</th>
                                <th className="px-3 py-2">{t("سعر الوحدة", "Unit price")}</th>
                                <th className="px-3 py-2">{t("الإجمالي", "Line total")}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {record.items.map((item) => (
                                <tr key={item.id}>
                                  <td className="px-3 py-2">{item.itemName}</td>
                                  <td className="px-3 py-2" dir="ltr">{item.quantity}</td>
                                  <td className="px-3 py-2" dir="ltr">{formatMoney(item.unitPrice, isEnglish)}</td>
                                  <td className="px-3 py-2 font-medium" dir="ltr">{formatMoney(item.totalPrice, isEnglish)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {record.costRecorded && record.laborCost && record.laborCost !== "0.00" && (
                        <p className="text-sm text-slate-700">{t("العمالة والمصنعية: ", "Labor / workmanship: ")}<b dir="ltr">{formatMoney(record.laborCost, isEnglish)}</b></p>
                      )}
                    </div>
                  )}
                  {!!record.invoices?.length && <ul className="mt-2 flex flex-wrap gap-2">{record.invoices.map((invoice) => <li key={invoice.id}><button type="button" onClick={() => void downloadInvoice(record.id, invoice.id)} className="rounded border px-2 py-1 text-sm text-blue-700 hover:bg-blue-50">{invoice.fileName}</button></li>)}</ul>}
                </li>
              ))}
                </ol>
          )}
              {maintenanceHistory.pagination.total > 0 && <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
                <Pagination
                  page={maintenancePage}
                  pageCount={maintenanceHistory.pagination.pageCount}
                  pageSize={maintenancePageSize}
                  total={maintenanceHistory.pagination.total}
                  from={(maintenancePage - 1) * maintenancePageSize + 1}
                  to={Math.min(maintenancePage * maintenancePageSize, maintenanceHistory.pagination.total)}
                  onPage={setMaintenancePage}
                  onPageSize={setMaintenancePageSize}
                  sizes={[10, 15, 25, 50, 100]}
                />
              </div>}
            </>
          )}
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
          <Modal open={retireOpen} title={t("إهلاك الأصل", "Retire asset")} onClose={() => setRetireOpen(false)} closeDisabled={retiring} className="max-w-lg">
            <form onSubmit={(event) => void retireAsset(event)} className="space-y-4">
              <p className="text-sm text-slate-600">{t("سيتم إخراج الأصل من الخدمة وفك ارتباطه بالموظف، مع الاحتفاظ بكامل سجله. يمكن إعادته للخدمة لاحقًا.", "The asset will be taken out of service and unassigned from its employee; its full history is kept. It can be returned to service later.")}</p>
              <label className="block text-sm font-medium">
                {t("سبب الإهلاك", "Reason")}
                <select value={retireReason} onChange={(event) => setRetireReason(event.target.value as AssetRetirementReason)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2">
                  {RETIREMENT_REASONS.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.en : item.ar}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium">
                {t("ملاحظات (اختياري)", "Notes (optional)")}
                <textarea value={retireNotes} onChange={(event) => setRetireNotes(event.target.value)} maxLength={1000} rows={3} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" disabled={retiring} onClick={() => setRetireOpen(false)} className="min-h-11 rounded-xl border border-slate-300 px-4 py-2">{t("إلغاء", "Cancel")}</button>
                <button type="submit" disabled={retiring} className="min-h-11 rounded-xl bg-amber-600 px-4 py-2 font-medium text-white hover:bg-amber-700 disabled:opacity-60">{retiring ? t("جارٍ الحفظ...", "Saving...") : t("تأكيد الإهلاك", "Confirm retirement")}</button>
              </div>
            </form>
          </Modal>
          <ConfirmDialog
            open={restoreOpen}
            title={t("إعادة الأصل للخدمة", "Return asset to service")}
            description={t("سيعود الأصل نشطًا ويمكن تسليمه وتسجيل صيانة له من جديد.", "The asset becomes active again and can be assigned and maintained.")}
            confirmLabel={t("إعادة للخدمة", "Return to service")}
            busy={retiring}
            onConfirm={() => void restoreAsset()}
            onCancel={() => setRestoreOpen(false)}
          />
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
