import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isAxiosError } from "axios";
import { X } from "lucide-react";
import {
  AppUser,
  CreateEmployeeInput,
  TicketEmployeeOption,
  authApi,
  lookupsApi,
} from "../../lib/api";
import { useLanguage } from "../../lib/locale";
import { CentralizedSelect, CentralizedSelectOption } from "../ui/CentralizedSelect";
import {
  allowedBranchesForUser,
  validateEmployeeCreationDraft,
  EmployeeCreationError,
  EmployeeCreationField,
} from "./employeeCreationHelpers";

interface EmployeeCreateDialogProps {
  open: boolean;
  initialFullName?: string;
  user: AppUser;
  onClose: () => void;
  onCreated: (employee: TicketEmployeeOption) => void;
}

const inputClass =
  "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-100";

export function EmployeeCreateDialog({
  open,
  initialFullName = "",
  user,
  onClose,
  onCreated,
}: EmployeeCreateDialogProps) {
  const { isEnglish } = useLanguage();
  const text = (arabic: string, english: string) => (isEnglish ? english : arabic);
  const fullNameRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [branchOptions, setBranchOptions] = useState<CentralizedSelectOption[]>([]);
  const [departmentOptions, setDepartmentOptions] = useState<CentralizedSelectOption[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState("");
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<EmployeeCreationField, EmployeeCreationError>>
  >({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const managedBranchesKey = (user.managedBranches ?? []).join("|");

  useEffect(() => {
    if (!open) return;
    setFullName(initialFullName.trim());
    setUsername("");
    setPhone("");
    setPassword("");
    setBranch("");
    setDepartment("");
    setFieldErrors({});
    setError("");
    setSaving(false);
    savingRef.current = false;
    window.setTimeout(() => fullNameRef.current?.focus(), 0);
  }, [open, initialFullName]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingOptions(true);
    setOptionsError("");
    Promise.all([authApi.registrationBranches(), lookupsApi.list("DEPARTMENT")])
      .then(([branchResponse, departmentResponse]) => {
        if (!active) return;
        const allowedBranches = allowedBranchesForUser(
          branchResponse.data.map((item) => item.name),
          user,
        );
        setBranchOptions(allowedBranches.map((name) => ({ value: name, label: name })));
        setDepartmentOptions(
          departmentResponse.data.map((item) => ({ value: item.name, label: item.name })),
        );
        setBranch((current) =>
          current || (allowedBranches.length === 1 ? allowedBranches[0] : ""),
        );
      })
      .catch(() => {
        if (!active) return;
        setBranchOptions([]);
        setDepartmentOptions([]);
        setOptionsError(
          text(
            "تعذر تحميل الفروع والإدارات. حاول مرة أخرى.",
            "Unable to load branches and departments. Please try again.",
          ),
        );
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isEnglish, optionsRetry, user.role, user.branch, managedBranchesKey]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !savingRef.current) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const fieldErrorText = (
    field: EmployeeCreationField,
    errorCode?: EmployeeCreationError,
  ) => {
    if (!errorCode) return "";
    if (errorCode === "required") {
      const labels: Record<EmployeeCreationField, [string, string]> = {
        fullName: ["الاسم الكامل مطلوب.", "Full name is required."],
        username: ["اسم المستخدم (البريد الإلكتروني) مطلوب.", "Username (email) is required."],
        password: ["كلمة المرور مطلوبة.", "Password is required."],
        branch: ["الفرع مطلوب.", "Branch is required."],
        department: ["الإدارة مطلوبة.", "Department is required."],
      };
      return text(labels[field][0], labels[field][1]);
    }
    if (errorCode === "invalidEmail") {
      return text("أدخل بريدًا إلكترونيًا صحيحًا.", "Enter a valid email address.");
    }
    return text(
      "كلمة المرور يجب أن تكون 6 أحرف على الأقل.",
      "Password must be at least 6 characters.",
    );
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current) return;
    setError("");
    const draftErrors = validateEmployeeCreationDraft({
      fullName,
      username,
      password,
      branch,
      department,
    });
    setFieldErrors(draftErrors);
    if (Object.keys(draftErrors).length > 0) {
      setError(text("يرجى تصحيح الحقول المطلوبة.", "Please correct the required fields."));
      return;
    }
    const input: CreateEmployeeInput = {
      fullName: fullName.trim(),
      username: username.trim().toLowerCase(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      password,
      branch: branch.trim(),
      department: department.trim(),
    };
    setSaving(true);
    savingRef.current = true;
    try {
      const { data } = await authApi.createEmployee(input);
      setPassword("");
      onCreated(data);
    } catch (requestError: unknown) {
      const status = isAxiosError(requestError) ? requestError.response?.status : undefined;
      const message = isAxiosError(requestError)
        ? (requestError.response?.data as { message?: unknown } | undefined)?.message
        : undefined;
      if (status === 409) {
        setError(
          text(
            "اسم المستخدم (البريد الإلكتروني) مستخدم بالفعل.",
            "This username (email) is already in use.",
          ),
        );
      } else if (status === 403) {
        setError(
          text(
            "ليست لديك صلاحية إنشاء موظف في هذا الفرع.",
            "You do not have permission to create an employee in this branch.",
          ),
        );
      } else if (status === 400 && typeof message === "string" && message.trim()) {
        setError(message);
      } else {
        setError(
          text(
            "تعذر إنشاء حساب الموظف. تحقق من البيانات وحاول مرة أخرى.",
            "Unable to create the employee account. Check the information and try again.",
          ),
        );
      }
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 pt-8"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !savingRef.current) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="employee-create-title"
        onSubmit={submit}
        noValidate
        className="my-auto grid max-h-[calc(100dvh-2rem)] w-full max-w-2xl gap-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 md:grid-cols-2"
      >
        <div className="flex items-start justify-between gap-3 md:col-span-2">
          <div>
            <h2 id="employee-create-title" className="text-xl font-semibold text-slate-900">
              {text("إنشاء موظف جديد", "Create New Employee")}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {text(
                "يُنشأ حساب دخول محلي بدور موظف وحالة نشطة تلقائيًا.",
                "A local login account is created automatically with the Employee role and active status.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={text("إغلاق", "Close")}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 md:col-span-2"
          >
            {error}
          </div>
        )}
        {optionsError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 md:col-span-2"
          >
            <span>{optionsError}</span>
            <button
              type="button"
              onClick={() => setOptionsRetry((current) => current + 1)}
              className="min-h-9 rounded-lg border border-red-300 bg-white px-3 py-1 font-medium text-red-800 hover:bg-red-100"
            >
              {text("إعادة المحاولة", "Retry")}
            </button>
          </div>
        )}

        <label htmlFor="employee-create-full-name" className="block text-sm font-semibold text-slate-800">
          {text("الاسم الكامل", "Full Name")} <span className="text-red-600" aria-hidden="true">*</span>
          <input
            ref={fullNameRef}
            id="employee-create-full-name"
            type="text"
            required
            maxLength={120}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            aria-invalid={fieldErrors.fullName ? true : undefined}
            className={`mt-1.5 ${inputClass} ${fieldErrors.fullName ? "border-red-400" : ""}`}
          />
          {fieldErrors.fullName && (
            <span className="mt-1 block text-xs font-normal text-red-700">
              {fieldErrorText("fullName", fieldErrors.fullName)}
            </span>
          )}
        </label>

        <label htmlFor="employee-create-username" className="block text-sm font-semibold text-slate-800">
          {text("اسم المستخدم (البريد الإلكتروني)", "Username (Email)")}{" "}
          <span className="text-red-600" aria-hidden="true">*</span>
          <input
            id="employee-create-username"
            type="email"
            required
            maxLength={254}
            dir="ltr"
            autoComplete="off"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            aria-invalid={fieldErrors.username ? true : undefined}
            placeholder="name@example.com"
            className={`mt-1.5 ${inputClass} ${fieldErrors.username ? "border-red-400" : ""}`}
          />
          {fieldErrors.username && (
            <span className="mt-1 block text-xs font-normal text-red-700">
              {fieldErrorText("username", fieldErrors.username)}
            </span>
          )}
        </label>

        <label htmlFor="employee-create-phone" className="block text-sm font-semibold text-slate-800">
          {text("رقم الهاتف (اختياري)", "Phone Number (optional)")}
          <input
            id="employee-create-phone"
            type="tel"
            inputMode="tel"
            maxLength={32}
            dir="ltr"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className={`mt-1.5 ${inputClass}`}
          />
        </label>

        <label htmlFor="employee-create-password" className="block text-sm font-semibold text-slate-800">
          {text("كلمة المرور الجديدة", "New Password")}{" "}
          <span className="text-red-600" aria-hidden="true">*</span>
          <input
            id="employee-create-password"
            type="password"
            required
            minLength={6}
            maxLength={256}
            dir="ltr"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={fieldErrors.password ? true : undefined}
            className={`mt-1.5 ${inputClass} ${fieldErrors.password ? "border-red-400" : ""}`}
          />
          <span className="mt-1 block text-xs font-normal text-slate-500">
            {text("6 أحرف على الأقل.", "At least 6 characters.")}
          </span>
          {fieldErrors.password && (
            <span className="mt-1 block text-xs font-normal text-red-700">
              {fieldErrorText("password", fieldErrors.password)}
            </span>
          )}
        </label>

        <CentralizedSelect
          id="employee-create-branch"
          mode="single"
          label={text("الفرع", "Branch")}
          value={branch}
          onChange={(value) => {
            setBranch(value);
            setFieldErrors((current) => ({ ...current, branch: undefined }));
          }}
          options={branchOptions}
          placeholder={text("اختر الفرع", "Select branch")}
          emptyMessage={text("لا توجد فروع متاحة.", "No branches available.")}
          loadingMessage={text("جارٍ تحميل الفروع...", "Loading branches...")}
          retryLabel={text("إعادة المحاولة", "Retry")}
          createErrorFallback={text("تعذر إضافة الفرع.", "Unable to add the branch.")}
          selectedLabel={text("الفرع المحدد", "Selected branch")}
          removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
          required
          loading={loadingOptions}
          error={fieldErrorText("branch", fieldErrors.branch)}
        />

        <CentralizedSelect
          id="employee-create-department"
          mode="single"
          label={text("الإدارة", "Department")}
          value={department}
          onChange={(value) => {
            setDepartment(value);
            setFieldErrors((current) => ({ ...current, department: undefined }));
          }}
          options={departmentOptions}
          placeholder={text("اختر الإدارة", "Select department")}
          emptyMessage={text("لا توجد إدارات متاحة.", "No departments available.")}
          loadingMessage={text("جارٍ تحميل الإدارات...", "Loading departments...")}
          retryLabel={text("إعادة المحاولة", "Retry")}
          createErrorFallback={text("تعذر إضافة الإدارة.", "Unable to add the department.")}
          selectedLabel={text("الإدارة المحددة", "Selected department")}
          removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
          required
          loading={loadingOptions}
          error={fieldErrorText("department", fieldErrors.department)}
        />

        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 md:col-span-2">
          {text("الدور:", "Role:")} <strong>{text("موظف", "Employee")}</strong>
          {" · "}
          {text("الحالة:", "Status:")} <strong>{text("نشط", "Active")}</strong>
          {" — "}
          {text(
            "لا يمكن تغيير الدور أو الحالة من هذا النموذج.",
            "Role and status cannot be changed from this form.",
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4 md:col-span-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:opacity-50"
          >
            {text("إلغاء", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={saving || loadingOptions}
            aria-busy={saving}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-700 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving
              ? text("جارٍ إنشاء الحساب...", "Creating account...")
              : text("إنشاء الحساب", "Create Account")}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
