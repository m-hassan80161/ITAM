import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import axios from "axios";
import { ArrowLeft, Pencil, Power, Search, Trash2 } from "lucide-react";
import {
  inventoryApi,
  softwareComplianceApi,
  type SoftwareComplianceState,
  type SoftwareExemptionRow,
  type SoftwarePolicyDetail,
  type SoftwarePolicyDeviceRow,
  type SoftwarePolicyHistoryRow,
} from "../lib/api";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FormField,
  PageHeader,
  Skeleton,
} from "../components/Ui";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { SoftwareComplianceBadge } from "../components/software/SoftwareComplianceBadge";
import { SoftwarePolicyDialog } from "../components/software/SoftwarePolicyDialog";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import {
  comparisonModeLabel,
  complianceReasonLabel,
  criticalityBadgeClass,
  criticalityLabel,
  describePolicyChange,
  formatCompliancePercent,
  scopeModeLabel,
} from "../lib/softwareComplianceHelpers";

const DEVICE_STATES: SoftwareComplianceState[] = ["CRITICAL", "ERROR", "UNKNOWN", "COMPLIANT", "EXEMPT"];

const EMPTY_CATEGORIES: string[] = [];
const EMPTY_BRANCHES: string[] = [];
const EMPTY_DEVICE_IDS: string[] = [];
const EMPTY_ALIASES: Array<{ id: string; name: string; publisher: string | null }> = [];

function formatDate(value: string | null, isEnglish: boolean) {
  return value ? new Date(value).toLocaleString(isEnglish ? "en-GB" : "ar-EG") : "—";
}

