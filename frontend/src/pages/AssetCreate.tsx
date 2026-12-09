import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AssetTypeOption, assetsApi } from "../lib/api";
import { PageHeader } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { CpanelEmployeePicker } from "../components/CpanelEmployeePicker";

const ENGLISH_ERRORS: Record<string, string> = {
  "تعذر تحميل خيارات تسجيل الأصل.": "Could not load the asset registration options.",
  "تعذر تسجيل الجهاز. راجع البيانات وحاول مرة أخرى.": "Could not register the device. Check the information and try again.",
};

export function AssetCreate() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const navigate = useNavigate();
  const [type, setType] = useState("");
  const [assetTypes, setAssetTypes] = useState<AssetTypeOption[]>([]);
  const [modelName, setModelName] = useState("");
  const [branches, setBranches] = useState<Array<{ name: string }>>([]);
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [employeeName, setEmployeeName] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([assetsApi.branches(), assetsApi.types()])
      .then(([{ data: branchData }, { data: typeData }]) => {
        setBranches(branchData);
        setBranch(branchData[0]?.name ?? "");
        setAssetTypes(typeData);
        setType(typeData[0]?.id ?? "");
      })
      .catch(() => setError("تعذر تحميل خيارات تسجيل الأصل."))
      .finally(() => setOptionsLoading(false));
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const { data } = await assetsApi.create({
        type,
        modelName: modelName.trim(),
        branch,
        ...(department.trim() ? { department: department.trim() } : {}),
        ...(employeeEmail.trim()
          ? { employeeName: employeeName.trim(), employeeEmail: employeeEmail.trim() }
          : {}),
      });
      navigate(`/assets/${data.id}`, { state: { notice: "تم تسجيل الجهاز وإنشاء رقم وباركود فريد له. اطبع الملصق وثبته على الجهاز." } });
    } catch {
      setError("تعذر تسجيل الجهاز. راجع البيانات وحاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={t("تسجيل جهاز جديد", "Register a Device")}
        description={t("سيُنشأ كود فريد تلقائيًا حسب نوع الجهاز، وسيكون هو الرقم التسلسلي والباركود.", "A unique code will be generated based on the device type and used as its serial number and barcode.")}
        actions={<Link to="/assets" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-center font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("العودة إلى سجل الأصول", "Back to the asset register")}</Link>}
      />
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{isEnglish ? ENGLISH_ERRORS[error] ?? error : error}</p>}
      <form onSubmit={(event) => void submit(event)} className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <label className="block text-sm font-medium">
          {t("نوع الجهاز", "Device type")}
          <select required disabled={optionsLoading || assetTypes.length === 0} value={type} onChange={(event) => setType(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
            {assetTypes.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.nameEn : option.nameAr} — {option.codePrefix}</option>)}
          </select>
          {!optionsLoading && assetTypes.length === 0 && <span className="mt-1 block text-sm text-amber-700">{t("لا توجد أنواع أصول متاحة. أضف نوعًا من الإعدادات أولًا.", "No asset types are available. Add one in Settings first.")}</span>}
        </label>
        <label className="block text-sm font-medium">
          {t("الموديل", "Model")}
          <input required value={modelName} onChange={(event) => setModelName(event.target.value)} maxLength={160} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" placeholder={t("مثال: HP LaserJet Pro M404", "e.g. HP LaserJet Pro M404")} />
        </label>
        <label className="block text-sm font-medium">
          {t("الفرع", "Branch")}
          <select required disabled={optionsLoading || branches.length === 0} value={branch} onChange={(event) => setBranch(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-100">
            <option value="">{t("اختر الفرع", "Select a branch")}</option>
            {branches.map(({ name }) => <option key={name} value={name}>{name}</option>)}
          </select>
          {!optionsLoading && branches.length === 0 && <span className="mt-1 block text-sm text-amber-700">{t("لا توجد فروع مسجلة. أضف فرعًا أولًا من إعدادات الفروع.", "No branches are available. Add a branch in Branch Settings first.")}</span>}
        </label>
        <label className="block text-sm font-medium">
          {t("الإدارة (اختياري)", "Department (optional)")}
          <input value={department} onChange={(event) => setDepartment(event.target.value)} maxLength={160} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
        </label>
        <CpanelEmployeePicker
          email={employeeEmail}
          displayName={employeeName}
          onChange={(email, displayName) => {
            setEmployeeEmail(email);
            setEmployeeName(displayName);
          }}
        />
        <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
          <button type="submit" disabled={saving || optionsLoading || !type || !branch || (Boolean(employeeEmail.trim()) && employeeName.trim().length < 2)} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-5 py-2 text-center font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? t("جارٍ التسجيل...", "Registering...") : t("إنشاء ID الجهاز", "Create device ID")}
          </button>
          <Link to="/assets" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-5 py-2 text-center text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("إلغاء", "Cancel")}</Link>
        </div>
      </form>
    </section>
  );
}
