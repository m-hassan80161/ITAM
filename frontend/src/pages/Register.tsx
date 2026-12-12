import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axios from "axios";
import { authApi } from "../lib/api";
import { ErrorState, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

const inputClass =
  "mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";

interface Branch {
  name: string;
}

function getErrorMessage(error: unknown, isEnglish: boolean) {
  if (!axios.isAxiosError(error)) return isEnglish ? "Unable to complete registration. Please try again." : "تعذر إكمال التسجيل. حاول مرة أخرى.";
  const message = error.response?.data?.message;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.join("، ");
  return isEnglish ? "Unable to connect to the server. Please try again." : "تعذر الاتصال بالخادم. حاول مرة أخرى.";
}

export function Register() {
  const { isEnglish, language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<CentralizedSelectOption[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(true);
  const [branchLoadError, setBranchLoadError] = useState("");
  const [loadingDepartments, setLoadingDepartments] = useState(true);
  const [departmentLoadError, setDepartmentLoadError] = useState("");
  const [branchRetry, setBranchRetry] = useState(0);
  const [email, setEmail] = useState("");
  const [codeRequested, setCodeRequested] = useState(false);
  const [code, setCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [accountAlreadyExists, setAccountAlreadyExists] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoadingBranches(true);
    setLoadingDepartments(true);
    setBranchLoadError("");
    setDepartmentLoadError("");
    Promise.all([authApi.registrationBranches(), authApi.registrationDepartments()])
      .then(([{ data: branchData }, { data: departmentData }]) => {
        setBranches(branchData);
        setDepartments(departmentData.map((item) => ({ value: item.name, label: item.name })));
      })
      .catch(() => {
        setBranchLoadError(isEnglish ? "Unable to load the lists required for registration." : "تعذر تحميل القوائم المطلوبة للتسجيل.");
        setDepartmentLoadError(isEnglish ? "Unable to load departments." : "تعذر تحميل الإدارات.");
      })
      .finally(() => {
        setLoadingBranches(false);
        setLoadingDepartments(false);
      });
  }, [branchRetry, isEnglish]);

  const requestCode = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const normalizedEmail = email.trim().toLowerCase();
      await authApi.requestRegistrationCode(normalizedEmail);
      setEmail(normalizedEmail);
      setCodeRequested(true);
      setNotice(isEnglish ? "If this email is eligible for registration, a verification code will arrive within a few minutes." : "إذا كان البريد صالحًا للتسجيل، فسيصلك كود التحقق خلال دقائق.");
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError, isEnglish));
    } finally {
      setSubmitting(false);
    }
  };

  const completeRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setAccountAlreadyExists(false);
    try {
      await authApi.completeRegistration({
        email,
        code,
        fullName: fullName.trim(),
        password,
        branch,
        department: department.trim(),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      });
      setNotice(isEnglish ? "Your account has been created. You can now sign in." : "تم إنشاء الحساب بنجاح. يمكنك الآن تسجيل الدخول.");
      window.setTimeout(() => navigate("/login", { replace: true }), 1200);
    } catch (registrationError: unknown) {
      if (axios.isAxiosError(registrationError) && registrationError.response?.status === 409) {
        setAccountAlreadyExists(true);
        setError(
          isEnglish
            ? "An account already exists for this email. You can reset its password."
            : "يوجد حساب بهذا البريد بالفعل. يمكنك إعادة تعيين كلمة المرور.",
        );
      } else {
        setError(getErrorMessage(registrationError, isEnglish));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-slate-50 px-4 py-16">
      <button
        type="button"
        onClick={() => setLanguage(language === "ar" ? "en" : "ar")}
        className="absolute end-4 top-4 inline-flex min-h-11 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
      >
        {language === "ar" ? "English" : "العربية"}
      </button>
      <section aria-labelledby="register-title" className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-8">
        <div className="mb-6 text-center">
          <h1 id="register-title" className="text-2xl font-bold tracking-tight text-slate-900">{isEnglish ? "Create an account" : "إنشاء حساب جديد"}</h1>
        </div>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <p>{error}</p>
            {accountAlreadyExists && (
              <Link to="/forgot-password" className="mt-2 inline-flex min-h-10 items-center font-semibold text-blue-800 underline">
                {isEnglish ? "Forgot password?" : "نسيت كلمة المرور؟"}
              </Link>
            )}
          </div>
        )}
        {notice && <p role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
        {branchLoadError && (
          <ErrorState
            description={branchLoadError}
            onRetry={() => setBranchRetry((current) => current + 1)}
          />
        )}
        {loadingBranches && <div className="mb-4"><Skeleton label={isEnglish ? "Loading branches..." : "جارٍ تحميل الفروع..."} /></div>}

        {!codeRequested ? (
          <form onSubmit={(event) => void requestCode(event)} className="space-y-5">
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "Email address" : "البريد الإلكتروني"}
              <input
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </label>
            <button
              type="submit"
              disabled={submitting || loadingBranches || loadingDepartments || branches.length === 0 || departments.length === 0}
              className="min-h-11 w-full rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (isEnglish ? "Sending code..." : "جارٍ إرسال الكود...") : (isEnglish ? "Send verification code" : "إرسال كود التحقق")}
            </button>
            {!loadingBranches && !branchLoadError && branches.length === 0 && (
              <p className="text-sm text-amber-800">{isEnglish ? "No branches are configured. Please contact your system administrator." : "لا توجد فروع مهيأة. يرجى التواصل مع مسؤول النظام."}</p>
            )}
            {!loadingDepartments && !departmentLoadError && departments.length === 0 && (
              <p className="text-sm text-amber-800">{isEnglish ? "No departments are configured. Please contact your system administrator." : "لا توجد إدارات مهيأة. يرجى التواصل مع مسؤول النظام."}</p>
            )}
          </form>
        ) : (
          <form onSubmit={completeRegistration} className="space-y-5">
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700" dir="ltr">{email}</p>
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "Verification code" : "كود التحقق"}
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </label>
            <button
              type="button"
              onClick={() => void requestCode()}
              disabled={submitting}
              className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60"
            >
              {isEnglish ? "Resend code" : "إعادة إرسال الكود"}
            </button>
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "Full name" : "الاسم الكامل"}
              <input
                autoComplete="name"
                required
                maxLength={120}
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                className={inputClass}
              />
            </label>
            <CentralizedSelect
              id="registration-branch"
              mode="single"
              label={isEnglish ? "Branch" : "الفرع"}
              value={branch}
              onChange={setBranch}
              options={branches.map(({ name }) => ({ value: name, label: name }))}
              placeholder={isEnglish ? "Search branches" : "ابحث عن الفرع"}
              emptyMessage={isEnglish ? "No matching branches." : "لا توجد فروع مطابقة."}
              loadingMessage={isEnglish ? "Loading branches..." : "جارٍ تحميل الفروع..."}
              retryLabel={isEnglish ? "Retry" : "إعادة المحاولة"}
              createErrorFallback={isEnglish ? "Unable to add this value. Try again." : "تعذر إضافة القيمة. أعد المحاولة."}
              selectedLabel={isEnglish ? "Selected branches" : "الفروع المحددة"}
              removeLabel={(label) => isEnglish ? `Remove ${label}` : `إزالة ${label}`}
              required
              loading={loadingBranches}
              error={branchLoadError}
              onRetry={() => setBranchRetry((current) => current + 1)}
            />
            <CentralizedSelect
              id="registration-department"
              mode="single"
              label={isEnglish ? "Department" : "الإدارة"}
              value={department}
              onChange={setDepartment}
              options={departments}
              placeholder={isEnglish ? "Search departments" : "ابحث عن الإدارة"}
              emptyMessage={isEnglish ? "No matching departments." : "لا توجد إدارات مطابقة."}
              loadingMessage={isEnglish ? "Loading departments..." : "جارٍ تحميل الإدارات..."}
              retryLabel={isEnglish ? "Retry" : "إعادة المحاولة"}
              createErrorFallback={isEnglish ? "Unable to add this value. Try again." : "تعذر إضافة القيمة. أعد المحاولة."}
              selectedLabel={isEnglish ? "Selected departments" : "الإدارات المحددة"}
              removeLabel={(label) => isEnglish ? `Remove ${label}` : `إزالة ${label}`}
              required
              loading={loadingDepartments}
              error={departmentLoadError}
              onRetry={() => setBranchRetry((current) => current + 1)}
            />
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "Phone number (optional)" : "رقم الهاتف (اختياري)"}
              <input
                type="tel"
                autoComplete="tel"
                maxLength={32}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "Password (at least 6 characters)" : "كلمة المرور (6 أحرف على الأقل)"}
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                maxLength={256}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "Confirm password" : "تأكيد كلمة المرور"}
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                maxLength={256}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </label>
            <button
              type="submit"
              disabled={submitting || password !== confirmation}
              className="min-h-11 w-full rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (isEnglish ? "Creating account..." : "جارٍ إنشاء الحساب...") : (isEnglish ? "Verify and create account" : "تأكيد وإنشاء الحساب")}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-slate-600">
          {isEnglish ? "Already have an account?" : "لديك حساب بالفعل؟"}{" "}
          <Link to="/login" className="inline-flex min-h-11 items-center font-semibold text-blue-700 hover:text-blue-900 focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">{isEnglish ? "Sign in" : "تسجيل الدخول"}</Link>
        </p>
      </section>
    </main>
  );
}
