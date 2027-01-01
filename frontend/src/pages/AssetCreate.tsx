import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppUser, AssetTypeOption, BranchOption, assetsApi, inventoryApi, lookupsApi } from "../lib/api";
import { Modal, PageHeader } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { CpanelEmployeePicker } from "../components/CpanelEmployeePicker";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

const ENGLISH_ERRORS: Record<string, string> = {
  "تعذر تحميل خيارات تسجيل الأصل.": "Could not load the asset registration options.",
  "تعذر تسجيل الجهاز. راجع البيانات وحاول مرة أخرى.": "Could not register the device. Check the information and try again.",
};

export function AssetCreate({ user: _user }: { user: AppUser }) {
  const { hasPermission, isSuperAdmin } = usePermissions();
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const navigate = useNavigate();
  const [type, setType] = useState("");
  const [assetTypes, setAssetTypes] = useState<AssetTypeOption[]>([]);
  const [modelName, setModelName] = useState("");
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [departments, setDepartments] = useState<CentralizedSelectOption[]>([]);
  const [employeeName, setEmployeeName] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);
  const [typeNameAr, setTypeNameAr] = useState("");
  const [typeNameEn, setTypeNameEn] = useState("");
  const [typeCodePrefix, setTypeCodePrefix] = useState("");
  const [typeSaving, setTypeSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      assetsApi.branches(),
      assetsApi.types(),
      lookupsApi.list("DEPARTMENT"),
    ])
      .then(([{ data: branchData }, { data: typeData }, { data: departmentData }]) => {
        setBranches(branchData.filter((option) => option.isActive !== false));
        setBranch(branchData[0]?.name ?? "");
        const activeTypes = typeData.filter((option) => option.isActive);
        setAssetTypes(activeTypes);
        setType(activeTypes[0]?.id ?? "");
        setDepartments(departmentData.map((option) => ({ value: option.name, label: option.name })));
      })
      .catch(() => setError("تعذر تحميل خيارات تسجيل الأصل."))
      .finally(() => setOptionsLoading(false));
  }, []);

  const canCreateCatalogValues = hasPermission("lookups.manage");
  const canCreateBranch = isSuperAdmin;
  const branchOptions = branches.map(({ name }) => ({ value: name, label: name }));
  const typeOptions = assetTypes.map((option) => ({
    value: option.id,
    label: isEnglish ? option.nameEn : option.nameAr,
    secondaryLabel: `${option.codePrefix} · ${isEnglish ? option.nameAr : option.nameEn}`,
  }));

  const addDepartment = async (name: string) => {
    const { data } = await lookupsApi.create("DEPARTMENT", name);
    const option = { value: data.name, label: data.name };
    setDepartments((current) =>
      current.some((item) => item.value === option.value) ? current : [...current, option].sort((a, b) => a.label.localeCompare(b.label)),
    );
    return option;
  };

  const addBranch = async (name: string) => {
    const { data } = await inventoryApi.createBranch(name);
    const option = { value: data.name, label: data.name };
    setBranches((current) =>
      current.some((item) => item.name === data.name) ? current : [...current, { name: data.name, isActive: true }].sort((a, b) => a.name.localeCompare(b.name)),
    );
    return option;
  };

  const requestTypeCreation = (name: string) => {
    setTypeNameAr(/[\u0600-\u06FF]/.test(name) ? name : "");
    setTypeNameEn(/[A-Za-z]/.test(name) ? name : "");
    setTypeCodePrefix("");
    setTypeDialogOpen(true);
  };

  const createTypeFromSelector = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTypeSaving(true);
    setError("");
    try {
      const { data } = await assetsApi.createType({
        nameAr: typeNameAr.trim(),
        nameEn: typeNameEn.trim(),
        codePrefix: typeCodePrefix.trim().toUpperCase(),
      });
      setAssetTypes((current) =>
        [...current, data].sort((left, right) => left.nameAr.localeCompare(right.nameAr)),
      );
      setType(data.id);
      setTypeDialogOpen(false);
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } }).response?.status;
      setError(status === 400
        ? t("النوع أو بادئة الكود مستخدمة بالفعل أو أن البيانات غير صحيحة.", "The type or code prefix already exists, or the information is invalid.")
        : t("تعذر إضافة نوع الأصل.", "Unable to add the asset type."));
    } finally {
      setTypeSaving(false);
    }
  };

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
        <div>
          <CentralizedSelect
            id="asset-type"
            mode="single"
            label={t("نوع الجهاز", "Device type")}
            value={type}
            onChange={setType}
            options={typeOptions}
            placeholder={t("ابحث عن نوع الأصل", "Search asset types")}
            emptyMessage={t("لا توجد أنواع مطابقة.", "No matching asset types.")}
            loadingMessage={t("جارٍ تحميل أنواع الأصول...", "Loading asset types...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
            selectedLabel={t("الأنواع المحددة", "Selected types")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            loading={optionsLoading}
            disabled={optionsLoading}
            canCreate={canCreateCatalogValues}
            onCreateRequest={requestTypeCreation}
            createLabel={(name) => t(`إضافة نوع أصل «${name}»`, `Add asset type “${name}”`)}
          />
          {!optionsLoading && assetTypes.length === 0 && <span className="mt-1 block text-sm text-amber-700">{t("لا توجد أنواع أصول متاحة. أضف نوعًا من الإعدادات أولًا.", "No asset types are available. Add one in Settings first.")}</span>}
        </div>
        <label className="block text-sm font-medium">
          {t("الموديل", "Model")}
          <input required value={modelName} onChange={(event) => setModelName(event.target.value)} maxLength={160} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700" placeholder={t("مثال: HP LaserJet Pro M404", "e.g. HP LaserJet Pro M404")} />
        </label>
        <div>
          <CentralizedSelect
            id="asset-branch"
            mode="single"
            label={t("الفرع", "Branch")}
            value={branch}
            onChange={setBranch}
            options={branchOptions}
            placeholder={t("ابحث عن الفرع", "Search branches")}
            emptyMessage={t("لا توجد فروع مطابقة.", "No matching branches.")}
            loadingMessage={t("جارٍ تحميل الفروع...", "Loading branches...")}
            retryLabel={t("إعادة المحاولة", "Retry")}
            createErrorFallback={t("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
            selectedLabel={t("الفروع المحددة", "Selected branches")}
            removeLabel={(label) => t(`إزالة ${label}`, `Remove ${label}`)}
            loading={optionsLoading}
            disabled={optionsLoading}
            canCreate={canCreateBranch}
            onCreate={canCreateBranch ? addBranch : undefined}
            createLabel={(name) => t(`إضافة فرع «${name}»`, `Add branch “${name}”`)}
          />
          {!optionsLoading && branches.length === 0 && <span className="mt-1 block text-sm text-amber-700">{t("لا توجد فروع مسجلة. أضف فرعًا أولًا من إعدادات الفروع.", "No branches are available. Add a branch in Branch Settings first.")}</span>}
        </div>
        <CentralizedSelect
          id="asset-department"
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
          loading={optionsLoading}
          disabled={optionsLoading}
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
          }}
        />
        <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4">
          <button type="submit" disabled={saving || optionsLoading || !type || !branch || (Boolean(employeeEmail.trim()) && employeeName.trim().length < 2)} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-5 py-2 text-center font-medium text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? t("جارٍ التسجيل...", "Registering...") : t("إنشاء ID الجهاز", "Create device ID")}
          </button>
          <Link to="/assets" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-5 py-2 text-center text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{t("إلغاء", "Cancel")}</Link>
        </div>
      </form>
      <Modal
        open={typeDialogOpen}
        title={t("إضافة نوع أصل للقائمة المركزية", "Add asset type to the central list")}
        onClose={() => !typeSaving && setTypeDialogOpen(false)}
        closeDisabled={typeSaving}
      >
        <form onSubmit={(event) => void createTypeFromSelector(event)} className="space-y-4 p-5">
          <label className="block text-sm font-medium">
            {t("الاسم بالعربية", "Arabic name")}
            <input required minLength={1} maxLength={80} value={typeNameAr} onChange={(event) => setTypeNameAr(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start" />
          </label>
          <label className="block text-sm font-medium">
            {t("الاسم بالإنجليزية", "English name")}
            <input required minLength={1} maxLength={80} value={typeNameEn} onChange={(event) => setTypeNameEn(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-start" />
          </label>
          <label className="block text-sm font-medium">
            {t("بادئة الكود", "Code prefix")}
            <input required minLength={2} maxLength={10} pattern="[A-Za-z0-9]{2,10}" dir="ltr" value={typeCodePrefix} onChange={(event) => setTypeCodePrefix(event.target.value.toUpperCase())} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-start" />
          </label>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" disabled={typeSaving} onClick={() => setTypeDialogOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2">{t("إلغاء", "Cancel")}</button>
            <button type="submit" disabled={typeSaving} className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-60">{typeSaving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ واختيار", "Save and select")}</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
