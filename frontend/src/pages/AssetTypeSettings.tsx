import { FormEvent, useEffect, useRef, useState } from "react";
import { AssetTypeOption, assetsApi } from "../lib/api";
import { ConfirmDialog, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { usePagination } from "../hooks/usePagination";
import { useLanguage } from "../lib/locale";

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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingNameAr, setEditingNameAr] = useState("");
  const [editingNameEn, setEditingNameEn] = useState("");
  const [editingCodePrefix, setEditingCodePrefix] = useState("");
  const [updating, setUpdating] = useState(false);
  const pages = usePagination(assetTypeOptions, {
    storageKey: "settings-asset-types",
    defaultSize: 10,
  });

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
            "تعذر تحميل أنواع الأصول. قد تحتاج قاعدة البيانات إلى التحديث؛ أعد المحاولة بعد التحقق من نشر آخر تحديث.",
            "Unable to load asset types. The database may need an update; retry after confirming the latest deployment.",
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
      setSuccess(localize(isEnglish, "تمت إضافة نوع الأصل.", "Asset type added."));
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      setError(status === 400
        ? localize(isEnglish, "بادئة الكود مستخدمة بالفعل أو أن البيانات غير صحيحة.", "The code prefix is already in use or the information is invalid.")
        : localize(isEnglish, "تعذر إضافة نوع الأصل. تحقق من نشر تحديث قاعدة البيانات وحاول مرة أخرى.", "Unable to add the asset type. Confirm the database update was deployed and try again."));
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
      setSuccess(localize(isEnglish, "تم تعطيل نوع الأصل مع الاحتفاظ به في السجلات السابقة.", "Asset type deactivated and retained in historical records."));
    } catch (err) {
      setError(localize(isEnglish, "تعذر تعطيل نوع الأصل.", "Unable to deactivate the asset type."));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const saveEdit = async (option: AssetTypeOption) => {
    setUpdating(true);
    setError("");
    setSuccess("");
    try {
      const { data } = await assetsApi.updateType(option.id, {
        nameAr: editingNameAr,
        nameEn: editingNameEn,
        codePrefix: editingCodePrefix,
      });
      setAssetTypeOptions((current) => current.map((item) => item.id === data.id ? data : item));
      setEditingId(null);
      setSuccess(localize(isEnglish, "تم تحديث نوع الأصل.", "Asset type updated."));
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } }).response?.status;
      setError(status === 400
        ? localize(isEnglish, "الاسم أو بادئة الكود مستخدمة بالفعل أو أن البيانات غير صحيحة.", "The name or code prefix already exists, or the information is invalid.")
        : localize(isEnglish, "تعذر تعديل نوع الأصل.", "Unable to update the asset type."));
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
      setSuccess(localize(isEnglish, "تم تفعيل نوع الأصل.", "Asset type activated."));
    } catch {
      setError(localize(isEnglish, "تعذر تفعيل نوع الأصل.", "Unable to activate the asset type."));
    }
  };

  const title = localize(isEnglish, "أنواع الأصول", "Asset types");
  const description = localize(
    isEnglish,
    "أضف أنواع الأصول التي تظهر عند تسجيل أصل جديد، وحدد بادئة الكود لكل نوع.",
    "Add types shown when registering assets and set each type's asset-code prefix.",
  );

  if (loading) {
    return (
      <section className="mx-auto max-w-3xl">
        <PageHeader title={title} description={description} />
        <div className="ui-card p-5">
          <Skeleton label={localize(isEnglish, "جارٍ تحميل أنواع الأصول...", "Loading asset types...")} />
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={title} description={description} />

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setLoadRetry((current) => current + 1)}
            className="min-h-9 rounded-lg border border-red-300 px-3 font-semibold hover:bg-red-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            {localize(isEnglish, "إعادة المحاولة", "Retry")}
          </button>
        </div>
      )}
      {success && (
        <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {success}
        </p>
      )}

      <form onSubmit={(event) => void addAssetType(event)} className="ui-card grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <label className="block text-sm font-semibold text-slate-800">
          {localize(isEnglish, "الاسم بالعربية", "Arabic name")}
          <input
            required
            minLength={1}
            maxLength={80}
            value={nameAr}
            onChange={(event) => setNameAr(event.target.value)}
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800">
          {localize(isEnglish, "الاسم بالإنجليزية", "English name")}
          <input
            required
            minLength={1}
            maxLength={80}
            value={nameEn}
            onChange={(event) => setNameEn(event.target.value)}
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
        </label>
        <label className="block text-sm font-semibold text-slate-800">
          {localize(isEnglish, "بادئة الكود", "Code prefix")}
          <input
            required
            minLength={2}
            maxLength={10}
            pattern="[A-Za-z0-9]{2,10}"
            value={codePrefix}
            onChange={(event) => setCodePrefix(event.target.value.toUpperCase())}
            dir="ltr"
            placeholder="SCAN"
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start font-mono shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
          <span className="mt-1 block text-xs font-normal text-slate-600">
            {localize(isEnglish, "من 2 إلى 10 أحرف أو أرقام إنجليزية، مثل PRN أو SCAN.", "Use 2–10 English letters or numbers, such as PRN or SCAN.")}
          </span>
        </label>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving
              ? localize(isEnglish, "جارٍ الإضافة...", "Adding...")
              : localize(isEnglish, "إضافة نوع الأصل", "Add asset type")}
          </button>
        </div>
      </form>

      {assetTypeOptions.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full text-start text-sm">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3">{localize(isEnglish, "النوع", "Type")}</th>
                <th scope="col" className="px-4 py-3">{localize(isEnglish, "بادئة الكود", "Code prefix")}</th>
                <th scope="col" className="px-4 py-3">{localize(isEnglish, "الحالة", "Status")}</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">{localize(isEnglish, "إجراءات", "Actions")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pages.pageItems.map((option) => (
                <tr key={option.id}>
                  <td className="px-4 py-3">
                    {editingId === option.id ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input value={editingNameAr} onChange={(event) => setEditingNameAr(event.target.value)} aria-label={localize(isEnglish, "الاسم بالعربية", "Arabic name")} maxLength={80} className="min-h-10 rounded-lg border border-slate-300 px-3 text-start" />
                        <input value={editingNameEn} onChange={(event) => setEditingNameEn(event.target.value)} aria-label={localize(isEnglish, "الاسم بالإنجليزية", "English name")} maxLength={80} className="min-h-10 rounded-lg border border-slate-300 px-3 text-start" />
                      </div>
                    ) : (
                      <>
                        {isEnglish ? option.nameEn : option.nameAr}
                        <span className="ms-2 text-slate-500">{isEnglish ? option.nameAr : option.nameEn}</span>
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono" dir="ltr">
                    {editingId === option.id ? (
                      <input value={editingCodePrefix} onChange={(event) => setEditingCodePrefix(event.target.value.toUpperCase())} aria-label={localize(isEnglish, "بادئة الكود", "Code prefix")} minLength={2} maxLength={10} pattern="[A-Za-z0-9]{2,10}" className="min-h-10 w-24 rounded-lg border border-slate-300 px-2 font-mono" />
                    ) : option.codePrefix}
                  </td>
                  <td className="px-4 py-3">
                    <span className={option.isActive ? "rounded-full bg-green-50 px-2 py-1 text-xs font-semibold text-green-800" : "rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600"}>
                      {option.isActive ? localize(isEnglish, "نشط", "Active") : localize(isEnglish, "معطل", "Inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-end">
                    {editingId === option.id ? (
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" disabled={updating || !editingNameAr.trim() || !editingNameEn.trim() || editingCodePrefix.length < 2} onClick={() => void saveEdit(option)} className="rounded-lg bg-blue-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-60">{localize(isEnglish, "حفظ", "Save")}</button>
                        <button type="button" disabled={updating} onClick={() => setEditingId(null)} className="rounded-lg border border-slate-300 px-3 py-1 text-sm">{localize(isEnglish, "إلغاء", "Cancel")}</button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => { setEditingId(option.id); setEditingNameAr(option.nameAr); setEditingNameEn(option.nameEn); setEditingCodePrefix(option.codePrefix); }} className="rounded-lg border border-slate-300 px-3 py-1 text-sm font-semibold hover:bg-slate-50">{localize(isEnglish, "تعديل", "Edit")}</button>
                        {option.isActive ? (
                          <button type="button" onClick={() => setPendingDelete(option)} className="rounded-lg border border-amber-200 px-3 py-1 text-sm font-semibold text-amber-800 hover:bg-amber-50">{localize(isEnglish, "تعطيل", "Deactivate")}</button>
                        ) : (
                          <button type="button" onClick={() => void activateType(option)} className="rounded-lg border border-green-200 px-3 py-1 text-sm font-semibold text-green-800 hover:bg-green-50">{localize(isEnglish, "تفعيل", "Activate")}</button>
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
      ) : (
        !error && (
          <div className="ui-card p-4 text-sm text-slate-600">
            {localize(isEnglish, "لا توجد أنواع أصول مسجلة.", "No asset types are registered.")}
          </div>
        )
      )}
      <ConfirmDialog
        open={pendingDelete !== null}
        title={localize(isEnglish, "تعطيل نوع الأصل", "Deactivate asset type")}
        description={localize(isEnglish, `سيُمنع اختيار النوع «${pendingDelete?.nameAr ?? ""}» للأصول الجديدة، مع الاحتفاظ بالأصول والسجلات السابقة.`, `“${pendingDelete?.nameEn ?? ""}” will be unavailable for new assets while existing records remain unchanged.`)}
        confirmLabel={localize(isEnglish, "تعطيل", "Deactivate")}
        busy={deleting}
        onConfirm={() => void deleteAssetType()}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
