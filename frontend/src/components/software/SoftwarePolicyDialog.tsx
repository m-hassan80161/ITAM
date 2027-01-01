import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { Plus, Search, Trash2, X } from "lucide-react";
import {
  inventoryApi,
  softwareComplianceApi,
  type SoftwareCriticality,
  type SoftwarePolicySummary,
  type SoftwareScopeMode,
  type SoftwareVersionComparisonMode,
} from "../../lib/api";
import { useLanguage } from "../../lib/locale";
import { Button, FormField, Modal } from "../Ui";
import {
  addAliasRow,
  addBranchTarget,
  addDeviceTarget,
  buildPolicyPayload,
  createPolicyFormState,
  policyFormResetKey,
  removeAliasRow,
  removeBranchTarget,
  removeDeviceTarget,
  shouldInitializePolicyForm,
  updateAliasRow,
  validatePolicyForm,
  type SoftwarePolicyAliasForm,
  type SoftwarePolicyDeviceTarget,
} from "./softwarePolicyForm";

interface SoftwarePolicyDialogProps {
  open: boolean;
  /** `null` creates a new policy; an existing summary edits it. */
  policy: SoftwarePolicySummary | null;
  categories: string[];
  initialBranches?: string[];
  initialDeviceIds?: string[];
  initialDeviceNames?: Record<string, string>;
  initialAliases?: Array<{ name: string; publisher?: string | null }>;
  onClose: () => void;
  onSaved: (policy: SoftwarePolicySummary) => void;
}

type DeviceTarget = SoftwarePolicyDeviceTarget;

