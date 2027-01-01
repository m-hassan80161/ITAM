import { FormEvent, useEffect, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { authApi, CpanelAccount, RemoteSupportType, TicketCategory, TicketPriority, inventoryApi, lookupsApi } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { useLanguage } from "../lib/locale";
import { CentralizedSelect, CentralizedSelectOption } from "./ui/CentralizedSelect";
import { FloatingPanel } from "./ui/FloatingPanel";

interface TicketFormProps {
  branch?: string;
  showBranch?: boolean;
  branches?: string[];
  requesterPhone?: string;
  callTicketMode?: boolean;
  allowCatalogCreate?: boolean;
  allowBranchCreate?: boolean;
  onCreated: () => Promise<void>;
}

const categories: TicketCategory[] = ["HARDWARE", "SOFTWARE", "NETWORK", "PRINTER", "OTHER"];
const priorities: TicketPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const allowedTypes = ["application/pdf", "image/png", "image/jpeg"];

function localDateTimeValue(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function TicketForm({ branch: initialBranch = "", requesterPhone: initialRequesterPhone = "", callTicketMode = false, allowCatalogCreate = false, allowBranchCreate = false, showBranch, branches, onCreated }: TicketFormProps) {
  const { isEnglish } = useLanguage();
  const emailLabelRef = useRef<HTMLLabelElement>(null);
  const text = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<TicketCategory>("HARDWARE");
  const [requesterName, setRequesterName] = useState("");
  const [requesterEmail, setRequesterEmail] = useState("");
  const [requesterLocation, setRequesterLocation] = useState("");
  const [department, setDepartment] = useState("");
  const [requesterPhone, setRequesterPhone] = useState(initialRequesterPhone);
  const [printerName, setPrinterName] = useState("");
  const [printerModel, setPrinterModel] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("MEDIUM");
  const [remoteMethods, setRemoteMethods] = useState<RemoteSupportType[]>([]);
  const [vncId, setVncId] = useState("");
  const [anydeskId, setAnydeskId] = useState("");
  const [departmentOptions, setDepartmentOptions] = useState<CentralizedSelectOption[]>([]);
  const [issueOptions, setIssueOptions] = useState<CentralizedSelectOption[]>([]);
  const [loadingLookups, setLoadingLookups] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [lookupRetry, setLookupRetry] = useState(0);
  const [branch, setBranch] = useState(initialBranch);
  const [createdAt, setCreatedAt] = useState(localDateTimeValue());
  const [branchOptions, setBranchOptions] = useState<string[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [emailSuggestions, setEmailSuggestions] = useState<CpanelAccount[]>([]);
  const [searchedEmailPrefix, setSearchedEmailPrefix] = useState("");
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const availableBranches = branches ?? branchOptions;
  const ticketTitle = title.trim();
  const toggleRemoteMethod = (method: RemoteSupportType) =>
    setRemoteMethods((current) => current.includes(method) ? current.filter((item) => item !== method) : [...current, method]);
  const normalizedRequesterEmail = requesterEmail.trim().toLowerCase();
  const requesterEmailExists = emailSuggestions.some(
    (account) => account.username.toLowerCase() === normalizedRequesterEmail,
  );
  const canAddRequesterEmail =
    callTicketMode &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedRequesterEmail) &&
    requesterName.trim().length >= 2 &&
    searchedEmailPrefix === normalizedRequesterEmail &&
    !loadingEmails &&
    !requesterEmailExists;

  useEffect(() => {
    setBranch(initialBranch);
  }, [initialBranch]);

  useEffect(() => {
    if (!callTicketMode || !showBranch) return;
    let active = true;
    setLoadingBranches(true);
    inventoryApi.branches()
      .then(({ data }) => {
        if (active) setBranchOptions(data.map(({ name }) => name));
      })
      .catch(() => {
        if (active) setError(text("تعذر تحميل قائمة الفروع. أعد المحاولة قبل إنشاء التذكرة.", "Unable to load the branch list. Try again before creating the ticket."));
      })
      .finally(() => {
        if (active) setLoadingBranches(false);
      });
    return () => { active = false; };
  }, [callTicketMode, isEnglish, showBranch]);

  useEffect(() => {
    let active = true;
    setLoadingLookups(true);
    setLookupError("");
    Promise.all([
      callTicketMode ? lookupsApi.list("DEPARTMENT") : Promise.resolve({ data: [] }),
      lookupsApi.list("RECURRING_ISSUE"),
    ])
      .then(([{ data: departmentData }, { data: issueData }]) => {
        if (!active) return;
        setDepartmentOptions(departmentData.map((item) => ({ value: item.name, label: item.name })));
        setIssueOptions(issueData.map((item) => ({ value: item.name, label: item.name })));
      })
      .catch(() => {
        if (active) setLookupError(text("تعذر تحميل الإدارات والمشاكل المتكررة.", "Unable to load departments and recurring issues."));
      })
      .finally(() => { if (active) setLoadingLookups(false); });
    return () => { active = false; };
  }, [callTicketMode, isEnglish, lookupRetry]);

  useEffect(() => {
    if (!callTicketMode || requesterName.trim()) return;
    const match = emailSuggestions.find((account) => account.username.toLowerCase() === normalizedRequesterEmail);
    if (match?.displayName) setRequesterName(match.displayName);
  }, [callTicketMode, emailSuggestions, normalizedRequesterEmail, requesterName]);

  useEffect(() => {
    const prefix = requesterEmail.trim();
    if (!callTicketMode || prefix.length === 0) {
      setEmailSuggestions([]);
      setSearchedEmailPrefix("");
      setLoadingEmails(false);
      return;
    }

    let active = true;
    setEmailSuggestions([]);
    setSearchedEmailPrefix("");
    setLoadingEmails(true);
    const timer = window.setTimeout(() => {
      authApi.cpanelAccounts(prefix)
        .then(({ data }) => {
          if (active) {
            setEmailSuggestions(data);
            setSearchedEmailPrefix(prefix.toLowerCase());
          }
        })
        .catch(() => {
          if (active) setError(text("تعذر البحث في سجل cPanel Mails.", "Unable to search cPanel Mails."));
        })
        .finally(() => {
          if (active) setLoadingEmails(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [callTicketMode, isEnglish, requesterEmail]);

  const addEmailToCpanel = async () => {
    const email = requesterEmail.trim().toLowerCase();
    if (!email) return;
    setSavingEmail(true);
    setError("");
    try {
      const { data } = await authApi.addCpanelAccount(email, requesterName.trim());
      setRequesterEmail(data.username);
      setEmailSuggestions([data]);
      setSearchedEmailPrefix(email);
      setNotice(text("تمت إضافة البريد إلى cPanel Mails.", "Email added to cPanel Mails."));
    } catch (requestError: unknown) {
      const responseMessage = isAxiosError(requestError) ? requestError.response?.status : undefined;
      if (responseMessage === 409) setSearchedEmailPrefix(email);
      setError(responseMessage === 409
        ? text("البريد موجود بالفعل في cPanel Mails. يمكنك اختياره من نتائج البحث.", "This email already exists in cPanel Mails. Select it from the search results.")
        : text("تعذرت إضافة البريد إلى cPanel Mails.", "Unable to add the email to cPanel Mails."));
    } finally {
      setSavingEmail(false);
    }
  };

  const addDepartment = async (name: string) => {
    try {
      const { data } = await lookupsApi.create("DEPARTMENT", name);
      const option = { value: data.name, label: data.name };
      setDepartmentOptions((current) =>
        current.some((item) => item.value === option.value) ? current : [...current, option].sort((a, b) => a.label.localeCompare(b.label)),
      );
      return option;
    } catch (requestError) {
      const status = isAxiosError(requestError) ? requestError.response?.status : undefined;
      throw new Error(status === 400
        ? text("الإدارة موجودة بالفعل أو أن الاسم غير صالح.", "The department already exists or the name is invalid.")
        : text("تعذر إضافة الإدارة.", "Unable to add the department."));
    }
  };

  const addRecurringIssue = async (name: string) => {
    try {
      const { data } = await lookupsApi.create("RECURRING_ISSUE", name);
      const option = { value: data.name, label: data.name };
      setIssueOptions((current) =>
        current.some((item) => item.value === option.value) ? current : [...current, option].sort((a, b) => a.label.localeCompare(b.label)),
      );
      return option;
    } catch (requestError) {
      const status = isAxiosError(requestError) ? requestError.response?.status : undefined;
      throw new Error(status === 400
        ? text("المشكلة موجودة بالفعل أو أن الاسم غير صالح.", "This recurring issue already exists or the name is invalid.")
        : text("تعذر إضافة المشكلة المتكررة.", "Unable to add the recurring issue."));
    }
  };

  const addBranch = async (name: string) => {
    try {
      const { data } = await inventoryApi.createBranch(name);
      setBranchOptions((current) => current.includes(data.name) ? current : [...current, data.name].sort((a, b) => a.localeCompare(b)));
      return { value: data.name, label: data.name };
    } catch (requestError) {
      const status = isAxiosError(requestError) ? requestError.response?.status : undefined;
      throw new Error(status === 400
        ? text("الفرع موجود بالفعل أو أن الاسم غير صالح.", "The branch already exists or the name is invalid.")
        : text("تعذر إضافة الفرع.", "Unable to add the branch."));
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const printerDetails = category === "PRINTER"
      ? text(
        `اسم الطابعة: ${printerName.trim()}\nموديل الطابعة: ${printerModel.trim()}\n\n`,
        `Printer name: ${printerName.trim()}\nPrinter model: ${printerModel.trim()}\n\n`,
      )
      : "";
    const fullDescription = `${printerDetails}${description.trim()}`;
    if (callTicketMode && !branch.trim()) {
      setError(text("اختر الفرع قبل إنشاء التذكرة.", "Select a branch before creating the ticket."));
      setSaving(false);
      return;
    }
    if (callTicketMode && department.trim().length < 2) {
      setError(text("اختر الإدارة من القائمة.", "Select a department from the list."));
      setSaving(false);
      return;
    }
    if (ticketTitle.length < 3 || ticketTitle.length > 160) {
      setError(text("عنوان الطلب يجب ألا يتجاوز 160 حرفًا.", "The ticket title must be between 3 and 160 characters."));
      setSaving(false);
      return;
    }
    if (fullDescription.length > 10000) {
      setError(text("الوصف مع بيانات الطابعة يجب ألا يتجاوز 10000 حرف.", "The description, including printer details, must not exceed 10,000 characters."));
      setSaving(false);
      return;
    }
    try {
      const { data: ticket } = await ticketsApi.create({
        title: ticketTitle,
        description: fullDescription,
        category,
        priority,
        ...(callTicketMode ? {
          requesterName: requesterName.trim(),
          requesterLocation: requesterLocation.trim(),
          departmentId: department.trim(),
          createdAt: new Date(createdAt).toISOString(),
        } : {}),
        ...(requesterEmail.trim() ? { requesterEmail: requesterEmail.trim() } : {}),
        ...(requesterPhone.trim() ? { requesterPhone: requesterPhone.trim() } : {}),
        ...(remoteMethods.length > 0 ? {
          remoteSupportMethods: remoteMethods,
          ...(remoteMethods.includes("VNC") ? { vncId: vncId.trim() } : {}),
          ...(remoteMethods.includes("ANYDESK") ? { anydeskId: anydeskId.trim() } : {}),
        } : {}),
        ...(callTicketMode || showBranch ? { branch } : {}),
      });
      if (file) {
        try {
          await ticketsApi.upload(ticket.id, file);
        } catch {
          setNotice(text("تم إنشاء الطلب، لكن تعذر رفع المرفق. يمكنك إضافته من تفاصيل الطلب.", "The ticket was created, but the attachment could not be uploaded. You can add it from the ticket details."));
          await onCreated();
          return;
        }
      }
      setTitle("");
      setDescription("");
      setRequesterName("");
      setRequesterLocation("");
      setDepartment("");
      setPrinterName("");
      setPrinterModel("");
      setRequesterEmail("");
      setRequesterPhone(initialRequesterPhone);
      setRemoteMethods([]);
      setVncId("");
      setAnydeskId("");
      setCreatedAt(localDateTimeValue());
      setFile(null);
      setNotice(text("تم إنشاء الطلب بنجاح.", "Ticket created successfully."));
      await onCreated();
    } catch {
      setError(text("تعذر إنشاء الطلب. تحقق من البيانات وحاول مرة أخرى.", "Unable to create the ticket. Check the information and try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4 rounded-lg bg-white p-6 shadow md:grid-cols-2">
      <h2 className="text-xl font-semibold md:col-span-2">
        {callTicketMode ? text("فتح تذكرة لموظف أبلغ عن مشكلة هاتفيًا", "Create a Ticket for an Employee Reporting a Problem by Phone") : text("إنشاء طلب دعم", "Create a Support Ticket")}
      </h2>
      {error && <p role="alert" className="rounded bg-red-100 p-3 text-red-800 md:col-span-2">{error}</p>}
      {notice && <p role="status" className="rounded bg-green-100 p-3 text-green-800 md:col-span-2">{notice}</p>}
      {lookupError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800 md:col-span-2">
          <span>{lookupError}</span>
          <button type="button" onClick={() => setLookupRetry((value) => value + 1)} className="font-semibold underline underline-offset-2">{text("إعادة المحاولة", "Retry")}</button>
        </div>
      )}
      {initialBranch && (
        <p className="rounded bg-blue-50 p-3 text-sm text-blue-900 md:col-span-2">
          {text("فرعك:", "Your branch:")} <strong>{initialBranch}</strong>
        </p>
      )}
      {callTicketMode && (
        <label className="text-sm font-medium">
          {text("اسم الموظف", "Employee name")}
          <input
            required
            minLength={2}
            maxLength={120}
            value={requesterName}
            onChange={(event) => setRequesterName(event.target.value)}
            className="mt-1 w-full rounded border px-3 py-2"
            placeholder={text("اسم الموظف صاحب المشكلة", "Name of the employee reporting the issue")}
          />
        </label>
      )}
      <label ref={emailLabelRef} className={`relative text-sm font-medium ${callTicketMode ? "" : "md:col-span-2"}`}>
        {callTicketMode ? text("بريد الموظف (اختياري)", "Employee email (optional)") : text("تقديم الطلب نيابة عن زميل (اختياري)", "Submit this request on behalf of a colleague (optional)")}
        <input
          type="email"
          maxLength={254}
          dir="ltr"
          value={requesterEmail}
          onChange={(event) => setRequesterEmail(event.target.value)}
          className="mt-1 w-full rounded border px-3 py-2"
          placeholder={callTicketMode ? text("اكتب البريد يدويًا أو ابحث في cPanel Mails", "Enter an email or search cPanel Mails") : text("أدخل البريد الإلكتروني للزميل", "Enter your colleague's email address")}
          autoComplete="off"
        />
        <span className="mt-1 block text-xs font-normal text-slate-500">
          {callTicketMode
            ? text("اكتب البريد يدويًا أو اختر عنوانًا محفوظًا؛ البريد اختياري.", "Enter an email address or choose a saved one. Email is optional.")
            : text("اترك الحقل فارغًا إذا كنت تقدم الطلب لنفسك. يجب أن يكون الزميل من فرعك.", "Leave this blank to submit for yourself. Your colleague must be from your branch.")}
        </span>
        <FloatingPanel
          open={Boolean(callTicketMode && (emailSuggestions.length > 0 || loadingEmails))}
          anchorRef={emailLabelRef}
          matchAnchorWidth
          onDismiss={() => { setEmailSuggestions([]); setLoadingEmails(false); }}
          className="rounded border bg-white shadow-lg"
        >
            {loadingEmails && <p className="px-3 py-2 text-xs text-slate-500">{text("جارٍ البحث...", "Searching...")}</p>}
            {emailSuggestions.map((account) => (
              <button
                key={account.username}
                type="button"
                onClick={() => {
                  setRequesterEmail(account.username);
                  if (account.displayName) setRequesterName(account.displayName);
                  setEmailSuggestions([]);
                }}
                className="block w-full px-3 py-2 text-left text-sm hover:bg-blue-50"
                dir="ltr"
              >
                <span className="block" dir="ltr">{account.username}</span>
                {account.displayName && <span className="block text-xs text-slate-600">{account.displayName}</span>}
              </button>
            ))}
        </FloatingPanel>
        {canAddRequesterEmail && (
          <button
            type="button"
            disabled={savingEmail}
            onClick={() => void addEmailToCpanel()}
            className="mt-2 rounded border border-blue-700 px-3 py-1 text-xs text-blue-700 disabled:opacity-50"
          >{savingEmail ? text("جارٍ الإضافة...", "Adding...") : text("إضافة هذا البريد إلى cPanel Mails لاستخدامه لاحقًا", "Add this email to cPanel Mails for future use")}</button>
        )}
      </label>
      {callTicketMode && (
        <>
          <label className="text-sm font-medium">
            {text("مكان الموظف", "Employee location")}
            <select
              required
              value={requesterLocation}
              onChange={(event) => {
                setRequesterLocation(event.target.value);
                if (!branch && showBranch) setBranch(event.target.value);
              }}
              className="mt-1 w-full rounded border px-3 py-2"
            >
              <option value="">{text("اختر الفرع", "Select a branch")}</option>
              {availableBranches.map((value) => <option key={value} value={value}>{value}</option>)}
              {requesterLocation && !availableBranches.includes(requesterLocation) && (
                <option value={requesterLocation}>{requesterLocation}</option>
              )}
            </select>
          </label>
          <label className="text-sm font-medium">
            {text("تاريخ ووقت فتح التذكرة", "Ticket creation date and time")}
            <input
              required
              type="datetime-local"
              value={createdAt}
              onChange={(event) => setCreatedAt(event.target.value)}
              className="mt-1 w-full rounded border px-3 py-2"
            />
          </label>
        </>
      )}
      <label className="text-sm font-medium md:col-span-2">
        {text("رقم هاتف للتواصل", "Contact phone number")}
        <input
          type="tel"
          inputMode="tel"
          maxLength={32}
          dir="ltr"
          value={requesterPhone}
          onChange={(event) => setRequesterPhone(event.target.value)}
          className="mt-1 w-full rounded border px-3 py-2"
          placeholder={text("أدخل رقم هاتفك للتواصل بخصوص الطلب", "Enter a phone number for follow-up about this ticket")}
        />
      </label>
      {callTicketMode ? (
        <>
          <div>
            <CentralizedSelect
              id="ticket-branch"
              mode="single"
              label={text("الفرع", "Branch")}
              value={branch}
              onChange={setBranch}
              options={availableBranches.map((value) => ({ value, label: value }))}
              placeholder={text("ابحث عن الفرع", "Search branches")}
              emptyMessage={text("لا توجد فروع مطابقة.", "No matching branches.")}
              loadingMessage={text("جارٍ تحميل الفروع...", "Loading branches...")}
              retryLabel={text("إعادة المحاولة", "Retry")}
              createErrorFallback={text("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
              selectedLabel={text("الفروع المحددة", "Selected branches")}
              removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
              required
              loading={loadingBranches}
              disabled={loadingBranches || (!showBranch && Boolean(initialBranch))}
              canCreate={allowBranchCreate}
              onCreate={allowBranchCreate ? addBranch : undefined}
              createLabel={(name) => text(`إضافة فرع «${name}»`, `Add branch “${name}”`)}
            />
            {!loadingBranches && availableBranches.length === 0 && !initialBranch && (
              <span className="mt-1 block text-xs font-normal text-red-700">{text("لا توجد فروع مضافة؛ أضف فرعًا من إعدادات الفروع أولًا.", "No branches have been added. Add one in Branch Settings first.")}</span>
            )}
          </div>
          <div>
            <CentralizedSelect
              id="ticket-department"
              mode="single"
              label={text("الإدارة", "Department")}
              value={department}
              onChange={setDepartment}
              options={departmentOptions}
              placeholder={text("ابحث عن الإدارة", "Search departments")}
              emptyMessage={text("لا توجد إدارات مطابقة.", "No matching departments.")}
              loadingMessage={text("جارٍ تحميل الإدارات...", "Loading departments...")}
              retryLabel={text("إعادة المحاولة", "Retry")}
              createErrorFallback={text("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
              selectedLabel={text("الإدارات المحددة", "Selected departments")}
              removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
              required
              loading={loadingLookups}
              canCreate={allowCatalogCreate}
              onCreate={allowCatalogCreate ? addDepartment : undefined}
              createLabel={(name) => text(`إضافة إدارة «${name}»`, `Add department “${name}”`)}
            />
            {!loadingLookups && departmentOptions.length === 0 && (
              <span className="mt-1 block text-xs font-normal text-red-700">{text("لا توجد إدارات؛ أضفها من الإعدادات ← القوائم والقواعد.", "No departments yet; add them in Settings → Lists & rules.")}</span>
            )}
          </div>
          <CentralizedSelect
            id="ticket-title"
            mode="single"
            label={text("عنوان الطلب", "Ticket title")}
            value={title}
            onChange={setTitle}
            options={issueOptions}
            placeholder={text("اختر مشكلة متكررة أو اكتب عنوان المشكلة", "Choose a recurring issue or type a custom title")}
            emptyMessage={text("لا توجد مشاكل متكررة مطابقة.", "No matching recurring issues.")}
            loadingMessage={text("جارٍ تحميل المشاكل المتكررة...", "Loading recurring issues...")}
            retryLabel={text("إعادة المحاولة", "Retry")}
            createErrorFallback={text("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
            selectedLabel={text("المشاكل المحددة", "Selected issues")}
            removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
            required
            minLength={3}
            maxLength={160}
            loading={loadingLookups}
            canCreate={allowCatalogCreate}
            onCreate={allowCatalogCreate ? addRecurringIssue : undefined}
            allowCustom
            useCustomLabel={(name) => text(`استخدام عنوان «${name}» فقط`, `Use “${name}” as a custom title`)}
            createLabel={(name) => text(`إضافة «${name}» إلى المشاكل المتكررة`, `Add “${name}” to recurring issues`)}
            className="md:col-span-2"
          />
        </>
      ) : (
        <div className="md:col-span-2">
          <CentralizedSelect
            id="ticket-title"
            mode="single"
            label={text("عنوان الطلب", "Ticket title")}
            value={title}
            onChange={setTitle}
            options={issueOptions}
            placeholder={text("اختر مشكلة متكررة أو اكتب عنوان المشكلة", "Choose a recurring issue or type a custom title")}
            emptyMessage={text("لا توجد مشاكل متكررة مطابقة.", "No matching recurring issues.")}
            loadingMessage={text("جارٍ تحميل المشاكل المتكررة...", "Loading recurring issues...")}
            retryLabel={text("إعادة المحاولة", "Retry")}
            createErrorFallback={text("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
            selectedLabel={text("المشاكل المحددة", "Selected issues")}
            removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
            required
            minLength={3}
            maxLength={160}
            loading={loadingLookups}
            canCreate={allowCatalogCreate}
            onCreate={allowCatalogCreate ? addRecurringIssue : undefined}
            allowCustom
            useCustomLabel={(name) => text(`استخدام عنوان «${name}» فقط`, `Use “${name}” as a custom title`)}
            createLabel={(name) => text(`إضافة «${name}» إلى المشاكل المتكررة`, `Add “${name}” to recurring issues`)}
          />
        </div>
      )}
      <label className="text-sm font-medium">
        {text("التصنيف", "Category")}
        <select dir="ltr" value={category} onChange={(event) => setCategory(event.target.value as TicketCategory)} className="mt-1 w-full rounded border px-3 py-2">
          {categories.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      {category === "PRINTER" && (
        <>
          <label className="text-sm font-medium">
            {text("اسم الطابعة", "Printer name")}
            <input
              required
              maxLength={120}
              value={printerName}
              onChange={(event) => setPrinterName(event.target.value)}
              className="mt-1 w-full rounded border px-3 py-2"
              placeholder={text("مثال: طابعة قسم الحسابات", "e.g. Accounting department printer")}
            />
          </label>
          <label className="text-sm font-medium">
            {text("موديل الطابعة", "Printer model")}
            <input
              required
              maxLength={120}
              value={printerModel}
              onChange={(event) => setPrinterModel(event.target.value)}
              className="mt-1 w-full rounded border px-3 py-2"
              placeholder={text("مثال: HP LaserJet Pro M404", "e.g. HP LaserJet Pro M404")}
            />
          </label>
        </>
      )}
      <label className="text-sm font-medium">
        {text("الأولوية", "Priority")}
        <select dir="ltr" value={priority} onChange={(event) => setPriority(event.target.value as TicketPriority)} className="mt-1 w-full rounded border px-3 py-2">
          {priorities.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      <fieldset className="grid gap-3 rounded border p-3 md:col-span-2 md:grid-cols-3">
        <legend className="px-1 text-sm font-medium">{text("الدعم عن بُعد (اختياري، يمكن اختيار أكثر من واحد)", "Remote support (optional, select any combination)")}</legend>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={remoteMethods.includes("VNC")} onChange={() => toggleRemoteMethod("VNC")} /> VNC
          </label>
          <input
            dir="ltr"
            value={vncId}
            onChange={(event) => setVncId(event.target.value)}
            maxLength={100}
            disabled={!remoteMethods.includes("VNC")}
            required={remoteMethods.includes("VNC")}
            aria-label={text("رقم VNC", "VNC ID")}
            placeholder={text("رقم VNC", "VNC ID")}
            className="w-full rounded border px-3 py-2 disabled:bg-slate-100"
          />
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={remoteMethods.includes("ANYDESK")} onChange={() => toggleRemoteMethod("ANYDESK")} /> AnyDesk
          </label>
          <input
            dir="ltr"
            value={anydeskId}
            onChange={(event) => setAnydeskId(event.target.value)}
            maxLength={100}
            disabled={!remoteMethods.includes("ANYDESK")}
            required={remoteMethods.includes("ANYDESK")}
            aria-label={text("رقم AnyDesk", "AnyDesk ID")}
            placeholder={text("رقم AnyDesk", "AnyDesk ID")}
            className="w-full rounded border px-3 py-2 disabled:bg-slate-100"
          />
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={remoteMethods.includes("ON_LOCATION")} onChange={() => toggleRemoteMethod("ON_LOCATION")} />
          <span>On-location <span className="block text-xs text-slate-500">{text("زيارة الموظف في مكانه", "Visit the employee on site")}</span></span>
        </label>
      </fieldset>
      {showBranch && !callTicketMode && (
        <div>
          <CentralizedSelect
            id="ticket-branch"
            mode="single"
            label={text("الفرع", "Branch")}
            value={branch}
            onChange={setBranch}
            options={availableBranches.map((value) => ({ value, label: value }))}
            placeholder={text("ابحث عن الفرع", "Search branches")}
            emptyMessage={text("لا توجد فروع مطابقة.", "No matching branches.")}
            loadingMessage={text("جارٍ تحميل الفروع...", "Loading branches...")}
            retryLabel={text("إعادة المحاولة", "Retry")}
            createErrorFallback={text("تعذر إضافة القيمة. أعد المحاولة.", "Unable to add this value. Try again.")}
            selectedLabel={text("الفروع المحددة", "Selected branches")}
            removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
            required
            loading={loadingBranches}
            disabled={loadingBranches}
            canCreate={allowBranchCreate}
            onCreate={allowBranchCreate ? addBranch : undefined}
            createLabel={(name) => text(`إضافة فرع «${name}»`, `Add branch “${name}”`)}
          />
          {!loadingBranches && availableBranches.length === 0 && (
            <span className="mt-1 block text-xs font-normal text-red-700">{text("لا توجد فروع مضافة؛ أضف فرعًا من إعدادات الفروع أولًا.", "No branches have been added. Add one in Branch Settings first.")}</span>
          )}
        </div>
      )}
      <label className="text-sm font-medium md:col-span-2">
        {text("وصف المشكلة", "Problem description")}
        <textarea required minLength={5} maxLength={10000} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
      </label>
      <label className="text-sm font-medium md:col-span-2">
        {text("مرفق (PDF أو PNG أو JPEG، بحد أقصى 5MB)", "Attachment (PDF, PNG, or JPEG; max 5 MB)")}
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          onChange={(event) => {
            const selected = event.target.files?.[0] ?? null;
            if (selected && (!allowedTypes.includes(selected.type) || selected.size > 5 * 1024 * 1024)) {
              setError(text("المرفق يجب أن يكون PDF أو PNG أو JPEG وألا يتجاوز 5MB.", "The attachment must be a PDF, PNG, or JPEG file no larger than 5 MB."));
              event.target.value = "";
              setFile(null);
              return;
            }
            setError("");
            setFile(selected);
          }}
          className="mt-1 block w-full rounded border px-3 py-2"
        />
      </label>
      <button disabled={saving} className="rounded bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60 md:col-span-2">
        {saving ? text("جارٍ الإرسال...", "Submitting...") : text("إرسال الطلب", "Submit Ticket")}
      </button>
    </form>
  );
}
