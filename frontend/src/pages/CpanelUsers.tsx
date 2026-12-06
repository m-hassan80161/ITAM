import { useEffect, useRef, useState } from "react";
import { authApi, CpanelAccount } from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { useLanguage } from "../lib/locale";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

const statusLabel = (isEnglish: boolean, status: CpanelAccount["status"]) =>
  localize(
    isEnglish,
    { ACTIVE: "نشط", SUSPENDED: "موقوف", MISSING: "غير موجود" }[status],
    { ACTIVE: "Active", SUSPENDED: "Suspended", MISSING: "Missing" }[status],
  );

const statusClass: Record<CpanelAccount["status"], string> = {
  ACTIVE: "bg-green-100 text-green-800",
  SUSPENDED: "bg-amber-100 text-amber-900",
  MISSING: "bg-slate-100 text-slate-700",
};

export function CpanelUsers() {
  const { isEnglish } = useLanguage();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [accounts, setAccounts] = useState<CpanelAccount[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [deletingUsername, setDeletingUsername] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const pagination = usePagination(accounts, {
    storageKey: "cpanel-users",
    defaultSize: 10,
    resetKey: search.trim(),
  });

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setLoadError("");
      authApi.cpanelAccounts(undefined, search)
        .then(({ data }) => {
          if (active) setAccounts(data);
        })
        .catch(() => {
          if (active) setLoadError(localize(isEnglishRef.current, "تعذر تحميل نتائج البحث في cPanel Mails.", "Unable to load cPanel Mails search results."));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, search.trim() ? 200 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [retry, search]);

  const deleteAccount = async (account: CpanelAccount) => {
    const confirmed = window.confirm(
      localize(
        isEnglish,
        `هل تريد حذف سجل البريد ${account.username} من cPanel Mails؟ لن يُحذف صندوق البريد الحقيقي أو حساب المستخدم الداخلي.`,
        `Delete the email record for ${account.username} from cPanel Mails? This will not delete the actual mailbox or the internal user account.`,
      ),
    );
    if (!confirmed) return;

    setDeletingUsername(account.username);
    setError("");
    try {
      await authApi.deleteCpanelAccount(account.username);
      setAccounts((current) => current.filter(({ username }) => username !== account.username));
    } catch {
      setError(localize(isEnglish, `تعذر حذف سجل ${account.username} من cPanel Mails.`, `Unable to delete the record for ${account.username} from cPanel Mails.`));
    } finally {
      setDeletingUsername("");
    }
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title={localize(isEnglish, "سجلات cPanel Mails", "cPanel Mails")}
        description={localize(isEnglish, "سجل عناوين البريد المحفوظة لاختيارها عند فتح تيكت؛ لا توجد مزامنة حالية ولا تُستخدم هذه السجلات لتسجيل الدخول.", "A registry of saved email addresses for selecting when opening a ticket. It is not currently synchronized and these records are not used to sign in.")}
      />

      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((current) => current + 1)} />}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {localize(isEnglish, "هذا السجل لا يتصل بخدمة cPanel. حذف سجل هنا لا يحذف صندوق البريد الحقيقي أو حساب المستخدم الداخلي.", "This registry is not connected to the cPanel service. Deleting a record here does not delete the actual mailbox or internal user account.")}
      </p>

      <section className="ui-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="text-xl font-semibold text-slate-900">{localize(isEnglish, `السجلات المحفوظة (${accounts.length})`, `Saved Records (${accounts.length})`)}</h2>
          <label className="w-full text-sm sm:max-w-md">
            {localize(isEnglish, "بحث في البريد أو النطاق أو حساب الاستضافة", "Search email, domain, or hosting account")}
            <input
              id="cpanel-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              placeholder={localize(isEnglish, "اكتب البريد أو النطاق...", "Enter an email address or domain...")}
            />
          </label>
        </div>
        {loading ? <div className="p-5"><Skeleton label={localize(isEnglish, "جارٍ تحميل الحسابات...", "Loading accounts...")} /></div> : (
          <div className="overflow-x-auto">
          <ResizableTable storageKey="cpanel-users" className="w-full min-w-[72rem] text-start text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "البريد", "Email")}</th>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "النطاق", "Domain")}</th>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "حساب الاستضافة", "Hosting Account")}</th>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "آخر حالة مسجلة", "Last Recorded Status")}</th>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "آخر مزامنة مسجلة", "Last Recorded Sync")}</th>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "الحساب الداخلي المرتبط سابقًا", "Previously Linked Internal Account")}</th>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "إجراء", "Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!accounts.length && (
                <tr>
                  <td colSpan={7} className="p-5">
                    <EmptyState
                      title={localize(isEnglish, "لا توجد سجلات مطابقة", "No matching records")}
                      description={search.trim()
                        ? localize(isEnglish, "جرّب تغيير كلمات البحث.", "Try changing your search terms.")
                        : localize(isEnglish, "لا توجد عناوين بريد محفوظة في cPanel Mails.", "There are no saved email addresses in cPanel Mails.")}
                    />
                  </td>
                </tr>
              )}
              {pagination.pageItems.map((account) => {
                const itamAccount = account.itamAccount;
                return (
                  <tr key={account.username} className="text-slate-700 transition-colors hover:bg-slate-50">
                    <td className="p-3 font-medium" dir="ltr">{account.username}</td>
                    <td className="p-3" dir="ltr">{account.domain}</td>
                    <td className="p-3" dir="ltr">{account.hostingAccountUsername ?? localize(isEnglish, "غير معروف", "Unknown")}</td>
                    <td className="p-3">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass[account.status]}`}>
                        {statusLabel(isEnglish, account.status)}
                      </span>
                    </td>
                    <td className="p-3 text-slate-600">
                      {new Date(account.lastSyncedAt).toLocaleString(isEnglish ? "en-US" : "ar")}
                    </td>
                    <td className="p-3">
                      {itamAccount
                        ? <>{itamAccount.fullName} · <span dir="ltr">{itamAccount.username}</span> · {localize(isEnglish, { EMPLOYEE: "موظف", ADMIN: "مسؤول فرع", MANAGER: "مدير", SUPER_ADMIN: "مسؤول عام" }[itamAccount.role], { EMPLOYEE: "Employee", ADMIN: "Branch Admin", MANAGER: "Manager", SUPER_ADMIN: "Super Admin" }[itamAccount.role])}</>
                        : localize(isEnglish, "لا يوجد", "None")}
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        disabled={Boolean(deletingUsername)}
                        onClick={() => void deleteAccount(account)}
                        className="inline-flex min-h-11 items-center rounded-lg border border-red-300 px-3 py-2 font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {deletingUsername === account.username
                          ? localize(isEnglish, "جارٍ الحذف...", "Deleting...")
                          : localize(isEnglish, "حذف السجل", "Delete Record")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ResizableTable>
          </div>
        )}
        {!loading && (
          <Pagination
            {...pagination}
            onPage={pagination.setPage}
            onPageSize={pagination.setPageSize}
          />
        )}
      </section>
    </section>
  );
}
