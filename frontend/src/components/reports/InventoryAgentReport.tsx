import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Download, ExternalLink, RotateCcw } from "lucide-react";
import { Bars, ChartCard, card } from "../analytics/Charts";
import { EmptyState, ErrorState, Skeleton } from "../Ui";
import { WindowsAgentAnalyticsSummary, inventoryApi, windowsAgentApi } from "../../lib/api";
import { downloadHardwareInventoryXlsx } from "../../lib/hardwareInventoryReport";
import { useLanguage } from "../../lib/locale";
import { usePermissions } from "../../lib/permissions";

function scanStatusLabel(status: string, isEnglish: boolean) {
  const labels: Record<string, [string, string]> = {
    IDLE: ["خامل", "Idle"],
    QUEUED: ["في قائمة الانتظار", "Queued"],
    SCANNING: ["قيد الفحص", "Scanning"],
    COMPLETED: ["اكتمل", "Completed"],
    FAILED: ["فشل", "Failed"],
  };
  const label = labels[status];
  return label ? (isEnglish ? label[1] : label[0]) : status;
}

function formatDate(value: string | null, isEnglish: boolean) {
  return value
    ? new Date(value).toLocaleString(isEnglish ? "en-GB" : "ar-EG")
    : isEnglish ? "Never" : "لم تتم المزامنة";
}

