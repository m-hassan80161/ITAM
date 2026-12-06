import { type FormEvent, useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { WindowsAgent, WindowsAgentRelease, windowsAgentApi } from "../lib/api";
import { useLanguage } from "../lib/locale";
import { Modal, PageHeader } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { usePagination } from "../hooks/usePagination";

const UPDATE_ERROR_TRANSLATIONS: Record<string, string> = {
  "تعذر نشر الإصدار. حاول مرة أخرى.": "Unable to publish the release. Please try again.",
  "تعذر الاتصال بالخادم. حاول مرة أخرى.": "Unable to connect to the server. Please try again.",
  "اختر ملف MSI وملف التوقيع Base64 المطابق له.": "Select an MSI file and its matching Base64 signature file.",
  "اختر جهازًا واحدًا على الأقل لاستقبال التحديث.": "Select at least one device to receive the update.",
};

function localizeStoredText(value: string, isEnglish: boolean) {
  if (isEnglish) return UPDATE_ERROR_TRANSLATIONS[value] ?? value;
  return Object.entries(UPDATE_ERROR_TRANSLATIONS).find(([, english]) => english === value)?.[0] ?? value;
}

function getErrorMessage(error: unknown, isEnglish: boolean) {
  if (!axios.isAxiosError(error)) return isEnglish ? "Unable to publish the release. Please try again." : "تعذر نشر الإصدار. حاول مرة أخرى.";
  const message = error.response?.data?.message;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.join(isEnglish ? ", " : "، ");
  return isEnglish ? "Unable to connect to the server. Please try again." : "تعذر الاتصال بالخادم. حاول مرة أخرى.";
}

function compareVersions(installed: string, target: string) {
  const [installedCore, installedPrerelease] = installed.split("-", 2);
  const [targetCore, targetPrerelease] = target.split("-", 2);
  const installedParts = installedCore.split(".").map(Number);
  const targetParts = targetCore.split(".").map(Number);
  for (let index = 0; index < Math.max(installedParts.length, targetParts.length); index += 1) {
    const difference = (installedParts[index] ?? 0) - (targetParts[index] ?? 0);
    if (difference) return Math.sign(difference);
  }
  if (installedPrerelease === targetPrerelease) return 0;
  if (installedPrerelease === undefined) return 1;
  if (targetPrerelease === undefined) return -1;
  const installedIdentifiers = installedPrerelease.split(".");
  const targetIdentifiers = targetPrerelease.split(".");
  for (let index = 0; index < Math.max(installedIdentifiers.length, targetIdentifiers.length); index += 1) {
    const installedIdentifier = installedIdentifiers[index];
    const targetIdentifier = targetIdentifiers[index];
    if (installedIdentifier === undefined) return -1;
    if (targetIdentifier === undefined) return 1;
    if (installedIdentifier === targetIdentifier) continue;
    const installedNumeric = /^\d+$/.test(installedIdentifier);
    const targetNumeric = /^\d+$/.test(targetIdentifier);
    if (installedNumeric && targetNumeric) return Math.sign(Number(installedIdentifier) - Number(targetIdentifier));
    if (installedNumeric !== targetNumeric) return installedNumeric ? -1 : 1;
    return installedIdentifier.localeCompare(targetIdentifier);
  }
  return 0;
}

function deploymentStatus(agent: WindowsAgent, release: WindowsAgentRelease, isEnglish: boolean) {
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  if (!release.version) return t("لا يوجد إصدار منشور", "No release published");
  const targeted = release.targetAll || release.targetAgentIds?.includes(agent.id);
  if (!targeted) return t("غير مستهدف بهذا الإصدار", "Not targeted by this release");
  const releaseTarget = release.targets?.find((target) => target.id === agent.id);
  if (!release.targetAll && !releaseTarget?.approvedAt) return t("بانتظار بدء التحديث يدويًا", "Waiting for manual update approval");
  if (compareVersions(agent.agentVersion, release.version) >= 0) return t("مثبّت ويعمل", "Installed and running");
  if (agent.updateTargetVersion !== release.version) return t("بانتظار فحص الجهاز", "Waiting for device check-in");
  const labels: Record<string, string> = {
    AVAILABLE: t("التحديث متاح", "Update available"),
    DOWNLOADING: t("جارٍ التنزيل", "Downloading"),
    VERIFYING: t("جارٍ التحقق من التوقيع", "Verifying signature"),
    INSTALLING: t("جارٍ التثبيت", "Installing"),
    FAILED: t("فشل التثبيت", "Installation failed"),
  };
  return labels[agent.updateStatus] ?? t("بانتظار فحص الجهاز", "Waiting for device check-in");
}

export function WindowsAgentUpdates() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [latestRelease, setLatestRelease] = useState<WindowsAgentRelease | null>(null);
  const [agents, setAgents] = useState<WindowsAgent[]>([]);
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [packageFile, setPackageFile] = useState<File | null>(null);
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [version, setVersion] = useState("");
  const [notes, setNotes] = useState("");
  const [password, setPassword] = useState("");
  const [targetAll, setTargetAll] = useState(true);
  const [targetAgentIds, setTargetAgentIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [startingAgentId, setStartingAgentId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState<
    { type: "published"; version: string | null } | { type: "started" } | null
  >(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [deviceStatusDialogOpen, setDeviceStatusDialogOpen] = useState(false);
  const devicePagination = usePagination(agents, {
    storageKey: "agent-update-status",
    defaultSize: 10,
    queryKey: "agentUpdateDevices",
  });
  const targetPagination = usePagination(agents, {
    storageKey: "agent-update-targets",
    defaultSize: 10,
    queryKey: "agentUpdateTargets",
  });

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const [releaseResult, agentsResult] = await Promise.all([
        windowsAgentApi.latestRelease(),
        windowsAgentApi.list(),
      ]);
      if (active) {
        setLatestRelease(releaseResult.data);
        setAgents(agentsResult.data.filter((agent) => agent.isEnabled));
      }
    };
    const load = async () => {
      try {
        const [passwordResult] = await Promise.all([
          windowsAgentApi.configurationPasswordStatus(),
          refresh(),
        ]);
        if (active) {
          setPasswordConfigured(passwordResult.data.configured);
        }
      } catch (loadError: unknown) {
        if (active) setError(getErrorMessage(loadError, isEnglish));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const interval = window.setInterval(() => {
      void refresh().catch((loadError: unknown) => {
        if (active) setError(getErrorMessage(loadError, isEnglish));
      });
    }, 10_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [isEnglish]);

  const publishRelease = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!packageFile || !signatureFile) {
      setError(t("اختر ملف MSI وملف التوقيع Base64 المطابق له.", "Select an MSI file and its matching Base64 signature file."));
      return;
    }
    if (!targetAll && targetAgentIds.length === 0) {
      setError(t("اختر جهازًا واحدًا على الأقل لاستقبال التحديث.", "Select at least one device to receive the update."));
      return;
    }

    setBusy(true);
    setError("");
    setMessage(null);
    try {
      const { data } = await windowsAgentApi.publishRelease({
        packageFile,
        signatureFile,
        version,
        notes,
        password,
        targetAll,
        targetAgentIds,
      });
      setLatestRelease(data);
      setPackageFile(null);
      setSignatureFile(null);
      setVersion("");
      setNotes("");
      setPassword("");
      setTargetAll(true);
      setTargetAgentIds([]);
      form.reset();
      setMessage({ type: "published", version: data.version });
      setPublishDialogOpen(false);
    } catch (publishError: unknown) {
      setError(getErrorMessage(publishError, isEnglish));
    } finally {
      setBusy(false);
    }
  };

  const startTargetedUpdate = async (agentId: string) => {
    if (!latestRelease?.version) return;
    setStartingAgentId(agentId);
    setError("");
    setMessage(null);
    try {
      await windowsAgentApi.startTargetedUpdate(latestRelease.version, agentId);
      const [releaseResult, agentsResult] = await Promise.all([
        windowsAgentApi.latestRelease(),
        windowsAgentApi.list(),
      ]);
      setLatestRelease(releaseResult.data);
      setAgents(agentsResult.data.filter((agent) => agent.isEnabled));
      setMessage({ type: "started" });
    } catch (startError: unknown) {
      setError(getErrorMessage(startError, isEnglish));
    } finally {
      setStartingAgentId(null);
    }
  };

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <div className="space-y-2">
        <Link to="/agents" className="inline-flex min-h-10 items-center rounded px-2 text-sm text-blue-700 hover:bg-blue-50 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
          {t("العودة إلى أجهزة Agent ويندوز", "Back to Windows Agent devices")}
        </Link>
        <PageHeader
          title={t("تحديثات Agent", "Agent updates")}
          description={t("ارفع إصدار MSI وحدد الأجهزة المستهدفة. يعرض الجدول حالة التثبيت الفعلية بعد أن يتصل كل جهاز بالنسخة الجديدة.", "Upload an MSI release and choose its target devices. The table shows each device's actual installation status after it connects using the new version.")}
          actions={<>
            <button
              type="button"
              onClick={() => setPublishDialogOpen(true)}
              className="inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800"
            >
              {t("نشر إصدار جديد", "Publish a new release")}
            </button>
            {latestRelease?.version && (
              <button
                type="button"
                onClick={() => setDeviceStatusDialogOpen(true)}
                className="inline-flex min-h-11 items-center rounded-lg border border-blue-700 px-4 py-2 font-medium text-blue-700 hover:bg-blue-50"
              >
                {t("عرض حالة الأجهزة", "View device status")}
              </button>
            )}
          </>}
        />
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{localizeStoredText(error, isEnglish)}</p>}
      {message && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-900">
        {message.type === "published"
          ? message.version
            ? t(
                `تم نشر الإصدار ${message.version} بعد التحقق من توقيعه.`,
                `Release ${message.version} was published after its signature was verified.`,
              )
            : t("تم نشر الإصدار بعد التحقق من توقيعه.", "The release was published after its signature was verified.")
          : t(
              "تم إرسال طلب التحديث لهذا الجهاز. سيبدأ عند اتصاله بالخادم، دون انتظار الفحص الدوري.",
              "The update request was sent to this device. It will start when the device connects to the server, without waiting for the scheduled check.",
            )}
      </p>}

      <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 sm:p-5">
        <h2 className="font-semibold">{t("ما هو ملف التوقيع المنفصل (.sig.txt)؟", "What is the separate signature file (.sig.txt)?")}</h2>
        <p className="mt-2">
          {t("هذا الملف يحتوي توقيعًا رقميًا لبايتات ملف MSI نفسه. الخادم والـAgent يستخدمانه للتأكد أن التحديث صادر بمفتاحك ولم يتم تغييره؛ لا تحذف هذا التحقق ولا ترفع التوقيع الخاص بإصدار MSI مختلف.", "This file contains a digital signature for the MSI file's exact bytes. The server and Agent use it to verify that the update was signed with your key and has not been changed. Do not remove this verification or upload a signature for a different MSI release.")}
        </p>
        <p className="mt-2">
          {t("بعد بناء MSI رقم 1.0.2 على Windows، أنشئ ملف التوقيع النصي من جهاز يحتفظ بمفتاح التوقيع الخاص المطابق للمفتاح العام المضمّن في الـAgent:", "After building MSI version 1.0.2 on Windows, create the text signature file on a device that holds the private signing key matching the public key embedded in the Agent:")}
        </p>
        <pre className="mt-3 overflow-x-auto rounded bg-white p-3 text-xs" dir="ltr">
{`openssl dgst -sha256 -sign agent-release-private.pem -out ITAM.WindowsAgent.msi.sig ITAM.WindowsAgent.msi
openssl base64 -A -in ITAM.WindowsAgent.msi.sig -out ITAM.WindowsAgent.msi.sig.txt`}
        </pre>
        <p className="mt-2 font-medium">
          {t("ارفع ملفي ITAM.WindowsAgent.msi وITAM.WindowsAgent.msi.sig.txt. لا ترفع المفتاح الخاص إلى الموقع أو Git أو جهاز العميل.", "Upload ITAM.WindowsAgent.msi and ITAM.WindowsAgent.msi.sig.txt. Never upload the private key to the website, Git, or a client device.")}
        </p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <p className="text-sm text-slate-600">{t("آخر إصدار مرفوع — لا يعني أنه تم تثبيته", "Latest uploaded release — not necessarily installed")}</p>
        <p className="mt-1 text-2xl font-bold" dir="ltr">
          {loading ? t("جارٍ التحميل...", "Loading...") : latestRelease?.version ?? t("لا يوجد إصدار منشور", "No release published")}
        </p>
        {latestRelease?.publishedAt && (
          <p className="mt-1 text-sm text-slate-500">
            {t("تاريخ النشر: ", "Published: ")}{new Date(latestRelease.publishedAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}
          </p>
        )}
        {latestRelease?.version && (
          <p className="mt-1 text-sm text-slate-500">
            {t("الاستهداف: ", "Targets: ")}{latestRelease.targetAll
              ? t("كل الأجهزة", "All devices")
              : t(`أجهزة محددة (${latestRelease.targets?.length ?? latestRelease.targetAgentIds?.length ?? 0})`, `${latestRelease.targets?.length ?? latestRelease.targetAgentIds?.length ?? 0} selected devices`)}
          </p>
        )}
      </section>

      {latestRelease?.version && (
        <Modal
          open={deviceStatusDialogOpen}
          title={t("التحقق من تثبيت الإصدار على الأجهزة", "Device installation status")}
          onClose={() => setDeviceStatusDialogOpen(false)}
          className="max-w-6xl"
        >
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold">{t("التحقق من التثبيت على الأجهزة", "Device installation status")}</h2>
              <p className="mt-1 text-sm text-slate-500">
                {t(`الإصدار ${latestRelease.version} — تتحدث الحالة تلقائيًا كل 10 ثوانٍ.`, `Version ${latestRelease.version} — status refreshes automatically every 10 seconds.`)}
              </p>
            </div>
            <button type="button" onClick={() => {
              setLoading(true);
              void Promise.all([windowsAgentApi.latestRelease(), windowsAgentApi.list()])
                .then(([releaseResult, agentsResult]) => {
                  setLatestRelease(releaseResult.data);
                  setAgents(agentsResult.data.filter((agent) => agent.isEnabled));
                  setError("");
                })
                .catch((loadError: unknown) => setError(getErrorMessage(loadError, isEnglish)))
                .finally(() => setLoading(false));
            }} className="rounded border px-3 py-2 text-sm">{t("تحديث الحالة الآن", "Refresh status now")}</button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <ResizableTable storageKey="agent-update-status" className="w-full min-w-[980px] text-start text-sm">
              <thead className="sticky top-0 bg-slate-100 text-slate-700"><tr><th scope="col" className="p-3 text-start">{t("الجهاز", "Device")}</th><th scope="col" className="p-3 text-start">{t("الإصدار المثبّت فعليًا", "Installed version")}</th><th scope="col" className="p-3 text-start">{t("حالة الإصدار المنشور", "Release status")}</th><th scope="col" className="p-3 text-start">{t("آخر اتصال", "Last seen")}</th><th scope="col" className="p-3 text-start">{t("التفاصيل", "Details")}</th><th scope="col" className="p-3 text-start">{t("إجراء", "Action")}</th></tr></thead>
              <tbody className="divide-y">
                {devicePagination.pageItems.map((agent) => {
                  const status = deploymentStatus(agent, latestRelease, isEnglish);
                  const succeeded = status === t("مثبّت ويعمل", "Installed and running");
                  const failed = status === t("فشل التثبيت", "Installation failed");
                  const target = latestRelease.targets?.find((item) => item.id === agent.id);
                  const canStartTargetedUpdate = !latestRelease.targetAll &&
                    Boolean(target) &&
                    (!target?.approvedAt || failed || agent.updateTargetVersion !== latestRelease.version) &&
                    !succeeded;
                  return (
                    <tr key={agent.id} className={`transition-colors hover:bg-slate-50 ${failed ? "bg-red-50 hover:bg-red-100" : ""}`}>
                      <td className="whitespace-nowrap p-3">{agent.computerName}</td>
                      <td className="p-3 font-mono" dir="ltr">{agent.agentVersion}</td>
                      <td className={`whitespace-nowrap p-3 font-medium ${succeeded ? "text-emerald-700" : failed ? "text-red-700" : "text-amber-700"}`}>{status}</td>
                      <td className="whitespace-nowrap p-3">{new Date(agent.lastSeenAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}</td>
                      <td className="max-w-sm p-3">{agent.updateTargetVersion === latestRelease.version ? agent.updateMessage ?? "—" : "—"}</td>
                      <td className="whitespace-nowrap p-3">
                        {canStartTargetedUpdate && (
                          <button
                            type="button"
                            onClick={() => void startTargetedUpdate(agent.id)}
                            disabled={startingAgentId !== null}
                            className="rounded bg-blue-700 px-3 py-2 text-white hover:bg-blue-800 disabled:opacity-50"
                          >
                            {startingAgentId === agent.id ? t("جارٍ الإرسال...", "Sending...") : failed ? t("إعادة المحاولة", "Retry") : t("ابدأ التحديث", "Start update")}
                          </button>
                        )}
                        {!canStartTargetedUpdate && !latestRelease.targetAll && target?.approvedAt && !succeeded
                          ? <span className="text-slate-500">{t("تم الإرسال", "Sent")}</span>
                          : null}
                      </td>
                    </tr>
                  );
                })}
                {!agents.length && <tr><td colSpan={6} className="p-4 text-slate-500">{t("لا توجد أجهزة مفعّلة لمتابعة التحديث.", "No enabled devices are available to track this update.")}</td></tr>}
              </tbody>
            </ResizableTable>
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <Pagination {...devicePagination} onPage={devicePagination.setPage} onPageSize={devicePagination.setPageSize} />
          </div>
        </section>
        </Modal>
      )}

      <Modal
        open={publishDialogOpen}
        title={t("نشر إصدار جديد", "Publish a new release")}
        onClose={() => setPublishDialogOpen(false)}
        closeDisabled={busy}
        className="max-w-4xl"
      >
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-xl font-semibold">{t("نشر إصدار جديد", "Publish a new release")}</h2>
        <p className="mt-2 text-sm text-slate-600">
          {t("الأجهزة تفحص الإصدار كل ساعة، وتتحقق من SHA-256 والتوقيع قبل تشغيل Windows Installer. عند اختيار أجهزة محددة، لن يبدأ التحديث على أي جهاز حتى تضغط «ابدأ التحديث» بجانبه. لا يظهر التحديث كمثبّت إلا بعد اتصال البرنامج بالإصدار الجديد.", "Devices check for releases every hour and verify the SHA-256 hash and signature before running Windows Installer. When targeting specific devices, an update will not start until you click “Start update” beside that device. The update is marked as installed only after the Agent reconnects using the new version.")}
          {passwordConfigured ? "" : t(" عيّن كلمة مرور إدارة Agent من صفحة الأجهزة أولًا.", " Set an Agent management password on the devices page first.")}
        </p>
        <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={(event) => void publishRelease(event)}>
          <label className="text-sm font-medium">
            {t("رقم الإصدار", "Version")}
            <input
              required
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              pattern="\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?"
              placeholder="1.0.2"
              className="mt-1 w-full rounded border px-3 py-2"
              dir="ltr"
            />
          </label>
          <label className="text-sm font-medium">
            {t("ملف MSI", "MSI file")}
            <input
              required
              type="file"
              accept=".msi,application/x-msi"
              onChange={(event) => setPackageFile(event.target.files?.[0] ?? null)}
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <label className="text-sm font-medium">
            {t("ملف التوقيع Base64 (.sig.txt)", "Base64 signature file (.sig.txt)")}
            <input
              required
              type="file"
              accept=".txt,text/plain"
              onChange={(event) => setSignatureFile(event.target.files?.[0] ?? null)}
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <label className="text-sm font-medium">
            {t("ملاحظات الإصدار", "Release notes")}
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              className="mt-1 w-full rounded border px-3 py-2"
            />
          </label>
          <fieldset className="space-y-3 rounded border p-3 md:col-span-2">
            <legend className="px-1 text-sm font-medium">{t("الأجهزة المستهدفة", "Target devices")}</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="release-target" checked={targetAll} onChange={() => setTargetAll(true)} />
              {t("كل الأجهزة المفعّلة", "All enabled devices")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="release-target" checked={!targetAll} onChange={() => setTargetAll(false)} />
              {t("أجهزة محددة فقط", "Selected devices only")}
            </label>
            {!targetAll && (
              <>
                <div className="space-y-2 rounded bg-slate-50 p-3">
                  {agents.length === 0 ? <p className="text-sm text-slate-600">{t("لا توجد أجهزة مفعّلة للاختيار.", "No enabled devices are available to select.")}</p> : targetPagination.pageItems.map((agent) => (
                    <label key={agent.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={targetAgentIds.includes(agent.id)}
                        onChange={(event) => setTargetAgentIds((current) =>
                          event.target.checked
                            ? [...current, agent.id]
                            : current.filter((id) => id !== agent.id))}
                      />
                      <span>{agent.computerName}</span>
                      <span className="text-slate-500"><span>{t("المثبت: ", "Installed: ")}</span><span dir="ltr">{agent.agentVersion}</span></span>
                    </label>
                  ))}
                </div>
                {agents.length > 0 && (
                  <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
                    <Pagination {...targetPagination} onPage={targetPagination.setPage} onPageSize={targetPagination.setPageSize} />
                  </div>
                )}
              </>
            )}
          </fieldset>
          <label className="text-sm font-medium md:col-span-2">
            {t("كلمة مرور إدارة Agent", "Agent management password")}
            <input required minLength={8} maxLength={128} type="password" autoComplete="current-password"
              value={password} onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded border px-3 py-2" dir="ltr" />
          </label>
          <button
            type="submit"
            disabled={busy || loading || !passwordConfigured || (!targetAll && targetAgentIds.length === 0)}
            className="rounded bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-50 md:col-span-2"
          >
            {busy ? t("جارٍ التحقق والنشر...", "Verifying and publishing...") : t("التحقق من التوقيع ونشر الإصدار", "Verify signature and publish release")}
          </button>
        </form>
      </section>
      </Modal>
    </section>
  );
}
