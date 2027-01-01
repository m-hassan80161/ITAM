import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LookupKind, LookupOption, MaintenanceCatalogItem, assetsApi, lookupsApi } from "../lib/api";
import { ConfirmDialog, PageContainer, PageHeader, SectionHeader, Skeleton, Tabs, TabPanel } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { AssetTypeSettings } from "./AssetTypeSettings";
import { BranchPatternSettings } from "./BranchPatternSettings";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { AccessDenied } from "../components/permissions/PermissionGuard";

type TabId = "branches" | "asset-types" | "departments" | "issues" | "maintenance";
type LookupTabId = "departments" | "issues";

function storedPageSize(key: string, fallback: number, options: number[]) {
  try {
    const saved = Number(localStorage.getItem(key));
    if (options.includes(saved)) return saved;
  } catch {
    // URL pagination continues to work when storage is unavailable.
  }
  return fallback;
}

const LOOKUP_TABS: Record<LookupTabId, { kind: LookupKind; label: string; hint: string; placeholder: string; empty: string }> = {
  departments: {
    kind: "DEPARTMENT",
    label: "الإدارات",
    hint: "تظهر كقائمة اختيار عند فتح تذكرة لموظف.",
    placeholder: "مثال: الحسابات",
    empty: "لا توجد إدارات مضافة.",
  },
  issues: {
    kind: "RECURRING_ISSUE",
    label: "المشاكل المتكررة",
    hint: "تظهر كاقتراحات في عنوان التذكرة، ويمكن كتابة عنوان آخر.",
    placeholder: "مثال: الطابعة لا تطبع",
    empty: "لا توجد مشاكل متكررة مضافة.",
  },
};

