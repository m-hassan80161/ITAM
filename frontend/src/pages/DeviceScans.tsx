import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, RefreshCw, ScanLine } from "lucide-react";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { usePagination } from "../hooks/usePagination";
import { WindowsAgent, windowsAgentApi } from "../lib/api";
import { useLanguage } from "../lib/locale";

const SCAN_ERROR_TRANSLATIONS: Record<string, string> = {
  "تعذر تحميل قائمة أجهزة Agent.": "Unable to load the Agent device list.",
  "تعذر إرسال طلب الفحص.": "Unable to send the scan request.",
};

function localizeStoredText(value: string, isEnglish: boolean) {
  if (isEnglish) return SCAN_ERROR_TRANSLATIONS[value] ?? value;
  return Object.entries(SCAN_ERROR_TRANSLATIONS).find(([, english]) => english === value)?.[0] ?? value;
}

function formatScanStatus(agent: WindowsAgent, t: (arabic: string, english: string) => string) {
  if (agent.scanStatus === "QUEUED") return t("في الانتظار", "Queued");
  if (agent.scanStatus === "SCANNING") return t("جارٍ الفحص", "Scanning");
  if (agent.scanStatus === "COMPLETED") return t("اكتمل", "Completed");
  if (agent.scanStatus === "FAILED") return t("فشل", "Failed");
  return t("لم يبدأ", "Not started");
}

function formatDate(value: string | null, isEnglish: boolean) {
  return value
    ? new Date(value).toLocaleString(isEnglish ? "en-GB" : "ar-EG")
    : isEnglish ? "Never" : "لم يتم";
}

