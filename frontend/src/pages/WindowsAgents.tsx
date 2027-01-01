import { type FormEvent, useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { WindowsAgent, windowsAgentApi } from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { ipv4AddressesForDisplay } from "../lib/ipAddressDisplay";

const AGENT_ERROR_TRANSLATIONS: Record<string, string> = {
  "تعذر تنفيذ العملية. حاول مرة أخرى.": "Unable to complete the action. Please try again.",
  "تعذر الاتصال بالخادم. حاول مرة أخرى.": "Unable to connect to the server. Please try again.",
  "تعذر تحميل بيانات أجهزة الـ Agent.": "Unable to load Windows Agent devices.",
  "تعذر تحديث حالة الأجهزة.": "Unable to refresh device status.",
};

function localizeStoredText(value: string, isEnglish: boolean) {
  if (isEnglish) return AGENT_ERROR_TRANSLATIONS[value] ?? value;
  return Object.entries(AGENT_ERROR_TRANSLATIONS).find(([, english]) => english === value)?.[0] ?? value;
}

function getErrorMessage(error: unknown, isEnglish: boolean) {
  if (!axios.isAxiosError(error)) return isEnglish ? "Unable to complete the action. Please try again." : "تعذر تنفيذ العملية. حاول مرة أخرى.";
  const message = error.response?.data?.message;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.join(isEnglish ? ", " : "، ");
  return isEnglish ? "Unable to connect to the server. Please try again." : "تعذر الاتصال بالخادم. حاول مرة أخرى.";
}

function formatDate(value: string | null, isEnglish: boolean) {
  return value ? new Date(value).toLocaleString(isEnglish ? "en-US" : "ar-EG") : "—";
}

type AgentActionType = "delete" | "update-check";

/**
 * Actions available on this console. Only "إزالة Agent" and "فحص التحديث" are
 * exposed by request (2027-01-01); the other administrative operations still
 * exist on the server (`PATCH /:id/enabled`, `/:id/credential/rotation`,
 * `/:id/credential/revoke`, `/:id/update-paused`, `/:id/server-url`, each requiring
 * `agents.manage` + the management password and audited) and `windowsAgentApi`
 * keeps their clients, so nothing is removed from the security surface — only from
 * this screen.
 */
type AgentMessage = "removed" | "update-check" | "enrollment" | "";

export function WindowsAgents() {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const canManageAgents = hasPermission("agents.manage");
  const canManageReleases = hasPermission("agents.releases.manage");
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [agents, setAgents] = useState<WindowsAgent[]>([]);
  const [search, setSearch] = useState("");
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [actionPassword, setActionPassword] = useState("");
  const [pendingAction, setPendingAction] = useState<{ type: AgentActionType; agent: WindowsAgent } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadRetry, setLoadRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState<AgentMessage>("");
  const canManageEnrollment = hasPermission("agents.enrollment.manage");
  const [enrollmentEnabled, setEnrollmentEnabled] = useState<boolean | null>(null);
  const [enrollmentBusy, setEnrollmentBusy] = useState(false);

  const refresh = useCallback(async () => {
    const agentResult = await windowsAgentApi.list();
    setAgents(agentResult.data);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadError("");
      try {
        const [agentResult, passwordResult] = await Promise.all([
          windowsAgentApi.list(),
          canManageAgents ? windowsAgentApi.configurationPasswordStatus() : Promise.resolve({ data: { configured: true } }),
        ]);
        if (active) {
          setAgents(agentResult.data);
          setPasswordConfigured(passwordResult.data.configured);
        }
      } catch {
        if (active) setLoadError(t("تعذر تحميل بيانات أجهزة الـ Agent.", "Unable to load Windows Agent devices."));
      } finally {
        if (active) setLoading(false);
      }
      if (!canManageEnrollment) return;
      try {
        const policy = await windowsAgentApi.enrollmentPolicy();
        if (active) setEnrollmentEnabled(policy.data.automaticEnrollmentEnabled);
      } catch {
        if (active) setEnrollmentEnabled(null);
      }
    };
    void load();
    const interval = window.setInterval(() => {
      void refresh().catch(() => setLoadError(t("تعذر تحديث حالة الأجهزة.", "Unable to refresh device status.")));
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [loadRetry, refresh, isEnglish, canManageEnrollment]);

  const submitAgentAction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingAction) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { type, agent } = pendingAction;
      if (type === "delete") {
        await windowsAgentApi.delete(agent.id, actionPassword);
        setMessage("removed");
      } else {
        await windowsAgentApi.requestUpdateCheck(agent.id, actionPassword);
        setMessage("update-check");
      }
      await refresh();
      setPendingAction(null);
      setActionPassword("");
    } catch (actionError: unknown) {
      setError(getErrorMessage(actionError, isEnglish));
    } finally {
      setBusy(false);
    }
  };

  const onlineCount = agents.filter((agent) => agent.online).length;
  const disabledCount = agents.filter((agent) => !agent.isEnabled).length;
  const filteredAgents = agents.filter((agent) => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return true;
    return [
      agent.computerName,
      agent.primaryMac ?? "",
      ...ipv4AddressesForDisplay(agent.ipAddresses),
      agent.loggedInUser ?? "",
      agent.domain ?? "",
    ].some((value) => value.toLocaleLowerCase().includes(query));
  });
  const pagination = usePagination(filteredAgents, {
    storageKey: "windows-agent-management",
    defaultSize: 10,
    resetKey: search.trim(),
  });

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <div className="space-y-2">
        <Link to="/devices" className="inline-flex min-h-10 items-center rounded px-2 text-sm text-blue-700 hover:bg-blue-50 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">{t("العودة إلى جرد الأجهزة", "Back to device inventory")}</Link>
        <PageHeader title={t("إدارة Windows Agent", "Windows Agent management")} description={t("يتم جمع بيانات الأجهزة عبر Windows Agent مع الاحتفاظ بسجلات الأجهزة التاريخية.", "Device inventory is collected through the Windows Agent while historical device records are retained.")} />
      </div>

      {loadError && <ErrorState description={localizeStoredText(loadError, isEnglish)} onRetry={() => setLoadRetry((current) => current + 1)} />}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{localizeStoredText(error, isEnglish)}</p>}
      {message && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-900">
        {message === "removed" && t("تمت إزالة الـ Agent من القائمة.", "Agent removed from the list.")}
        {message === "enrollment" && t(
          "تم تحديث إعداد التسجيل التلقائي للوكلاء.",
          "Automatic Agent enrollment setting updated.",
        )}
        {message === "update-check" && t(
          "تم طلب فحص تحديث فوري من الـ Agent.",
          "An immediate update check was requested from the Agent.",
        )}
      </p>}
      {!passwordConfigured && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
          {t("اضبط كلمة مرور إدارة Agent من صفحة الإعدادات لتفعيل عمليات الإدارة.", "Set an Agent management password on the Settings page to enable management actions.")}
          <Link to="/settings" className="ms-2 font-semibold underline">{t("فتح الإعدادات", "Open settings")}</Link>
        </p>
      )}
      {pendingAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation">
          <form onSubmit={(event) => void submitAgentAction(event)} className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="agent-action-title">
            <h2 id="agent-action-title" className="text-xl font-semibold">
              {pendingAction.type === "delete" && t("إزالة Agent", "Remove Agent")}
              {pendingAction.type === "update-check" && t("فحص التحديثات الآن", "Check for updates now")}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              <span dir="ltr">{pendingAction.agent.computerName}</span>
              {t(" — أدخل كلمة مرور إدارة Agent للتأكيد.", " — Enter the Agent management password to confirm.")}
              {pendingAction.type === "delete" ? t(" ستبقى بيانات التسجيل مؤرشفة لمنع الجهاز من إعادة التسجيل تلقائيًا.", " Registration data will remain archived to prevent the device from registering again automatically.") : ""}
            </p>
            <input required type="password" autoComplete="current-password" value={actionPassword}
              onChange={(event) => setActionPassword(event.target.value)}
              aria-label={t("كلمة مرور الإدارة", "Management password")}
              className="mt-4 w-full rounded border px-3 py-2" dir="ltr" />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => { setPendingAction(null); setActionPassword(""); }}
                className="rounded border px-4 py-2">{t("إلغاء", "Cancel")}</button>
              <button type="submit" disabled={busy}
                className="rounded bg-red-700 px-4 py-2 font-medium text-white disabled:opacity-50">
                {busy ? t("جارٍ التنفيذ...", "Working...") : t("تأكيد", "Confirm")}
              </button>
            </div>
          </form>
        </div>
      )}
      {canManageReleases && (<Link to="/agent-updates" className="inline-flex rounded bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800">
        {t("تحديثات Agent", "Agent updates")}
      </Link>)}
      {/* Enrollment is automatic: a freshly installed Agent enrolls itself and the
          server issues a unique credential per device. Administrators only need a
          fleet-wide off switch (plus the per-device disable/delete/revoke actions
          available in the table below). */}
      {canManageEnrollment && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{t("التسجيل التلقائي للوكلاء", "Automatic Agent enrollment")}</h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                {t(
                  "أي جهاز يُثبَّت عليه الوكيل يسجّل نفسه تلقائيًا دون رمز تسجيل، ويحصل على سر فريد خاص به. أوقف التسجيل التلقائي لإيقاف استقبال أجهزة جديدة فقط؛ الأجهزة المسجلة تستمر بالعمل.",
                  "Any device with the Agent installed enrolls itself automatically without an enrollment token and receives its own unique credential. Disabling automatic enrollment only stops new devices from registering; already enrolled devices keep working.",
                )}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span
                className={`rounded-full px-3 py-1 text-sm font-medium ${enrollmentEnabled === false ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"}`}
              >
                {enrollmentEnabled === null
                  ? t("غير معروف", "Unknown")
                  : enrollmentEnabled
                    ? t("مفعّل", "Enabled")
                    : t("معطّل", "Disabled")}
              </span>
              <button
                type="button"
                disabled={enrollmentBusy || enrollmentEnabled === null}
                onClick={async () => {
                  if (enrollmentEnabled === null) return;
                  setEnrollmentBusy(true);
                  setError("");
                  setMessage("");
                  try {
                    const next = !enrollmentEnabled;
                    const result = await windowsAgentApi.setEnrollmentPolicy(next);
                    setEnrollmentEnabled(result.data.automaticEnrollmentEnabled);
                    setMessage("enrollment");
                  } catch (actionError: unknown) {
                    setError(getErrorMessage(actionError, isEnglish));
                  } finally {
                    setEnrollmentBusy(false);
                  }
                }}
                className="rounded border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50 disabled:opacity-50"
              >
                {enrollmentBusy
                  ? t("جارٍ الحفظ...", "Saving...")
                  : enrollmentEnabled
                    ? t("إيقاف التسجيل التلقائي", "Disable automatic enrollment")
                    : t("تمكين التسجيل التلقائي", "Enable automatic enrollment")}
              </button>
            </div>
          </div>
        </section>
      )}


      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard title={t("الأجهزة المسجلة", "Registered devices")} value={agents.length} isEnglish={isEnglish} />
        <SummaryCard title={t("متصل الآن", "Online now")} value={onlineCount} isEnglish={isEnglish} />
        <SummaryCard title={t("معطّل من الإدارة", "Disabled by management")} value={disabledCount} isEnglish={isEnglish} />
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">{t("الأجهزة", "Devices")}</h2>
          <span className="text-sm text-slate-500">{t("يُعد الجهاز متصلًا إذا أرسل heartbeat خلال آخر 5 دقائق.", "A device is considered online if it sent a heartbeat within the last 5 minutes.")}</span>
        </div>
        <label className="mt-3 block text-sm font-medium">
          {t("بحث باسم الجهاز أو MAC", "Search by device name or MAC")}
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={200}
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
            placeholder={t("اكتب عنوان MAC أو اسم الجهاز", "Enter a MAC address or device name")}
          />
        </label>
        {loading ? <div className="mt-4"><Skeleton label={t("جارٍ تحميل أجهزة Agent...", "Loading Agent devices...")} /></div> : agents.length === 0 ? (
          <EmptyState title={t("لا توجد أجهزة مسجلة بالـ Agent الجديد بعد", "No devices are registered with the new Agent yet")} />
        ) : filteredAgents.length === 0 ? (
          <EmptyState title={t("لا توجد أجهزة مطابقة للبحث", "No devices match your search")} />
        ) : (
          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
            <ResizableTable storageKey="windows-agent-management" className="w-full min-w-[1180px] text-start text-sm">
              <thead className="sticky top-0 bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="p-3 text-start">{t("الحالة", "Status")}</th>
                  <th scope="col" className="p-3 text-start">{t("اسم الجهاز", "Device name")}</th>
                  <th scope="col" className="p-3 text-start">{t("MAC الأساسي", "Primary MAC")}</th>
                  <th scope="col" className="p-3 text-start">{t("عناوين IP", "IP addresses")}</th>
                  <th scope="col" className="p-3 text-start">{t("النظام", "Operating system")}</th>
                  <th scope="col" className="p-3 text-start">{t("المستخدم", "User")}</th>
                  <th scope="col" className="p-3 text-start">{t("الإصدار المثبّت فعليًا", "Installed version")}</th>
                  <th scope="col" className="p-3 text-start">{t("آخر اتصال", "Last seen")}</th>
                  <th scope="col" className="p-3 text-start">{t("الإدارة", "Management")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {pagination.pageItems.map((agent) => (
                  <tr key={agent.id} className="align-top transition-colors hover:bg-slate-50">
                    <td className="p-3">
                      <span className={`rounded-full px-2 py-1 text-xs font-medium ${agent.online ? "bg-green-100 text-green-800" : "bg-slate-200 text-slate-700"}`}>
                        {agent.online ? t("متصل", "Online") : t("غير متصل", "Offline")}
                      </span>
                      {agent.credentialRevokedAt && (
                        <span className="mt-1 block rounded-full bg-red-100 px-2 py-1 text-xs font-medium text-red-800">
                          {t("بيانات الاعتماد ملغاة", "Credential revoked")}
                        </span>
                      )}
                      {agent.updatePaused && (
                        <span className="mt-1 block rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900">
                          {t("التحديثات موقوفة", "Updates paused")}
                        </span>
                      )}
                      {agent.identityStatus === "PENDING_IDENTITY_RESOLUTION" && (
                        <span className="mt-1 block rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900">
                          {t("هوية الجهاز معلّقة", "Device identity pending")}
                        </span>
                      )}
                    </td>
                    <td className="p-3 font-medium">{agent.computerName}</td>
                    <td className="p-3 font-mono" dir="ltr">{agent.primaryMac ?? "—"}</td>
                    <td className="p-3 font-mono" dir="ltr">{ipv4AddressesForDisplay(agent.ipAddresses).join(", ") || "—"}</td>
                    <td className="p-3">{[agent.osName, agent.osVersion].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="p-3" dir="ltr">{agent.loggedInUser || "—"}</td>
                    <td className="p-3" dir="ltr">{agent.agentVersion}</td>
                    <td className="p-3">                    {formatDate(agent.lastSeenAt, isEnglish)}</td>
                    <td className="p-3">
                      {canManageAgents && (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={busy || !passwordConfigured || !agent.isEnabled}
                            onClick={() => setPendingAction({ type: "update-check", agent })}
                            className="rounded border px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {t("فحص التحديث", "Check for updates")}
                          </button>
                          <button
                            type="button"
                            disabled={busy || !passwordConfigured}
                            onClick={() => setPendingAction({ type: "delete", agent })}
                            className="rounded border px-3 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            {t("إزالة Agent", "Remove Agent")}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResizableTable>
          </div>
        )}
        {!loading && filteredAgents.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
            <Pagination {...pagination} onPage={pagination.setPage} onPageSize={pagination.setPageSize} />
          </div>
        )}
      </section>

    </section>
  );
}

function SummaryCard({ title, value, isEnglish }: { title: string; value: number; isEnglish: boolean }) {
  return (
    <article className="rounded-lg bg-white p-5 shadow">
      <h2 className="text-sm text-slate-600">{title}</h2>
      <p className="mt-2 text-3xl font-bold">{value.toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p>
    </article>
  );
}
