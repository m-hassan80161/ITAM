import { FormEvent, useEffect, useRef, useState } from "react";
import { AssetTypeOption, assetsApi } from "../lib/api";
import { PageHeader, Skeleton } from "../components/Ui";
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pages.pageItems.map((option) => (
                <tr key={option.id}>
                  <td className="px-4 py-3">
                    {isEnglish ? option.nameEn : option.nameAr}
                    <span className="ms-2 text-slate-500">
                      {isEnglish ? option.nameAr : option.nameEn}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono" dir="ltr">{option.codePrefix}</td>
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
    </section>
  );
}
