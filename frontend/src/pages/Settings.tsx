import { FormEvent, useEffect, useRef, useState } from "react";
import { KeyRound, Save, UserRound, X } from "lucide-react";
import { authApi, windowsAgentApi } from "../lib/api";
import { ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

interface SettingsProps {
  isAdmin: boolean;
  onCredentialsChanged: () => void;
}

export function Settings({ isAdmin: _isAdmin, onCredentialsChanged }: SettingsProps) {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const canManageAgentPassword = hasPermission("agents.config_password.manage");
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [username, setUsername] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadRetry, setLoadRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [agentPasswordConfigured, setAgentPasswordConfigured] = useState(false);
  const [agentPasswordModalOpen, setAgentPasswordModalOpen] = useState(false);
  const [agentPassword, setAgentPassword] = useState("");
  const [agentPasswordConfirmation, setAgentPasswordConfirmation] = useState("");
  const [agentPasswordSaving, setAgentPasswordSaving] = useState(false);
  const [agentPasswordError, setAgentPasswordError] = useState("");
  const [agentPasswordSuccess, setAgentPasswordSuccess] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    authApi.settings()
      .then(({ data }) => {
        if (active) setUsername(data.username);
      })
      .catch(() => {
        if (active) setError(localize(isEnglishRef.current, "تعذر تحميل إعدادات الحساب.", "Unable to load account settings."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadRetry]);

  useEffect(() => {
    if (!canManageAgentPassword) return;
    windowsAgentApi.configurationPasswordStatus()
      .then(({ data }) => setAgentPasswordConfigured(data.configured))
      .catch(() => setAgentPasswordError(localize(isEnglishRef.current, "تعذر تحميل حالة كلمة مرور إدارة Agent.", "Unable to load the Agent management password status.")));
  }, [canManageAgentPassword]);

  const saveAgentPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAgentPasswordError("");
    setAgentPasswordSuccess("");
    if (agentPassword !== agentPasswordConfirmation) {
      setAgentPasswordError(localize(isEnglish, "كلمتا المرور غير متطابقتين.", "The passwords do not match."));
      return;
    }

    setAgentPasswordSaving(true);
    try {
      await windowsAgentApi.setConfigurationPassword(agentPassword, agentPasswordConfirmation);
      setAgentPasswordConfigured(true);
      setAgentPassword("");
      setAgentPasswordConfirmation("");
      setAgentPasswordSuccess(localize(isEnglish, "تم تغيير كلمة مرور إدارة Agent.", "Agent management password updated."));
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string | string[] } } })
        .response?.data?.message;
      setAgentPasswordError(
        typeof message === "string"
          ? isEnglish && /[\u0600-\u06FF]/.test(message)
            ? "Unable to update the Agent management password."
            : message
          : Array.isArray(message)
            ? isEnglish
              ? message.some((item) => /[\u0600-\u06FF]/.test(item))
                ? "Unable to update the Agent management password."
                : message.join(", ")
              : message.join("، ")
            : localize(isEnglish, "تعذر تغيير كلمة مرور إدارة Agent.", "Unable to update the Agent management password."),
      );
    } finally {
      setAgentPasswordSaving(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (newPassword && newPassword !== confirmPassword) {
      setError(localize(isEnglish, "كلمتا المرور الجديدتان غير متطابقتين.", "The new passwords do not match."));
      return;
    }
    if (newPassword && newPassword.length < 6) {
      setError(localize(isEnglish, "يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.", "The new password must be at least 6 characters long."));
      return;
    }

    setSaving(true);
    try {
      await authApi.updateSettings({
        currentPassword,
        username,
        ...(newPassword ? { newPassword } : {}),
      });
      setSuccess(localize(isEnglish, "تم تحديث بيانات الدخول. سجّل الدخول مرة أخرى بالبيانات الجديدة.", "Your sign-in details have been updated. Sign in again with your new credentials."));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      window.setTimeout(onCredentialsChanged, 900);
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      setError(
        status === 401
          ? localize(isEnglish, "كلمة المرور الحالية غير صحيحة.", "The current password is incorrect.")
          : localize(isEnglish, "تعذر حفظ الإعدادات. تحقق من اسم المستخدم وحاول مرة أخرى.", "Unable to save settings. Check the username and try again."),
      );
    } finally {
      setSaving(false);
    }
  };

  const title = localize(isEnglish, "الإعدادات", "Settings");
  const description = localize(isEnglish, "حدّث بيانات حسابك وبيانات تسجيل الدخول.", "Update your account and sign-in details.");

  if (loading) {
    return (
      <section className="mx-auto max-w-3xl">
        <PageHeader title={title} description={description} />
        <div className="ui-card p-5">
          <Skeleton label={localize(isEnglish, "جارٍ تحميل الإعدادات...", "Loading settings...")} />
        </div>
      </section>
    );
  }
  if (error && !username) {
    return (
      <section className="mx-auto max-w-3xl">
        <PageHeader title={title} description={description} />
        <ErrorState description={error} onRetry={() => setLoadRetry((current) => current + 1)} />
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={title} description={description} />

      <form onSubmit={submit} className="ui-card space-y-6 p-5 sm:p-6">
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}
        {success && (
          <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
            {success}
          </div>
        )}

        <label className="block text-sm font-semibold text-slate-800">
          {localize(isEnglish, "اسم المستخدم", "Username")}
          <span className="relative mt-1 block">
            <UserRound className="ui-inline-start-icon h-4 w-4 text-slate-400" />
            <input
              required
              minLength={3}
              maxLength={64}
              pattern="[a-zA-Z0-9._@-]+"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              dir="ltr"
            />
          </span>
          <span className="mt-1 block text-xs font-normal leading-5 text-slate-600">
            {localize(isEnglish, "من 3 إلى 64 حرفًا أو رقمًا، مع السماح بالنقطة والشرطة السفلية و@ والشرطة.", "3–64 letters, numbers, dots, underscores, @, or hyphens.")}
          </span>
        </label>

        <label className="block text-sm font-semibold text-slate-800">
          {localize(isEnglish, "كلمة المرور الحالية", "Current password")}
          <input
            required
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            dir="ltr"
            className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          />
        </label>

        <div className="border-t border-slate-200 pt-5">
          <h2 className="mb-4 flex items-center gap-2 font-semibold text-slate-900">
            <KeyRound className="h-4 w-4" />
            {localize(isEnglish, "تغيير كلمة المرور (اختياري)", "Change password (optional)")}
          </h2>
          <label className="mb-5 block text-sm font-semibold text-slate-800">
            {localize(isEnglish, "كلمة المرور الجديدة", "New password")}
            <input
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              dir="ltr"
              className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            />
            <span className="mt-1 block text-xs font-normal leading-5 text-slate-600">
              {localize(isEnglish, "6 أحرف على الأقل. اترك الحقل فارغًا للاحتفاظ بكلمة المرور الحالية.", "At least 6 characters. Leave blank to keep the current password.")}
            </span>
          </label>
          <label className="block text-sm font-semibold text-slate-800">
            {localize(isEnglish, "تأكيد كلمة المرور الجديدة", "Confirm new password")}
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              dir="ltr"
              className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={saving || Boolean(success)}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {saving ? localize(isEnglish, "جارٍ الحفظ...", "Saving...") : localize(isEnglish, "حفظ الإعدادات", "Save settings")}
        </button>
      </form>

      {canManageAgentPassword && (
        <section className="ui-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div className="flex min-w-0 items-center gap-3">
            <KeyRound className="h-5 w-5 text-slate-600" />
            <h2 className="font-semibold text-slate-900">{localize(isEnglish, "كلمة مرور إدارة Agent", "Agent Management Password")}</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setAgentPasswordError("");
              setAgentPasswordSuccess("");
              setAgentPasswordModalOpen(true);
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-center font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            {agentPasswordConfigured
              ? localize(isEnglish, "تغيير كلمة المرور", "Change Password")
              : localize(isEnglish, "إعداد كلمة المرور", "Set Password")}
          </button>
        </section>
      )}

      {canManageAgentPassword && agentPasswordModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !agentPasswordSaving) {
              setAgentPasswordModalOpen(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="agent-password-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="agent-password-title" className="text-xl font-semibold">
                {agentPasswordConfigured
                  ? localize(isEnglish, "تغيير كلمة مرور إدارة Agent", "Change Agent Management Password")
                  : localize(isEnglish, "إعداد كلمة مرور إدارة Agent", "Set Agent Management Password")}
              </h2>
              <button
                type="button"
                aria-label={localize(isEnglish, "إغلاق", "Close")}
                disabled={agentPasswordSaving}
                onClick={() => setAgentPasswordModalOpen(false)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={(event) => void saveAgentPassword(event)} className="mt-5 space-y-4">
              {agentPasswordError && (
                <p role="alert" className="rounded bg-red-100 p-3 text-sm text-red-700">
                  {agentPasswordError}
                </p>
              )}
              {agentPasswordSuccess && (
                <p role="status" className="rounded bg-green-100 p-3 text-sm text-green-800">
                  {agentPasswordSuccess}
                </p>
              )}
              <label className="block text-sm font-semibold text-slate-800">
                {localize(isEnglish, "كلمة المرور الجديدة", "New Password")}
                <input
                  required
                  minLength={8}
                  maxLength={128}
                  type="password"
                  autoComplete="new-password"
                  value={agentPassword}
                  onChange={(event) => setAgentPassword(event.target.value)}
                  className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  dir="ltr"
                />
              </label>
              <label className="block text-sm font-semibold text-slate-800">
                {localize(isEnglish, "تأكيد كلمة المرور", "Confirm Password")}
                <input
                  required
                  minLength={8}
                  maxLength={128}
                  type="password"
                  autoComplete="new-password"
                  value={agentPasswordConfirmation}
                  onChange={(event) => setAgentPasswordConfirmation(event.target.value)}
                  className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  dir="ltr"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={agentPasswordSaving}
                  onClick={() => setAgentPasswordModalOpen(false)}
                  className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50"
                >
                  {localize(isEnglish, "إلغاء", "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={agentPasswordSaving || Boolean(agentPasswordSuccess)}
                  className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {agentPasswordSaving
                    ? localize(isEnglish, "جارٍ الحفظ...", "Saving...")
                    : localize(isEnglish, "حفظ", "Save")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
