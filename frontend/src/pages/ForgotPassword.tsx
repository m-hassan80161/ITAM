import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { authApi } from "../lib/api";
import { useLanguage } from "../lib/locale";

const inputClass =
  "mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";

function getErrorMessage(error: unknown, isEnglish: boolean) {
  if (!axios.isAxiosError(error)) {
    return isEnglish ? "Unable to reset the password. Please try again." : "تعذر إعادة تعيين كلمة المرور. حاول مرة أخرى.";
  }
  if (error.response?.status === 429) {
    return isEnglish
      ? "Too many attempts. Please wait before trying again."
      : "تجاوزت عدد المحاولات المسموح بها. انتظر قليلًا ثم حاول مجددًا.";
  }
  if (error.response?.status === 401) {
    return isEnglish
      ? "The verification code is invalid or expired."
      : "كود التحقق غير صحيح أو انتهت صلاحيته.";
  }
  const message = error.response?.data?.message;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.join("، ");
  return isEnglish ? "Unable to connect to the server. Please try again." : "تعذر الاتصال بالخادم. حاول مرة أخرى.";
}

export function ForgotPassword() {
  const { isEnglish } = useLanguage();
  const [email, setEmail] = useState("");
  const [codeRequested, setCodeRequested] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setResendCooldown((remaining) => Math.max(remaining - 1, 0)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const requestCode = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const normalizedEmail = email.trim().toLowerCase();
      await authApi.requestPasswordReset(normalizedEmail);
      setEmail(normalizedEmail);
      setCodeRequested(true);
      setResendCooldown(60);
      setNotice(
        isEnglish
          ? "If an active account exists for this email, reset instructions will arrive shortly."
          : "إذا كان هناك حساب نشط بهذا البريد، فستصلك تعليمات إعادة التعيين قريبًا.",
      );
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError, isEnglish));
    } finally {
      setSubmitting(false);
    }
  };

  const resetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await authApi.completePasswordReset({ email, code, password });
      setCompleted(true);
      setNotice(
        isEnglish
          ? "Your password was reset. Sign in with your new password."
          : "تمت إعادة تعيين كلمة المرور. سجّل الدخول باستخدام كلمة المرور الجديدة.",
      );
    } catch (resetError: unknown) {
      setError(getErrorMessage(resetError, isEnglish));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-slate-50 px-4 py-16">
      <section aria-labelledby="reset-title" className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-8">
        <div className="mb-6 text-center">
          <h1 id="reset-title" className="text-2xl font-bold tracking-tight text-slate-900">
            {isEnglish ? "Reset your password" : "إعادة تعيين كلمة المرور"}
          </h1>
        </div>

        {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}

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
              disabled={submitting}
              className="min-h-11 w-full rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (isEnglish ? "Sending..." : "جارٍ الإرسال...") : (isEnglish ? "Send reset code" : "إرسال كود إعادة التعيين")}
            </button>
          </form>
        ) : !completed ? (
          <form onSubmit={(event) => void resetPassword(event)} className="space-y-5">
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
              disabled={submitting || resendCooldown > 0}
              className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-60"
            >
              {resendCooldown > 0
                ? (isEnglish
                    ? `Request another code in ${resendCooldown}s`
                    : `إعادة إرسال الكود بعد ${resendCooldown} ثانية`)
                : (isEnglish ? "Request another code" : "إعادة إرسال الكود")}
            </button>
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "New password (at least 12 characters)" : "كلمة المرور الجديدة (12 حرفًا على الأقل)"}
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                maxLength={256}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </label>
            <label className="block text-sm font-semibold text-slate-800">
              {isEnglish ? "Confirm new password" : "تأكيد كلمة المرور الجديدة"}
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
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
              {submitting ? (isEnglish ? "Resetting password..." : "جارٍ إعادة التعيين...") : (isEnglish ? "Set new password" : "حفظ كلمة المرور الجديدة")}
            </button>
          </form>
        ) : null}

        <p className="mt-6 text-center text-sm text-slate-600">
          {isEnglish ? "Remembered your password?" : "تذكرت كلمة المرور؟"}{" "}
          <Link to="/login" className="inline-flex min-h-11 items-center font-semibold text-blue-700 hover:text-blue-900">
            {isEnglish ? "Sign in" : "تسجيل الدخول"}
          </Link>
        </p>
      </section>
    </main>
  );
}
