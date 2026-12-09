import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { authApi, CpanelAccount } from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { useLanguage } from "../lib/locale";
import { Download, Upload } from "lucide-react";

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

const maxImportRows = 500;
const maxImportFileSize = 2 * 1024 * 1024;

function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(cell);
      cell = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && content[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("csv-unclosed-quote");
  if (row.length || cell) {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
  }
  return rows;
}

function csvCell(value: string) {
  const safeValue = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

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
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [importNotice, setImportNotice] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);
  const [addError, setAddError] = useState("");
  const importFileRef = useRef<HTMLInputElement>(null);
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

  const addAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAddingAccount(true);
    setAddError("");
    try {
      await authApi.addCpanelAccount(newEmail.trim(), newDisplayName.trim());
      setNewEmail("");
      setNewDisplayName("");
      setRetry((current) => current + 1);
      setImportNotice(localize(isEnglish, "تمت إضافة البريد واسم العرض إلى السجل.", "Email and display name added to the registry."));
    } catch (requestError: unknown) {
      const status = isAxiosError(requestError) ? requestError.response?.status : undefined;
      setAddError(status === 409
        ? localize(isEnglish, "هذا البريد مسجل بالفعل. ابحث عنه لتحديث أو استخدام سجله.", "This email is already registered. Search for it to use its record.")
        : localize(isEnglish, "تعذرت إضافة البريد. راجع البيانات وحاول مرة أخرى.", "Could not add the email. Check the information and try again."));
    } finally {
      setAddingAccount(false);
    }
  };

  const exportCsv = () => {
    const headers = [
      "البريد الإلكتروني",
      "اسم العرض",
      "النطاق",
      "حساب الاستضافة",
      "الحالة المسجلة",
      "آخر مزامنة مسجلة",
      "آخر ظهور مسجل",
      "اسم المستخدم الداخلي المرتبط",
      "اسم الحساب الداخلي",
      "دور الحساب الداخلي",
      "فرع الحساب الداخلي",
      "الحساب الداخلي نشط",
    ];
    const rows = accounts.map((account) => [
      account.username,
      account.displayName ?? "",
      account.domain,
      account.hostingAccountUsername ?? "",
      statusLabel(false, account.status),
      new Date(account.lastSyncedAt).toISOString(),
      new Date(account.lastSeenAt).toISOString(),
      account.itamAccount?.username ?? "",
      account.itamAccount?.fullName ?? "",
      account.itamAccount
        ? { EMPLOYEE: "موظف", ADMIN: "مسؤول فرع", MANAGER: "مدير", SUPER_ADMIN: "مسؤول عام" }[account.itamAccount.role]
        : "",
      account.itamAccount?.branch ?? "",
      account.itamAccount ? (account.itamAccount.isActive ? "نعم" : "لا") : "",
    ]);
    const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cpanel-mails.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setImportError("");
    setImportNotice("");
    if (file.size > maxImportFileSize) {
      setImportError(localize(isEnglish, "حجم ملف CSV يجب ألا يتجاوز 2 ميجابايت.", "CSV file must not exceed 2 MB."));
      return;
    }

    setImporting(true);
    try {
      const rows = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
      if (!rows.length) {
        throw new Error(localize(isEnglish, "ملف CSV فارغ.", "The CSV file is empty."));
      }
      const header = rows[0].map((value) => value.trim().toLocaleLowerCase());
      const emailColumn = header.findIndex((value) =>
        ["البريد", "البريد الإلكتروني", "email", "email address"].includes(value),
      );
      const hasHeader = emailColumn >= 0;
      const columnIndex = hasHeader ? emailColumn : 0;
      const dataRows = hasHeader ? rows.slice(1) : rows;
      if (dataRows.length > maxImportRows) {
        throw new Error(localize(
          isEnglish,
          `الحد الأقصى للاستيراد هو ${maxImportRows} عنوانًا في الملف الواحد.`,
          `You can import up to ${maxImportRows} email addresses per file.`,
        ));
      }
      const emails = dataRows.map((row) => row[columnIndex]?.trim() ?? "").filter(Boolean);
      if (!emails.length) {
        throw new Error(localize(isEnglish, "لم يتم العثور على عناوين بريد في الملف.", "No email addresses were found in the file."));
      }
      const invalid = emails.find((email) => !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email));
      if (invalid) {
        throw new Error(localize(
          isEnglish,
          `عنوان البريد غير صالح: ${invalid}`,
          `Invalid email address: ${invalid}`,
        ));
      }

      const { data } = await authApi.importCpanelAccounts(emails);
      setImportNotice(localize(
        isEnglish,
        `تم استيراد ${data.imported} سجل، وتخطي ${data.skipped} سجل مكرر.`,
        `Imported ${data.imported} record(s); skipped ${data.skipped} duplicate(s).`,
      ));
      setRetry((current) => current + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setImportError(message || localize(
        isEnglish,
        "تعذر استيراد الملف. تأكد من صحة CSV وعناوين البريد.",
        "Unable to import the file. Check the CSV format and email addresses.",
      ));
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title={localize(isEnglish, "سجلات cPanel Mails", "cPanel Mails")}
        description={localize(isEnglish, "سجل البريد واسم العرض لاستخدامهما في إسناد الأصول والأجهزة وفتح التيكتس؛ الإضافة تحفظ سجلًا داخليًا فقط.", "Email and display-name records used for asset/device assignments and tickets; adding an entry only saves it to this internal registry.")}
        actions={<>
          <input
            ref={importFileRef}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            aria-label={localize(isEnglish, "اختيار ملف CSV للاستيراد", "Choose CSV file to import")}
            onChange={(event) => void importCsv(event)}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => importFileRef.current?.click()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-blue-700 px-4 py-2 font-medium text-blue-800 hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-50"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {importing
              ? localize(isEnglish, "جارٍ الاستيراد...", "Importing...")
              : localize(isEnglish, "استيراد CSV", "Import CSV")}
          </button>
          <button
            type="button"
            disabled={loading || accounts.length === 0}
            onClick={exportCsv}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {localize(isEnglish, "تصدير CSV", "Export CSV")}
          </button>
        </>}
      />

      {loadError && <ErrorState description={loadError} onRetry={() => setRetry((current) => current + 1)} />}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {importError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{importError}</p>}
      {importNotice && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">{importNotice}</p>}
      {addError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{addError}</p>}
      <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {localize(isEnglish, "هذا سجل داخلي غير متصل بخدمة cPanel. استيراد CSV يضيف عناوين إلى السجل فقط ولا ينشئ صناديق بريد حقيقية؛ وحذف سجل لا يحذف صندوق البريد أو حساب المستخدم الداخلي.", "This is an internal registry and is not connected to the cPanel service. CSV import only adds addresses to this registry; it does not create mailboxes. Deleting a record does not delete the actual mailbox or internal user account.")}
      </p>

      <form onSubmit={(event) => void addAccount(event)} className="ui-card grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{localize(isEnglish, "البريد الإلكتروني", "Email address")}</span>
          <input
            required
            type="email"
            maxLength={254}
            value={newEmail}
            onChange={(event) => setNewEmail(event.target.value)}
            dir="ltr"
            className="min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder="m.hassan@rowad-eg.com"
          />
        </label>
        <label className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{localize(isEnglish, "Display Name", "Display Name")}</span>
          <input
            required
            minLength={2}
            maxLength={160}
            value={newDisplayName}
            onChange={(event) => setNewDisplayName(event.target.value)}
            dir="auto"
            className="min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder={localize(isEnglish, "مثال: mohamed hassan", "e.g. mohamed hassan")}
          />
        </label>
        <button
          type="submit"
          disabled={addingAccount}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {addingAccount
            ? localize(isEnglish, "جارٍ الإضافة...", "Adding...")
            : localize(isEnglish, "إضافة بريد", "Add email")}
        </button>
      </form>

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
          <ResizableTable storageKey="cpanel-users" className="w-full min-w-[76rem] text-start text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "البريد", "Email")}</th>
                <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "اسم العرض", "Display Name")}</th>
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
                  <td colSpan={8} className="p-5">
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
                    <td className="p-3">{account.displayName || "—"}</td>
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
