import { Fragment, type FormEvent, type KeyboardEvent, useEffect, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { DeviceComponentInput, DeviceOwnerOption, inventoryApi } from "../lib/api";
import { ArrowLeft, Pencil, Plus, Save, Search, Trash2, UserRound, X } from "lucide-react";
import { ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";

interface DeviceComponent extends DeviceComponentInput {
  id: string;
  source?: "INVENTORY" | "MANUAL";
}

interface DeviceComponentHistory {
  id: string;
  componentName: string;
  action: "ADDED" | "UPDATED" | "REMOVED";
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  changedAt: string;
}

interface ComponentFormState {
  category: string;
  customCategory: string;
  name: string;
  manufacturer: string;
  model: string;
  sizeInches: string;
  details: string;
  specifications: Record<string, string>;
  customSpecifications: Array<{ id: number; name: string; value: string }>;
}

const DEFAULT_COMPONENT_FORM: ComponentFormState = {
  category: "Screen",
  customCategory: "",
  name: "",
  manufacturer: "",
  model: "",
  sizeInches: "",
  details: "",
  specifications: {},
  customSpecifications: [],
};

const COMPONENT_FIELD_LABELS: Record<string, string> = {
  category: "Type",
  name: "Name",
  manufacturer: "Manufacturer",
  model: "Model",
  sizeInches: "Screen size",
  details: "Details",
};

const SPECIFICATION_LABELS: Record<string, string> = {
  screenTechnology: "Screen technology",
  resolution: "Resolution",
  refreshRateHz: "Refresh rate (Hz)",
  ports: "Ports",
  connection: "Connection",
  sensor: "Sensor",
  dpi: "DPI",
  buttons: "Number of buttons",
  switchType: "Switch type",
  layout: "Layout / language",
  keyCount: "Number of keys",
  deviceClass: "Windows device class",
  deviceInstanceId: "Device instance ID",
  serialNumber: "Serial number",
};

const COMPONENT_SPECIFICATION_FIELDS: Record<
  string,
  Array<{ key: string; label: string; placeholder?: string; type?: string }>
> = {
  Screen: [
    { key: "screenTechnology", label: "Screen technology", placeholder: "LED, IPS, OLED..." },
    { key: "resolution", label: "Resolution", placeholder: "1920 × 1080" },
    { key: "refreshRateHz", label: "Refresh rate (Hz)", type: "number" },
    { key: "ports", label: "Ports", placeholder: "HDMI, DisplayPort..." },
  ],
  Monitor: [
    { key: "screenTechnology", label: "Screen technology", placeholder: "LED, IPS, OLED..." },
    { key: "resolution", label: "Resolution", placeholder: "1920 × 1080" },
    { key: "refreshRateHz", label: "Refresh rate (Hz)", type: "number" },
    { key: "ports", label: "Ports", placeholder: "HDMI, DisplayPort..." },
  ],
  Mouse: [
    { key: "connection", label: "Connection", placeholder: "Wired, wireless, Bluetooth..." },
    { key: "sensor", label: "Sensor", placeholder: "Optical, laser..." },
    { key: "dpi", label: "DPI", type: "number" },
    { key: "buttons", label: "Number of buttons", type: "number" },
  ],
  Keyboard: [
    { key: "connection", label: "Connection", placeholder: "Wired, wireless, Bluetooth..." },
    { key: "switchType", label: "Switch type", placeholder: "Mechanical, membrane..." },
    { key: "layout", label: "Layout / language", placeholder: "English, Arabic..." },
    { key: "keyCount", label: "Number of keys", type: "number" },
  ],
  "External Device": [
    { key: "connection", label: "Connection", placeholder: "USB, Bluetooth..." },
    { key: "deviceClass", label: "Device class", placeholder: "Printer, audio..." },
    { key: "serialNumber", label: "Serial number" },
  ],
};

const ARABIC_LABELS: Record<string, string> = {
  Type: "النوع",
  Name: "الاسم",
  Manufacturer: "الشركة المصنّعة",
  Model: "الطراز",
  "Screen size": "حجم الشاشة",
  Details: "التفاصيل",
  "Screen technology": "تقنية الشاشة",
  Resolution: "الدقة",
  "Refresh rate (Hz)": "معدل التحديث (Hz)",
  Ports: "المنافذ",
  Connection: "الاتصال",
  Sensor: "المستشعر",
  DPI: "DPI",
  "Number of buttons": "عدد الأزرار",
  "Switch type": "نوع المفتاح",
  "Layout / language": "التخطيط / اللغة",
  "Number of keys": "عدد المفاتيح",
  "Windows device class": "فئة جهاز Windows",
  "Device instance ID": "معرّف نسخة الجهاز",
  "Serial number": "الرقم التسلسلي",
  "Device class": "فئة الجهاز",
  Notes: "ملاحظات",
  Hardware: "مكونات الجهاز",
  Storage: "وحدات التخزين",
  "Device Components": "مكونات الجهاز",
  "Component type": "نوع المكوّن",
  "Custom component type": "نوع مكوّن مخصص",
  "Component name": "اسم المكوّن",
  "Screen size (inches)": "حجم الشاشة (بوصة)",
  "Custom fields": "حقول مخصصة",
  "Add any specifications for this component.": "أضف أي مواصفات لهذا المكوّن.",
  "Add field": "إضافة حقل",
  "Field name": "اسم الحقل",
  Value: "القيمة",
  "Enter value": "أدخل قيمة",
  "Remove custom field": "إزالة الحقل المخصص",
  "Save changes": "حفظ التغييرات",
  "Add component": "إضافة مكوّن",
  Cancel: "إلغاء",
  "Automatically detected": "مكتشف تلقائيًا",
  "Manually managed": "مُدار يدويًا",
  "Component History": "سجل المكونات",
  Added: "تمت الإضافة",
  Updated: "تم التحديث",
  Removed: "تمت الإزالة",
  "Installed Software": "البرامج المثبتة",
  Search: "بحث",
  Version: "الإصدار",
  Publisher: "الناشر",
  "Back to Devices": "العودة إلى الأجهزة",
  "User:": "المستخدم:",
  "OS:": "نظام التشغيل:",
  "Domain:": "النطاق:",
  "IP address:": "عنوان IP:",
  "Device type:": "نوع الجهاز:",
  "CPU:": "المعالج:",
  "Motherboard:": "اللوحة الأم:",
  "RAM:": "الذاكرة:",
  "Free:": "المتاح:",
  "S/N:": "الرقم التسلسلي:",
  "No components have been added to this device.": "لم تتم إضافة مكونات لهذا الجهاز.",
  "Component changes will appear here.": "ستظهر تغييرات المكونات هنا.",
  "No matching software found on this device.": "لم يتم العثور على برامج مطابقة على هذا الجهاز.",
  "No software is recorded for this device.": "لا توجد برامج مسجلة لهذا الجهاز.",
  "Search this device's software...": "ابحث في برامج هذا الجهاز...",
  "Search for a program to compare versions": "ابحث عن برنامج لمقارنة الإصدارات",
  "Workgroup": "مجموعة عمل",
  Unknown: "غير معروف",
  Laptop: "كمبيوتر محمول",
  "External Device": "جهاز خارجي",
  Screen: "شاشة",
  Monitor: "شاشة",
  Mouse: "فأرة",
  Keyboard: "لوحة مفاتيح",
  Custom: "مخصص",
};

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

function localizeLabel(value: string, isEnglish: boolean) {
  return isEnglish ? value : ARABIC_LABELS[value] ?? value;
}

function localizePlaceholder(value: string | undefined, isEnglish: boolean) {
  if (!value || isEnglish) return value;
  const placeholders: Record<string, string> = {
    "LED, IPS, OLED...": "LED أو IPS أو OLED...",
    "HDMI, DisplayPort...": "HDMI أو DisplayPort...",
    "Wired, wireless, Bluetooth...": "سلكي أو لاسلكي أو Bluetooth...",
    "Optical, laser...": "ضوئي أو ليزر...",
    "Mechanical, membrane...": "ميكانيكي أو غشائي...",
    "English, Arabic...": "الإنجليزية أو العربية...",
    "USB, Bluetooth...": "USB أو Bluetooth...",
    "Printer, audio...": "طابعة أو جهاز صوت...",
    "e.g. Headset": "مثال: سماعة رأس",
    "e.g. IPS display": "مثال: شاشة IPS",
    "e.g. 24": "مثال: 24",
    "e.g. Cable length": "مثال: طول الكابل",
    "Enter value": "أدخل قيمة",
  };
  return placeholders[value] ?? value;
}

function formatHistoryValue(field: string, value: unknown, isEnglish: boolean) {
  if (value == null || value === "") return "—";
  if (field === "sizeInches") return `${String(value)} ${isEnglish ? "in" : "بوصة"}`;
  return String(value);
}

function isScreenCategory(category: string) {
  return category === "Screen" || category === "Monitor";
}

function getSpecificationLabel(key: string, isEnglish: boolean) {
  return localizeLabel(SPECIFICATION_LABELS[key] ?? key, isEnglish);
}

function flattenHistoryValue(snapshot: Record<string, unknown> | null) {
  const values = { ...(snapshot ?? {}) };
  const specifications = values.specifications;
  delete values.specifications;
  if (specifications && typeof specifications === "object" && !Array.isArray(specifications)) {
    for (const [key, value] of Object.entries(specifications)) {
      values[`specifications.${key}`] = value;
    }
  }
  return values;
}

function getHistoryFieldLabel(field: string, isEnglish: boolean) {
  if (field.startsWith("specifications.")) {
    return getSpecificationLabel(field.slice("specifications.".length), isEnglish);
  }
  return localizeLabel(COMPONENT_FIELD_LABELS[field] ?? field, isEnglish);
}

export function DeviceDetail() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") === "software" ? "software" : "overview";
  const [device, setDevice] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [softwareSearch, setSoftwareSearch] = useState("");
  const [components, setComponents] = useState<ComponentFormState>({
    ...DEFAULT_COMPONENT_FORM,
  });
  const [editingComponentId, setEditingComponentId] = useState<string | null>(null);
  const [componentError, setComponentError] = useState("");
  const [savingComponent, setSavingComponent] = useState(false);
  const [ownerOptions, setOwnerOptions] = useState<DeviceOwnerOption[]>([]);
  const [ownerSearch, setOwnerSearch] = useState("");
  const [selectedOwnerId, setSelectedOwnerId] = useState("");
  const [selectedOwner, setSelectedOwner] = useState<Pick<DeviceOwnerOption, "id" | "username" | "fullName" | "displayName"> | null>(null);
  const [ownerDisplayName, setOwnerDisplayName] = useState("");
  const [ownerListOpen, setOwnerListOpen] = useState(false);
  const [activeOwnerIndex, setActiveOwnerIndex] = useState(0);
  const [ownerError, setOwnerError] = useState("");
  const [ownerListError, setOwnerListError] = useState("");
  const [ownerSuccess, setOwnerSuccess] = useState("");
  const [loadingOwners, setLoadingOwners] = useState(false);
  const [savingOwner, setSavingOwner] = useState(false);
  const [ownerRetry, setOwnerRetry] = useState(0);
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
  const componentHistory = (device?.componentHistory ?? []) as DeviceComponentHistory[];
  const deviceComponents = (device?.components ?? []) as DeviceComponent[];
  const softwarePagination = usePagination(filteredSoftware, {
    storageKey: `device:${id ?? "unknown"}:software`,
    defaultSize: 10,
    queryKey: "software",
    resetKey: softwareSearch.trim(),
  });
  const historyPagination = usePagination(componentHistory, {
    storageKey: `device:${id ?? "unknown"}:component-history`,
    defaultSize: 10,
    queryKey: "componentHistory",
  });
  const componentPagination = usePagination(deviceComponents, {
    storageKey: `device:${id ?? "unknown"}:components`,
    defaultSize: 10,
    queryKey: "components",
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
          setSelectedOwnerId(res.data.owner?.id ?? "");
          setSelectedOwner(res.data.owner ?? null);
          setOwnerDisplayName(res.data.owner?.displayName ?? res.data.owner?.fullName ?? "");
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
    if (!device || !["LAPTOP", "PC"].includes(device.formFactor ?? "")) return;
    const query = ownerSearch.trim();
    if (query.length < 1) {
      setOwnerOptions([]);
      setOwnerListError("");
      setLoadingOwners(false);
      return;
    }

    let active = true;
    setOwnerOptions([]);
    setOwnerListError("");
    setLoadingOwners(true);
    const timer = window.setTimeout(() => {
      void inventoryApi.deviceOwners(query)
        .then(({ data }) => {
          if (!active) return;
          setOwnerOptions(data);
          setActiveOwnerIndex(0);
        })
        .catch(() => {
          if (active) setOwnerListError(t("تعذر تحميل قائمة الموظفين.", "Unable to load employee list."));
        })
        .finally(() => {
          if (active) setLoadingOwners(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [device?.formFactor, ownerSearch, ownerRetry, isEnglish]);

  if (loading) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><div className="ui-card p-4 sm:p-5"><Skeleton label={t("جارٍ تحميل بيانات الجهاز...", "Loading device details...")} /></div></div>;
  if (error) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><ErrorState description={localizeStoredText(error, isEnglish)} onRetry={() => setRetry((current) => current + 1)} /></div>;
  if (!device) return <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6"><ErrorState title={t("الجهاز غير موجود", "Device not found")} description={t("تعذر العثور على بيانات هذا الجهاز.", "The device details could not be found.")} /></div>;

  const reloadDevice = async () => {
    if (!id) return;
    const res = await inventoryApi.detail(id);
    setDevice(res.data);
  };

  const saveDeviceOwner = async () => {
    if (!id) return;
    setSavingOwner(true);
    setOwnerError("");
    setOwnerSuccess("");
    try {
      const { data } = await inventoryApi.assignDeviceOwner(id, selectedOwnerId || null, ownerDisplayName);
      setDevice((current: any) => ({ ...current, owner: data.owner }));
      setSelectedOwnerId(data.owner?.id ?? "");
      setSelectedOwner(data.owner ?? null);
      setOwnerDisplayName(data.owner ? ownerDisplayName : "");
      setOwnerSearch("");
      setOwnerListOpen(false);
      setOwnerSuccess(t("تم حفظ مالك الجهاز.", "Device owner saved."));
    } catch {
      setOwnerError(t("تعذر حفظ مالك الجهاز. تحقق من صلاحيات الفرع وحاول مرة أخرى.", "Unable to save the device owner. Check branch permissions and try again."));
    } finally {
      setSavingOwner(false);
    }
  };

  const selectDeviceOwner = (ownerId: string) => {
    const owner = ownerId ? ownerOptions.find((option) => option.id === ownerId) ?? device.owner ?? null : null;
    setSelectedOwner(owner);
    setOwnerDisplayName(owner?.displayName ?? owner?.fullName ?? "");
    setSelectedOwnerId(ownerId);
    setOwnerSearch("");
    setOwnerOptions([]);
    setOwnerListOpen(false);
    setOwnerSuccess("");
    setOwnerError("");
  };

  const handleOwnerSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOwnerListOpen(false);
      return;
    }
    if (event.key === "ArrowDown" && ownerOptions.length > 0) {
      event.preventDefault();
      setOwnerListOpen(true);
      setActiveOwnerIndex((index) => Math.min(index + 1, ownerOptions.length - 1));
    } else if (event.key === "ArrowUp" && ownerOptions.length > 0) {
      event.preventDefault();
      setOwnerListOpen(true);
      setActiveOwnerIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && ownerListOpen && ownerOptions[activeOwnerIndex]) {
      event.preventDefault();
      selectDeviceOwner(ownerOptions[activeOwnerIndex].id);
    }
  };

  const resetComponentForm = () => {
    setComponents({ ...DEFAULT_COMPONENT_FORM });
    setEditingComponentId(null);
    setComponentError("");
  };

  const changeComponentCategory = (category: string) => {
    setComponents({
      ...DEFAULT_COMPONENT_FORM,
      category,
    });
  };

  const updateSpecification = (key: string, value: string) => {
    setComponents((current) => ({
      ...current,
      specifications: { ...current.specifications, [key]: value },
    }));
  };

  const editComponent = (component: DeviceComponent) => {
    const predefinedCategories = ["Screen", "Monitor", "Mouse", "Keyboard"];
    const specifications = component.specifications ?? {};
    const category =
      component.category === "Monitor" ? "Screen" : component.category;
    setComponents({
      category: predefinedCategories.includes(component.category)
        ? category
        : "Custom",
      customCategory: predefinedCategories.includes(component.category)
        ? ""
        : component.category,
      name: component.name,
      manufacturer: component.manufacturer ?? "",
      model: component.model ?? "",
      sizeInches: component.sizeInches?.toString() ?? "",
      details: component.details ?? "",
      specifications: { ...specifications },
      customSpecifications: Object.entries(specifications).map(
        ([name, value], index) => ({ id: index, name, value }),
      ),
    });
    setEditingComponentId(component.id);
    setComponentError("");
  };

  const saveComponent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const category =
      components.category === "Custom"
        ? components.customCategory.trim()
        : components.category;
    if (!category || !components.name.trim()) {
      setComponentError(t("نوع المكوّن واسمه مطلوبان.", "Component type and name are required."));
      return;
    }
    if (!id) return;

    const specifications =
      components.category === "Custom"
        ? Object.fromEntries(
            components.customSpecifications
              .map(({ name, value }) => [name.trim(), value.trim()] as const)
              .filter(([name, value]) => name && value),
          )
        : components.specifications;
    const payload: DeviceComponentInput = {
      category,
      name: components.name.trim(),
      manufacturer: components.manufacturer.trim() || null,
      model: components.model.trim() || null,
      sizeInches:
        isScreenCategory(category) && components.sizeInches
          ? Number(components.sizeInches)
          : null,
      details: components.details.trim() || null,
      specifications,
    };

    setSavingComponent(true);
    setComponentError("");
    try {
      if (editingComponentId) {
        await inventoryApi.updateComponent(id, editingComponentId, payload);
      } else {
        await inventoryApi.addComponent(id, payload);
      }
      resetComponentForm();
      await reloadDevice();
    } catch (err) {
      setComponentError(
        err instanceof Error ? err.message : t("تعذر حفظ هذا المكوّن.", "Could not save this component."),
      );
    } finally {
      setSavingComponent(false);
    }
  };

  const deleteComponent = async (componentId: string) => {
    if (!id || !window.confirm(t("هل تريد إزالة هذا المكوّن؟ سيظل محفوظًا في السجل.", "Remove this component? Its history will be kept."))) {
      return;
    }
    setComponentError("");
    try {
      await inventoryApi.removeComponent(id, componentId);
      if (editingComponentId === componentId) resetComponentForm();
      await reloadDevice();
    } catch (err) {
      setComponentError(
        err instanceof Error ? err.message : t("تعذر إزالة هذا المكوّن.", "Could not remove this component."),
      );
    }
  };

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

      <PageHeader title={device.computerName} description={t("تفاصيل الجهاز ومكوناته وبرامجه المثبتة.", "Device details, components, and installed software.")} />

      {["LAPTOP", "PC"].includes(device.formFactor ?? "") && (
        <section className="ui-card space-y-4 p-4 sm:p-5" aria-labelledby="device-owner-heading">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-indigo-50 p-2 text-indigo-700"><UserRound className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <h2 id="device-owner-heading" className="font-semibold text-slate-900">{t("موظف الجهاز", "Device owner")}</h2>
              <p className="text-sm text-slate-600">{t("يمكن إسناد الجهاز لموظف واحد أو إلغاء الإسناد.", "Assign this computer to one employee or clear its assignment.")}</p>
              <p className="text-xs text-slate-600">{t("لإسناد الكمبيوتر، يجب أن يكون البريد مربوطًا بحساب موظف نشط في الفرع.", "The email must belong to an active employee account in the branch to assign this computer.")}</p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
            <div className="space-y-3">
              <label htmlFor="device-owner-search" className="block space-y-1 text-sm font-medium text-slate-700">
                <span>{t("الموظف المسؤول", "Assigned employee")}</span>
                <span className="block text-xs font-normal text-slate-600">
                  {t("ابحث ببداية البريد الإلكتروني المسجل في cPanel.", "Search by the beginning of the email recorded in cPanel.")}
                </span>
              </label>
              <div
                className="relative"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setOwnerListOpen(false);
                  }
                }}
              >
                <input
                  id="device-owner-search"
                  type="text"
                  value={ownerSearch}
                  onFocus={() => setOwnerListOpen(true)}
                  onChange={(event) => {
                    setOwnerSearch(event.target.value);
                    setOwnerListOpen(true);
                    setActiveOwnerIndex(0);
                  }}
                  onKeyDown={handleOwnerSearchKeyDown}
                  dir="auto"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={ownerListOpen}
                  aria-controls="device-owner-options"
                  aria-activedescendant={ownerListOpen && ownerOptions[activeOwnerIndex] ? `device-owner-option-${activeOwnerIndex}` : undefined}
                  autoComplete="off"
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pe-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                  placeholder={t("مثال: m.hassan@rowad-eg.com", "e.g. m.hassan@rowad-eg.com")}
                />
                {ownerListOpen && (
                  <div
                    id="device-owner-options"
                    role="listbox"
                    aria-label={t("نتائج البحث عن الموظفين", "Employee search results")}
                    className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                  >
                    {ownerSearch.trim().length < 1 ? (
                      <p className="px-3 py-3 text-sm text-slate-600">{t("اكتب حرفًا واحدًا على الأقل لبدء البحث.", "Enter at least one character to search.")}</p>
                    ) : loadingOwners ? (
                      <p className="px-3 py-3 text-sm text-slate-600" role="status">{t("جارٍ البحث عن الموظفين...", "Searching employees...")}</p>
                    ) : ownerListError ? (
                      <p className="px-3 py-3 text-sm text-red-700" role="alert">{ownerListError}</p>
                    ) : ownerOptions.length > 0 ? (
                      ownerOptions.map((owner, index) => (
                        <button
                          key={owner.id}
                          id={`device-owner-option-${index}`}
                          type="button"
                          role="option"
                          aria-selected={owner.id === selectedOwnerId}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setActiveOwnerIndex(index)}
                          onClick={() => selectDeviceOwner(owner.id)}
                          className={`flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-start hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                            activeOwnerIndex === index ? "bg-indigo-50" : ""
                          }`}
                        >
                          <span className="font-medium text-slate-900">{owner.fullName}</span>
                          <span className="text-sm text-slate-600" dir="ltr">{owner.username}</span>
                        </button>
                      ))
                    ) : (
                      <p className="px-3 py-3 text-sm text-slate-600">{t("لا يوجد موظف نشط بهذا البريد في الفرع. راجع سجل cPanel وحساب الموظف.", "No active employee with this email is available in the branch. Check the cPanel record and employee account.")}</p>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <p className="text-slate-700">
                  <span className="text-slate-600">{t("سيتم الإسناد إلى:", "Will be assigned to:")} </span>
                  {selectedOwner
                    ? <><strong>{ownerDisplayName || selectedOwner.fullName}</strong> <span dir="ltr">({selectedOwner.username})</span></>
                    : <strong>{t("بدون مالك", "Unassigned")}</strong>}
                </p>
                {selectedOwnerId && (
                  <button
                    type="button"
                    onClick={() => selectDeviceOwner("")}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                  >
                    {t("بدون مالك", "Set as unassigned")}
                  </button>
                )}
              </div>
              {selectedOwnerId && (
                <label className="block space-y-1 text-sm font-medium text-slate-700">
                  <span>{t("Display Name", "Display Name")}</span>
                  <input
                    value={ownerDisplayName}
                    onChange={(event) => setOwnerDisplayName(event.target.value)}
                    minLength={2}
                    maxLength={160}
                    required
                    dir="auto"
                    className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                    placeholder={t("مثال: mohamed hassan", "e.g. mohamed hassan")}
                  />
                </label>
              )}
            </div>
            <button
              type="button"
              onClick={() => void saveDeviceOwner()}
              disabled={savingOwner || (selectedOwnerId === (device.owner?.id ?? "") && ownerDisplayName === (device.owner?.displayName ?? device.owner?.fullName ?? ""))}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {savingOwner ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الإسناد", "Save assignment")}
            </button>
          </div>
          {ownerError && <p role="alert" className="text-sm text-red-700">{ownerError}</p>}
          {ownerListError && (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
              <span>{ownerListError}</span>
              <button type="button" onClick={() => setOwnerRetry((value) => value + 1)} className="min-h-11 rounded-lg border border-red-300 px-3 font-medium hover:bg-red-50">
                {t("إعادة تحميل الموظفين", "Retry employee list")}
              </button>
            </div>
          )}
          {ownerSuccess && <p role="status" className="text-sm text-emerald-700">{ownerSuccess}</p>}
          {loadingOwners && <p className="text-sm text-slate-600" role="status">{t("جارٍ تحميل الموظفين...", "Loading employees...")}</p>}
        </section>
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

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">{t("مكونات الجهاز", "Device Components")}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {t("تظهر هنا الأجهزة التي تم اكتشافها تلقائيًا. أضف المكونات يدويًا عندما يتعذر على Windows التعرّف عليها؛ ويمنع تعديل مكوّن مكتشف تلقائيًا استبدال تغييراتك عند الفحص التالي.", "Automatically detected components appear here. Add components manually when Windows cannot identify them. Editing an automatically detected component prevents your changes from being overwritten by the next scan.")}
            </p>
          </div>
        </div>

        {componentError && (
          <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-sm text-red-700">
            {localizeStoredText(componentError, isEnglish)}
          </p>
        )}

        <form
          onSubmit={saveComponent}
          className="mb-6 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-2 lg:grid-cols-3"
        >
          <label className="text-sm font-medium text-slate-700">
            {t("نوع المكوّن", "Component type")}
            <select
              value={components.category}
              onChange={(event) => changeComponentCategory(event.target.value)}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
            >
              <option value="Screen">{t("شاشة", "Screen")}</option>
              <option value="Mouse">{t("فأرة", "Mouse")}</option>
              <option value="Keyboard">{t("لوحة مفاتيح", "Keyboard")}</option>
              <option value="External Device">{t("جهاز خارجي", "External Device")}</option>
              <option value="Custom">{t("مخصص", "Custom")}</option>
            </select>
          </label>

          {components.category === "Custom" && (
            <label className="text-sm font-medium text-slate-700">
              {t("نوع مكوّن مخصص", "Custom component type")}
              <input
                required
                maxLength={80}
                value={components.customCategory}
                onChange={(event) =>
                  setComponents({ ...components, customCategory: event.target.value })
                }
                placeholder={t("مثال: سماعة رأس", "e.g. Headset")}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
              />
            </label>
          )}

          <label className="text-sm font-medium text-slate-700">
            {t("اسم المكوّن", "Component name")}
            <input
              required
              maxLength={120}
              value={components.name}
              onChange={(event) =>
                setComponents({ ...components, name: event.target.value })
              }
              placeholder={t("مثال: شاشة IPS", "e.g. IPS display")}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
            />
          </label>

          {components.category !== "Custom" &&
            COMPONENT_SPECIFICATION_FIELDS[components.category]?.map((field) => (
              <label
                key={field.key}
                className="text-sm font-medium text-slate-700"
              >
                {localizeLabel(field.label, isEnglish)}
                <input
                  type={field.type ?? "text"}
                  min={field.type === "number" ? 0 : undefined}
                  step={field.key === "refreshRateHz" ? "1" : undefined}
                  maxLength={field.type === "number" ? undefined : 500}
                  value={components.specifications[field.key] ?? ""}
                  onChange={(event) =>
                    updateSpecification(field.key, event.target.value)
                  }
                  placeholder={localizePlaceholder(field.placeholder, isEnglish)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
                />
              </label>
            ))}

          <label className="text-sm font-medium text-slate-700">
            {t("الشركة المصنّعة", "Manufacturer")}
            <input
              maxLength={120}
              value={components.manufacturer}
              onChange={(event) =>
                setComponents({ ...components, manufacturer: event.target.value })
              }
              className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
            />
          </label>

          <label className="text-sm font-medium text-slate-700">
            {t("الطراز", "Model")}
            <input
              maxLength={120}
              value={components.model}
              onChange={(event) =>
                setComponents({ ...components, model: event.target.value })
              }
              className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
            />
          </label>

          {isScreenCategory(components.category) && (
            <label className="text-sm font-medium text-slate-700">
              {t("حجم الشاشة (بوصة)", "Screen size (inches)")}
              <input
                type="number"
                min="0"
                step="0.1"
                value={components.sizeInches}
                onChange={(event) =>
                  setComponents({ ...components, sizeInches: event.target.value })
                }
                placeholder={t("مثال: 24", "e.g. 24")}
                className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
              />
            </label>
          )}

          {components.category === "Custom" && (
            <div className="space-y-3 rounded border border-slate-200 bg-white p-3 md:col-span-2 lg:col-span-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">
                    {t("حقول مخصصة", "Custom fields")}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {t("أضف أي مواصفات لهذا المكوّن.", "Add any specifications for this component.")}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={components.customSpecifications.length >= 30}
                  onClick={() =>
                    setComponents((current) => ({
                      ...current,
                      customSpecifications: [
                        ...current.customSpecifications,
                        {
                          id: Date.now(),
                          name: "",
                          value: "",
                        },
                      ],
                    }))
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {t("إضافة حقل", "Add field")}
                </button>
              </div>
              {components.customSpecifications.map((field) => (
                <div
                  key={field.id}
                  className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_2fr_auto]"
                >
                  <label className="text-sm font-medium text-slate-700">
                    {t("اسم الحقل", "Field name")}
                    <input
                      maxLength={80}
                      value={field.name}
                      onChange={(event) =>
                        setComponents((current) => ({
                          ...current,
                          customSpecifications: current.customSpecifications.map(
                            (item) =>
                              item.id === field.id
                                ? { ...item, name: event.target.value }
                                : item,
                          ),
                        }))
                      }
                      placeholder={t("مثال: طول الكابل", "e.g. Cable length")}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal"
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    {t("القيمة", "Value")}
                    <input
                      maxLength={500}
                      value={field.value}
                      onChange={(event) =>
                        setComponents((current) => ({
                          ...current,
                          customSpecifications: current.customSpecifications.map(
                            (item) =>
                              item.id === field.id
                                ? { ...item, value: event.target.value }
                                : item,
                          ),
                        }))
                      }
                      placeholder={t("أدخل قيمة", "Enter value")}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-normal"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setComponents((current) => ({
                        ...current,
                        customSpecifications: current.customSpecifications.filter(
                          (item) => item.id !== field.id,
                        ),
                      }))
                    }
                    aria-label={t("إزالة الحقل المخصص", "Remove custom field")}
                    className="rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <label className="text-sm font-medium text-slate-700 md:col-span-2 lg:col-span-3">
            {t("ملاحظات", "Notes")}
            <textarea
              maxLength={1000}
              value={components.details}
              onChange={(event) =>
                setComponents({ ...components, details: event.target.value })
              }
              rows={2}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 font-normal"
            />
          </label>

          <div className="flex gap-2 md:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={savingComponent}
              className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {editingComponentId ? (
                <Save className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              {savingComponent
                ? t("جارٍ الحفظ...", "Saving...")
                : editingComponentId
                  ? t("حفظ التغييرات", "Save changes")
                  : t("إضافة مكوّن", "Add component")}
            </button>
            {editingComponentId && (
              <button
                type="button"
                onClick={resetComponentForm}
                className="inline-flex items-center gap-2 rounded border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-white"
              >
                <X className="h-4 w-4" />
                {t("إلغاء", "Cancel")}
              </button>
            )}
          </div>
        </form>

        {deviceComponents.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {componentPagination.pageItems.map((component) => (
              <article
                key={component.id}
                className="rounded border border-slate-200 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="rounded bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700">
                      {localizeLabel(component.category, isEnglish)}
                    </span>
                    <span className="ms-2 text-xs text-slate-600">
                      {component.source === "INVENTORY"
                        ? t("مكتشف تلقائيًا", "Automatically detected")
                        : t("مُدار يدويًا", "Manually managed")}
                    </span>
                    <h3 className="mt-2 font-semibold text-slate-900">
                      {component.name}
                    </h3>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => editComponent(component)}
                      aria-label={t(`تعديل ${localizeLabel(component.category, false)}: ${component.name}`, `Edit ${component.category}: ${component.name}`)}
                      className="rounded p-2 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteComponent(component.id)}
                      aria-label={t(`إزالة ${localizeLabel(component.category, false)}: ${component.name}`, `Remove ${component.category}: ${component.name}`)}
                      className="rounded p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  {component.manufacturer && (
                    <>
                      <dt className="text-slate-500">{t("الشركة المصنّعة", "Manufacturer")}</dt>
                      <dd>{component.manufacturer}</dd>
                    </>
                  )}
                  {component.model && (
                    <>
                      <dt className="text-slate-500">{t("الطراز", "Model")}</dt>
                      <dd>{component.model}</dd>
                    </>
                  )}
                  {component.sizeInches != null && (
                    <>
                      <dt className="text-slate-500">{t("حجم الشاشة", "Screen size")}</dt>
                      <dd>{component.sizeInches} {t("بوصة", "in")}</dd>
                    </>
                  )}
                  {Object.entries(component.specifications ?? {}).map(
                    ([key, value]) => (
                      <Fragment key={key}>
                        <dt className="text-slate-500">
                          {getSpecificationLabel(key, isEnglish)}
                        </dt>
                        <dd>{value}</dd>
                      </Fragment>
                    ),
                  )}
                  {component.details && (
                    <>
                      <dt className="text-slate-500">{t("ملاحظات", "Notes")}</dt>
                      <dd className="whitespace-pre-wrap">{component.details}</dd>
                    </>
                  )}
                </dl>
              </article>
            ))}
          </div>
        ) : (
          <p className="py-4 text-center text-sm text-slate-500">
            {t("لم تتم إضافة مكونات لهذا الجهاز.", "No components have been added to this device.")}
          </p>
        )}
        <Pagination
          page={componentPagination.page}
          pageCount={componentPagination.pageCount}
          pageSize={componentPagination.pageSize}
          total={componentPagination.total}
          from={componentPagination.from}
          to={componentPagination.to}
          onPage={componentPagination.setPage}
          onPageSize={componentPagination.setPageSize}
          sizes={[10, 20, 30, 50]}
        />

        <div className="mt-8 border-t border-slate-200 pt-5">
          <h3 className="mb-3 text-lg font-semibold">{t("سجل المكونات", "Component History")}</h3>
          {componentHistory.length ? (
            <ol className="space-y-3">
              {historyPagination.pageItems.map((entry) => {
                const previousValue = flattenHistoryValue(entry.previousValue);
                const newValue = flattenHistoryValue(entry.newValue);
                const fields = Array.from(
                  new Set([
                    ...Object.keys(previousValue),
                    ...Object.keys(newValue),
                  ]),
                ).filter((field) => {
                  if (entry.action === "UPDATED") {
                    return previousValue[field] !== newValue[field];
                  }
                  const value =
                    entry.action === "ADDED"
                      ? newValue[field]
                      : previousValue[field];
                  return value != null && value !== "";
                });

                return (
                  <li
                    key={entry.id}
                    className="rounded border border-slate-200 p-4 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold">
                          {entry.action === "ADDED"
                            ? t("تمت الإضافة", "Added")
                            : entry.action === "UPDATED"
                              ? t("تم التحديث", "Updated")
                              : t("تمت الإزالة", "Removed")}
                        </span>
                        <span className="ms-2 text-slate-700">{entry.componentName}</span>
                      </div>
                      <time
                        dateTime={entry.changedAt}
                        className="text-xs text-slate-500"
                      >
                        {new Date(entry.changedAt).toLocaleString("en-GB")}
                      </time>
                    </div>
                    <div className="mt-3 space-y-1 text-slate-600">
                      {fields.map((field) => (
                        <p key={field}>
                          <span className="font-medium text-slate-700">
                            {getHistoryFieldLabel(field, isEnglish)}:
                          </span>{" "}
                          {entry.action === "UPDATED" ? (
                            <>
                              {formatHistoryValue(field, previousValue[field], isEnglish)}{" "}
                              <span aria-hidden="true">→</span>{" "}
                              {formatHistoryValue(field, newValue[field], isEnglish)}
                            </>
                          ) : (
                            formatHistoryValue(
                              field,
                              entry.action === "ADDED"
                                ? newValue[field]
                                : previousValue[field],
                              isEnglish,
                            )
                          )}
                        </p>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="py-4 text-center text-sm text-slate-500">
              {t("ستظهر تغييرات المكونات هنا.", "Component changes will appear here.")}
            </p>
          )}
          <Pagination
            page={historyPagination.page}
            pageCount={historyPagination.pageCount}
            pageSize={historyPagination.pageSize}
            total={historyPagination.total}
            from={historyPagination.from}
            to={historyPagination.to}
            onPage={historyPagination.setPage}
            onPageSize={historyPagination.setPageSize}
            sizes={[10, 20, 30, 50]}
          />
        </div>
      </section>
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
