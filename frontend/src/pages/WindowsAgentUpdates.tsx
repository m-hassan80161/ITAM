import { type FormEvent, useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { WindowsAgent, WindowsAgentRelease, WindowsAgentStoredRelease, windowsAgentApi } from "../lib/api";
import { useLanguage } from "../lib/locale";
import { Modal, PageHeader } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { usePagination } from "../hooks/usePagination";

const UPDATE_ERROR_TRANSLATIONS: Record<string, string> = {
  "تعذر نشر الإصدار. حاول مرة أخرى.": "Unable to publish the release. Please try again.",
  "تعذر الاتصال بالخادم. حاول مرة أخرى.": "Unable to connect to the server. Please try again.",
  "انتهت مهلة رفع الملف. تحقق من اتصال الشبكة وحاول مرة أخرى.": "The upload timed out. Check the network connection and try again.",
  "تعذر الوصول إلى خادم التطبيق أثناء الرفع. تحقق من اتصال الخادم ثم أعد المحاولة.": "The application server could not be reached during upload. Check the server connection and try again.",
  "رفض الخادم الملف بسبب حجمه. الحد الأقصى لملف MSI هو 200 ميجابايت.": "The server rejected the file size. The MSI limit is 200 MB.",
  "بوابة الخادم لم تستطع إكمال الرفع. راجع سجلات Nginx والـBackend، وتأكد أن حد الرفع أكبر من حجم الملف.": "The server gateway could not complete the upload. Check Nginx and backend logs and ensure the upload limit is larger than the file.",
  "تعذر حفظ ملف الإصدار على الخادم. تحقق من مساحة القرص وصلاحيات مجلد الإصدارات.": "The server could not save the release package. Check disk space and permissions on the releases directory.",
  "حجم ملف MSI يجب ألا يتجاوز 200 ميجابايت.": "The MSI file must not exceed 200 MB.",
  "رفض الخادم بيانات الإصدار. راجع رقم الإصدار والتوقيع وكلمة المرور والأجهزة المحددة.": "The server rejected the release details. Verify the version, signature, password, and selected devices.",
  "الجلسة أو الصلاحيات لا تسمح بنشر الإصدار. سجّل الدخول مجددًا ثم حاول.": "Your session or permissions do not allow publishing. Sign in again and retry.",
  "اختر ملف MSI وملف التوقيع Base64 المطابق له.": "Select an MSI file and its matching Base64 signature file.",
  "اختر جهازًا واحدًا على الأقل لاستقبال التحديث.": "Select at least one device to receive the update.",
  "The latest Agent release cannot be deleted": "لا يمكن حذف أحدث إصدار من Agent.",
  "This release is currently being installed by an Agent": "لا يمكن حذف الإصدار أثناء تثبيته على أحد الأجهزة.",
  "Agent management password is incorrect": "كلمة مرور إعدادات Agent غير صحيحة.",
  "Set the Agent management password before continuing": "يجب إعداد كلمة مرور إدارة Agent أولًا.",
  "Release storage path is outside the configured release directory": "مسار ملف الإصدار خارج مجلد تخزين الإصدارات المحدد.",
  "تعذر تحميل بيانات الإصدارات. حاول مرة أخرى.": "Unable to load release data. Please try again.",
};

function localizeStoredText(value: string, isEnglish: boolean) {
  if (isEnglish) return UPDATE_ERROR_TRANSLATIONS[value] ?? value;
  return Object.entries(UPDATE_ERROR_TRANSLATIONS).find(([, english]) => english === value)?.[0] ?? value;
}

function getErrorMessage(error: unknown, isEnglish: boolean, uploadSize?: number) {
  if (!axios.isAxiosError(error)) return isEnglish ? "Unable to publish the release. Please try again." : "تعذر نشر الإصدار. حاول مرة أخرى.";
  const message = error.response?.data?.message;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.join(isEnglish ? ", " : "، ");

  switch (error.response?.status) {
    case 400:
      return isEnglish
        ? "The server rejected the release details. Verify the version, signature, password, and selected devices."
        : "رفض الخادم بيانات الإصدار. راجع رقم الإصدار والتوقيع وكلمة المرور والأجهزة المحددة.";
    case 401:
    case 403:
      return isEnglish
        ? "Your session or permissions do not allow publishing. Sign in again and retry."
        : "الجلسة أو الصلاحيات لا تسمح بنشر الإصدار. سجّل الدخول مجددًا ثم حاول.";
    case 408:
      return "انتهت مهلة رفع الملف. تحقق من اتصال الشبكة وحاول مرة أخرى.";
    case 413: {
      const serverHeader = error.response.headers?.server;
      const serverName = typeof serverHeader === "string" ? serverHeader : null;
      const sizeText = typeof uploadSize === "number" ? formatBytes(uploadSize, isEnglish) : null;
      if (isEnglish) {
        return `HTTP 413${serverName ? ` from ${serverName}` : ""}: ${sizeText ? `the selected MSI is ${sizeText}, ` : ""}which is below the application's 200 MB limit. The active proxy/server is likely using a lower or outdated upload limit. Check the running Nginx configuration and reload it.`;
      }
      return `HTTP 413${serverName ? ` من ${serverName}` : ""}: ${sizeText ? `حجم ملف MSI المحدد ${sizeText}، ` : ""}وهو أقل من حد التطبيق البالغ 200 ميجابايت. غالبًا أن الـProxy أو الخادم الفعلي يستخدم حد رفع أقل أو إعدادًا قديمًا. افحص إعداد Nginx المحمّل وأعد تحميله.`;
    }
    case 502:
    case 503:
    case 504:
      return "بوابة الخادم لم تستطع إكمال الرفع. راجع سجلات Nginx والـBackend، وتأكد أن حد الرفع أكبر من حجم الملف.";
    case 507:
      return "تعذر حفظ ملف الإصدار على الخادم. تحقق من مساحة القرص وصلاحيات مجلد الإصدارات.";
    default:
      if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
        return "انتهت مهلة رفع الملف. تحقق من اتصال الشبكة وحاول مرة أخرى.";
      }
      if (error.response) {
        return isEnglish
          ? `The server returned HTTP ${error.response.status} without a readable error message. Check the backend logs.`
          : `أعاد الخادم HTTP ${error.response.status} دون رسالة خطأ مقروءة. راجع سجلات الـBackend.`;
      }
      return "تعذر الوصول إلى خادم التطبيق أثناء الرفع. تحقق من اتصال الخادم ثم أعد المحاولة.";
  }
}