export function InventoryAgentReport() {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const { hasPermission } = usePermissions();
  const canExport = hasPermission("inventory.export");
  const [summary, setSummary] = useState<WindowsAgentAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [exportSuccess, setExportSuccess] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    windowsAgentApi.analytics()
      .then(({ data }) => setSummary(data))
      .catch(() => setError(t("تعذر تحميل ملخص أجهزة Agent والجرد.", "Could not load Agent and inventory analytics.")))
      .finally(() => setLoading(false));
  }, [isEnglish]);

  useEffect(() => {
    load();
  }, [load, retry]);

  /**
   * Downloads the Hardware Inventory XLSX workbook for every matching device.
   */
  const exportHardwareInventory = async () => {
    setExporting(true);
    setExportError("");
    setExportSuccess("");
    try {
      const { data } = await inventoryApi.exportHardwareInventory({
        lang: isEnglish ? "en" : "ar",
      });
      downloadHardwareInventoryXlsx(data);
      setExportSuccess(t("تم تنزيل تقرير جرد العتاد بصيغة Excel.", "The hardware inventory Excel report was downloaded."));
    } catch (caught) {
      const status = (caught as { response?: { status?: number } })?.response?.status;
      setExportError(
        status === 403
          ? t("لا تملك صلاحية تصدير الجرد.", "You do not have permission to export the inventory.")
          : t("تعذر تصدير تقرير جرد العتاد. تحقق من صلاحيات الفرع واتصال الخادم.", "Unable to export the hardware inventory report. Check your permissions and server connection."),
      );
    } finally {
      setExporting(false);
    }
  };

  const scanData = summary?.scanStatuses.map(({ status, count }) => ({
    name: scanStatusLabel(status, isEnglish),
    value: count,
  })) ?? [];

  return (
    <section className="space-y-5" dir={isEnglish ? "ltr" : "rtl"}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("التزام الجرد واتصال Agents", "Inventory & Agent Compliance")}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {t("الاتصال يُعد نشطًا عند وجود heartbeat خلال آخر 5 دقائق. حداثة المزامنة معروضة كفترة معلنة دون تصنيفها كبيانات متقادمة.", "Online means a heartbeat within 5 minutes. Inventory freshness is shown as an explicit time window, not as a stale-data verdict.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() => void exportHardwareInventory()}
              disabled={exporting}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {exporting
                ? t("جارٍ تصدير Excel...", "Exporting Excel...")
                : t("تصدير Excel (XLSX)", "Export Excel (XLSX)")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t("تحديث", "Refresh")}
          </button>
        </div>
      </header>

      {canExport && (
        <p className="-mt-2 text-xs text-slate-600 print:hidden">
          {t(
            "تقرير Excel يتضمن: اسم الجهاز، الشاشة، SSD، HDD، RAM، Motherboard، Processor — لكل الأجهزة المطابقة لصلاحياتك، مع سعات الأقراص الفيزيائية فقط.",
            "The Excel report contains: device name, screen, SSD, HDD, RAM, motherboard and processor — for every device within your permissions, with physical disk capacities only.",
          )}
        </p>
      )}
      {exportError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 print:hidden">
          {exportError}
        </p>
      )}
      {exportSuccess && (
        <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800 print:hidden">
          {exportSuccess}
        </p>
      )}

      <div className="flex flex-wrap gap-2 print:hidden">
        {[
          ["/agents", t("إدارة Agents", "Manage Agents")],
          ["/devices", t("جرد الأجهزة", "Device inventory")],
          ["/devices/scans", t("حالة الفحص", "Scan operations")],
          ["/agent-updates", t("تحديثات Agent", "Agent updates")],
        ].map(([to, label]) => (
          <Link
            key={to}
            to={to}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-blue-800 hover:bg-blue-50"
          >
            {label}
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        ))}
      </div>

      {error && <ErrorState description={error} onRetry={() => setRetry((value) => value + 1)} />}
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-28" />)}
        </div>
      ) : summary ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [t("إجمالي الأجهزة", "Total devices"), summary.total, "text-slate-900"],
              [t("متصل الآن", "Online now"), summary.online, "text-green-700"],
              [t("غير متصل", "Offline"), summary.offline, "text-amber-700"],
              [t("لم تتم مزامنته مطلقًا", "Never synchronized"), summary.neverSynced, "text-red-700"],
              [t("مفعّل", "Enabled"), summary.enabled, "text-blue-700"],
              [t("معطّل", "Disabled"), summary.disabled, "text-slate-700"],
              [t("مزامنة خلال آخر 24 ساعة", "Synced within 24 hours"), summary.syncedWithin24Hours, "text-indigo-700"],
            ].map(([label, value, tone]) => (
              <article key={label} className={`${card} min-w-0`}>
                <p className="text-sm text-slate-600">{label}</p>
                <p className={`mt-2 text-3xl font-bold ${tone}`}>{Number(value).toLocaleString(isEnglish ? "en-US" : "ar-EG")}</p>
              </article>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <ChartCard title={t("حالة الفحص الحالية", "Current scan status")} empty={scanData.length === 0}>
              <Bars data={scanData} color="#4f46e5" />
            </ChartCard>

            <section className={card}>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{t("أحدث الأجهزة", "Most recently seen devices")}</h3>
                  <p className="mt-1 text-xs text-slate-600">{t("أحدث 10 سجلات فقط، مرتبة حسب آخر heartbeat.", "Latest 10 records, ordered by heartbeat.")}</p>
                </div>
                <span className="text-xs text-slate-500">{formatDate(summary.generatedAt, isEnglish)}</span>
              </div>
              {summary.recentAgents.length === 0 ? (
                <EmptyState title={t("لا توجد أجهزة Agent مسجلة.", "No Agent devices are registered.")} />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[700px] text-start text-sm">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th className="p-3">{t("الجهاز", "Device")}</th>
                        <th className="p-3">{t("الاتصال", "Connection")}</th>
                        <th className="p-3">{t("إصدار Agent", "Agent version")}</th>
                        <th className="p-3">{t("آخر مزامنة", "Last inventory sync")}</th>
                        <th className="p-3">{t("حالة الفحص", "Scan status")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.recentAgents.map((agent) => (
                        <tr key={agent.id} className="hover:bg-slate-50">
                          <td className="p-3 font-medium" dir="ltr">{agent.computerName}</td>
                          <td className="p-3">
                            <span className={`rounded-full px-2 py-1 text-xs font-medium ${agent.online ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-700"}`}>
                              {agent.online ? t("متصل", "Online") : t("غير متصل", "Offline")}
                            </span>
                          </td>
                          <td className="p-3" dir="ltr">{agent.agentVersion}</td>
                          <td className="p-3">{formatDate(agent.lastInventoryAt, isEnglish)}</td>
                          <td className="p-3">{scanStatusLabel(agent.scanStatus, isEnglish)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      ) : !error ? (
        <EmptyState title={t("لا توجد بيانات أجهزة.", "No device data is available.")} />
      ) : null}
    </section>
  );
}