function LookupEditor({ tab }: { tab: LookupTabId }) {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const canManage = hasPermission("lookups.manage");
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const config = LOOKUP_TABS[tab];
  const localizedLabel = tab === "departments" ? t("الإدارات", "Departments") : t("المشاكل المتكررة", "Recurring issues");
  const localizedHint = tab === "departments" ? t("تظهر كقائمة اختيار عند فتح تذكرة لموظف.", "Shown as a selection list when a ticket is opened for an employee.") : t("تظهر كاقتراحات في عنوان التذكرة، ويمكن كتابة عنوان آخر.", "Shown as suggestions in the ticket title; a custom title can also be entered.");
  const localizedPlaceholder = tab === "departments" ? t("مثال: الحسابات", "Example: Accounting") : t("مثال: الطابعة لا تطبع", "Example: Printer does not print");
  const [items, setItems] = useState<LookupOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<LookupOption | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [updating, setUpdating] = useState(false);
  const [search, setSearch] = useState("");
  const filtered = items.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));
  const pages = usePagination(filtered, { storageKey: `lookup-${config.kind}`, defaultSize: 10, resetKey: search });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    lookupsApi.list(config.kind, true)
      .then(({ data }) => { if (active) setItems(data); })
      .catch(() => { if (active) setError(t("تعذر تحميل القائمة.", "Unable to load the list.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [config.kind, retry]);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const { data } = await lookupsApi.create(config.kind, name);
      setItems((current) => [...current, data].sort((a, b) => a.name.localeCompare(b.name, "ar")));
      setName("");
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      setError(status === 400 ? t("الاسم موجود بالفعل أو غير صالح.", "The name already exists or is invalid.") : t("تعذرت الإضافة.", "Unable to add."));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setError("");
    try {
      const { data } = await lookupsApi.update(pendingDelete.id, { isActive: false });
      setItems((current) => current.map((item) => item.id === data.id ? data : item));
    } catch {
      setError(t("تعذر تعطيل القيمة.", "Unable to deactivate the value."));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const saveEdit = async (item: LookupOption) => {
    setUpdating(true);
    setError("");
    try {
      const { data } = await lookupsApi.update(item.id, { name: editingName });
      setItems((current) => current.map((option) => option.id === data.id ? data : option));
      setEditingId(null);
      setEditingName("");
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      setError(status === 400
        ? t("الاسم مستخدم بالفعل أو غير صالح.", "This name is already in use or invalid.")
        : t("تعذر تعديل القيمة.", "Unable to update the value."));
    } finally {
      setUpdating(false);
    }
  };

  const activate = async (item: LookupOption) => {
    setError("");
    try {
      const { data } = await lookupsApi.update(item.id, { isActive: true });
      setItems((current) => current.map((option) => option.id === data.id ? data : option));
    } catch {
      setError(t("تعذر تفعيل القيمة.", "Unable to activate the value."));
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader title={localizedLabel} description={localizedHint} />
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <span>{error}</span>
          <button type="button" onClick={() => setRetry((current) => current + 1)} className="rounded-lg border border-red-300 px-3 py-1 font-semibold hover:bg-red-100">{t("إعادة المحاولة", "Retry")}</button>
        </div>
      )}
      {canManage && (<form onSubmit={(event) => void add(event)} className="ui-card flex flex-wrap items-end gap-3 p-4">
        <label className="min-w-60 flex-1 text-sm font-semibold text-slate-800">
          {t("إضافة إلى", "Add to")} «{localizedLabel}»
          <input
            required
            minLength={2}
            maxLength={160}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={localizedPlaceholder}
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start"
          />
        </label>
        <button type="submit" disabled={saving} className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
          {saving ? t("جارٍ الإضافة...", "Adding...") : t("إضافة", "Add")}
        </button>
      </form>)}
      {loading ? (
        <div className="ui-card p-5"><Skeleton label={t("جارٍ التحميل...", "Loading...")} /></div>
      ) : items.length === 0 ? (
        <div className="ui-card p-4 text-sm text-slate-600">{t(config.empty, tab === "departments" ? "No departments have been added." : "No recurring issues have been added.")}</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-3">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t("بحث", "Search")}
              placeholder={t("بحث...", "Search...")}
              className="min-h-10 w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-start"
            />
          </div>
          <table className="min-w-full text-start text-sm">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3">{t("الاسم", "Name")}</th>
                <th scope="col" className="px-4 py-3">{t("الحالة", "Status")}</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">{t("إجراءات", "Actions")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pages.pageItems.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">
                    {editingId === item.id ? (
                      <input value={editingName} onChange={(event) => setEditingName(event.target.value)} maxLength={160} className="min-h-10 w-full rounded-lg border border-slate-300 px-3 text-start" aria-label={t("اسم القيمة", "Value name")} />
                    ) : item.name}
                  </td>
                  <td className="px-4 py-3">
                    <span className={item.isActive ? "rounded-full bg-green-50 px-2 py-1 text-xs font-semibold text-green-800" : "rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600"}>
                      {item.isActive ? t("نشطة", "Active") : t("معطلة", "Inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-end">
                    {!canManage ? null : editingId === item.id ? (
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" disabled={updating || editingName.trim().length < 2} onClick={() => void saveEdit(item)} className="rounded-lg bg-blue-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-60">{t("حفظ", "Save")}</button>
                        <button type="button" onClick={() => { setEditingId(null); setEditingName(""); }} className="rounded-lg border border-slate-300 px-3 py-1 text-sm">{t("إلغاء", "Cancel")}</button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => { setEditingId(item.id); setEditingName(item.name); }} className="rounded-lg border border-slate-300 px-3 py-1 text-sm font-semibold hover:bg-slate-50">{t("تعديل", "Edit")}</button>
                        {item.isActive ? (
                          <button type="button" onClick={() => setPendingDelete(item)} className="rounded-lg border border-amber-200 px-3 py-1 text-sm font-semibold text-amber-800 hover:bg-amber-50">{t("تعطيل", "Deactivate")}</button>
                        ) : (
                          <button type="button" onClick={() => void activate(item)} className="rounded-lg border border-green-200 px-3 py-1 text-sm font-semibold text-green-800 hover:bg-green-50">{t("تفعيل", "Activate")}</button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination {...pages} onPage={pages.setPage} onPageSize={pages.setPageSize} />
        </div>
      )}
      <ConfirmDialog
        open={canManage && pendingDelete !== null}
        title={t("تأكيد التعطيل", "Confirm deactivation")}
        description={t(`سيتم تعطيل «${pendingDelete?.name ?? ""}» للاستخدامات الجديدة مع الاحتفاظ به في السجلات السابقة.`, `“${pendingDelete?.name ?? ""}” will be unavailable for new records but retained in history.`)}
        confirmLabel={t("تعطيل", "Deactivate")}
        busy={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

function MaintenanceCatalogEditor() {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const canManage = hasPermission("maintenance.manage_catalog");
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("maintenancePage") ?? 1) || 1);
  const requestedPageSize = Number(searchParams.get("maintenancePageSize") ?? storedPageSize("pageSize:maintenance-catalog", 25, [10, 25, 50, 100]));
  const pageSize = [10, 25, 50, 100].includes(requestedPageSize) ? requestedPageSize : 25;
  const search = searchParams.get("maintenanceSearch") ?? "";
  const [items, setItems] = useState<MaintenanceCatalogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [name, setName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<MaintenanceCatalogItem | null>(null);
  const [searchInput, setSearchInput] = useState(search);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  useEffect(() => {
    if (searchInput.trim() === search.trim()) return undefined;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (searchInput.trim()) next.set("maintenanceSearch", searchInput.trim());
      else next.delete("maintenanceSearch");
      next.set("maintenancePage", "1");
      setSearchParams(next, { replace: true });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    assetsApi.maintenanceCatalog({
      page,
      pageSize,
      includeInactive: true,
      ...(search.trim() ? { search: search.trim() } : {}),
    }).then(({ data }) => {
      if (!active) return;
      setItems(data.items);
      setTotal(data.total);
      setPageCount(data.pageCount);
      setHasLoaded(true);
    }).catch(() => {
      if (active) setLoadError(t("تعذر تحميل بنود الصيانة.", "Unable to load maintenance items."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [page, pageSize, retry, search]);

  const updateQuery = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    if (hasLoaded && page > pageCount) updateQuery({ maintenancePage: String(pageCount) });
  }, [hasLoaded, page, pageCount]);

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const itemName = name.trim();
    if (itemName.length < 2) return;
    setSaving(true);
    setActionError("");
    setSuccessMessage("");
    try {
      await assetsApi.createMaintenanceCatalogItem({ name: itemName, unitPrice: 0 });
      setName("");
      setSuccessMessage(t("تمت إضافة البند إلى قائمة الصيانة.", "The item was added to the maintenance list."));
      updateQuery({ maintenanceSearch: null, maintenancePage: "1" });
      setRetry((current) => current + 1);
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      setActionError(status === 400
        ? t("اسم البند موجود بالفعل أو غير صالح.", "This item name already exists or is invalid.")
        : t("تعذرت إضافة بند الصيانة.", "Unable to add the maintenance item."));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setActionError("");
    setSuccessMessage("");
    try {
      const removedName = pendingDelete.name;
      await assetsApi.updateMaintenanceCatalogItem(pendingDelete.id, { isActive: false });
      setPendingDelete(null);
      setSuccessMessage(t(`تمت إزالة «${removedName}» من الاختيارات الجديدة.`, `“${removedName}” was removed from new selections.`));
      if (items.length === 1 && page > 1) {
        updateQuery({ maintenancePage: String(page - 1) });
      } else {
        setRetry((current) => current + 1);
      }
    } catch {
      setActionError(t("تعذر إزالة البند من الاختيارات.", "Unable to remove the item from the available choices."));
    } finally {
      setDeleting(false);
    }
  };

  const activate = async (item: MaintenanceCatalogItem) => {
    setActionError("");
    setSuccessMessage("");
    try {
      await assetsApi.updateMaintenanceCatalogItem(item.id, { isActive: true });
      setSuccessMessage(t(`تم تفعيل «${item.name}».`, `“${item.name}” is active again.`));
      setRetry((current) => current + 1);
    } catch {
      setActionError(t("تعذر تفعيل بند الصيانة.", "Unable to activate the maintenance item."));
    }
  };

  const setPageSize = (size: number) => {
    try {
      localStorage.setItem("pageSize:maintenance-catalog", String(size));
    } catch {
      // URL pagination continues to work when storage is unavailable.
    }
    updateQuery({ maintenancePageSize: String(size), maintenancePage: "1" });
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={t("بنود الصيانة", "Maintenance actions")}
        description={t("هذه القائمة هي المصدر المركزي لبنود الصيانة. يُحدَّد سعر البند عند تسجيل العملية، وتظل البنود المعطلة محفوظة في السجلات السابقة.", "This is the central source for maintenance items. Set each item's price when recording maintenance; inactive items remain available in historical records.")}
      />
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <span>{loadError}</span>
          <button type="button" onClick={() => setRetry((current) => current + 1)} className="min-h-10 rounded-lg border border-red-300 px-3 font-semibold hover:bg-red-100">
            {t("إعادة المحاولة", "Retry")}
          </button>
        </div>
      )}
      {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{actionError}</p>}
      {successMessage && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{successMessage}</p>}
      {canManage && (<form onSubmit={(event) => void add(event)} className="ui-card flex flex-wrap items-end gap-3 p-4">
        <label className="min-w-60 flex-1 text-sm font-semibold text-slate-800">
          {t("إضافة بند للقائمة", "Add an item to the list")}
          <input
            required
            minLength={2}
            maxLength={160}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("مثال: تغيير خرطوشة الحبر", "Example: Replace the toner cartridge")}
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start"
          />
        </label>
        <button type="submit" disabled={saving || name.trim().length < 2} className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
          {saving ? t("جارٍ الإضافة...", "Adding...") : t("إضافة", "Add")}
        </button>
      </form>)}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-3">
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            aria-label={t("البحث في بنود الصيانة", "Search maintenance items")}
            placeholder={t("ابحث باسم البند...", "Search item names...")}
            className="min-h-10 w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-start"
          />
        </div>
        {loading && items.length === 0 ? (
          <div className="p-5"><Skeleton label={t("جارٍ تحميل بنود الصيانة...", "Loading maintenance items...")} /></div>
        ) : items.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-start text-sm">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-3">{t("اسم البند", "Item name")}</th>
                  <th scope="col" className="px-4 py-3">{t("الحالة", "Status")}</th>
                  <th scope="col" className="px-4 py-3"><span className="sr-only">{t("إجراءات", "Actions")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id} className={loading ? "opacity-60" : ""}>
                    <td className="px-4 py-3">{item.name}</td>
                    <td className="px-4 py-3">
                      <span className={item.isActive ? "rounded-full bg-green-50 px-2 py-1 text-xs font-semibold text-green-800" : "rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600"}>
                        {item.isActive ? t("نشط", "Active") : t("معطل", "Inactive")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-end">
                      {!canManage ? null : item.isActive ? (
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => setPendingDelete(item)}
                          className="min-h-10 rounded-lg border border-amber-200 px-3 py-1 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                        >
                          {t("تعطيل", "Deactivate")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void activate(item)}
                          className="min-h-10 rounded-lg border border-green-200 px-3 py-1 text-sm font-semibold text-green-800 hover:bg-green-50"
                        >
                          {t("تفعيل", "Activate")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !loadError ? (
          <div className="p-4 text-sm text-slate-600">
            {search
              ? t("لا توجد بنود مطابقة للبحث.", "No maintenance items match the search.")
              : t("لا توجد بنود صيانة مضافة بعد.", "No maintenance items have been added yet.")}
          </div>
        ) : null}
        {total > 0 && (
          <Pagination
            page={page}
            pageCount={pageCount}
            pageSize={pageSize}
            total={total}
            from={(page - 1) * pageSize + 1}
            to={Math.min(page * pageSize, total)}
            onPage={(nextPage) => updateQuery({ maintenancePage: String(nextPage) })}
            onPageSize={setPageSize}
          />
        )}
      </div>
      <ConfirmDialog
        open={canManage && pendingDelete !== null}
        title={t("إزالة بند الصيانة", "Remove maintenance item")}
        description={t(`سيتم إخفاء «${pendingDelete?.name ?? ""}» من الاختيارات الجديدة. سجلات الصيانة السابقة ستظل محفوظة كما هي.`, `“${pendingDelete?.name ?? ""}” will be hidden from new selections. Existing maintenance records will remain unchanged.`)}
        confirmLabel={t("إزالة من القائمة", "Remove from list")}
        busy={deleting}
        onConfirm={() => void remove()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}

export function ListsSettings({ isSuperAdmin: _isSuperAdmin }: { isSuperAdmin: boolean }) {
  const { isEnglish } = useLanguage();
  const { hasPermission, hasAllPermissions, loading } = usePermissions();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const [params, setParams] = useSearchParams();
  // Each section is visible only with the permissions its backend endpoints
  // actually require, so unauthorized users never mount it or call its APIs.
  const tabs: Array<{ id: TabId; label: string }> = [
    ...(hasAllPermissions(["branches.manage", "branch_patterns.manage"])
      ? [{ id: "branches" as const, label: t("الفروع وقواعد الأجهزة", "Branches & device rules") }]
      : []),
    ...(hasAllPermissions(["assets.view", "assets.manage_types"])
      ? [{ id: "asset-types" as const, label: t("أنواع الأصول", "Asset types") }]
      : []),
    ...(hasPermission("lookups.view")
      ? [
          { id: "departments" as const, label: t("الإدارات", "Departments") },
          { id: "issues" as const, label: t("المشاكل المتكررة", "Recurring issues") },
        ]
      : []),
    ...(hasPermission("maintenance.view")
      ? [{ id: "maintenance" as const, label: t("بنود الصيانة", "Maintenance actions") }]
      : []),
  ];
  const requested = params.get("tab") as TabId | null;
  const active = tabs.some((tab) => tab.id === requested) ? (requested as TabId) : tabs[0]?.id;
  const [visited, setVisited] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!active) return;
    setVisited((current) => (current[active] ? current : { ...current, [active]: true }));
  }, [active]);

  useEffect(() => {
    if (loading || !active || requested === active) return;
    const next = new URLSearchParams(params);
    next.set("tab", active);
    setParams(next, { replace: true });
  }, [active, loading, params, requested, setParams]);

  if (loading) return null;
  if (!active) return <AccessDenied />;

  return (
    <PageContainer className="space-y-4">
      <PageHeader title={t("القوائم والقواعد", "Lists & rules")} description={t("إدارة الفروع وأنواع الأصول والإدارات والمشاكل المتكررة وبنود الصيانة في مكان واحد.", "Manage branches, asset types, departments, recurring issues, and maintenance actions in one place.")} />
      <Tabs
        tabs={tabs}
        activeId={active}
        ariaLabel={t("أقسام القوائم", "List sections")}
        idPrefix="lists"
        onChange={(id) => setParams({ tab: id })}
      />
      {(visited["branches"] || active === "branches") && (
        <TabPanel id="lists-panel-branches" labelledById="lists-tab-branches" className={active === "branches" ? "" : "hidden"}>
          <BranchPatternSettings />
        </TabPanel>
      )}
      {(visited["asset-types"] || active === "asset-types") && (
        <TabPanel id="lists-panel-asset-types" labelledById="lists-tab-asset-types" className={active === "asset-types" ? "" : "hidden"}>
          <AssetTypeSettings />
        </TabPanel>
      )}
      {(visited["departments"] || active === "departments") && (
        <TabPanel id="lists-panel-departments" labelledById="lists-tab-departments" className={active === "departments" ? "" : "hidden"}>
          <LookupEditor tab="departments" />
        </TabPanel>
      )}
      {(visited["issues"] || active === "issues") && (
        <TabPanel id="lists-panel-issues" labelledById="lists-tab-issues" className={active === "issues" ? "" : "hidden"}>
          <LookupEditor tab="issues" />
        </TabPanel>
      )}
      {(visited["maintenance"] || active === "maintenance") && (
        <TabPanel id="lists-panel-maintenance" labelledById="lists-tab-maintenance" className={active === "maintenance" ? "" : "hidden"}>
          <MaintenanceCatalogEditor />
        </TabPanel>
      )}
    </PageContainer>
  );
}