const maxReleaseFileSize = 200 * 1024 * 1024;

function formatBytes(bytes: number, isEnglish: boolean) {
  if (bytes < 1024) return `${bytes} ${isEnglish ? "B" : "بايت"}`;
  const units = isEnglish ? ["KB", "MB", "GB"] : ["ك.ب", "م.ب", "ج.ب"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toLocaleString(isEnglish ? "en-US" : "ar-EG", { maximumFractionDigits: 1 })} ${units[unitIndex]}`;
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

function deploymentStatus(agent: WindowsAgent, release: WindowsAgentRelease | null, isEnglish: boolean) {
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  if (!release?.version) {
    if (agent.updateStatus === "CURRENT") return t("محدّث", "Up to date");
    if (agent.updateStatus === "AVAILABLE") return t("التحديث متاح", "Update available");
    if (agent.updateStatus === "FAILED") return t("فشل التثبيت", "Installation failed");
    if (agent.updateStatus === "INSTALLING") return t("جارٍ التثبيت", "Installing");
    if (agent.updateStatus === "DOWNLOADING") return t("جارٍ التنزيل", "Downloading");
    if (agent.updateStatus === "VERIFYING") return t("جارٍ التحقق من التوقيع", "Verifying signature");
    return t("لا يوجد إصدار منشور", "No release published");
  }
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
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [startingAgentId, setStartingAgentId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState<
    { type: "published"; version: string | null } | { type: "started" } | null
  >(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [deviceStatusDialogOpen, setDeviceStatusDialogOpen] = useState(false);
  const [storedReleases, setStoredReleases] = useState<WindowsAgentStoredRelease[]>([]);
  const [releasePage, setReleasePage] = useState(1);
  const [releasePageSize, setReleasePageSize] = useState(25);
  const [releaseTotal, setReleaseTotal] = useState(0);
  const [releaseListLoading, setReleaseListLoading] = useState(true);
  const [releaseListError, setReleaseListError] = useState("");
  const [releaseListRetry, setReleaseListRetry] = useState(0);
  const [deletingRelease, setDeletingRelease] = useState<WindowsAgentStoredRelease | null>(null);
  const [releaseDeletePassword, setReleaseDeletePassword] = useState("");
  const [releaseDeleteBusy, setReleaseDeleteBusy] = useState(false);
  const [releaseDeleteError, setReleaseDeleteError] = useState("");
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

  useEffect(() => {
    let active = true;
    setReleaseListLoading(true);
    setReleaseListError("");
    windowsAgentApi.releases((releasePage - 1) * releasePageSize, releasePageSize)
      .then(({ data }) => {
        if (!active) return;
        setStoredReleases(data.data);
        setReleaseTotal(data.total);
        const pageCount = Math.max(1, Math.ceil(data.total / releasePageSize));
        if (releasePage > pageCount) setReleasePage(pageCount);
      })
      .catch((loadError: unknown) => {
        if (active) setReleaseListError(getErrorMessage(loadError, isEnglish));
      })
      .finally(() => {
        if (active) setReleaseListLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isEnglish, releaseListRetry, releasePage, releasePageSize]);

  const publishRelease = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!packageFile || !signatureFile) {
      setError(t("اختر ملف MSI وملف التوقيع Base64 المطابق له.", "Select an MSI file and its matching Base64 signature file."));
      return;
    }
    if (packageFile.size > maxReleaseFileSize) {
      setError(t("حجم ملف MSI يجب ألا يتجاوز 200 ميجابايت.", "The MSI file must not exceed 200 MB."));
      return;
    }
    if (!targetAll && targetAgentIds.length === 0) {
      setError(t("اختر جهازًا واحدًا على الأقل لاستقبال التحديث.", "Select at least one device to receive the update."));
      return;
    }

    setBusy(true);
    setUploadProgress(0);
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
        onUploadProgress: ({ loaded, total }) => {
          if (total && total > 0) {
            setUploadProgress(Math.min(100, Math.round((loaded / total) * 100)));
          }
        },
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
      setError(getErrorMessage(publishError, isEnglish, packageFile.size));
    } finally {
      setBusy(false);
      setUploadProgress(null);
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

  const confirmDeleteRelease = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deletingRelease || !releaseDeletePassword) return;
    setReleaseDeleteBusy(true);
    setReleaseDeleteError("");
    try {
      await windowsAgentApi.deleteRelease(deletingRelease.version, releaseDeletePassword);
      setDeletingRelease(null);
      setReleaseDeletePassword("");
      setReleaseListRetry((current) => current + 1);
      const { data } = await windowsAgentApi.latestRelease();
      setLatestRelease(data);
    } catch (deleteError: unknown) {
      setReleaseDeleteError(getErrorMessage(deleteError, isEnglish));
    } finally {
      setReleaseDeleteBusy(false);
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
            <button
              type="button"
              onClick={() => setDeviceStatusDialogOpen(true)}
              className="inline-flex min-h-11 items-center rounded-lg border border-blue-700 px-4 py-2 font-medium text-blue-700 hover:bg-blue-50"
            >
              {t("عرض حالة الأجهزة", "View device status")}
            </button>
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

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div>
          <h2 className="text-xl font-semibold">{t("الإصدارات السابقة ومساحة التخزين", "Previous releases and storage")}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {t("يمكن حذف ملفات MSI القديمة لتوفير مساحة. أحدث إصدار محمي من الحذف، وكذلك أي إصدار جارٍ تثبيته على جهاز. سجلات النظام تُحذف تلقائيًا بعد 90 يومًا.", "Delete older MSI packages to reclaim disk space. The latest release and any release currently being installed are protected. System logs are automatically removed after 90 days.")}
          </p>
        </div>
        {releaseListError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
          <span>{localizeStoredText(releaseListError, isEnglish)}</span>
          <button type="button" onClick={() => setReleaseListRetry((current) => current + 1)} className="min-h-10 rounded-lg border border-red-300 px-3 py-2 font-medium hover:bg-red-100">
            {t("إعادة المحاولة", "Retry")}
          </button>
        </div>}
        {releaseListLoading && storedReleases.length === 0 ? (
          <div className="rounded-lg border border-slate-200 p-4" role="status">{t("جارٍ تحميل الإصدارات...", "Loading releases...")}</div>
        ) : !releaseListLoading && !releaseListError && storedReleases.length === 0 ? (
          <p className="rounded-lg border border-slate-200 p-4 text-slate-600">{t("لا توجد إصدارات منشورة.", "No published releases.")}</p>
        ) : storedReleases.length > 0 ? (
          <>
            {releaseListLoading && <p role="status" className="text-sm text-slate-600">{t("جارٍ تحديث القائمة...", "Refreshing release list...")}</p>}
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <ResizableTable storageKey="agent-stored-releases" className="w-full min-w-[820px] text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="p-3">{t("الإصدار", "Version")}</th>
                    <th scope="col" className="p-3">{t("الملف", "File")}</th>
                    <th scope="col" className="p-3">{t("الحجم", "Size")}</th>
                    <th scope="col" className="p-3">{t("تاريخ النشر", "Published")}</th>
                    <th scope="col" className="p-3">{t("الحالة", "Status")}</th>
                    <th scope="col" className="p-3">{t("الإجراء", "Action")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {storedReleases.map((release) => (
                    <tr key={release.id} className="hover:bg-slate-50">
                      <td className="p-3 font-mono" dir="ltr">{release.version}</td>
                      <td className="p-3">{release.fileName}</td>
                      <td className="p-3" dir="ltr">{formatBytes(release.sizeBytes, isEnglish)}</td>
                      <td className="p-3">{new Date(release.publishedAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}</td>
                      <td className="p-3">
                        {release.isLatest
                          ? <span className="rounded-full bg-blue-100 px-2 py-1 text-blue-900">{t("الأحدث — محمي", "Latest — protected")}</span>
                          : !release.fileAvailable
                            ? <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-900">{t("الملف غير موجود", "Package missing")}</span>
                            : <span className="text-slate-600">{t("إصدار سابق", "Previous release")}</span>}
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          disabled={release.isLatest || !passwordConfigured}
                          onClick={() => {
                            setDeletingRelease(release);
                            setReleaseDeletePassword("");
                            setReleaseDeleteError("");
                          }}
                          className="inline-flex min-h-10 items-center rounded-lg border border-red-300 px-3 py-2 font-medium text-red-800 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {t("حذف", "Delete")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            </div>
            <Pagination
              page={releasePage}
              pageCount={Math.max(1, Math.ceil(releaseTotal / releasePageSize))}
              pageSize={releasePageSize}
              total={releaseTotal}
              from={releaseTotal === 0 ? 0 : (releasePage - 1) * releasePageSize + 1}
              to={Math.min(releasePage * releasePageSize, releaseTotal)}
              onPage={setReleasePage}
              onPageSize={(size) => {
                setReleasePageSize(size);
                setReleasePage(1);
              }}
            />
          </>
        ) : null}
      </section>

      <Modal
        open={deletingRelease !== null}
        title={t("حذف ملف إصدار Agent", "Delete Agent release package")}
        onClose={() => {
          if (!releaseDeleteBusy) {
            setDeletingRelease(null);
            setReleaseDeletePassword("");
            setReleaseDeleteError("");
          }
        }}
        closeDisabled={releaseDeleteBusy}
        className="max-w-xl"
      >
        {deletingRelease && (
          <form onSubmit={(event) => void confirmDeleteRelease(event)} className="space-y-4">
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
              {t(
                `سيُحذف ملف MSI وبيانات الإصدار ${deletingRelease.version} نهائيًا. لن يمكن للأجهزة تنزيل هذا الإصدار بعد ذلك.`,
                `The MSI package and release record for ${deletingRelease.version} will be permanently deleted. Agents will no longer be able to download this release.`,
              )}
            </p>
            {releaseDeleteError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">{localizeStoredText(releaseDeleteError, isEnglish)}</p>}
            <label className="block text-sm font-medium">
              {t("كلمة مرور إعدادات Agent للتأكيد", "Agent configuration password")}
              <input
                autoComplete="current-password"
                required
                type="password"
                value={releaseDeletePassword}
                onChange={(event) => setReleaseDeletePassword(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={releaseDeleteBusy} onClick={() => setDeletingRelease(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 disabled:opacity-50">{t("إلغاء", "Cancel")}</button>
              <button type="submit" disabled={releaseDeleteBusy || !releaseDeletePassword} className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-medium text-white disabled:opacity-50">{releaseDeleteBusy ? t("جارٍ الحذف...", "Deleting...") : t("حذف الإصدار", "Delete release")}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={deviceStatusDialogOpen}
        title={t("التحقق من تثبيت الإصدار على الأجهزة", "Device installation status")}
        onClose={() => setDeviceStatusDialogOpen(false)}
        className="h-[calc(100dvh-2.5rem)] max-w-none"
        contentArea
      >
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{localizeStoredText(error, isEnglish)}</p>}
          {message?.type === "started" && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-900">{t("تم إرسال طلب التحديث لهذا الجهاز. سيبدأ عند اتصاله بالخادم، دون انتظار الفحص الدوري.", "The update request was sent to this device. It will start when the device connects to the server, without waiting for the scheduled check.")}</p>}
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold">{t("التحقق من التثبيت على الأجهزة", "Device installation status")}</h2>
              <p className="mt-1 text-sm text-slate-500">
                {latestRelease?.version
                  ? t(`الإصدار ${latestRelease.version} — تتحدث الحالة تلقائيًا كل 10 ثوانٍ.`, `Version ${latestRelease.version} — status refreshes automatically every 10 seconds.`)
                  : t("لا يوجد إصدار منشور حاليًا. تعرض القائمة آخر حالة أبلغ عنها كل جهاز.", "No release is currently published. The list shows each device's last reported status.")}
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
                  const target = latestRelease?.targets?.find((item) => item.id === agent.id);
                  const canStartTargetedUpdate = Boolean(latestRelease?.version) &&
                    !latestRelease?.targetAll &&
                    Boolean(target) &&
                    (!target?.approvedAt || failed || agent.updateTargetVersion !== latestRelease?.version) &&
                    !succeeded;
                  return (
                    <tr key={agent.id} className={`transition-colors hover:bg-slate-50 ${failed ? "bg-red-50 hover:bg-red-100" : ""}`}>
                      <td className="whitespace-nowrap p-3">{agent.computerName}</td>
                      <td className="p-3 font-mono" dir="ltr">{agent.agentVersion}</td>
                      <td className={`whitespace-nowrap p-3 font-medium ${succeeded ? "text-emerald-700" : failed ? "text-red-700" : "text-amber-700"}`}>{status}</td>
                      <td className="whitespace-nowrap p-3">{new Date(agent.lastSeenAt).toLocaleString(isEnglish ? "en-US" : "ar-EG")}</td>
                      <td className="max-w-sm whitespace-pre-wrap p-3">{agent.updateMessage ?? "—"}</td>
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
                        {!canStartTargetedUpdate && latestRelease?.version && !latestRelease.targetAll && target?.approvedAt && !succeeded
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

      <Modal
        open={publishDialogOpen}
        title={t("نشر إصدار جديد", "Publish a new release")}
        onClose={() => setPublishDialogOpen(false)}
        closeDisabled={busy}
        className="h-[calc(100dvh-2.5rem)] max-w-none"
        contentArea
      >
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-xl font-semibold">{t("نشر إصدار جديد", "Publish a new release")}</h2>
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{localizeStoredText(error, isEnglish)}</p>}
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
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                if (file && file.size > maxReleaseFileSize) {
                  setPackageFile(null);
                  event.target.value = "";
                  setError(t("حجم ملف MSI يجب ألا يتجاوز 200 ميجابايت.", "The MSI file must not exceed 200 MB."));
                  return;
                }
                setError("");
                setPackageFile(file);
              }}
              className="mt-1 block w-full rounded border p-2"
            />
            <span className="mt-1 block text-xs text-slate-600">
              {packageFile
                ? `${packageFile.name} · ${formatBytes(packageFile.size, isEnglish)}`
                : t("الحد الأقصى 200 ميجابايت.", "Maximum size: 200 MB.")}
            </span>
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
          {busy && uploadProgress !== null && (
            <div className="space-y-2 md:col-span-2" aria-live="polite">
              <div className="flex items-center justify-between gap-3 text-sm text-slate-700">
                <span>
                  {uploadProgress < 100
                    ? t("جارٍ رفع ملف الإصدار...", "Uploading release package...")
                    : t("اكتمل الرفع، جارٍ التحقق من التوقيع وحفظ الإصدار...", "Upload complete; verifying the signature and saving the release...")}
                </span>
                <span dir="ltr">{uploadProgress}%</span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-label={t("تقدم رفع ملف الإصدار", "Release upload progress")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadProgress}
              >
                <div
                  className="h-full rounded-full bg-blue-700 transition-[width]"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}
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
