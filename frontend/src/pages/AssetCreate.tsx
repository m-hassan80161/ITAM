import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AssetEmployee, AssetType, assetsApi } from "../lib/api";
import { PageHeader } from "../components/Ui";
import { useLanguage } from "../lib/locale";

const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  PRINTER: "طابعة — PRN",
  SCANNER: "ماسح ضوئي — SCN",
  PC: "كمبيوتر — PC",
  MONITOR: "شاشة — MON",
  OTHER: "أخرى — OTH",
};

const ASSET_TYPE_LABELS_EN: Record<AssetType, string> = {
  PRINTER: "Printer — PRN",
  SCANNER: "Scanner — SCN",
  PC: "Computer — PC",
  MONITOR: "Monitor — MON",
  OTHER: "Other — OTH",
};

const ENGLISH_ERRORS: Record<string, string> = {
  "تعذر تحميل الفروع والموظفين المسجلين.": "Could not load the saved branches and employees.",
  "تعذر تسجيل الجهاز. راجع البيانات وحاول مرة أخرى.": "Could not register the device. Check the information and try again.",
};

export function AssetCreate() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const navigate = useNavigate();
  const [type, setType] = useState<AssetType>("PRINTER");
  const [modelName, setModelName] = useState("");
  const [branches, setBranches] = useState<Array<{ name: string }>>([]);
  const [employees, setEmployees] = useState<AssetEmployee[]>([]);
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [isNewEmployee, setIsNewEmployee] = useState(false);
  const [employeeName, setEmployeeName] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    assetsApi.options()
      .then(({ data }) => {
        setBranches(data.branches);
        setEmployees(data.employees);
        setBranch(data.branches[0]?.name ?? "");
      })
      .catch(() => setError("تعذر تحميل الفروع والموظفين المسجلين."))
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
        ...(employeeId
          ? { employeeId }
          : employeeName.trim() || employeeEmail.trim()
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
          <select value={type} onChange={(event) => setType(event.target.value as AssetType)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
            {(Object.keys(ASSET_TYPE_LABELS) as AssetType[]).map((value) => <option key={value} value={value}>{isEnglish ? ASSET_TYPE_LABELS_EN[value] : ASSET_TYPE_LABELS[value]}</option>)}
          </select>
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
        <label className="block text-sm font-medium">
          {t("الموظف المسؤول (اختياري)", "Assigned employee (optional)")}
          <select value={employeeId || (isNewEmployee ? "new" : "")} onChange={(event) => { setIsNewEmployee(event.target.value === "new"); setEmployeeId(event.target.value === "new" ? "" : event.target.value); setEmployeeName(""); setEmployeeEmail(""); }} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">
            <option value="">{t("بدون موظف مرتبط", "No employee assigned")}</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}{employee.email ? ` — \u2066${employee.email}\u2069` : ""}</option>)}
            <option value="new">{t("تسجيل موظف جديد", "Register a new employee")}</option>
          </select>
        </label>
        {isNewEmployee && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              {t("اسم الموظف", "Employee name")}
              <input value={employeeName} onChange={(event) => setEmployeeName(event.target.value)} maxLength={160} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" />
            </label>
            <label className="block text-sm font-medium">
              {t("بريد الموظف", "Employee email")}
              <input type="email" value={employeeEmail} onChange={(event) => setEmployeeEmail(event.target.value)} maxLength={254} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" dir="ltr" />
            </label>
            <p className="text-xs text-slate-500 sm:col-span-2">{t("إدخال الاسم والبريد معًا يسجل الموظف لاستخدامه لاحقًا. إذا كان البريد مسجلًا، سيُربط بالسجل الموجود.", "Enter both a name and email to save this employee for future use. If the email is already registered, it will be linked to the existing employee.")}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
          <button type="submit" disabled={saving || optionsLoading || !branch || (isNewEmployee && (!employeeName.trim() || !employeeEmail.trim()))} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-5 py-2 text-center font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? t("جارٍ التسجيل...", "Registering...") : t("إنشاء ID الجهاز", "Create device ID")}
          </button>
          <Link to="/assets" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-5 py-2 text-center text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("إلغاء", "Cancel")}</Link>
        </div>
      </form>
    </section>
  );
}