export function SoftwareComplianceDetail() {
  const { id } = useParams<{ id: string }>();
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => (isEnglish ? english : arabic);
  const { hasPermission } = usePermissions();
  const canUpdate = hasPermission("software.policies.update");
  const canDisable = hasPermission("software.policies.disable");

  const [detail, setDetail] = useState<SoftwarePolicyDetail | null>(null);
  const [devicesData, setDevicesData] = useState<SoftwarePolicyDeviceRow[]>([]);
  const [deviceTotal, setDeviceTotal] = useState(0);
  const [deviceState, setDeviceState] = useState<SoftwareComplianceState | "">("");
  const [deviceSearchApplied, setDeviceSearchApplied] = useState("");
  const [deviceSearchDraft, setDeviceSearchDraft] = useState("");
  const [historyRows, setHistoryRows] = useState<SoftwarePolicyHistoryRow[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{ open: boolean; nextActive: boolean }>({ open: false, nextActive: false });
  const [busy, setBusy] = useState(false);
  const [exemptionToRemove, setExemptionToRemove] = useState<SoftwareExemptionRow | null>(null);
  const [exemptionDevice, setExemptionDevice] = useState<{ id: string; computerName: string } | null>(null);
  const [exemptionSearch, setExemptionSearch] = useState("");
  const [exemptionResults, setExemptionResults] = useState<Array<{ id: string; computerName: string }>>([]);
  const [exemptionReason, setExemptionReason] = useState("");
  const [exemptionExpiry, setExemptionExpiry] = useState("");

  const devicePagination = usePagination<SoftwarePolicyDeviceRow>([], {
    storageKey: "software-compliance-policy-devices",
    defaultSize: 10,
    serverSide: true,
    total: deviceTotal,
    queryKey: "devices",
    resetKey: `${deviceState}|${deviceSearchApplied}`,
  });
  const historyPagination = usePagination<SoftwarePolicyHistoryRow>([], {
    storageKey: "software-compliance-policy-history",
    defaultSize: 10,
    serverSide: true,
    total: historyTotal,
    queryKey: "history",
  });
  const exemptions = detail?.exemptions ?? [];
  const exemptionPagination = usePagination<SoftwareExemptionRow>(exemptions, {
    storageKey: "software-compliance-policy-exemptions",
    defaultSize: 10,
    queryKey: "exemptions",
  });

  // Stable dialog props: `detail.policy` keeps its identity between re-renders of
  // the same fetched detail, so unrelated state changes cannot restart the dialog.
  const editDialogDefaults = useMemo(() => {
    const current = detail?.policy ?? null;
    return {
      categories: current?.category ? [current.category] : EMPTY_CATEGORIES,
      branches: current?.branches ?? EMPTY_BRANCHES,
      deviceIds: current?.devices ?? EMPTY_DEVICE_IDS,
      aliases: current?.aliases ?? EMPTY_ALIASES,
    };
  }, [detail?.policy]);

  const loadAll = useCallback(async () => {
    if (!id) return;
    setError("");
    try {
      const { data } = await softwareComplianceApi.policyDetail(id);
      setDetail(data);
    } catch (loadError) {
      setError(
        axios.isAxiosError(loadError) && loadError.response?.status === 404
          ? t("سياسة البرنامج غير موجودة.", "The software policy was not found.")
          : t("تعذر تحميل سياسة البرنامج.", "Unable to load the software policy."),
      );
    }
  }, [id, isEnglish]);

  const loadDevices = useCallback(async () => {
    if (!id) return;
    try {
      const { data } = await softwareComplianceApi.policyDevices(id, {
        state: deviceState || undefined,
        search: deviceSearchApplied || undefined,
        page: devicePagination.page,
        pageSize: devicePagination.pageSize,
      });
      setDevicesData(data.data);
      setDeviceTotal(data.pagination.total);
    } catch {
      setActionError(t("تعذر تحميل حالة الأجهزة.", "Unable to load device compliance."));
    }
  }, [id, deviceState, deviceSearchApplied, devicePagination.page, devicePagination.pageSize, isEnglish]);

  const loadHistory = useCallback(async () => {
    if (!id) return;
    try {
      const { data } = await softwareComplianceApi.policyHistory(id, {
        page: historyPagination.page,
        pageSize: historyPagination.pageSize,
      });
      setHistoryRows(data.data);
      setHistoryTotal(data.pagination.total);
    } catch {
      setHistoryRows([]);
      setHistoryTotal(0);
    }
  }, [id, historyPagination.page, historyPagination.pageSize]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadAll().finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAll, retry]);

  useEffect(() => { void loadDevices(); }, [loadDevices]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const refresh = () => setRetry((current) => current + 1);

  const changeStatus = async () => {
    if (!id || !detail) return;
    setBusy(true);
    setActionError("");
    setMessage("");
    try {
      await softwareComplianceApi.setPolicyStatus(id, confirmState.nextActive);
      setMessage(
        confirmState.nextActive
          ? t("تم تفعيل السياسة وإعادة احتساب التوافق.", "Policy enabled and compliance recalculated.")
          : t("تم تعطيل السياسة. لم يتم حذف أي بيانات جرد.", "Policy disabled. No inventory data was deleted."),
      );
      setConfirmState({ open: false, nextActive: false });
      refresh();
      void loadDevices();
      void loadHistory();
    } catch (statusError) {
      const status = axios.isAxiosError(statusError) ? statusError.response?.status : undefined;
      setActionError(
        status === 403
          ? t("لا تملك صلاحية تغيير حالة السياسة.", "You are not allowed to change the policy status.")
          : t("تعذر تحديث حالة السياسة.", "Unable to update the policy status."),
      );
    } finally {
      setBusy(false);
    }
  };

  const searchExemptionDevices = async () => {
    const term = exemptionSearch.trim();
    if (!term) return;
    try {
      const { data } = await inventoryApi.list(0, 8, "", term);
      setExemptionResults(data.data.map((device) => ({ id: device.id, computerName: device.computerName })));
    } catch {
      setActionError(t("تعذر البحث في الأجهزة.", "Unable to search devices."));
    }
  };

  const addExemption = async () => {
    if (!id || !exemptionDevice) {
      setActionError(t("اختر جهازًا أولًا.", "Select a device first."));
      return;
    }
    if (exemptionReason.trim().length < 3) {
      setActionError(t("سبب الاستثناء مطلوب.", "An exemption reason is required."));
      return;
    }
    setBusy(true);
    setActionError("");
    try {
      await softwareComplianceApi.addExemption(id, {
        deviceId: exemptionDevice.id,
        reason: exemptionReason.trim(),
        ...(exemptionExpiry ? { expiresAt: new Date(exemptionExpiry).toISOString() } : {}),
      });
      setMessage(t("تمت إضافة استثناء معتمد للجهاز.", "Device exemption added."));
      setExemptionDevice(null);
      setExemptionReason("");
      setExemptionExpiry("");
      setExemptionSearch("");
      setExemptionResults([]);
      refresh();
      void loadDevices();
      void loadHistory();
    } catch (exemptionError) {
      const status = axios.isAxiosError(exemptionError) ? exemptionError.response?.status : undefined;
      setActionError(
        status === 409
          ? t("هذا الجهاز لديه استثناء لهذه السياسة بالفعل.", "This device already has an exemption for this policy.")
          : t("تعذر إضافة الاستثناء.", "Unable to add the exemption."),
      );
    } finally {
      setBusy(false);
    }
  };

  const removeExemption = async () => {
    if (!id || !exemptionToRemove) return;
    setBusy(true);
    setActionError("");
    try {
      await softwareComplianceApi.removeExemption(id, exemptionToRemove.id);
      setMessage(t("تمت إزالة الاستثناء.", "Exemption removed."));
      setExemptionToRemove(null);
      refresh();
      void loadDevices();
      void loadHistory();
    } catch {
      setActionError(t("تعذر إزالة الاستثناء.", "Unable to remove the exemption."));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6">
        <div className="ui-card p-4 sm:p-5"><Skeleton label={t("جارٍ تحميل سياسة البرنامج...", "Loading the software policy...")} /></div>
      </div>
    );
  }
  if (error && !detail) {
    return (
      <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6">
        <ErrorState description={error} onRetry={refresh} />
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-5 lg:p-6">
        <ErrorState description={t("سياسة البرنامج غير موجودة.", "The software policy was not found.")} />
      </div>
    );
  }

  const policy = detail.policy;
  const cards = [
    { key: "scope", label: t("الأجهزة ضمن النطاق", "Devices in scope"), value: detail.scopeDeviceCount, tone: "text-slate-900" },
    { key: "installed", label: t("أجهزة لديها البرنامج", "Devices with the software"), value: detail.installedDevices, tone: "text-slate-900" },
    { key: "compliant", label: t("متوافق", "Compliant"), value: detail.counts.compliant, tone: "text-green-700" },
    { key: "critical", label: t("مفقود (حرج)", "Missing (critical)"), value: detail.counts.critical, tone: "text-red-700" },
    { key: "outdated", label: t("يتطلب تحديثًا", "Update required"), value: detail.counts.outdated, tone: "text-orange-700" },
    { key: "unknown", label: t("غير معروف", "Unknown"), value: detail.counts.unknown, tone: "text-slate-700" },
    { key: "exempt", label: t("مستثنى", "Exempt"), value: detail.counts.exempt, tone: "text-slate-700" },
    { key: "percent", label: t("نسبة التوافق", "Compliance"), value: formatCompliancePercent(detail.compliancePercent, isEnglish), tone: "text-blue-700" },
  ];

  return (
    <div className="mx-auto w-full max-w-screen-2xl space-y-5 p-3 sm:p-5 lg:p-6">
      <Link to="/software/compliance" className="inline-flex min-h-10 items-center gap-2 rounded px-2 text-sm text-blue-700 hover:bg-blue-50">
        <ArrowLeft className={`h-4 w-4 ${isEnglish ? "" : "rotate-180"}`} aria-hidden="true" />
        {t("العودة إلى إدارة توافق البرامج", "Back to software compliance")}
      </Link>

      <PageHeader
        title={policy.name}
        description={[policy.publisher, policy.category].filter(Boolean).join(" · ") || t("سياسة برنامج", "Software policy")}
        actions={
          <div className="flex flex-wrap gap-2">
            {!policy.isActive && (
              <span className="inline-flex min-h-11 items-center rounded-lg bg-slate-200 px-3 text-sm font-semibold text-slate-800">
                {t("معطّلة", "Disabled")}
              </span>
            )}
            {canUpdate && (
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
                {t("تعديل السياسة", "Edit policy")}
              </Button>
            )}
            {canDisable && (
              <Button
                variant={policy.isActive ? "danger" : "success"}
                onClick={() => setConfirmState({ open: true, nextActive: !policy.isActive })}
              >
                <Power className="h-4 w-4" aria-hidden="true" />
                {policy.isActive ? t("تعطيل السياسة", "Disable policy") : t("تفعيل السياسة", "Enable policy")}
              </Button>
            )}
          </div>
        }
      />

      {message && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-900">{message}</p>}
      {actionError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{actionError}</p>}
      {!policy.isActive && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          {t(
            "هذه السياسة معطّلة، لذلك لا تُحتسب ضمن التوافق النشط. بيانات الجرد لم تُحذف.",
            "This policy is disabled, so it is excluded from active compliance. Inventory data has not been deleted.",
          )}
        </p>
      )}

      <section className="ui-card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${criticalityBadgeClass(policy.criticality)}`}>
            {t("الأهمية", "Criticality")}: {criticalityLabel(policy.criticality, isEnglish)}
          </span>
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {policy.isMandatory ? t("إلزامي", "Mandatory") : t("اختياري", "Optional")}
          </span>
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {scopeModeLabel(policy.scopeMode, isEnglish)}
          </span>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
          <div><dt className="text-slate-500">{t("الإصدار المعتمد", "Approved version")}</dt><dd className="font-semibold" dir="ltr">{policy.approvedVersion ?? "—"}</dd></div>
          <div><dt className="text-slate-500">{t("الحد الأدنى المقبول", "Minimum acceptable version")}</dt><dd className="font-semibold" dir="ltr">{policy.minimumVersion ?? "—"}</dd></div>
          <div><dt className="text-slate-500">{t("طريقة المقارنة", "Comparison mode")}</dt><dd className="font-semibold">{comparisonModeLabel(policy.comparisonMode, isEnglish)}</dd></div>
          <div><dt className="text-slate-500">{t("أسماء بديلة", "Matching aliases")}</dt><dd className="font-semibold">{policy.aliases.length ? policy.aliases.map((alias) => alias.name).join(", ") : "—"}</dd></div>
          <div><dt className="text-slate-500">{t("فروع مستهدفة", "Target branches")}</dt><dd className="font-semibold">{policy.branches.length ? policy.branches.join(", ") : "—"}</dd></div>
          <div><dt className="text-slate-500">{t("آخر تحديث", "Last updated")}</dt><dd className="font-semibold" dir="ltr">{formatDate(policy.updatedAt, isEnglish)}</dd></div>
        </dl>
        {policy.description && <p className="text-sm text-slate-700">{policy.description}</p>}
        <p className="text-xs text-slate-500">
          {t(
            `تُحتسب النتائج من آخر جرد عند كل عرض، والجرد الأقدم من ${detail.staleAfterHours} ساعة يُصنّف غير معروف.`,
            `Results are derived from the latest inventory on every request; inventory older than ${detail.staleAfterHours} hours is reported as unknown.`,
          )}
        </p>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <article key={card.key} className="ui-card p-4">
            <p className="text-sm text-slate-600">{card.label}</p>
            <p className={`text-2xl font-bold ${card.tone}`} dir="ltr">{card.value}</p>
          </article>
        ))}
      </div>


      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{t("حالة الأجهزة", "Device-level status")}</h2>
            <p className="text-sm text-slate-600">
              {t("حرج = البرنامج الإلزامي غير مثبت، ويتطلب تحديثًا = الإصدار أقدم من المعتمد.", "Critical = mandatory software missing, update required = installed version is older than approved.")}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">{t("الحالة", "Status")}</span>
              <select
                value={deviceState}
                onChange={(event) => {
                  setDeviceState(event.target.value as SoftwareComplianceState | "");
                  devicePagination.setPage(1);
                }}
                className="min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-sm"
              >
                <option value="">{t("كل الحالات", "All states")}</option>
                {DEVICE_STATES.map((state) => (
                  <option key={state} value={state}>
                    {state === "COMPLIANT" ? t("متوافق", "Compliant")
                      : state === "CRITICAL" ? t("حرج", "Critical")
                        : state === "ERROR" ? t("يتطلب تحديثًا", "Update required")
                          : state === "UNKNOWN" ? t("غير معروف", "Unknown")
                            : t("مستثنى", "Exempt")}
                  </option>
                ))}
              </select>
            </label>
            <label className="relative block">
              <Search className="ui-inline-start-icon h-4 w-4 text-slate-400" />
              <input
                value={deviceSearchDraft}
                onChange={(event) => setDeviceSearchDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    setDeviceSearchApplied(deviceSearchDraft.trim());
                    devicePagination.setPage(1);
                  }
                }}
                placeholder={t("ابحث باسم الجهاز", "Search device")}
                aria-label={t("ابحث باسم الجهاز", "Search device")}
                className="ui-input-with-inline-icon min-h-11 w-56 rounded-lg border border-slate-300 bg-white py-2 text-start text-sm"
              />
            </label>
            <Button
              variant="secondary"
              onClick={() => {
                setDeviceSearchApplied(deviceSearchDraft.trim());
                devicePagination.setPage(1);
              }}
            >
              {t("بحث", "Search")}
            </Button>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            {devicesData.length === 0 ? (
              <EmptyState title={t("لا توجد أجهزة مطابقة", "No matching devices")} />
            ) : (
              <ResizableTable storageKey="software-compliance-policy-devices" className="w-full min-w-[860px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t("الجهاز", "Device")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المثبت", "Installed version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإصدار المطلوب", "Required version")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الحالة", "Status")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("آخر جرد", "Last inventory")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {devicesData.map((row) => (
                    <tr key={row.deviceId} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/devices/${row.deviceId}`} className="font-semibold text-blue-700 hover:underline" dir="ltr">
                          {row.computerName}
                        </Link>
                        <p className="text-xs text-slate-500">{row.branch ?? "—"}</p>
                      </td>
                      <td className="px-4 py-3" dir="ltr">{row.installedVersion ?? "—"}</td>
                      <td className="px-4 py-3" dir="ltr">{row.requiredVersion ?? "—"}</td>
                      <td className="px-4 py-3">
                        <SoftwareComplianceBadge state={row.state} />
                        <p className="mt-1 text-xs text-slate-500">{complianceReasonLabel(row.reason, isEnglish)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600" dir="ltr">{formatDate(row.lastInventoryAt, isEnglish)}</td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            )}
          </div>
          <Pagination
            page={devicePagination.page}
            pageCount={devicePagination.pageCount}
            pageSize={devicePagination.pageSize}
            total={deviceTotal}
            from={devicePagination.from}
            to={devicePagination.to}
            onPage={devicePagination.setPage}
            onPageSize={devicePagination.setPageSize}
            sizes={[10, 20, 30, 50]}
          />
        </div>
      </section>


      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">{t("سجل تغييرات السياسة", "Policy change history")}</h2>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            {historyRows.length === 0 ? (
              <EmptyState title={t("لا يوجد سجل تغييرات بعد", "No change history yet")} />
            ) : (
              <ResizableTable storageKey="software-compliance-policy-history" className="w-full min-w-[820px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t("التاريخ", "Date")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("الإجراء", "Action")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("المستخدم", "User")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("التغييرات", "Changes")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyRows.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-4 py-3 text-xs text-slate-600" dir="ltr">{formatDate(entry.createdAt, isEnglish)}</td>
                      <td className="px-4 py-3 font-medium">{entry.action}</td>
                      <td className="px-4 py-3 text-sm">{entry.actor?.fullName ?? "—"}</td>
                      <td className="px-4 py-3">
                        <ul className="space-y-1 text-xs text-slate-700">
                          {Object.entries(entry.changes ?? {}).map(([key, value]) => (
                            <li key={key} dir="ltr" className="text-start">
                              {describePolicyChange(key, value?.previous, value?.next, isEnglish)}
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            )}
          </div>
          <Pagination
            page={historyPagination.page}
            pageCount={historyPagination.pageCount}
            pageSize={historyPagination.pageSize}
            total={historyTotal}
            from={historyPagination.from}
            to={historyPagination.to}
            onPage={historyPagination.setPage}
            onPageSize={historyPagination.setPageSize}
            sizes={[10, 20, 30, 50]}
          />
        </div>
      </section>


      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">{t("استثناءات معتمدة", "Approved exemptions")}</h2>
        <p className="text-sm text-slate-600">
          {t(
            "الاستثناء المعتمد يستبعد الجهاز من الاحتساب دون تغيير بيانات الجرد.",
            "An approved exemption excludes the device from evaluation without changing inventory data.",
          )}
        </p>

        {canUpdate && (
          <div className="ui-card space-y-3 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField
                label={t("الجهاز", "Device")}
                htmlFor="exemption-device"
                hint={exemptionDevice ? exemptionDevice.computerName : t("ابحث واختر جهازًا", "Search and select a device")}
              >
                <div className="flex gap-2">
                  <input
                    id="exemption-device"
                    value={exemptionSearch}
                    onChange={(event) => setExemptionSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void searchExemptionDevices();
                      }
                    }}
                    placeholder={t("اسم الجهاز", "Device name")}
                    className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <Button variant="secondary" onClick={() => void searchExemptionDevices()}>
                    <Search className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </FormField>
              <FormField label={t("ينتهي في (اختياري)", "Expires at (optional)")} htmlFor="exemption-expiry">
                <input
                  id="exemption-expiry"
                  type="date"
                  value={exemptionExpiry}
                  onChange={(event) => setExemptionExpiry(event.target.value)}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </FormField>
            </div>
            {exemptionResults.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-slate-200 p-2">
                {exemptionResults.map((device) => (
                  <li key={device.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setExemptionDevice(device);
                        setExemptionResults([]);
                        setExemptionSearch(device.computerName);
                      }}
                      className="w-full rounded px-2 py-1.5 text-start text-sm hover:bg-slate-50"
                      dir="ltr"
                    >
                      {device.computerName}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <FormField label={t("سبب الاستثناء", "Exemption reason")} htmlFor="exemption-reason" required>
              <input
                id="exemption-reason"
                value={exemptionReason}
                onChange={(event) => setExemptionReason(event.target.value)}
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </FormField>
            <div className="flex justify-end">
              <Button variant="primary" loading={busy} onClick={() => void addExemption()}>
                {t("إضافة استثناء", "Add exemption")}
              </Button>
            </div>
          </div>
        )}


        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            {exemptions.length === 0 ? (
              <EmptyState title={t("لا توجد استثناءات", "No exemptions")} />
            ) : (
              <ResizableTable storageKey="software-compliance-policy-exemptions" className="w-full min-w-[720px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start">{t("الجهاز", "Device")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("السبب", "Reason")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("ينتهي في", "Expires")}</th>
                    <th scope="col" className="px-4 py-3 text-start">{t("إجراء", "Action")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {exemptionPagination.pageItems.map((exemption) => (
                    <tr key={exemption.id}>
                      <td className="px-4 py-3">
                        <Link to={`/devices/${exemption.deviceId}`} className="font-medium text-blue-700 hover:underline" dir="ltr">
                          {exemption.computerName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-sm">{exemption.reason}</td>
                      <td className="px-4 py-3 text-xs text-slate-600" dir="ltr">{formatDate(exemption.expiresAt, isEnglish)}</td>
                      <td className="px-4 py-3">
                        {canUpdate && (
                          <Button variant="quiet-danger" onClick={() => setExemptionToRemove(exemption)}>
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            {t("إزالة", "Remove")}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResizableTable>
            )}
          </div>
          <Pagination
            page={exemptionPagination.page}
            pageCount={exemptionPagination.pageCount}
            pageSize={exemptionPagination.pageSize}
            total={exemptionPagination.total}
            from={exemptionPagination.from}
            to={exemptionPagination.to}
            onPage={exemptionPagination.setPage}
            onPageSize={exemptionPagination.setPageSize}
            sizes={[10, 20, 30, 50]}
          />
        </div>
      </section>

      <SoftwarePolicyDialog
        open={editOpen}
        policy={policy}
        categories={editDialogDefaults.categories}
        initialBranches={editDialogDefaults.branches}
        initialDeviceIds={editDialogDefaults.deviceIds}
        initialAliases={editDialogDefaults.aliases}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          setMessage(t("تم حفظ سياسة البرنامج وإعادة احتساب التوافق.", "Software policy saved and compliance recalculated."));
          refresh();
          void loadDevices();
          void loadHistory();
        }}
      />

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.nextActive ? t("تفعيل السياسة", "Enable policy") : t("تعطيل السياسة", "Disable policy")}
        description={
          confirmState.nextActive
            ? t("ستُحتسب هذه السياسة ضمن التوافق النشط مرة أخرى.", "This policy will be included in active compliance again.")
            : t(
              "لن تُحتسب السياسة ضمن التوافق، وستبقى بيانات الجرد والسياسات كما هي.",
              "The policy will no longer count towards compliance. Inventory and policy data are preserved.",
            )
        }
        confirmLabel={confirmState.nextActive ? t("تفعيل", "Enable") : t("تعطيل", "Disable")}
        busy={busy}
        onConfirm={() => void changeStatus()}
        onCancel={() => setConfirmState({ open: false, nextActive: false })}
      />

      <ConfirmDialog
        open={Boolean(exemptionToRemove)}
        title={t("إزالة الاستثناء", "Remove exemption")}
        description={t(
          "سيصبح الجهاز خاضعًا للسياسة مرة أخرى. لا يتم حذف أي بيانات جرد.",
          "The device will be evaluated by the policy again. No inventory data is deleted.",
        )}
        confirmLabel={t("إزالة", "Remove")}
        busy={busy}
        onConfirm={() => void removeExemption()}
        onCancel={() => setExemptionToRemove(null)}
      />
    </div>
  );
}

