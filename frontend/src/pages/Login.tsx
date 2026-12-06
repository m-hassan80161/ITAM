import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LockKeyhole, UserRound } from "lucide-react";
import axios from "axios";
import { authApi } from "../lib/api";
import { useLanguage } from "../lib/locale";

interface LoginProps {
  onLogin: () => void;
}

export function Login({ onLogin }: LoginProps) {
  const { isEnglish, language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await authApi.login(username, password, rememberMe);
      onLogin();
      const destination = (location.state as { from?: string } | null)?.from || "/";
      navigate(destination, { replace: true });
    } catch (error: unknown) {
      setError(
        axios.isAxiosError(error) && error.response && error.response.status >= 500
          ? isEnglish ? "The sign-in service is temporarily unavailable. Please try again later." : "خدمة تسجيل الدخول غير متاحة مؤقتًا. حاول مرة أخرى لاحقًا."
          : isEnglish ? "The username or password is incorrect." : "اسم المستخدم أو كلمة المرور غير صحيحة.",
      );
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
      <form
        onSubmit={submit}
        aria-labelledby="login-title"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-8"
      >
        <div className="mb-6 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
            <LockKeyhole className="h-6 w-6" />
          </div>
          <h1 id="login-title" dir="ltr" className="text-2xl font-bold tracking-tight text-slate-900">IT Asset Platform</h1>
          <p className="mt-2 text-slate-600">{isEnglish ? "Sign in to continue" : "سجّل الدخول للمتابعة"}</p>
        </div>

        {error && (
          <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <label className="mb-4 block text-sm font-semibold text-slate-800">
          {isEnglish ? "Username or email" : "اسم المستخدم أو البريد الإلكتروني"}
          <span className="relative mt-2 block">
            <UserRound className="ui-inline-start-icon h-4 w-4 text-slate-400" />
            <input
              autoComplete="username"
              required
              maxLength={254}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              dir="auto"
              className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            />
          </span>
        </label>

        <label className="mb-6 block text-sm font-semibold text-slate-800">
          {isEnglish ? "Password" : "كلمة المرور"}
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            dir="ltr"
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
        </label>

        <div className="mb-5">
          <label className="flex min-h-11 items-center gap-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              className="h-5 w-5 rounded border-slate-300 text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            />
            {isEnglish ? "Remember me on this device" : "تذكرني على هذا الجهاز"}
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-11 w-full rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? (isEnglish ? "Signing in..." : "جارٍ تسجيل الدخول...") : (isEnglish ? "Sign in" : "تسجيل الدخول")}
        </button>
        <p className="mt-3 text-center text-sm">
          <Link
            to="/forgot-password"
            className="inline-flex min-h-11 items-center font-semibold text-blue-700 hover:text-blue-900 focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {isEnglish ? "Forgot password?" : "نسيت كلمة المرور؟"}
          </Link>
        </p>
        <p className="mt-6 text-center text-sm text-slate-600">
          {isEnglish ? "Don't have an account?" : "ليس لديك حساب؟"}{" "}
          <Link to="/register" className="inline-flex min-h-11 items-center font-semibold text-blue-700 hover:text-blue-900 focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
            {isEnglish ? "Create an account" : "إنشاء حساب جديد"}
          </Link>
        </p>
      </form>
    </main>
  );
}