const inputClass =
  "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function SoftwarePolicyDialog({
  open,
  policy,
  categories,
  initialBranches,
  initialDeviceIds,
  initialDeviceNames,
  initialAliases,
  onClose,
  onSaved,
}: SoftwarePolicyDialogProps) {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => (isEnglish ? english : arabic);

  const [name, setName] = useState("");
  const [publisher, setPublisher] = useState("");
  const [category, setCategory] = useState("");
  const [approvedVersion, setApprovedVersion] = useState("");
  const [minimumVersion, setMinimumVersion] = useState("");
  const [comparisonMode, setComparisonMode] = useState<SoftwareVersionComparisonMode>("MINIMUM_VERSION");
  const [criticality, setCriticality] = useState<SoftwareCriticality>("MEDIUM");
  const [isMandatory, setIsMandatory] = useState(true);
  const [scopeMode, setScopeMode] = useState<SoftwareScopeMode>("ALL_DEVICES");
  const [description, setDescription] = useState("");
  const [aliases, setAliases] = useState<SoftwarePolicyAliasForm[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const [branchDraft, setBranchDraft] = useState("");
  const [devices, setDevices] = useState<DeviceTarget[]>([]);
  const [deviceSearch, setDeviceSearch] = useState("");
  const [deviceResults, setDeviceResults] = useState<DeviceTarget[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const policyId = policy?.id ?? null;
  const resetKey = policyFormResetKey(open, policyId);

  // Latest scope/alias targets, held in a ref so the initialisation effect can
  // read fresh values without listing array/object props as dependencies. Those
  // dependencies were the bug: the defaults (`= []`, `= {}`) and the arrays
  // created by the parent changed identity on every render, so the effect ran
  // after every render and reset every field while the user was typing.
  const initialTargetsRef = useRef({
    branches: initialBranches,
    deviceIds: initialDeviceIds,
    deviceNames: initialDeviceNames,
    aliases: initialAliases,
  });
  initialTargetsRef.current = {
    branches: initialBranches,
    deviceIds: initialDeviceIds,
    deviceNames: initialDeviceNames,
    aliases: initialAliases,
  };
  const initialisedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!shouldInitializePolicyForm(initialisedKeyRef.current, resetKey)) return;
    initialisedKeyRef.current = resetKey;
    if (!open) return;

    const initial = createPolicyFormState(policy, initialTargetsRef.current);
    setName(initial.name);
    setPublisher(initial.publisher);
    setCategory(initial.category);
    setApprovedVersion(initial.approvedVersion);
    setMinimumVersion(initial.minimumVersion);
    setComparisonMode(initial.comparisonMode);
    setCriticality(initial.criticality);
    setIsMandatory(initial.isMandatory);
    setScopeMode(initial.scopeMode);
    setDescription(initial.description);
    setAliases(initial.aliases);
    setBranches(initial.branches);
    setDevices(initial.devices);
    setBranchDraft("");
    setDeviceSearch("");
    setDeviceResults([]);
    setError("");
    setSaving(false);
    setSearching(false);
    // `policy` and the initial* arrays are intentionally absent from the
    // dependency list: `resetKey` already encodes "dialog opened for policy X",
    // so a detail refetch or a new array identity must never reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resetKey]);

  const addBranch = () => {
    setBranches((current) => addBranchTarget(current, branchDraft));
    setBranchDraft("");
  };

  const searchDevices = async () => {
    const term = deviceSearch.trim();
    if (!term) return;
    setSearching(true);
    setError("");
    try {
      const { data } = await inventoryApi.list(0, 8, "", term);
      setDeviceResults(
        data.data.map((device) => ({
          id: device.id,
          computerName: device.computerName,
          branch: device.branch ?? null,
        })),
      );
    } catch {
      setError(t("تعذر البحث في الأجهزة.", "Unable to search devices."));
    } finally {
      setSearching(false);
    }
  };

  const submit = async () => {
    setError("");
    const formState = {
      name,
      publisher,
      category,
      approvedVersion,
      minimumVersion,
      comparisonMode,
      criticality,
      isMandatory,
      scopeMode,
      description,
      aliases,
      branches,
      devices,
    };
    const validation = validatePolicyForm(formState);
    if (validation.NAME_REQUIRED) {
      setError(t("اسم البرنامج مطلوب.", "Software name is required."));
      return;
    }
    if (validation.SCOPE_REQUIRED) {
      setError(t("اختر جهازًا أو فرعًا واحدًا على الأقل للنطاق المحدد.", "Select at least one device or branch for a scoped policy."));
      return;
    }
    const payload = buildPolicyPayload(formState);

    setSaving(true);
    try {
      const { data } = policy
        ? await softwareComplianceApi.updatePolicy(policy.id, payload)
        : await softwareComplianceApi.createPolicy(payload);
      onSaved(data);
      onClose();
    } catch (submitError) {
      if (axios.isAxiosError(submitError)) {
        const message = submitError.response?.data?.message;
        setError(
          typeof message === "string"
            ? message
            : Array.isArray(message)
              ? message.join(isEnglish ? ", " : "، ")
              : t("تعذر حفظ سياسة البرنامج.", "Unable to save the software policy."),
        );
      } else {
        setError(t("تعذر حفظ سياسة البرنامج.", "Unable to save the software policy."));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={policy ? t("تعديل سياسة البرنامج", "Edit software policy") : t("سياسة برنامج جديدة", "New software policy")}
      onClose={onClose}
      closeDisabled={saving}
      className="max-w-4xl"
    >
      <div className="space-y-5">
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("اسم البرنامج", "Software name")} htmlFor="policy-name" required>
            <input id="policy-name" value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
          </FormField>
          <FormField label={t("الناشر", "Publisher")} htmlFor="policy-publisher">
            <input id="policy-publisher" value={publisher} onChange={(event) => setPublisher(event.target.value)} className={inputClass} />
          </FormField>
          <FormField label={t("الفئة", "Category")} htmlFor="policy-category">
            <input
              id="policy-category"
              list="software-policy-categories"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={inputClass}
            />
            <datalist id="software-policy-categories">
              {categories.map((item) => <option key={item} value={item} />)}
            </datalist>
          </FormField>
          <FormField label={t("الأهمية", "Criticality")} htmlFor="policy-criticality">
            <select
              id="policy-criticality"
              value={criticality}
              onChange={(event) => setCriticality(event.target.value as SoftwareCriticality)}
              className={inputClass}
            >
              <option value="CRITICAL">{t("حرجة", "Critical")}</option>
              <option value="HIGH">{t("عالية", "High")}</option>
              <option value="MEDIUM">{t("متوسطة", "Medium")}</option>
              <option value="LOW">{t("منخفضة", "Low")}</option>
            </select>
          </FormField>
          <FormField label={t("الإصدار المعتمد", "Approved version")} htmlFor="policy-approved" hint={t("مثال: 131.0 أو 1.2.10", "For example 131.0 or 1.2.10")}>
            <input
              id="policy-approved"
              dir="ltr"
              value={approvedVersion}
              onChange={(event) => setApprovedVersion(event.target.value)}
              className={`${inputClass} text-start`}
            />
          </FormField>
          <FormField label={t("الحد الأدنى المقبول (اختياري)", "Minimum acceptable version (optional)")} htmlFor="policy-minimum">
            <input
              id="policy-minimum"
              dir="ltr"
              value={minimumVersion}
              onChange={(event) => setMinimumVersion(event.target.value)}
              className={`${inputClass} text-start`}
            />
          </FormField>
          <FormField label={t("طريقة المقارنة", "Comparison mode")} htmlFor="policy-comparison">
            <select
              id="policy-comparison"
              value={comparisonMode}
              onChange={(event) => setComparisonMode(event.target.value as SoftwareVersionComparisonMode)}
              className={inputClass}
            >
              <option value="MINIMUM_VERSION">{t("الحد الأدنى (أحدث أو مطابق)", "Minimum version (equal or newer)")}</option>
              <option value="EXACT_VERSION">{t("إصدار مطابق تمامًا", "Exact version")}</option>
            </select>
          </FormField>
          <div className="flex items-end">
            <label className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isMandatory}
                onChange={(event) => setIsMandatory(event.target.checked)}
                className="h-4 w-4"
              />
              {t("برنامج إلزامي (غيابه = حرج)", "Mandatory software (missing = critical)")}
            </label>
          </div>
        </div>

        <FormField label={t("الوصف", "Description")} htmlFor="policy-description">
          <textarea
            id="policy-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
          />
        </FormField>

        <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <FormField label={t("نطاق التطبيق", "Target scope")} htmlFor="policy-scope">
            <select
              id="policy-scope"
              value={scopeMode}
              onChange={(event) => setScopeMode(event.target.value as SoftwareScopeMode)}
              className={`${inputClass} sm:max-w-sm`}
            >
              <option value="ALL_DEVICES">{t("جميع الأجهزة", "All devices")}</option>
              <option value="SELECTED">{t("أجهزة أو فروع محددة", "Selected devices / branches")}</option>
            </select>
          </FormField>

          {scopeMode === "SELECTED" && (
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-sm font-medium text-slate-800">{t("الفروع المستهدفة", "Target branches")}</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={branchDraft}
                    onChange={(event) => setBranchDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addBranch();
                      }
                    }}
                    placeholder={t("اسم الفرع ثم إضافة", "Branch name, then add")}
                    aria-label={t("اسم الفرع المستهدف", "Target branch name")}
                    className={`${inputClass} sm:max-w-xs`}
                  />
                  <Button variant="secondary" onClick={addBranch}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t("إضافة فرع", "Add branch")}
                  </Button>
                </div>
                {branches.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {branches.map((branch) => (
                      <li key={branch} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-sm text-slate-800 shadow-sm">
                        {branch}
                        <button
                          type="button"
                          aria-label={t(`إزالة ${branch}`, `Remove ${branch}`)}
                          onClick={() => setBranches((current) => removeBranchTarget(current, branch))}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <p className="mb-2 text-sm font-medium text-slate-800">{t("أجهزة محددة", "Specific devices")}</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={deviceSearch}
                    onChange={(event) => setDeviceSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void searchDevices();
                      }
                    }}
                    placeholder={t("ابحث باسم الجهاز", "Search by device name")}
                    aria-label={t("ابحث باسم الجهاز", "Search by device name")}
                    className={`${inputClass} sm:max-w-xs`}
                  />
                  <Button variant="secondary" loading={searching} onClick={() => void searchDevices()}>
                    <Search className="h-4 w-4" aria-hidden="true" />
                    {t("بحث", "Search")}
                  </Button>
                </div>
                {deviceResults.length > 0 && (
                  <ul className="mt-2 space-y-1 rounded-lg border border-slate-200 bg-white p-2">
                    {deviceResults.map((device) => (
                      <li key={device.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setDevices((current) => addDeviceTarget(current, device));
                            setDeviceResults([]);
                            setDeviceSearch("");
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-slate-50"
                        >
                          <span dir="ltr">{device.computerName}</span>
                          <span className="text-xs text-slate-500">{device.branch ?? "—"}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {devices.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {devices.map((device) => (
                      <li key={device.id} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-sm text-slate-800 shadow-sm">
                        <span dir="ltr">{device.computerName}</span>
                        <button
                          type="button"
                          aria-label={t(`إزالة ${device.computerName}`, `Remove ${device.computerName}`)}
                          onClick={() => setDevices((current) => removeDeviceTarget(current, device.id))}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="space-y-2 rounded-xl border border-slate-200 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900">{t("أسماء بديلة للمطابقة", "Matching aliases")}</p>
              <p className="text-xs text-slate-600">
                {t(
                  "أضف الأسماء التي يسجلها Windows Agent لنفس البرنامج. المطابقة تامة على الاسم، مع ناشر اختياري لتجنب المطابقة الخاطئة.",
                  "Add the names Windows Agent reports for the same product. Matching is exact on the name, with an optional publisher to avoid false matches.",
                )}
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => setAliases((current) => addAliasRow(current))}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("إضافة اسم بديل", "Add alias")}
            </Button>
          </div>
          {aliases.length === 0 ? (
            <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-600">
              {t("لا توجد أسماء بديلة بعد.", "No aliases configured.")}
            </p>
          ) : (
            <ul className="space-y-2">
              {aliases.map((alias, index) => (
                <li key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input
                    value={alias.name}
                    onChange={(event) =>
                      setAliases((current) =>
                        updateAliasRow(current, index, { name: event.target.value }),
                      )
                    }
                    placeholder={t("اسم البرنامج كما يظهر في الجرد", "Name as reported by the inventory")}
                    aria-label={t("اسم بديل", "Alias name")}
                    className={inputClass}
                  />
                  <input
                    value={alias.publisher}
                    onChange={(event) =>
                      setAliases((current) =>
                        updateAliasRow(current, index, { publisher: event.target.value }),
                      )
                    }
                    placeholder={t("الناشر (اختياري)", "Publisher (optional)")}
                    aria-label={t("ناشر الاسم البديل", "Alias publisher")}
                    className={inputClass}
                  />
                  <Button
                    variant="quiet-danger"
                    onClick={() => setAliases((current) => removeAliasRow(current, index))}
                    aria-label={t("حذف الاسم البديل", "Remove alias")}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t("إلغاء", "Cancel")}
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
            {t("حفظ السياسة", "Save policy")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
