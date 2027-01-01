import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Link2,
  Laptop,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  deviceIdentityApi,
  type IdentityResolutionCandidate,
  type IdentityResolutionHistoryItem,
  type PendingIdentityAgent,
} from "../lib/api";
import { EmptyState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { compareHardwareIdentity, conflictReasonLabel } from "../lib/deviceIdentityHelpers";

function getErrorMessage(error: unknown, isEnglish: boolean) {
  if (!axios.isAxiosError(error)) {
    return isEnglish ? "Unable to complete the action. Please try again." : "تعذر تنفيذ العملية. حاول مرة أخرى.";
  }
  const message = error.response?.data?.message;
  if (typeof message === "string") return message;
  if (Array.isArray(message)) return message.join(isEnglish ? ", " : "، ");
  return isEnglish ? "Unable to connect to the server. Please try again." : "تعذر الاتصال بالخادم. حاول مرة أخرى.";
}

function formatDate(value: string | null | undefined, isEnglish: boolean) {
  return value ? new Date(value).toLocaleString(isEnglish ? "en-US" : "ar-EG") : "—";
}

type ResolvedSummary = {
  agent: string;
  device: string;
  deviceId: string;
  assetNumber: string | null;
  trackedAssetId: string | null;
};

export function PendingDeviceIdentities() {
  const { isEnglish } = useLanguage();
  const { hasPermission } = usePermissions();
  const canResolve = hasPermission("agents.identity.resolve");
  const t = (arabic: string, english: string) => (isEnglish ? english : arabic);

  const [tab, setTab] = useState<"pending" | "history">("pending");
  const [success, setSuccess] = useState<ResolvedSummary | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState("");
  const [pending, setPending] = useState<PendingIdentityAgent[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [pendingError, setPendingError] = useState("");

  const pendingPagination = usePagination<PendingIdentityAgent>([], {
    storageKey: "pending-device-identities",
    defaultSize: 10,
    resetKey: `${search}|${reasonFilter}`,
    total: pendingTotal,
    serverSide: true,
    syncToUrl: false,
  });

  const loadPending = useCallback(async () => {
    setPendingLoading(true);
    setPendingError("");
    try {
      const result = await deviceIdentityApi.pending({
        search: search.trim() || undefined,
        conflictReason: reasonFilter || undefined,
        skip: (pendingPagination.page - 1) * pendingPagination.pageSize,
        take: pendingPagination.pageSize,
      });
      setPending(result.data.data);
      setPendingTotal(result.data.total);
    } catch (error: unknown) {
      setPendingError(getErrorMessage(error, isEnglish));
    } finally {
      setPendingLoading(false);
    }
  }, [search, reasonFilter, pendingPagination.page, pendingPagination.pageSize, isEnglish]);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  const [historySearchInput, setHistorySearchInput] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [history, setHistory] = useState<IdentityResolutionHistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const historyPagination = usePagination<IdentityResolutionHistoryItem>([], {
    storageKey: "device-identity-history",
    defaultSize: 10,
    resetKey: historySearch,
    total: historyTotal,
    serverSide: true,
    syncToUrl: false,
  });

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await deviceIdentityApi.history({
        search: historySearch.trim() || undefined,
        skip: (historyPagination.page - 1) * historyPagination.pageSize,
        take: historyPagination.pageSize,
      });
      setHistory(result.data.data);
      setHistoryTotal(result.data.total);
    } catch (error: unknown) {
      setHistoryError(getErrorMessage(error, isEnglish));
    } finally {
      setHistoryLoading(false);
    }
  }, [historySearch, historyPagination.page, historyPagination.pageSize, isEnglish]);

  useEffect(() => {
    if (tab === "history") void loadHistory();
  }, [tab, loadHistory]);

  const [selectedPending, setSelectedPending] = useState<PendingIdentityAgent | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<IdentityResolutionCandidate | null>(null);
  const [candidateInput, setCandidateInput] = useState("");
  const [candidateSearch, setCandidateSearch] = useState("");
  const [candidates, setCandidates] = useState<IdentityResolutionCandidate[]>([]);
  const [candidatesTotal, setCandidatesTotal] = useState(0);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesError, setCandidatesError] = useState("");
  const [resolutionReason, setResolutionReason] = useState("");
  const [resolutionConfirmed, setResolutionConfirmed] = useState(false);
  const [resolutionBusy, setResolutionBusy] = useState(false);
  const [resolutionError, setResolutionError] = useState("");

  const candidatePagination = usePagination<IdentityResolutionCandidate>([], {
    storageKey: "device-identity-candidates",
    defaultSize: 10,
    resetKey: candidateSearch,
    total: candidatesTotal,
    serverSide: true,
    syncToUrl: false,
  });

  const loadCandidates = useCallback(async () => {
    if (!selectedPending) return;
    setCandidatesLoading(true);
    setCandidatesError("");
    try {
      const result = await deviceIdentityApi.candidates({
        search: candidateSearch.trim() || undefined,
        skip: (candidatePagination.page - 1) * candidatePagination.pageSize,
        take: candidatePagination.pageSize,
      });
      setCandidates(result.data.data);
      setCandidatesTotal(result.data.total);
    } catch (error: unknown) {
      setCandidatesError(getErrorMessage(error, isEnglish));
    } finally {
      setCandidatesLoading(false);
    }
  }, [selectedPending, candidateSearch, candidatePagination.page, candidatePagination.pageSize, isEnglish]);

  useEffect(() => {
    if (selectedPending && !selectedCandidate) void loadCandidates();
  }, [selectedPending, selectedCandidate, loadCandidates]);

  const openResolution = (agent: PendingIdentityAgent) => {
    setSelectedPending(agent);
    setSelectedCandidate(null);
    setCandidateInput("");
    setCandidateSearch("");
    setCandidates([]);
    setCandidatesTotal(0);
    setResolutionReason("");
    setResolutionConfirmed(false);
    setResolutionError("");
    setSuccess(null);
  };

  const closeResolution = () => {
    setSelectedPending(null);
    setSelectedCandidate(null);
    setResolutionError("");
  };

  const comparison = useMemo(
    () => (selectedPending && selectedCandidate
      ? compareHardwareIdentity(selectedPending, selectedCandidate)
      : null),
    [selectedPending, selectedCandidate],
  );

  const submitResolution = async () => {
    if (!selectedPending || !selectedCandidate) return;
    if (!resolutionConfirmed || resolutionReason.trim().length < 3) return;
    setResolutionBusy(true);
    setResolutionError("");
    try {
      const response = await deviceIdentityApi.resolve(selectedPending.id, {
        deviceId: selectedCandidate.deviceId,
        installId: selectedPending.installId,
        reason: resolutionReason.trim(),
        confirmed: true,
      });
      setSuccess({
        agent: selectedPending.computerName,
        device: selectedCandidate.deviceName,
        deviceId: response.data.deviceId,
        assetNumber: selectedCandidate.assetNumber,
        trackedAssetId: response.data.trackedAssetId,
      });
      setSelectedPending(null);
      setSelectedCandidate(null);
      await loadPending();
      if (tab === "history") await loadHistory();
    } catch (error: unknown) {
      setResolutionError(getErrorMessage(error, isEnglish));
    } finally {
      setResolutionBusy(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <div className="space-y-2">
        <Link
          to="/agents"
          className="inline-flex min-h-10 items-center rounded px-2 text-sm text-blue-700 hover:bg-blue-50 hover:text-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          {t("العودة إلى إدارة Windows Agent", "Back to Windows Agent management")}
        </Link>
        <PageHeader
          title={t("هويات الأجهزة المعلقة", "Pending device identities")}
          description={t(
            "الوكلاء الذين تعذر مطابقة هوية عتادهم تلقائيًا. راجع البيانات واربط كل وكيل بالجهاز الفعلي الصحيح.",
            "Agents whose hardware identity could not be matched automatically. Review and link each new Agent to the correct existing physical Device.",
          )}
        />
      </div>

      {!canResolve && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
          {t("تحتاج صلاحية حل هوية الأجهزة لتنفيذ الإجراءات.", "You need the device identity resolution permission to take action.")}
        </p>
      )}

      {success && (
        <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-950">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold">{t("تمت إعادة ربط الـ Agent بالجهاز بنجاح.", "The Agent was reassociated with the Device successfully.")}</p>
              <p>
                {t("الوكيل", "Agent")}: <span dir="ltr">{success.agent}</span> · {t("الجهاز", "Device")}: <span dir="ltr">{success.device}</span>
              </p>
              <p className="text-xs text-green-900">
                {t("معرّف الجهاز", "Device ID")}: <span dir="ltr">{success.deviceId}</span>
                {success.trackedAssetId ? <> · {t("معرّف الأصل", "Asset ID")}: <span dir="ltr">{success.trackedAssetId}</span></> : null}
                {success.assetNumber ? <> · {t("رقم الأصل", "Asset number")}: <span dir="ltr">{success.assetNumber}</span></> : null}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab("pending")}
          className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold ${tab === "pending" ? "bg-blue-700 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
        >
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          {t("بانتظار الحل", "Pending resolution")}
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold ${tab === "history" ? "bg-blue-700 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
        >
          <History className="h-4 w-4" aria-hidden="true" />
          {t("سجل الحلول", "Resolution history")}
        </button>
        <button
          type="button"
          onClick={() => { if (tab === "pending") void loadPending(); else void loadHistory(); }}
          className="ms-auto inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t("تحديث", "Refresh")}
        </button>
      </div>

      {tab === "pending" && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <form
            onSubmit={(event) => { event.preventDefault(); setSearch(searchInput); }}
            className="flex flex-wrap items-end gap-3"
          >
            <label className="min-w-[220px] flex-1 text-sm font-medium">
              {t("بحث باسم الجهاز أو BIOS أو MAC أو installId", "Search by device name, BIOS, MAC or installId")}
              <input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                maxLength={200}
                placeholder={t("اكتب للبحث", "Type to search")}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
              />
            </label>
            <label className="min-w-[200px] text-sm font-medium">
              {t("سبب التعارض", "Conflict reason")}
              <select
                value={reasonFilter}
                onChange={(event) => setReasonFilter(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start"
              >
                <option value="">{t("كل الأسباب", "All reasons")}</option>
                {["IDENTIFIER_CONFLICT", "BIOS_SERIAL_DUPLICATE", "MAC_ADDRESS_DUPLICATE", "MAC_ADDRESS_AMBIGUOUS", "NO_HARDWARE_IDENTIFIER", "COMPUTER_NAME_CONFLICT"].map((reason) => (
                  <option key={reason} value={reason}>{conflictReasonLabel(reason, isEnglish)}</option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              {t("بحث", "Search")}
            </button>
          </form>

          {pendingError && (
            <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              {pendingError}
            </div>
          )}

          {pendingLoading ? (
            <div className="mt-4"><Skeleton label={t("جارٍ تحميل الهويات المعلقة...", "Loading pending identities...")} /></div>
          ) : pending.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title={t("لا توجد هويات أجهزة معلقة", "No pending device identities")}
                description={t(
                  "جميع الوكلاء الجدد تمت مطابقة هويتهم أو لا توجد طلبات حاليًا.",
                  "All new Agents were matched automatically or there are no pending requests.",
                )}
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {pending.map((agent) => (
                <article key={agent.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="flex items-center gap-2 text-base font-semibold">
                        <Laptop className="h-4 w-4 text-slate-600" aria-hidden="true" />
                        <span dir="ltr">{agent.computerName}</span>
                      </h3>
                      <p className="text-xs text-slate-500">
                        {t("أول ظهور", "First seen")}: {formatDate(agent.firstSeenAt, isEnglish)} · {t("آخر ظهور", "Last seen")}: {formatDate(agent.lastSeenAt, isEnglish)}
                      </p>
                    </div>
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-950">
                      {conflictReasonLabel(agent.identityConflictReason, isEnglish)}
                    </span>
                  </div>

                  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <dt className="text-xs font-medium text-slate-500">{t("الرقم التسلسلي BIOS", "BIOS serial")}</dt>
                      <dd className="mt-0.5 font-mono" dir="ltr">{agent.biosSerial || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">{t("عناوين MAC المادية", "Physical MAC addresses")}</dt>
                      <dd className="mt-0.5 font-mono" dir="ltr">{(agent.physicalMacAddresses.length ? agent.physicalMacAddresses : agent.macAddresses).join(", ") || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">{t("إصدار الـ Agent", "Agent version")}</dt>
                      <dd className="mt-0.5 font-mono" dir="ltr">{agent.agentVersion}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">{t("معرّف تثبيت الـ Agent", "Agent installation ID")}</dt>
                      <dd className="mt-0.5 font-mono text-xs" dir="ltr">{agent.installId}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">{t("نتيجة المطابقة", "Matching result")}</dt>
                      <dd className="mt-0.5">{t("يتطلب قرار المدير", "Requires administrator decision")}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-slate-500">{t("أجهزة مرتبطة محتملة", "Associated existing devices")}</dt>
                      <dd className="mt-0.5">
                        {agent.associatedDevices.length === 0 ? "—" : (
                          <ul className="space-y-0.5" dir="ltr">
                            {agent.associatedDevices.map((device) => (
                              <li key={device.id} className="text-xs">
                                {device.computerName} {device.linkedAsset ? `(${device.linkedAsset.assetCode})` : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    {agent.awaitingAgentCheckIn ? (
                      <p className="flex items-center gap-1.5 text-xs text-amber-800">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        {t("بانتظار أول اتصال موثّق من الـ Agent قبل السماح بالربط.", "Waiting for the Agent's first authenticated check-in before linking.")}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        {t("تم تأكيد الاتصال الموثّق للـ Agent.", "Authenticated Agent check-in verified.")}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={!canResolve || agent.awaitingAgentCheckIn}
                      onClick={() => openResolution(agent)}
                      className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                      {t("حل الهوية وربط الجهاز", "Resolve identity & link device")}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {!pendingLoading && pendingTotal > 0 && (
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
              <Pagination
                {...pendingPagination}
                onPage={pendingPagination.setPage}
                onPageSize={pendingPagination.setPageSize}
              />
            </div>
          )}
        </section>
      )}

      {tab === "history" && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <form
            onSubmit={(event) => { event.preventDefault(); setHistorySearch(historySearchInput); }}
            className="flex flex-wrap items-end gap-3"
          >
            <label className="min-w-[220px] flex-1 text-sm font-medium">
              {t("بحث في سجل الحلول", "Search resolution history")}
              <input
                type="search"
                value={historySearchInput}
                onChange={(event) => setHistorySearchInput(event.target.value)}
                maxLength={200}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
              />
            </label>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              {t("بحث", "Search")}
            </button>
          </form>

          {historyError && (
            <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              {historyError}
            </div>
          )}

          {historyLoading ? (
            <div className="mt-4"><Skeleton label={t("جارٍ تحميل سجل الحلول...", "Loading resolution history...")} /></div>
          ) : history.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title={t("لا يوجد سجل حلول بعد", "No resolution history yet")}
                description={t("ستظهر هنا عمليات الربط اليدوي التي نفذها المديرون.", "Manual reassociations performed by administrators will appear here.")}
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[980px] text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="p-3 text-start">{t("الوقت", "Resolved at")}</th>
                    <th scope="col" className="p-3 text-start">{t("المدير", "Administrator")}</th>
                    <th scope="col" className="p-3 text-start">{t("الوكيل الجديد", "New Agent")}</th>
                    <th scope="col" className="p-3 text-start">{t("الجهاز المحدد", "Selected Device")}</th>
                    <th scope="col" className="p-3 text-start">{t("الأصل", "TrackedAsset")}</th>
                    <th scope="col" className="p-3 text-start">{t("الوكلاء السابقون", "Previous Agents")}</th>
                    <th scope="col" className="p-3 text-start">{t("السبب", "Reason")}</th>
                    <th scope="col" className="p-3 text-start">{t("النتيجة", "Result")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {history.map((item) => (
                    <tr key={item.id} className="align-top hover:bg-slate-50">
                      <td className="p-3 whitespace-nowrap">{formatDate(item.resolvedAt, isEnglish)}</td>
                      <td className="p-3">
                        {item.admin ? (
                          <span>
                            {item.admin.fullName}
                            <span className="block text-xs text-slate-500" dir="ltr">@{item.admin.username}</span>
                          </span>
                        ) : "—"}
                      </td>
                      <td className="p-3">
                        {item.pendingAgent ? (
                          <span>
                            <span dir="ltr">{item.pendingAgent.computerName}</span>
                            <span className="block text-xs text-slate-500" dir="ltr">{item.pendingAgent.installId}</span>
                          </span>
                        ) : <span dir="ltr">{item.hardwareIdentifiers.agentComputerName as string || "—"}</span>}
                      </td>
                      <td className="p-3">
                        {item.selectedDevice ? (
                          <span>
                            <span dir="ltr">{item.selectedDevice.computerName}</span>
                            <span className="block text-xs text-slate-500" dir="ltr">{item.selectedDevice.id}</span>
                          </span>
                        ) : <span dir="ltr">{item.hardwareIdentifiers.deviceComputerName as string || "—"}</span>}
                      </td>
                      <td className="p-3" dir="ltr">{item.trackedAsset?.assetCode ?? item.trackedAssetId ?? "—"}</td>
                      <td className="p-3" dir="ltr">{item.previousAgentIds.length ? item.previousAgentIds.join(", ") : "—"}</td>
                      <td className="p-3 max-w-[260px] whitespace-pre-wrap break-words">{item.reason}</td>
                      <td className="p-3">
                        <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-semibold text-green-900">
                          {item.resolutionResult}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!historyLoading && historyTotal > 0 && (
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
              <Pagination
                {...historyPagination}
                onPage={historyPagination.setPage}
                onPageSize={historyPagination.setPageSize}
              />
            </div>
          )}
        </section>
      )}

      {selectedPending && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:p-6" role="presentation">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="resolution-dialog-title"
            className="my-4 w-full max-w-5xl rounded-xl bg-white p-4 shadow-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="resolution-dialog-title" className="text-xl font-semibold">
                  {t("حل هوية الجهاز", "Resolve device identity")}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {t(
                    "اختر الجهاز الفعلي الصحيح ثم أكد الربط. لن يتم إنشاء جهاز أو أصل جديد.",
                    "Select the correct existing physical Device, then confirm the association. No new Device or TrackedAsset is created.",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={closeResolution}
                aria-label={t("إغلاق", "Close")}
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {resolutionError && (
              <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                {resolutionError}
              </div>
            )}

            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <p className="font-semibold">{t("الـ Agent الجديد", "NEW AGENT")}</p>
                <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <div><dt className="text-xs text-amber-900">{t("اسم الجهاز", "Computer name")}</dt><dd className="font-mono" dir="ltr">{selectedPending.computerName}</dd></div>
                  <div><dt className="text-xs text-amber-900">{t("رقم BIOS", "BIOS serial")}</dt><dd className="font-mono" dir="ltr">{selectedPending.biosSerial || "—"}</dd></div>
                  <div><dt className="text-xs text-amber-900">{t("عناوين MAC", "MAC addresses")}</dt><dd className="font-mono text-xs" dir="ltr">{(selectedPending.physicalMacAddresses.length ? selectedPending.physicalMacAddresses : selectedPending.macAddresses).join(", ") || "—"}</dd></div>
                  <div><dt className="text-xs text-amber-900">{t("إصدار الـ Agent", "Agent version")}</dt><dd className="font-mono" dir="ltr">{selectedPending.agentVersion}</dd></div>
                  <div><dt className="text-xs text-amber-900">{t("سبب التعارض", "Conflict reason")}</dt><dd>{conflictReasonLabel(selectedPending.identityConflictReason, isEnglish)}</dd></div>
                  <div><dt className="text-xs text-amber-900">{t("معرّف التثبيت", "Installation ID")}</dt><dd className="font-mono text-xs" dir="ltr">{selectedPending.installId}</dd></div>
                </dl>
              </div>

              {!selectedCandidate ? (
                <div className="space-y-4">
                  <form
                    onSubmit={(event) => { event.preventDefault(); setCandidateSearch(candidateInput); }}
                    className="flex flex-wrap items-end gap-2"
                  >
                    <label className="min-w-[240px] flex-1 text-sm font-medium">
                      {t("ابحث عن الجهاز الحالي", "Search existing Device")}
                      <span className="block text-xs font-normal text-slate-500">
                        {t("اسم الجهاز، رقم الأصل، الرقم التسلسلي، BIOS، أو MAC", "Computer name, asset number, serial, BIOS or MAC")}
                      </span>
                      <input
                        type="search"
                        value={candidateInput}
                        onChange={(event) => setCandidateInput(event.target.value)}
                        maxLength={200}
                        className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
                      />
                    </label>
                    <button
                      type="submit"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <Search className="h-4 w-4" aria-hidden="true" />
                      {t("بحث", "Search")}
                    </button>
                  </form>

                  {candidatesError && (
                    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                      {candidatesError}
                    </div>
                  )}

                  {candidatesLoading ? (
                    <Skeleton label={t("جارٍ تحميل الأجهزة...", "Loading devices...")} />
                  ) : candidates.length === 0 ? (
                    <EmptyState
                      title={t("لا توجد أجهزة مطابقة", "No matching devices")}
                      description={t("جرّب البحث بالاسم أو رقم الأصل أو BIOS أو MAC.", "Try searching by name, asset number, BIOS or MAC.")}
                    />
                  ) : (
                    <div className="max-h-[45vh] space-y-2 overflow-y-auto pe-1">
                      {candidates.map((candidate) => (
                        <article key={candidate.deviceId} className="rounded-lg border border-slate-200 p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h3 className="font-semibold" dir="ltr">{candidate.deviceName}</h3>
                              <p className="text-xs text-slate-500">
                                {t("معرّف الجهاز", "Device ID")}: <span dir="ltr">{candidate.deviceId}</span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => { setSelectedCandidate(candidate); setResolutionConfirmed(false); setResolutionError(""); }}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white hover:bg-blue-800"
                            >
                              <Link2 className="h-4 w-4" aria-hidden="true" />
                              {t("اختيار هذا الجهاز", "Select this Device")}
                            </button>
                          </div>
                          <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                              <dt className="text-slate-500">{t("رقم BIOS المسجل", "Registered BIOS serial")}</dt>
                              <dd className="font-mono" dir="ltr">{candidate.biosSerial || "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">{t("عناوين MAC المسجلة", "Registered MAC addresses")}</dt>
                              <dd className="font-mono break-words" dir="ltr">{candidate.macAddresses.join(", ") || "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">{t("رقم الأصل", "Asset number")}</dt>
                              <dd className="font-mono" dir="ltr">{candidate.assetNumber || "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">{t("الأصل المرتبط", "Linked TrackedAsset")}</dt>
                              <dd dir="ltr">{candidate.linkedAsset ? `${candidate.linkedAsset.assetCode} — ${candidate.linkedAsset.modelName}` : "—"}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">{t("حالة الـ Agent الحالي", "Current Agent status")}</dt>
                              <dd>
                                {candidate.currentAgent
                                  ? `${candidate.currentAgent.computerName} · ${candidate.currentAgent.agentVersion} · ${t("متصل", "online")}`
                                  : t("لا يوجد Agent متصل حاليًا", "No online Agent")}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">{t("سجل تثبيتات الـ Agent", "Agent installation history")}</dt>
                              <dd className="font-mono text-[11px]" dir="ltr">
                                {candidate.agentHistory.length === 0
                                  ? "—"
                                  : candidate.agentHistory.map((agent) => `${agent.installId.slice(0, 8)}·${agent.agentVersion}${agent.online ? "·online" : ""}`).join(" | ")}
                              </dd>
                            </div>
                          </dl>
                        </article>
                      ))}
                    </div>
                  )}

                  {!candidatesLoading && candidatesTotal > 0 && (
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <Pagination
                        {...candidatePagination}
                        onPage={candidatePagination.setPage}
                        onPageSize={candidatePagination.setPageSize}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 p-3 text-sm">
                    <p className="font-semibold text-slate-800">{t("الجهاز الحالي المحدد", "EXISTING DEVICE")}</p>
                    <dl className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      <div><dt className="text-xs text-slate-500">{t("اسم الجهاز", "Device name")}</dt><dd className="font-mono" dir="ltr">{selectedCandidate.deviceName}</dd></div>
                      <div><dt className="text-xs text-slate-500">{t("معرّف الجهاز", "Device ID")}</dt><dd className="font-mono text-xs" dir="ltr">{selectedCandidate.deviceId}</dd></div>
                      <div><dt className="text-xs text-slate-500">{t("الرقم التسلسلي المسجل", "Registered serial")}</dt><dd className="font-mono" dir="ltr">{selectedCandidate.biosSerial || "—"}</dd></div>
                      <div><dt className="text-xs text-slate-500">{t("عناوين MAC المسجلة", "Registered MAC addresses")}</dt><dd className="font-mono text-xs" dir="ltr">{selectedCandidate.macAddresses.join(", ") || "—"}</dd></div>
                      <div><dt className="text-xs text-slate-500">{t("معرّف الأصل", "TrackedAsset ID")}</dt><dd className="font-mono text-xs" dir="ltr">{selectedCandidate.linkedAsset?.id ?? "—"}</dd></div>
                      <div><dt className="text-xs text-slate-500">{t("رقم الأصل", "Asset number")}</dt><dd className="font-mono" dir="ltr">{selectedCandidate.assetNumber || "—"}</dd></div>
                      <div><dt className="text-xs text-slate-500">{t("حالة الـ Agent الحالية", "Existing Agent status")}</dt><dd>{selectedCandidate.currentAgent ? `${selectedCandidate.currentAgent.computerName} · ${selectedCandidate.currentAgent.agentVersion} (${t("متصل", "online")})` : t("لا يوجد Agent متصل حاليًا", "No online Agent")}</dd></div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs text-slate-500">{t("سجل تثبيتات الـ Agent", "Previous Agent installations")}</dt>
                        <dd className="font-mono text-xs" dir="ltr">
                          {selectedCandidate.agentHistory.length === 0 ? "—" : selectedCandidate.agentHistory.map((agent) => `${agent.computerName} · ${agent.agentVersion} · ${agent.installId}`).join(" | ")}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {comparison && comparison.differs && (
                    <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="font-semibold">
                          {t("تحذير: معرّفات العتاد لا تتطابق بين الـ Agent الجديد والجهاز المحدد.", "Warning: hardware identifiers differ between the new Agent and the selected Device.")}
                        </p>
                        <p className="text-xs">
                          BIOS: <span dir="ltr">{comparison.pendingBios || "—"}</span> ↔ <span dir="ltr">{comparison.candidateBios || "—"}</span>
                        </p>
                        <p className="text-xs">
                          MAC: <span dir="ltr">{comparison.pendingMacs.join(", ") || "—"}</span> ↔ <span dir="ltr">{comparison.candidateMacs.join(", ") || "—"}</span>
                        </p>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-sm font-medium">
                      {t("سبب الحل (إلزامي)", "Mandatory resolution reason")}
                      <textarea
                        required
                        value={resolutionReason}
                        onChange={(event) => setResolutionReason(event.target.value)}
                        maxLength={1000}
                        rows={3}
                        placeholder={t("مثال: تم تهيئة الويندوز وإعادة تثبيت الـ Agent على نفس الجهاز.", "Example: Windows was formatted and the Agent reinstalled on the same physical device.")}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
                      />
                    </label>
                  </div>

                  <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                    <input
                      type="checkbox"
                      checked={resolutionConfirmed}
                      onChange={(event) => setResolutionConfirmed(event.target.checked)}
                      className="mt-0.5 h-4 w-4"
                    />
                    <span>
                      {t(
                        "أؤكد أن هذا الـ Agent الجديد ينتمي إلى الجهاز الفعلي المحدد.",
                        "I confirm that this new Agent belongs to the selected existing physical Device.",
                      )}
                    </span>
                  </label>

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => { setSelectedCandidate(null); setResolutionConfirmed(false); setResolutionError(""); }}
                      className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-800 hover:bg-slate-50"
                    >
                      {t("رجوع لاختيار جهاز آخر", "Back to device search")}
                    </button>
                    <button
                      type="button"
                      onClick={closeResolution}
                      className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-800 hover:bg-slate-50"
                    >
                      {t("إلغاء", "Cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void submitResolution()}
                      disabled={resolutionBusy || !resolutionConfirmed || resolutionReason.trim().length < 3}
                      className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      {resolutionBusy
                        ? t("جارٍ الربط...", "Linking...")
                        : t("تأكيد وربط الـ Agent بالجهاز", "Confirm and link Agent to Device")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
