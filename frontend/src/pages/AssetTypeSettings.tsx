import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AssetTypeOption, assetsApi } from "../lib/api";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  FormField,
  Modal,
  RowActions,
  SectionHeader,
  Toast,
  type RowAction,
} from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";
import { Pencil, Plus, Power, PowerOff } from "lucide-react";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

export function AssetTypeSettings() {
  const { isEnglish } = useLanguage();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [assetTypeOptions, setAssetTypeOptions] = useState<AssetTypeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadRetry, setLoadRetry] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [codePrefix, setCodePrefix] = useState("");
  const [pendingDelete, setPendingDelete] = useState<AssetTypeOption | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editingOption, setEditingOption] = useState<AssetTypeOption | null>(null);
  const [editingNameAr, setEditingNameAr] = useState("");
  const [editingNameEn, setEditingNameEn] = useState("");
  const [editingCodePrefix, setEditingCodePrefix] = useState("");
  const [editingError, setEditingError] = useState("");
  const [updating, setUpdating] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [fieldErrors, setFieldErrors] = useState<{ nameAr?: string; nameEn?: string; codePrefix?: string }>({});
  const [editingFieldErrors, setEditingFieldErrors] = useState<{ nameAr?: string; nameEn?: string; codePrefix?: string }>({});
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string; kind: "success" | "error" | "info" } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const nameArRef = useRef<HTMLInputElement>(null);
  const editNameArRef = useRef<HTMLInputElement>(null);
  const editDirtyRef = useRef(false);
  const filteredOptions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return assetTypeOptions.filter((option) => {
      if (statusFilter === "active" && !option.isActive) return false;
      if (statusFilter === "inactive" && option.isActive) return false;
      if (!query) return true;
      return [option.nameAr, option.nameEn, option.codePrefix].some((value) => value.toLocaleLowerCase().includes(query));
    });
  }, [assetTypeOptions, search, statusFilter]);
  const pages = usePagination(filteredOptions, {
    storageKey: "settings-asset-types",
    defaultSize: 10,
    resetKey: `${search}|${statusFilter}`,
  });
  const editDirty = editingOption !== null && (
    editingNameAr.trim() !== editingOption.nameAr.trim()
    || editingNameEn.trim() !== editingOption.nameEn.trim()
    || editingCodePrefix.trim().toUpperCase() !== editingOption.codePrefix.toUpperCase()
  );
  editDirtyRef.current = editDirty;

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(isEnglish ? "en-US" : "ar-EG"),
    [isEnglish],
  );
  const formatNumber = (value: number) => numberFormatter.format(value);

  const showToast = (message: string, kind: "success" | "error" | "info" = "success") => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, kind });
    toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  type TypeFormValues = { nameAr: string; nameEn: string; codePrefix: string };
  type TypeFieldErrors = { nameAr?: string; nameEn?: string; codePrefix?: string };

  const validateTypeForm = (
    values: TypeFormValues,
    excludeId?: string,
  ): TypeFieldErrors => {
    const errors: TypeFieldErrors = {};
    const prefix = values.codePrefix.trim().toUpperCase();
    if (!values.nameAr.trim()) {
      errors.nameAr = localize(isEnglish, "الاسم بالعربية مطلوب.", "Arabic name is required.");
    }
    if (!values.nameEn.trim()) {
      errors.nameEn = localize(isEnglish, "الاسم بالإنجليزية مطلوب.", "English name is required.");
    }
    if (!prefix) {
      errors.codePrefix = localize(isEnglish, "بادئة الكود مطلوبة.", "Code prefix is required.");
    } else if (!/^[A-Z0-9]{2,10}$/.test(prefix)) {
      errors.codePrefix = localize(
        isEnglish,
        "استخدم من 2 إلى 10 أحرف أو أرقام إنجليزية فقط.",
        "Use 2–10 English letters or numbers only.",
      );
    } else if (
      assetTypeOptions.some(
        (option) =>
          option.id !== excludeId &&
          option.codePrefix.trim().toUpperCase() === prefix,
      )
    ) {
      errors.codePrefix = localize(
        isEnglish,
        "بادئة الكود مستخدمة بالفعل.",
        "This code prefix is already in use.",
      );
    }
    return errors;
  };

  const focusFirstError = (errors: TypeFieldErrors, editing: boolean) => {
    const order: Array<keyof TypeFieldErrors> = ["nameAr", "nameEn", "codePrefix"];
    const first = order.find((key) => errors[key]);
    if (!first) return;
    const ids: Record<keyof TypeFieldErrors, string> = editing
      ? {
          nameAr: "edit-asset-type-name-ar",
          nameEn: "edit-asset-type-name-en",
          codePrefix: "edit-asset-type-code-prefix",
        }
      : {
          nameAr: "asset-type-name-ar",
          nameEn: "asset-type-name-en",
          codePrefix: "asset-type-code-prefix",
        };
    document.getElementById(ids[first])?.focus();
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    assetsApi.types()
      .then(({ data }) => {
        if (active) setAssetTypeOptions(data);
      })
      .catch(() => {
        if (active) {
          setError(localize(
            isEnglishRef.current,
            "تعذر تحميل أنواع الأصول.",
            "Unable to load asset types.",
          ));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadRetry]);

  const addAssetType = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    const errors = validateTypeForm({ nameAr, nameEn, codePrefix });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstError(errors, false);
      return;
    }
    setSaving(true);
    try {
      const { data } = await assetsApi.createType({
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim(),
        codePrefix: codePrefix.trim().toUpperCase(),
      });
      setAssetTypeOptions((current) =>
        [...current, data].sort((left, right) => left.nameAr.localeCompare(right.nameAr)),
      );
      setNameAr("");
      setNameEn("");
      setCodePrefix("");
      setFieldErrors({});
      setSearchInput("");
      setSearch("");
      setStatusFilter("active");
      showToast(localize(isEnglish, "تمت إضافة نوع الأصل.", "Asset type added."));
      window.setTimeout(() => nameArRef.current?.focus(), 0);
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 400) {
        const serverErrors = validateTypeForm(
          { nameAr, nameEn, codePrefix },
          undefined,
        );
        if (serverErrors.codePrefix) {
          setFieldErrors(serverErrors);
          focusFirstError(serverErrors, false);
        } else {
          setError(
            localize(
              isEnglish,
              "البيانات غير صحيحة. راجع الحقول وحاول مرة أخرى.",
              "The information is invalid. Review the fields and try again.",
            ),
          );
        }
      } else {
        setError(localize(isEnglish, "تعذر إضافة نوع الأصل.", "Unable to add the asset type."));
      }
    } finally {
      setSaving(false);
    }
  };

  const deleteAssetType = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setError("");
    setSuccess("");
    try {
      const { data } = await assetsApi.updateType(pendingDelete.id, { isActive: false });
      setAssetTypeOptions((current) => current.map((option) => option.id === data.id ? data : option));
      showToast(localize(isEnglish, "تم تعطيل نوع الأصل مع الاحتفاظ به في السجلات السابقة.", "Asset type deactivated and retained in historical records."));
    } catch (err) {
      setError(localize(isEnglish, "تعذر تعطيل نوع الأصل.", "Unable to deactivate the asset type."));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const openEdit = (option: AssetTypeOption) => {
    setEditingOption(option);
    setEditingNameAr(option.nameAr);
    setEditingNameEn(option.nameEn);
    setEditingCodePrefix(option.codePrefix);
    setEditingError("");
    window.setTimeout(() => editNameArRef.current?.focus(), 0);
  };

  const closeEdit = () => {
    if (updating) return;
    if (editDirtyRef.current) {
      setDiscardConfirmOpen(true);
      return;
    }
    setEditingOption(null);
    setEditingError("");
    setEditingFieldErrors({});
  };

  const confirmDiscardEdit = () => {
    setDiscardConfirmOpen(false);
    setEditingOption(null);
    setEditingError("");
    setEditingFieldErrors({});
  };

  const saveEdit = async (option: AssetTypeOption) => {
    setEditingError("");
    setSuccess("");
    const errors = validateTypeForm(
      { nameAr: editingNameAr, nameEn: editingNameEn, codePrefix: editingCodePrefix },
      option.id,
    );
    setEditingFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstError(errors, true);
      return;
    }
    setUpdating(true);
    try {
      const { data } = await assetsApi.updateType(option.id, {
        nameAr: editingNameAr.trim(),
        nameEn: editingNameEn.trim(),
        codePrefix: editingCodePrefix.trim().toUpperCase(),
      });
      setAssetTypeOptions((current) => current.map((item) => item.id === data.id ? data : item));
      setEditingOption(null);
      setEditingFieldErrors({});
      showToast(localize(isEnglish, "تم تحديث نوع الأصل.", "Asset type updated."));
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } }).response?.status;
      if (status === 400) {
        const serverErrors = validateTypeForm(
          { nameAr: editingNameAr, nameEn: editingNameEn, codePrefix: editingCodePrefix },
          option.id,
        );
        if (serverErrors.codePrefix) {
          setEditingFieldErrors(serverErrors);
          focusFirstError(serverErrors, true);
        } else {
          setEditingError(
            localize(
              isEnglish,
              "البيانات غير صحيحة. راجع الحقول وحاول مرة أخرى.",
              "The information is invalid. Review the fields and try again.",
            ),
          );
        }
      } else {
        setEditingError(localize(isEnglish, "تعذر تعديل نوع الأصل.", "Unable to update the asset type."));
      }
    } finally {
      setUpdating(false);
    }
  };

  const activateType = async (option: AssetTypeOption) => {
    setError("");
    setSuccess("");
    try {
      const { data } = await assetsApi.updateType(option.id, { isActive: true });
      setAssetTypeOptions((current) => current.map((item) => item.id === data.id ? data : item));
      showToast(localize(isEnglish, "تم تفعيل نوع الأصل.", "Asset type activated."));
    } catch {
      setError(localize(isEnglish, "تعذر تفعيل نوع الأصل.", "Unable to activate the asset type."));
    }
  };

  const sectionTitle = localize(isEnglish, "أنواع الأصول", "Asset types");
  const sectionDescription = localize(
    isEnglish,
    "تُستخدم هذه الأنواع عند تسجيل الأصول، ولكل نوع بادئة كود خاصة.",
    "Used when registering assets. Each type has its own asset-code prefix.",
  );
  const controlClass = "mt-2 min-h-10 w-full rounded-lg border bg-white px-3 py-2 text-start shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
  const rowActionsFor = (option: AssetTypeOption): RowAction[] => [
    {
      key: "edit",
      label: localize(isEnglish, "تعديل", "Edit"),
      icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
      variant: "secondary",
      onClick: () => openEdit(option),
    },
    option.isActive
      ? {
          key: "deactivate",
          label: localize(isEnglish, "تعطيل", "Deactivate"),
          icon: <PowerOff className="h-4 w-4" aria-hidden="true" />,
          variant: "quiet-danger",
          onClick: () => setPendingDelete(option),
        }
      : {
          key: "activate",
          label: localize(isEnglish, "تفعيل", "Activate"),
          icon: <Power className="h-4 w-4" aria-hidden="true" />,
          variant: "success",
          onClick: () => void activateType(option),
        },
  ];

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <SectionHeader title={sectionTitle} description={sectionDescription} />
        <span className="sr-only" role="status">
          {localize(isEnglish, "جارٍ تحميل أنواع الأصول...", "Loading asset types...")}
        </span>
        <Card className="p-5 sm:p-6" aria-hidden="true">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_auto] lg:items-start">
            <div className="space-y-2">
              <div className="ui-skeleton h-4 w-24" />
              <div className="ui-skeleton h-10 w-full" />
            </div>
            <div className="space-y-2">
              <div className="ui-skeleton h-4 w-24" />
              <div className="ui-skeleton h-10 w-full" />
            </div>
            <div className="space-y-2">
              <div className="ui-skeleton h-4 w-24" />
              <div className="ui-skeleton h-10 w-full" />
              <div className="ui-skeleton h-3 w-full" />
            </div>
            <div className="ui-skeleton h-10 w-full lg:w-36" />
          </div>
        </Card>
        <Card className="p-4 sm:p-5" aria-hidden="true">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="ui-skeleton h-10 min-w-0 flex-1" />
            <div className="ui-skeleton h-10 w-40" />
          </div>
          <div className="space-y-3">
            <div className="ui-skeleton h-10 w-full" />
            <div className="ui-skeleton h-12 w-full" />
            <div className="ui-skeleton h-12 w-full" />
            <div className="ui-skeleton h-12 w-4/5" />
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeader title={sectionTitle} description={sectionDescription} />

      {toast && (
        <Toast
          key={toast.id}
          message={toast.message}
          kind={toast.kind}
          onDismiss={() => setToast(null)}
        />
      )}
      {success && (
        <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {success}
        </p>
      )}
      {error && <ErrorState description={error} onRetry={() => setLoadRetry((current) => current + 1)} />}

      <form
        noValidate
        onSubmit={(event) => void addAssetType(event)}
        className="ui-card grid gap-4 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_auto] lg:items-start [&>label]:min-w-0"
      >
        <FormField label={localize(isEnglish, "الاسم بالعربية", "Arabic name")} htmlFor="asset-type-name-ar" required error={fieldErrors.nameAr}>
          <input
            ref={nameArRef}
            id="asset-type-name-ar"
            required
            minLength={1}
            maxLength={80}
            value={nameAr}
            onChange={(event) => setNameAr(event.target.value)}
            dir="rtl"
            lang="ar"
            autoComplete="off"
            className={`${controlClass} border-slate-300`}
          />
        </FormField>
        <FormField label={localize(isEnglish, "الاسم بالإنجليزية", "English name")} htmlFor="asset-type-name-en" required error={fieldErrors.nameEn}>
          <input
            id="asset-type-name-en"
            required
            minLength={1}
            maxLength={80}
            value={nameEn}
            onChange={(event) => setNameEn(event.target.value)}
            dir="ltr"
            lang="en"
            autoComplete="off"
            className={`${controlClass} border-slate-300`}
          />
        </FormField>
        <FormField
          label={localize(isEnglish, "بادئة الكود", "Code prefix")}
          htmlFor="asset-type-code-prefix"
          required
          hint={localize(isEnglish, "من 2 إلى 10 أحرف أو أرقام إنجليزية، مثل PRN أو SCAN.", "Use 2–10 English letters or numbers, such as PRN or SCAN.")}
          error={fieldErrors.codePrefix}
        >
          <input
            id="asset-type-code-prefix"
            required
            minLength={2}
            maxLength={10}
            pattern="[A-Za-z0-9]{2,10}"
            value={codePrefix}
            onChange={(event) => setCodePrefix(event.target.value.toUpperCase())}
            dir="ltr"
            lang="en"
            placeholder="SCAN"
            autoComplete="off"
            className={`${controlClass} border-slate-300 font-mono`}
          />
        </FormField>
        <div className="flex flex-col gap-1 lg:self-start">
          <span aria-hidden="true" className="hidden h-5 lg:block" />
          <Button type="submit" variant="primary" loading={saving} className="w-full lg:w-auto">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {saving
              ? localize(isEnglish, "جارٍ الإضافة...", "Adding...")
              : localize(isEnglish, "إضافة نوع الأصل", "Add asset type")}
          </Button>
        </div>
      </form>

      <Card className="p-4 sm:p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
            <span className="sr-only">{localize(isEnglish, "بحث", "Search")}</span>
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={localize(isEnglish, "ابحث بالاسم أو بادئة الكود...", "Search by name or code prefix...")}
              className="min-h-10 w-full bg-transparent py-2 text-start outline-none"
            />
          </label>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            {localize(isEnglish, "الحالة", "Status")}
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as "all" | "active" | "inactive")}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <option value="all">{localize(isEnglish, "الكل", "All")}</option>
              <option value="active">{localize(isEnglish, "نشط", "Active")}</option>
              <option value="inactive">{localize(isEnglish, "معطل", "Inactive")}</option>
            </select>
          </label>
        </div>

        {assetTypeOptions.length === 0 ? (
          <EmptyState
            title={localize(isEnglish, "لا توجد أنواع أصول بعد", "No asset types yet")}
            description={localize(isEnglish, "أضف أول نوع أصل باستخدام النموذج أعلاه.", "Add the first asset type using the form above.")}
          />
        ) : filteredOptions.length === 0 ? (
          <EmptyState
            title={localize(isEnglish, "لا توجد نتائج مطابقة", "No matching results")}
            description={localize(isEnglish, "جرّب تغيير كلمة البحث أو فلتر الحالة.", "Try a different search term or status filter.")}
            action={
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setSearchInput("");
                  setSearch("");
                  setStatusFilter("all");
                }}
              >
                {localize(isEnglish, "مسح البحث والفلاتر", "Clear search and filters")}
              </Button>
            }
          />
        ) : (
          <>
            <DataTable caption={sectionTitle}>
              <thead className="sticky top-0 bg-slate-50 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start">{localize(isEnglish, "النوع", "Type")}</th>
                  <th scope="col" className="px-4 py-3 text-start">{localize(isEnglish, "بادئة الكود", "Code prefix")}</th>
                  <th scope="col" className="px-4 py-3 text-start">{localize(isEnglish, "الحالة", "Status")}</th>
                  <th scope="col" className="sticky end-0 z-10 bg-slate-50 px-4 py-3 text-end shadow-[-8px_0_12px_-8px_rgb(15_23_42/0.25)] rtl:shadow-[8px_0_12px_-8px_rgb(15_23_42/0.25)]"><span className="sr-only">{localize(isEnglish, "إجراءات", "Actions")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pages.pageItems.map((option) => {
                  const primaryName = isEnglish ? option.nameEn : option.nameAr;
                  const secondaryName = isEnglish ? option.nameAr : option.nameEn;
                  const secondaryLang = isEnglish ? "ar" : "en";
                  return (
                    <tr key={option.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <span className="block font-medium text-slate-900">{primaryName}</span>
                        <span className="mt-0.5 block text-xs text-slate-600" lang={secondaryLang} dir={secondaryLang === "ar" ? "rtl" : "ltr"}>
                          <bdi>{secondaryName}</bdi>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-1 font-mono text-xs font-semibold text-slate-800" dir="ltr" lang="en">
                          {option.codePrefix}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={option.isActive ? "success" : "neutral"}>
                          {option.isActive ? localize(isEnglish, "نشط", "Active") : localize(isEnglish, "معطل", "Inactive")}
                        </Badge>
                      </td>
                      <td className="sticky end-0 z-10 bg-white px-4 py-3 shadow-[-8px_0_12px_-8px_rgb(15_23_42/0.25)] rtl:shadow-[8px_0_12px_-8px_rgb(15_23_42/0.25)]">
                        <RowActions
                          menuLabel={localize(isEnglish, `إجراءات ${option.nameEn}`, `Actions for ${option.nameAr}`)}
                          actions={rowActionsFor(option)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTable>
            <div className="mt-4">
              <p className="mb-2 text-start text-sm text-slate-700">
                {localize(isEnglish, "عرض", "Showing")}{" "}
                <bdi dir="ltr">{formatNumber(pages.from)}–{formatNumber(pages.to)}</bdi>{" "}
                {localize(isEnglish, "من", "of")}{" "}
                <bdi dir="ltr">{formatNumber(filteredOptions.length)}</bdi>
              </p>
              <Pagination {...pages} onPage={pages.setPage} onPageSize={pages.setPageSize} />
            </div>
          </>
        )}
      </Card>

      <Modal
        open={editingOption !== null}
        title={localize(isEnglish, "تعديل نوع الأصل", "Edit asset type")}
        onClose={closeEdit}
        closeDisabled={updating}
        className="max-w-lg"
      >
        {editingOption && (
          <form
            noValidate
            className="space-y-4"
            onSubmit={(event) => { event.preventDefault(); void saveEdit(editingOption); }}
          >
            {editingError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{editingError}</p>
            )}
            <FormField label={localize(isEnglish, "الاسم بالعربية", "Arabic name")} htmlFor="edit-asset-type-name-ar" required error={editingFieldErrors.nameAr}>
              <input
                ref={editNameArRef}
                id="edit-asset-type-name-ar"
                required
                minLength={1}
                maxLength={80}
                value={editingNameAr}
                onChange={(event) => setEditingNameAr(event.target.value)}
                dir="rtl"
                lang="ar"
                autoComplete="off"
                className={`${controlClass} border-slate-300`}
              />
            </FormField>
            <FormField label={localize(isEnglish, "الاسم بالإنجليزية", "English name")} htmlFor="edit-asset-type-name-en" required error={editingFieldErrors.nameEn}>
              <input
                id="edit-asset-type-name-en"
                required
                minLength={1}
                maxLength={80}
                value={editingNameEn}
                onChange={(event) => setEditingNameEn(event.target.value)}
                dir="ltr"
                lang="en"
                autoComplete="off"
                className={`${controlClass} border-slate-300`}
              />
            </FormField>
            <FormField
              label={localize(isEnglish, "بادئة الكود", "Code prefix")}
              htmlFor="edit-asset-type-code-prefix"
              required
              hint={localize(isEnglish, "من 2 إلى 10 أحرف أو أرقام إنجليزية، مثل PRN أو SCAN.", "Use 2–10 English letters or numbers, such as PRN or SCAN.")}
              error={editingFieldErrors.codePrefix}
            >
              <input
                id="edit-asset-type-code-prefix"
                required
                minLength={2}
                maxLength={10}
                pattern="[A-Za-z0-9]{2,10}"
                value={editingCodePrefix}
                onChange={(event) => setEditingCodePrefix(event.target.value.toUpperCase())}
                dir="ltr"
                lang="en"
                autoComplete="off"
                className={`${controlClass} border-slate-300 font-mono`}
              />
            </FormField>
            {editDirty && (
              <p role="status" className="text-sm font-medium text-amber-800">
                {localize(isEnglish, "لديك تعديلات غير محفوظة.", "You have unsaved changes.")}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" disabled={updating} onClick={closeEdit}>
                {localize(isEnglish, "إلغاء", "Cancel")}
              </Button>
              <Button type="submit" variant="primary" loading={updating} disabled={!editDirty}>
                {localize(isEnglish, "حفظ التغييرات", "Save changes")}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={discardConfirmOpen}
        title={localize(isEnglish, "تجاهل التعديلات غير المحفوظة", "Discard unsaved changes")}
        description={localize(
          isEnglish,
          "لديك تعديلات غير محفوظة. هل تريد إغلاق التحرير وفقدانها؟",
          "You have unsaved changes. Close editing and discard them?",
        )}
        confirmLabel={localize(isEnglish, "تجاهل التعديلات", "Discard changes")}
        cancelLabel={localize(isEnglish, "الاستمرار في التحرير", "Keep editing")}
        onConfirm={confirmDiscardEdit}
        onCancel={() => setDiscardConfirmOpen(false)}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={localize(isEnglish, "تعطيل نوع الأصل", "Deactivate asset type")}
        description={localize(isEnglish, `سيُمنع اختيار النوع «${pendingDelete?.nameAr ?? ""}» للأصول الجديدة، مع الاحتفاظ بالأصول والسجلات السابقة.`, `“${pendingDelete?.nameEn ?? ""}” will be unavailable for new assets while existing records remain unchanged.`)}
        confirmLabel={localize(isEnglish, "تعطيل", "Deactivate")}
        busy={deleting}
        onConfirm={() => void deleteAssetType()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