export function DeviceScans() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [agents, setAgents] = useState<WindowsAgent[]>([]);
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const [error, setError] = useState("");
  const [scanMessage, setScanMessage] = useState<{
    queued: number;
    skipped: number;
    staggeredForMinutes: number;
  } | null>(null);
  const [scanError, setScanError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const pagination = usePagination(agents, {
    storageKey: "managed-device-agents",
    defaultSize: 10,
    queryKey: "scanAgents",
  });

  const loadAgents = useCallback(async () => {
    setRefreshing(true);
    try {
      const { data } = await windowsAgentApi.list();
      setAgents(data);
      setSelectedAgentIds((selected) => selected.filter((id) =>
        data.some((agent) => agent.id === id && agent.isEnabled &&
          agent.scanStatus !== "QUEUED" && agent.scanStatus !== "SCANNING"),
      ));
      setError("");
    } catch {
      setError(t("تعذر تحميل قائمة أجهزة Agent.", "Unable to load the Agent device list."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isEnglish]);

  useEffect(() => {
    void loadAgents();
    const intervalId = window.setInterval(() => void loadAgents(), 15_000);
    return () => window.clearInterval(intervalId);
  }, [loadAgents, reloadKey]);

  const requestScans = async (agentIds?: string[]) => {
    setScanLoading(true);
    setScanMessage(null);
    setScanError("");
    try {
      const { data } = await windowsAgentApi.requestInventoryScans(agentIds);
      setScanMessage({
        queued: data.queued,
        skipped: data.skipped,
        staggeredForMinutes: data.staggeredForMinutes,
      });
      setSelectedAgentIds([]);
      void loadAgents();
    } catch (requestError) {
      setScanError(requestError instanceof Error
        ? requestError.message
        : t("تعذر إرسال طلب الفحص.", "Unable to send the scan request."));
    } finally {
      setScanLoading(false);
    }
  };

  const canScanAny = agents.some((agent) =>
    agent.isEnabled && agent.scanStatus !== "QUEUED" && agent.scanStatus !== "SCANNING",
  );

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <div className="space-y-2">
        <Link
          to="/devices"
          className="inline-flex min-h-10 items-center gap-2 rounded px-2 text-sm text-blue-700 hover:bg-blue-50 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          {t("العودة إلى جرد الأجهزة", "Back to device inventory")}
        </Link>
        <PageHeader
          title={t("فحص مواصفات الأجهزة عند الطلب", "On-demand device specification scans")}
          description={t(
            "أرسل طلبًا لجمع المواصفات التفصيلية، وتابع حالة الفحص لكل جهاز من هذه الصفحة.",
            "Request a detailed hardware inventory and track each device scan from this page.",
          )}
          actions={
            <button
              type="button"
              onClick={() => setReloadKey((current) => current + 1)}
              disabled={refreshing}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
              {t("تحديث الحالة", "Refresh status")}
            </button>
          }
        />
      </div>

      <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 sm:p-5">
        <h2 className="font-semibold">{t("الفحص عند الطلب", "On-demand scanning")}</h2>
        <p className="mt-2">
          {t(
            "الـAgent يرسل Heartbeat خفيفًا كل دقيقة، ولا يرسل المواصفات التفصيلية إلا عند طلب الفحص. الأجهزة غير المتصلة تحتفظ بالطلب حتى عودتها.",
            "The Agent sends a lightweight heartbeat every minute and reports detailed specifications only when a scan is requested. Offline devices keep the request until they reconnect.",
          )}
        </p>
      </section>

      {scanMessage && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-900">
          {scanMessage.queued === 0 && scanMessage.skipped === 0
            ? t("لا توجد أجهزة Agent مفعلة لإرسال طلب الفحص إليها.", "No enabled Agent devices are available to receive a scan request.")
            : t(
                `تم وضع طلب فحص لـ ${scanMessage.queued} جهاز${scanMessage.skipped ? `، وتم تجاوز ${scanMessage.skipped} جهاز جارٍ فحصه أو لديه طلب سابق` : ""}${scanMessage.staggeredForMinutes ? `، وسيتم توزيعه خلال ${scanMessage.staggeredForMinutes} دقيقة لتقليل ضغط الشبكة` : ""}.`,
                `Queued scans for ${scanMessage.queued} device${scanMessage.queued === 1 ? "" : "s"}${scanMessage.skipped ? `; skipped ${scanMessage.skipped} device${scanMessage.skipped === 1 ? "" : "s"} that are already scanning or have a pending request` : ""}${scanMessage.staggeredForMinutes ? `; requests will be spread over ${scanMessage.staggeredForMinutes} minutes to reduce network load` : ""}.`,
              )}
        </p>
      )}
      {scanError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">{localizeStoredText(scanError, isEnglish)}</p>}

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">{t("أجهزة Agent وحالة الفحص", "Agent devices and scan status")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("تتحدث الحالة تلقائيًا كل 15 ثانية. يمكنك تحديد أجهزة من صفحات مختلفة قبل إرسال الطلب.", "Status refreshes every 15 seconds. Select devices across pages before sending a request.")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void requestScans()}
              disabled={scanLoading || loading || !canScanAny}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              {scanLoading ? t("جارٍ إرسال الطلب...", "Sending request...") : t("فحص الجميع", "Scan all")}
            </button>
            <button
              type="button"
              onClick={() => void requestScans(selectedAgentIds)}
              disabled={scanLoading || loading || selectedAgentIds.length === 0}
              className="inline-flex min-h-11 items-center rounded-lg border border-blue-700 px-4 py-2 font-medium text-blue-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t(`فحص المحدد (${selectedAgentIds.length})`, `Scan selected (${selectedAgentIds.length})`)}
            </button>
          </div>
        </div>

        {error ? (
          <ErrorState
            title={t("تعذر تحميل أجهزة Agent", "Unable to load Agent devices")}
            description={localizeStoredText(error, isEnglish)}
            retryLabel={t("إعادة المحاولة", "Retry")}
            onRetry={() => setReloadKey((current) => current + 1)}
          />
        ) : loading ? (
          <Skeleton label={t("جارٍ تحميل الأجهزة...", "Loading devices...")} />
        ) : agents.length === 0 ? (
          <EmptyState
            title={t("لا توجد أجهزة Agent مسجلة.", "No Agent devices are registered.")}
            description={t("سجّل جهاز Agent أولًا حتى يظهر هنا ويصبح متاحًا للفحص عند الطلب.", "Register an Agent device first; it will then appear here for on-demand scanning.")}
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <ResizableTable storageKey="managed-device-agents" className="w-full min-w-[850px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="w-12 p-3">
                      <span className="sr-only">{t("تحديد", "Select")}</span>
                    </th>
                    <th scope="col" className="p-3">{t("اسم الجهاز", "Device name")}</th>
                    <th scope="col" className="p-3">{t("الاتصال", "Connection")}</th>
                    <th scope="col" className="p-3">{t("حالة الفحص", "Scan status")}</th>
                    <th scope="col" className="p-3">{t("آخر فحص", "Last scan")}</th>
                    <th scope="col" className="p-3">{t("التفعيل", "Availability")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {pagination.pageItems.map((agent) => (
                    <tr key={agent.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={t(`تحديد الجهاز ${agent.computerName}`, `Select device ${agent.computerName}`)}
                          checked={selectedAgentIds.includes(agent.id)}
                          disabled={!agent.isEnabled || scanLoading || agent.scanStatus === "QUEUED" || agent.scanStatus === "SCANNING"}
                          onChange={(event) => setSelectedAgentIds((selected) =>
                            event.target.checked
                              ? [...selected, agent.id]
                              : selected.filter((id) => id !== agent.id),
                          )}
                        />
                      </td>
                      <td className="p-3 font-medium">{agent.computerName}</td>
                      <td className="p-3">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${agent.online ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-700"}`}>
                          {agent.online ? t("متصل", "Online") : t("غير متصل", "Offline")}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className={`font-medium ${agent.scanStatus === "FAILED" ? "text-red-700" : agent.scanStatus === "COMPLETED" ? "text-green-700" : agent.scanStatus === "SCANNING" ? "text-blue-700" : "text-slate-700"}`}>
                          {formatScanStatus(agent, t)}
                        </span>
                        {agent.scanStatus === "FAILED" && agent.scanMessage && (
                          <p className="mt-1 max-w-sm whitespace-pre-wrap text-xs text-red-700">{agent.scanMessage}</p>
                        )}
                      </td>
                      <td className="p-3">{formatDate(agent.lastInventoryAt, isEnglish)}</td>
                      <td className="p-3">
                        {agent.isEnabled
                          ? <span className="text-green-700">{t("مفعّل", "Enabled")}</span>
                          : <span className="text-amber-700">{t("معطّل", "Disabled")}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            </div>
            <Pagination
              {...pagination}
              onPage={pagination.setPage}
              onPageSize={pagination.setPageSize}
              sizes={[10, 20, 30, 50]}
            />
          </>
        )}
      </section>
    </section>
  );
}
