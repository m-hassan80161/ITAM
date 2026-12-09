import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { BranchPattern, inventoryApi } from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

export function BranchPatternSettings() {
  const { isEnglish } = useLanguage();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [rules, setRules] = useState<BranchPattern[]>([]);
  const [branches, setBranches] = useState<Array<{ name: string }>>([]);
  const [newBranch, setNewBranch] = useState("");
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

  const loadRules = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const [ruleResponse, branchResponse] = await Promise.all([
        inventoryApi.branchPatterns(),
        inventoryApi.branches(),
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

  const deleteBranch = async (name: string) => {
    if (!window.confirm(localize(isEnglish, `حذف الفرع "${name}"؟`, `Delete the branch "${name}"?`))) return;
    setError("");
    try {
      await inventoryApi.deleteBranch(name);
      setNotice(localize(isEnglish, "تم حذف الفرع.", "Branch deleted."));
      await loadRules();
    } catch {
      setError(localize(isEnglish, "لا يمكن حذف الفرع طالما كان مستخدمًا في حساب أو قاعدة أو تذكرة.", "This branch cannot be deleted while it is used by an account, rule, or ticket."));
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
          ) : branches.length ? branchPagination.pageItems.map(({ name }) => (
            <span key={name} className="inline-flex max-w-full items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm">
              {name}
              <button type="button" onClick={() => void deleteBranch(name)} aria-label={localize(isEnglish, `حذف فرع ${name}`, `Delete branch ${name}`)} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg leading-none text-red-700 hover:bg-red-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600">×</button>
            </span>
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
        <label className="text-sm font-medium">{localize(isEnglish, "الفرع", "Branch")}
          <select required value={branch} onChange={(event) => setBranch(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
            <option value="">{localize(isEnglish, "اختر الفرع", "Select a branch")}</option>
            {branches.map(({ name }) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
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
