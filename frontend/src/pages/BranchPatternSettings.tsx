import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { BranchOption, BranchPattern, inventoryApi } from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

export function BranchPatternSettings() {
  const { isEnglish } = useLanguage();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [rules, setRules] = useState<BranchPattern[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [newBranch, setNewBranch] = useState("");
  const [editingBranchName, setEditingBranchName] = useState<string | null>(null);
  const [editedBranchName, setEditedBranchName] = useState("");
  const [updatingBranch, setUpdatingBranch] = useState(false);
  const [source, setSource] = useState<BranchPattern["source"]>("DOMAIN");
  const [pattern, setPattern] = useState("");
  const [branch, setBranch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const sortedRules = [...rules].sort((a, b) => b.pattern.length - a.pattern.length);
  const branchPagination = usePagination(branches, {
    storageKey: "branch-pattern-settings-branches",
    defaultSize: 10,
    queryKey: "branches",
  });
  const rulePagination = usePagination(sortedRules, {
    storageKey: "branch-pattern-settings-rules",
    defaultSize: 10,
    queryKey: "rules",
  });
  const activeBranchOptions: CentralizedSelectOption[] = branches
    .filter((option) => option.isActive !== false)
    .map(({ name }) => ({ value: name, label: name }));

  const loadRules = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const [ruleResponse, branchResponse] = await Promise.all([
        inventoryApi.branchPatterns(),
        inventoryApi.branches(true),
      ]);
      setRules(ruleResponse.data);
      setBranches(branchResponse.data);
    } catch {
      setError(localize(isEnglishRef.current, "تعذر تحميل قواعد توزيع الفروع.", "Unable to load branch assignment rules."));
    } finally {
      setLoading(false);
    }
  }, []);

  const saveBranch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await inventoryApi.createBranch(newBranch.trim());
      setNewBranch("");
      setNotice(localize(isEnglish, "تمت إضافة الفرع، وأصبح متاحًا للتعيين وإنشاء القواعد.", "Branch added. It is now available for assignments and rules."));
      await loadRules();
    } catch {
      setError(localize(isEnglish, "تعذر إضافة الفرع. تأكد أن الاسم غير مستخدم.", "Unable to add the branch. Make sure its name is not already in use."));
    } finally {
      setSaving(false);
    }
  };

  const createBranchFromSelector = async (name: string): Promise<CentralizedSelectOption> => {
    try {
      const { data } = await inventoryApi.createBranch(name);
      setBranches((current) =>
        current.some((item) => item.name === data.name)
          ? current.map((item) => item.name === data.name ? { ...item, isActive: true } : item)
          : [...current, data].sort((a, b) => a.name.localeCompare(b.name)),
      );
      return { value: data.name, label: data.name };
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } }).response?.status;
      throw new Error(status === 400
        ? localize(isEnglish, "الفرع موجود بالفعل أو أن الاسم غير صالح.", "The branch already exists or the name is invalid.")
        : localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add the branch."));
    }
  };

  const deactivateBranch = async (name: string) => {
    if (!window.confirm(localize(isEnglish, `تعطيل الفرع "${name}"؟ سيظل ظاهرًا في السجلات السابقة.`, `Deactivate "${name}"? It will remain visible in historical records.`))) return;
    setError("");
    try {
      await inventoryApi.updateBranch(name, { isActive: false });
      setNotice(localize(isEnglish, "تم تعطيل الفرع مع الاحتفاظ بالسجلات السابقة.", "Branch deactivated; historical records were preserved."));
      await loadRules();
    } catch {
      setError(localize(isEnglish, "تعذر تعطيل الفرع.", "Unable to deactivate the branch."));
    }
  };

  const activateBranch = async (name: string) => {
    setError("");
    try {
      await inventoryApi.updateBranch(name, { isActive: true });
      setNotice(localize(isEnglish, "تم تفعيل الفرع.", "Branch activated."));
      await loadRules();
    } catch {
      setError(localize(isEnglish, "تعذر تفعيل الفرع.", "Unable to activate the branch."));
    }
  };

  const saveBranchEdit = async () => {
    if (!editingBranchName || !editedBranchName.trim()) return;
    setUpdatingBranch(true);
    setError("");
    try {
      await inventoryApi.updateBranch(editingBranchName, { name: editedBranchName.trim() });
      setEditingBranchName(null);
      setEditedBranchName("");
      setNotice(localize(isEnglish, "تم تحديث الفرع. أسماء الفروع في التذاكر التاريخية لم تتغير.", "Branch updated. Historical ticket branch names were not changed."));
      await loadRules();
    } catch {
      setError(localize(isEnglish, "تعذر تعديل الفرع. تأكد أن الاسم غير مستخدم.", "Unable to update the branch. Make sure the name is not already in use."));
    } finally {
      setUpdatingBranch(false);
    }
  };

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const saveRule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await inventoryApi.createBranchPattern({ source, pattern: pattern.trim(), branch: branch.trim() });
      setPattern("");
      setBranch("");
      setNotice(localize(isEnglish, "تمت إضافة القاعدة. تطبق القواعد الأطول أولًا.", "Rule added. Longer patterns are applied first."));
      await loadRules();
    } catch {
      setError(localize(isEnglish, "تعذر إضافة القاعدة. تأكد من أن النمط فريد لهذا النوع.", "Unable to add the rule. Make sure the pattern is unique for this source."));
    } finally {
      setSaving(false);
    }
  };

  const deleteRule = async (rule: BranchPattern) => {
    if (!window.confirm(localize(isEnglish, `حذف قاعدة "${rule.pattern}" للفرع ${rule.branch}؟`, `Delete the rule "${rule.pattern}" for branch ${rule.branch}?`))) return;
    setError("");
    try {
      await inventoryApi.deleteBranchPattern(rule.id);
      setNotice(localize(isEnglish, "تم حذف القاعدة.", "Rule deleted."));
      await loadRules();
    } catch {
      setError(localize(isEnglish, "تعذر حذف القاعدة.", "Unable to delete the rule."));
    }
  };

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title={localize(isEnglish, "قواعد ربط الأجهزة بالفروع", "Device-to-Branch Assignment Rules")}
        description={localize(isEnglish, "تتم مطابقة النص داخل الدومين عندما يكون مسجلًا؛ عند عدم وجود دومين تتم المطابقة داخل اسم الجهاز. إذا تطابقت عدة قواعد، يختار النظام النمط الأطول.", "Patterns are matched against the domain when one is available; otherwise, they are matched against the device name. If multiple rules match, the longest pattern takes precedence.")}
      />
      {error && <ErrorState description={error} onRetry={() => void loadRules()} />}
      {notice && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-900">{notice}</p>}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="text-xl font-semibold">{localize(isEnglish, "الفروع", "Branches")}</h2>
        <form onSubmit={saveBranch} className="flex flex-col gap-3 sm:flex-row">
          <input
            required
            minLength={1}
            maxLength={120}
            value={newBranch}
            onChange={(event) => setNewBranch(event.target.value)}
            aria-label={localize(isEnglish, "اسم الفرع", "Branch name")}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
            placeholder={localize(isEnglish, "اسم الفرع", "Branch name")}
          />
          <button disabled={saving} className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50">
            {localize(isEnglish, "إضافة فرع", "Add Branch")}
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          {loading ? (
            <div className="w-full rounded-lg bg-slate-50 p-4"><Skeleton label={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")} /></div>
          ) : branches.length ? branchPagination.pageItems.map(({ name, isActive }) => (
            <div key={name} className="flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 text-sm">
              {editingBranchName === name ? (
                <>
                  <input value={editedBranchName} onChange={(event) => setEditedBranchName(event.target.value)} aria-label={localize(isEnglish, "اسم الفرع الجديد", "New branch name")} maxLength={120} className="min-h-10 min-w-40 rounded-lg border border-slate-300 px-3 text-start" />
                  <button type="button" disabled={updatingBranch || !editedBranchName.trim()} onClick={() => void saveBranchEdit()} className="min-h-9 rounded-lg bg-indigo-700 px-3 text-white disabled:opacity-60">{localize(isEnglish, "حفظ", "Save")}</button>
                  <button type="button" disabled={updatingBranch} onClick={() => setEditingBranchName(null)} className="min-h-9 rounded-lg border border-slate-300 px-3">{localize(isEnglish, "إلغاء", "Cancel")}</button>
                </>
              ) : (
                <>
                  <span>{name}</span>
                  <span className={isActive ? "rounded-full bg-green-100 px-2 py-1 text-xs font-semibold text-green-800" : "rounded-full bg-slate-200 px-2 py-1 text-xs font-semibold text-slate-700"}>
                    {isActive ? localize(isEnglish, "نشط", "Active") : localize(isEnglish, "معطل", "Inactive")}
                  </span>
                  <button type="button" onClick={() => { setEditingBranchName(name); setEditedBranchName(name); }} aria-label={localize(isEnglish, `تعديل فرع ${name}`, `Edit branch ${name}`)} className="min-h-9 rounded-lg border border-slate-300 px-3 hover:bg-white">{localize(isEnglish, "تعديل", "Edit")}</button>
                  {isActive ? (
                    <button type="button" onClick={() => void deactivateBranch(name)} aria-label={localize(isEnglish, `تعطيل فرع ${name}`, `Deactivate branch ${name}`)} className="min-h-9 rounded-lg border border-amber-200 px-3 text-amber-800 hover:bg-amber-50">{localize(isEnglish, "تعطيل", "Deactivate")}</button>
                  ) : (
                    <button type="button" onClick={() => void activateBranch(name)} aria-label={localize(isEnglish, `تفعيل فرع ${name}`, `Activate branch ${name}`)} className="min-h-9 rounded-lg border border-green-200 px-3 text-green-800 hover:bg-green-50">{localize(isEnglish, "تفعيل", "Activate")}</button>
                  )}
                </>
              )}
            </div>
          )) : (
            <EmptyState
              title={localize(isEnglish, "لا توجد فروع بعد", "No branches yet")}
              description={localize(isEnglish, "أضف الفروع أولًا لتعيينها للحسابات وقواعد الأجهزة.", "Add branches first so they can be assigned to accounts and device rules.")}
            />
          )}
        </div>
        <Pagination {...branchPagination} onPage={branchPagination.setPage} onPageSize={branchPagination.setPageSize} />
      </section>
      <form onSubmit={saveRule} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3 sm:p-6">
        <label className="text-sm font-medium">{localize(isEnglish, "مصدر المطابقة", "Matching Source")}
          <select value={source} onChange={(event) => setSource(event.target.value as BranchPattern["source"])} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
            <option value="DOMAIN">{localize(isEnglish, "الدومين", "Domain")}</option>
            <option value="COMPUTER_NAME">{localize(isEnglish, "اسم الجهاز (عند غياب الدومين)", "Device Name (when no domain is available)")}</option>
          </select>
        </label>
        <label className="text-sm font-medium">{localize(isEnglish, "النمط (نص يحتويه الاسم)", "Pattern (text contained in the name)")}
          <input required minLength={1} maxLength={120} value={pattern} onChange={(event) => setPattern(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600" placeholder={source === "DOMAIN" ? "cairo.company.local" : "CAI-"} dir="ltr" />
        </label>
        <CentralizedSelect
          id="branch-pattern-branch"
          mode="single"
          label={localize(isEnglish, "الفرع", "Branch")}
          value={branch}
          onChange={setBranch}
          options={activeBranchOptions}
          placeholder={localize(isEnglish, "ابحث عن الفرع", "Search branches")}
          emptyMessage={localize(isEnglish, "لا توجد فروع مطابقة.", "No matching branches.")}
          loadingMessage={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")}
          retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
          createErrorFallback={localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add a branch.")}
          requiredMessage={localize(isEnglish, "اختر فرعًا من القائمة.", "Choose a branch from the list.")}
          selectedLabel={localize(isEnglish, "الفروع المحددة", "Selected branches")}
          removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
          required
          loading={loading}
          canCreate
          onCreate={createBranchFromSelector}
          createLabel={(name) => localize(isEnglish, `إضافة فرع «${name}»`, `Add branch “${name}”`)}
        />
        <button disabled={saving} className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 md:col-span-3">
          {saving ? localize(isEnglish, "جارٍ الحفظ...", "Saving...") : localize(isEnglish, "إضافة قاعدة", "Add Rule")}
        </button>
      </form>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <h2 className="p-4 text-xl font-semibold sm:p-5">{localize(isEnglish, `القواعد (${rules.length})`, `Rules (${rules.length})`)}</h2>
        {loading ? <div className="p-5"><Skeleton label={localize(isEnglish, "جارٍ تحميل القواعد...", "Loading rules...")} /></div> : (
          <>
            <div className="overflow-x-auto">
              <ResizableTable storageKey="branch-patterns" className="w-full min-w-[700px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-100 text-slate-700"><tr><th scope="col" className="p-3 text-start">{localize(isEnglish, "الأولوية", "Priority")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "المصدر", "Source")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "النمط", "Pattern")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "الفرع", "Branch")}</th><th scope="col" className="p-3 text-start">{localize(isEnglish, "إجراء", "Action")}</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {rulePagination.pageItems.map((rule, index) => (
                    <tr key={rule.id} className="transition-colors hover:bg-slate-50">
                      <td className="p-3">{rulePagination.from + index}</td>
                      <td className="p-3">{rule.source === "DOMAIN" ? localize(isEnglish, "الدومين", "Domain") : localize(isEnglish, "اسم الجهاز", "Device Name")}</td>
                      <td className="p-3 font-mono" dir="ltr">{rule.pattern}</td>
                      <td className="p-3">{rule.branch}</td>
                      <td className="p-3"><button onClick={() => void deleteRule(rule)} className="min-h-10 rounded-lg border border-red-300 px-3 py-1.5 text-red-800 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600">{localize(isEnglish, "حذف", "Delete")}</button></td>
                    </tr>
                  ))}
                  {!rules.length && <tr><td colSpan={5} className="p-5 text-center text-slate-600">{localize(isEnglish, "لم تُضف قواعد بعد.", "No rules have been added yet.")}</td></tr>}
                </tbody>
              </ResizableTable>
            </div>
            <Pagination {...rulePagination} onPage={rulePagination.setPage} onPageSize={rulePagination.setPageSize} />
          </>
        )}
      </section>
    </section>
  );
}
