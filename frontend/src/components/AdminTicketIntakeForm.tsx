import { FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { isAxiosError } from "axios";
import {
  AppUser,
  CpanelAccount,
  RemoteSupportType,
  TicketCategory,
  TicketPriority,
  authApi,
  inventoryApi,
  lookupsApi,
} from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import {
  ticketCategoryLabels,
  ticketCategoryLabelsEnglish,
  ticketPriorityLabels,
  ticketPriorityLabelsEnglish,
} from "../lib/labels";
import { CentralizedSelect, CentralizedSelectOption } from "./ui/CentralizedSelect";
import { FloatingPanel } from "./ui/FloatingPanel";
import { EmployeePicker, employeeEmail, employeeIdentifier } from "./tickets/EmployeePicker";
import { EmployeeCreateDialog } from "./tickets/EmployeeCreateDialog";
import { applyCreatedEmployeeSelection } from "./tickets/employeeCreationHelpers";
import type { TicketEmployeeOption } from "../lib/api";

type ReportedVia = "Phone" | "Walk-in" | "Other";

const allowedAttachmentTypes = ["application/pdf", "image/png", "image/jpeg"];
const maxAttachmentBytes = 5 * 1024 * 1024;
const categories = Object.keys(ticketCategoryLabels) as TicketCategory[];
const priorities: TicketPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const reportedViaOptions: ReportedVia[] = ["Phone", "Walk-in", "Other"];
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const inputClass =
  "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-100";

interface AdminTicketIntakeFormProps {
  user: AppUser;
}

export function AdminTicketIntakeForm({ user }: AdminTicketIntakeFormProps) {
  const { isEnglish } = useLanguage();
  const { hasPermission, isSuperAdmin } = usePermissions();
  const text = (arabic: string, english: string) => (isEnglish ? english : arabic);
  const canManageLookups = hasPermission("lookups.manage");
  const canViewCpanel = hasPermission("cpanel.view");
  const canManageCpanel = hasPermission("cpanel.manage");
  const canCreateEmployee =
    hasPermission("tickets.create") &&
    hasPermission("tickets.progress") &&
    hasPermission("users.view");

  const [employee, setEmployee] = useState<TicketEmployeeOption | null>(null);
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [reporterSame, setReporterSame] = useState(true);
  const [reporter, setReporter] = useState<TicketEmployeeOption | null>(null);
  const [reportedVia, setReportedVia] = useState<ReportedVia>("Phone");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<TicketCategory>("HARDWARE");
  const [priority, setPriority] = useState<TicketPriority>("MEDIUM");
  const [printerName, setPrinterName] = useState("");
  const [printerModel, setPrinterModel] = useState("");
  const [remoteMethods, setRemoteMethods] = useState<RemoteSupportType[]>([]);
  const [vncId, setVncId] = useState("");
  const [anydeskId, setAnydeskId] = useState("");
  const [visitLocation, setVisitLocation] = useState("");
  const [branchOverride, setBranchOverride] = useState("");
  const [branchOptions, setBranchOptions] = useState<CentralizedSelectOption[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [issueOptions, setIssueOptions] = useState<CentralizedSelectOption[]>([]);
  const [loadingLookups, setLoadingLookups] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [lookupRetry, setLookupRetry] = useState(0);
  const [emailSuggestions, setEmailSuggestions] = useState<CpanelAccount[]>([]);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [searchedEmailPrefix, setSearchedEmailPrefix] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [employeeCreateOpen, setEmployeeCreateOpen] = useState(false);
  const [employeeCreateName, setEmployeeCreateName] = useState("");
  const [employeeRefreshKey, setEmployeeRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const emailWrapRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createdTicket, setCreatedTicket] = useState<{
    id: string;
    ticketNumber: number;
    attachmentError?: string;
  } | null>(null);
  const effectiveBranch = isSuperAdmin
    ? branchOverride || employee?.branch || ""
    : employee?.branch || "";
  const reporterId = reporterSame ? employee?.id : reporter?.id;
  const normalizedContactEmail = contactEmail.trim().toLowerCase();
  const canAddContactEmail =
    canManageCpanel &&
    isEmail(normalizedContactEmail) &&
    Boolean(employee?.fullName) &&
    searchedEmailPrefix === normalizedContactEmail &&
    !loadingEmails &&
    !emailSuggestions.some((account) => account.username.toLowerCase() === normalizedContactEmail);

  useEffect(() => {
    let active = true;
    setLoadingLookups(true);
    setLookupError("");
    lookupsApi.list("RECURRING_ISSUE")
      .then(({ data }) => {
        if (!active) return;
        setIssueOptions(data.map((item) => ({ value: item.name, label: item.name })));
      })
      .catch(() => {
        if (active) setLookupError(text("تعذر تحميل المشاكل المتكررة.", "Unable to load recurring issues."));
      })
      .finally(() => {
        if (active) setLoadingLookups(false);
      });
    return () => { active = false; };
  }, [isEnglish, lookupRetry]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let active = true;
    setLoadingBranches(true);
    ticketsApi.branches()
      .then(({ data }) => {
        if (active) setBranchOptions(data.map(({ name }) => ({ value: name, label: name })));
      })
      .catch(() => {
        if (active) {
          setFieldErrors((current) => ({
            ...current,
            branch: text("تعذر تحميل قائمة الفروع.", "Unable to load the branch list."),
          }));
        }
      })
      .finally(() => {
        if (active) setLoadingBranches(false);
      });
    return () => { active = false; };
  }, [isSuperAdmin, isEnglish]);

  useEffect(() => {
    const prefix = contactEmail.trim();
    if (!canViewCpanel || prefix.length === 0) {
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
        .catch(() => undefined)
        .finally(() => {
          if (active) setLoadingEmails(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [canViewCpanel, contactEmail]);
  const handleEmployeeChange = (selected: TicketEmployeeOption | null) => {
    setEmployee(selected);
    setFieldErrors((current) => ({ ...current, employee: "" }));
    setReporterSame(true);
    setReporter(null);
    setBranchOverride(selected?.branch ?? "");
    setVisitLocation("");
    setContactPhone(selected?.phone ?? "");
    setContactEmail(employeeEmail(selected));
    setEmailSuggestions([]);
    setSearchedEmailPrefix("");
  };

  const handleCreatedEmployee = (created: TicketEmployeeOption) => {
    const selection = applyCreatedEmployeeSelection(
      { employee, contactPhone, contactEmail, branchOverride },
      created,
    );
    setEmployee(selection.employee);
    setContactPhone(selection.contactPhone);
    setContactEmail(selection.contactEmail);
    setBranchOverride(selection.branchOverride);
    setFieldErrors((current) => ({ ...current, employee: "" }));
    setEmailSuggestions([]);
    setSearchedEmailPrefix("");
    setEmployeeCreateOpen(false);
    setEmployeeRefreshKey((current) => current + 1);
  };

  const toggleRemoteMethod = (method: RemoteSupportType) =>
    setRemoteMethods((current) =>
      current.includes(method) ? current.filter((item) => item !== method) : [...current, method],
    );

  const addEmailToCpanel = async () => {
    const email = contactEmail.trim().toLowerCase();
    if (!email || !employee) return;
    setSavingEmail(true);
    try {
      const { data } = await authApi.addCpanelAccount(email, employee.fullName);
      setContactEmail(data.username);
      setEmailSuggestions([data]);
      setSearchedEmailPrefix(email);
    } catch (requestError: unknown) {
      const status = isAxiosError(requestError) ? requestError.response?.status : undefined;
      setError(status === 409
        ? text("البريد موجود بالفعل في cPanel Mails. يمكنك اختياره من نتائج البحث.", "This email already exists in cPanel Mails. Select it from the search results.")
        : text("تعذرت إضافة البريد إلى cPanel Mails.", "Unable to add the email to cPanel Mails."));
    } finally {
      setSavingEmail(false);
    }
  };

  const addRecurringIssue = async (name: string) => {
    try {
      const { data } = await lookupsApi.create("RECURRING_ISSUE", name);
      const option = { value: data.name, label: data.name };
      setIssueOptions((current) =>
        current.some((item) => item.value === option.value)
          ? current
          : [...current, option].sort((a, b) => a.label.localeCompare(b.label)),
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
      setBranchOptions((current) =>
        current.some((item) => item.value === data.name)
          ? current
          : [...current, { value: data.name, label: data.name }].sort((a, b) => a.label.localeCompare(b.label)),
      );
      return { value: data.name, label: data.name };
    } catch (requestError) {
      const status = isAxiosError(requestError) ? requestError.response?.status : undefined;
      throw new Error(status === 400
        ? text("الفرع موجود بالفعل أو أن الاسم غير صالح.", "The branch already exists or the name is invalid.")
        : text("تعذر إضافة الفرع.", "Unable to add the branch."));
    }
  };

  const resetForm = () => {
    setEmployee(null);
    setContactPhone("");
    setContactEmail("");
    setReporterSame(true);
    setReporter(null);
    setReportedVia("Phone");
    setTitle("");
    setDescription("");
    setCategory("HARDWARE");
    setPriority("MEDIUM");
    setPrinterName("");
    setPrinterModel("");
    setRemoteMethods([]);
    setVncId("");
    setAnydeskId("");
    setVisitLocation("");
    setBranchOverride("");
    setFile(null);
    setFileError("");
    setError("");
    setFieldErrors({});
    setEmailSuggestions([]);
    setSearchedEmailPrefix("");
    setCreatedTicket(null);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current) return;
    setError("");
    const errors: Record<string, string> = {};
    if (!employee) errors.employee = text("ابحث واختر الموظف المتأثر.", "Search and select the affected employee.");
    if (employee && !effectiveBranch) errors.branch = text("الموظف المحدد غير مرتبط بفرع.", "The selected employee has no assigned branch.");
    if (!reporterSame && !reporter) errors.reporter = text("اختر الشخص الذي أبلغ عن المشكلة.", "Select the person who reported the problem.");
    const ticketTitle = title.trim();
    if (ticketTitle.length < 3 || ticketTitle.length > 160) {
      errors.title = text("عنوان التذكرة يجب أن يكون بين 3 و160 حرفًا.", "The ticket title must be between 3 and 160 characters.");
    }
    const trimmedDescription = description.trim();
    if (trimmedDescription.length < 5) {
      errors.description = text("وصف المشكلة يجب أن يكون 5 أحرف على الأقل.", "The problem description must be at least 5 characters.");
    }
    if (category === "PRINTER") {
      if (!printerName.trim()) errors.printerName = text("أدخل اسم الطابعة.", "Enter the printer name.");
      if (!printerModel.trim()) errors.printerModel = text("أدخل موديل الطابعة.", "Enter the printer model.");
    }
    if (remoteMethods.includes("VNC") && !vncId.trim()) {
      errors.vncId = text("أدخل رقم VNC.", "Enter the VNC ID.");
    }
    if (remoteMethods.includes("ANYDESK") && !anydeskId.trim()) {
      errors.anydeskId = text("أدخل رقم AnyDesk.", "Enter the AnyDesk ID.");
    }
    if (contactEmail.trim() && !isEmail(contactEmail.trim())) {
      errors.contactEmail = text("أدخل بريدًا إلكترونيًا صحيحًا.", "Enter a valid email address.");
    }
    const printerPrefix = category === "PRINTER"
      ? text(
          `اسم الطابعة: ${printerName.trim()}\nموديل الطابعة: ${printerModel.trim()}\n\n`,
          `Printer name: ${printerName.trim()}\nPrinter model: ${printerModel.trim()}\n\n`,
        )
      : "";
    if ((printerPrefix + trimmedDescription).length > 10000) {
      errors.description = text("الوصف مع بيانات الطابعة يجب ألا يتجاوز 10000 حرف.", "The description, including printer details, must not exceed 10,000 characters.");
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError(text("يرجى تصحيح الحقول المطلوبة أدناه.", "Please correct the highlighted fields below."));
      window.setTimeout(() => errorSummaryRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
      return;
    }
    setSaving(true);
    savingRef.current = true;
    try {
      const { data: ticket } = await ticketsApi.create({
        title: ticketTitle,
        description: `${printerPrefix}${trimmedDescription}`,
        category,
        priority,
        affectedEmployeeId: employee!.id,
        requesterEmail: contactEmail.trim(),
        requesterPhone: contactPhone.trim(),
        ...(employee!.department ? { departmentId: employee!.department } : {}),
        ...(effectiveBranch ? { branch: effectiveBranch } : {}),
        ...(remoteMethods.length > 0 ? {
          remoteSupportMethods: remoteMethods,
          ...(remoteMethods.includes("VNC") ? { vncId: vncId.trim() } : {}),
          ...(remoteMethods.includes("ANYDESK") ? { anydeskId: anydeskId.trim() } : {}),
        } : {}),
        ...(remoteMethods.includes("ON_LOCATION") && visitLocation.trim()
          ? { requesterLocation: visitLocation.trim() }
          : {}),
        ...(reporterId ? { reportedBy: reporterId } : {}),
        reportedVia,
      });
      let attachmentError: string | undefined;
      if (file) {
        try {
          await ticketsApi.upload(ticket.id, file);
        } catch {
          attachmentError = text(
            "تم إنشاء التذكرة، لكن تعذر رفع المرفق. يمكنك إضافته من تفاصيل التذكرة.",
            "The ticket was created, but the attachment could not be uploaded. You can add it from the ticket details.",
          );
        }
      }
      setCreatedTicket({ id: ticket.id, ticketNumber: ticket.ticketNumber, attachmentError });
    } catch (requestError: unknown) {
      const responseMessage = isAxiosError(requestError)
        ? (requestError.response?.data as { message?: unknown } | undefined)?.message
        : undefined;
      setError(typeof responseMessage === "string" && responseMessage.trim()
        ? responseMessage
        : text("تعذر إنشاء التذكرة. تحقق من البيانات وحاول مرة أخرى.", "Unable to create the ticket. Check the information and try again."));
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };
  if (createdTicket) {
    return (
      <section className="ui-card space-y-4 p-6" role="status" aria-live="polite">
        <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-900">
          <p className="text-base font-semibold">
            {text(
              `تم إنشاء التذكرة رقم #${createdTicket.ticketNumber} بنجاح.`,
              `Ticket #${createdTicket.ticketNumber} was created successfully.`,
            )}
          </p>
          <p className="mt-1 text-sm">
            {text(
              "تم تسجيل المنشئ والموظف المتأثر ومصدر البلاغ تلقائيًا بواسطة الخادم.",
              "The creator, affected employee, and reporting source were recorded automatically by the server.",
            )}
          </p>
        </div>
        {createdTicket.attachmentError && (
          <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {createdTicket.attachmentError}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={resetForm}
            className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
          >
            {text("إنشاء تذكرة أخرى", "Create another ticket")}
          </button>
          <Link
            to="/admin/tickets"
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
          >
            {text("العودة إلى سجل التذاكر", "Back to the ticket log")}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
    <form onSubmit={submit} noValidate className="space-y-6">
      {error && (
        <div ref={errorSummaryRef} role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <section className="ui-card space-y-5 p-5 sm:p-6">
        <header className="flex items-start gap-3 border-b border-slate-200 pb-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white" aria-hidden="true">1</span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{text("معلومات الموظف", "Employee Information")}</h2>
            <p className="text-sm text-slate-600">{text("ابحث عن الموظف المتأثر لاسترجاع بياناته تلقائيًا.", "Search for the affected employee to retrieve their details automatically.")}</p>
          </div>
        </header>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {text("أنت تنشئ هذه التذكرة بصفتك:", "You are creating this ticket as:")}{" "}
          <strong>{user.fullName}</strong> <span className="text-slate-500">({user.role})</span> — {text("المنشئ (Created By)", "Created By")}
        </div>
        <EmployeePicker
          id="intake-employee"
          label={text("الموظف المتأثر", "Affected employee")}
          value={employee}
          onChange={handleEmployeeChange}
          placeholder={text("ابحث بالاسم أو معرف الموظف أو البريد", "Search by name, employee ID, or email")}
          helperText={text(
            "ابحث بالاسم أو معرف الموظف أو البريد الإلكتروني. الفرع والإدارة يُستخرجان من سجل الموظف.",
            "Search by name, employee ID, or email. Branch and department are derived from the employee record.",
          )}
          required
          error={fieldErrors.employee}
          canCreateEmployee={canCreateEmployee}
          onCreateEmployee={(query) => {
            setEmployeeCreateName(query);
            setEmployeeCreateOpen(true);
          }}
          createLabel={text("إنشاء موظف جديد", "Create New Employee")}
          refreshKey={employeeRefreshKey}
        />
        {employee && (
          <dl className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs font-medium text-slate-500">{text("الاسم الكامل", "Full name")}</dt>
              <dd className="font-medium text-slate-900">{employee.fullName}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">{text("معرف الموظف", "Employee ID")}</dt>
              <dd className="font-mono text-slate-900" dir="ltr">{employeeIdentifier(employee)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">{text("البريد المسجل", "Registered email")}</dt>
              <dd className="truncate text-slate-900" dir="ltr">{employeeEmail(employee) || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">{text("الفرع المستخرج", "Derived branch")}</dt>
              <dd className="text-slate-900">{employee.branch || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">{text("الإدارة المستخرجة", "Derived department")}</dt>
              <dd className="text-slate-900">{employee.department || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">{text("الهاتف المسجل", "Registered phone")}</dt>
              <dd className="text-slate-900" dir="ltr">{employee.phone || "—"}</dd>
            </div>
          </dl>
        )}
        {employee && (
          <>
            {isSuperAdmin ? (
              <CentralizedSelect
                id="intake-branch-override"
                mode="single"
                label={text("فرع التذكرة (افتراضيًا فرع الموظف)", "Ticket branch (defaults to employee branch)")}
                value={branchOverride}
                onChange={setBranchOverride}
                options={branchOptions}
                placeholder={text("ابحث عن الفرع", "Search branches")}
                emptyMessage={text("لا توجد فروع مطابقة.", "No matching branches.")}
                loadingMessage={text("جارٍ تحميل الفروع...", "Loading branches...")}
                retryLabel={text("إعادة المحاولة", "Retry")}
                createErrorFallback={text("تعذر إضافة الفرع.", "Unable to add the branch.")}
                selectedLabel={text("الفروع المحددة", "Selected branches")}
                removeLabel={(label) => text(`إزالة ${label}`, `Remove ${label}`)}
                required
                loading={loadingBranches}
                error={fieldErrors.branch}
                canCreate
                onCreate={addBranch}
                createLabel={(name) => text(`إضافة فرع «${name}»`, `Add branch “${name}”`)}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-slate-700">
                  {text("الفرع:", "Branch:")} <strong>{effectiveBranch || "—"}</strong>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-slate-700">
                  {text("الإدارة:", "Department:")} <strong>{employee.department || "—"}</strong>
                </span>
                {fieldErrors.branch && <span role="alert" className="text-xs text-red-700">{fieldErrors.branch}</span>}
              </div>
            )}
            {!employee.department && (
              <p className="text-xs text-amber-700">
                {text(
                  "سجل الموظف لا يحتوي على إدارة؛ يمكن متابعة إنشاء التذكرة بدون إدارة.",
                  "The employee record has no department; the ticket can still be created without one.",
                )}
              </p>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <label htmlFor="intake-phone" className="block text-sm font-medium text-slate-800">
                {text("هاتف التواصل", "Contact phone")}
                <input
                  id="intake-phone"
                  type="tel"
                  inputMode="tel"
                  maxLength={32}
                  dir="ltr"
                  value={contactPhone}
                  onChange={(event) => setContactPhone(event.target.value)}
                  className={`mt-1.5 ${inputClass}`}
                  placeholder={text("رقم هاتف للتواصل", "Contact phone number")}
                />
                <span className="mt-1 block text-xs font-normal text-slate-500">
                  {text("يُعرض من سجل الموظف ويمكن تصحيحه.", "Prefilled from the employee record and may be corrected.")}
                </span>
              </label>
              <div ref={emailWrapRef} className="relative">
                <label htmlFor="intake-email" className="block text-sm font-medium text-slate-800">
                  {text("بريد الموظف", "Employee email")}{" "}
                  <span className="text-xs font-normal text-slate-500">{text("(اختياري)", "(optional)")}</span>
                  <input
                    id="intake-email"
                    type="email"
                    maxLength={254}
                    dir="ltr"
                    autoComplete="off"
                    value={contactEmail}
                    onChange={(event) => setContactEmail(event.target.value)}
                    className={`mt-1.5 ${inputClass} ${fieldErrors.contactEmail ? "border-red-400" : ""}`}
                    placeholder={text("اكتب البريد أو ابحث في cPanel Mails", "Enter an email or search cPanel Mails")}
                    aria-describedby="intake-email-help"
                  />
                </label>
                <span id="intake-email-help" className={`mt-1 block text-xs ${fieldErrors.contactEmail ? "text-red-700" : "text-slate-500"}`}>
                  {fieldErrors.contactEmail || (canViewCpanel
                    ? text("يمكنك اختيار بريد محفوظ من cPanel Mails أو تركه فارغًا.", "Choose a saved address from cPanel Mails or leave it blank.")
                    : text("اتركه فارغًا إذا لم يتوفر بريد.", "Leave it blank when no email is available."))}
                </span>
                <FloatingPanel
                  open={canViewCpanel && (emailSuggestions.length > 0 || loadingEmails)}
                  anchorRef={emailWrapRef}
                  matchAnchorWidth
                  onDismiss={() => { setEmailSuggestions([]); setLoadingEmails(false); }}
                  className="rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                >
                  {loadingEmails && (
                    <p className="px-3 py-2 text-xs text-slate-500">{text("جارٍ البحث...", "Searching...")}</p>
                  )}
                  {emailSuggestions.map((account) => (
                    <button
                      key={account.username}
                      type="button"
                      onClick={() => { setContactEmail(account.username); setEmailSuggestions([]); }}
                      className="block min-h-10 w-full rounded-md px-3 py-2 text-start text-sm hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700"
                      dir="ltr"
                    >
                      <span className="block text-slate-900">{account.username}</span>
                      {account.displayName && <span className="block text-xs text-slate-600">{account.displayName}</span>}
                    </button>
                  ))}
                </FloatingPanel>
                {canAddContactEmail && (
                  <button
                    type="button"
                    disabled={savingEmail}
                    onClick={() => void addEmailToCpanel()}
                    className="mt-2 rounded-lg border border-indigo-700 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                  >
                    {savingEmail
                      ? text("جارٍ الإضافة...", "Adding...")
                      : text("إضافة هذا البريد إلى cPanel Mails", "Add this email to cPanel Mails")}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      <section className="ui-card space-y-5 p-5 sm:p-6">
        <header className="flex items-start gap-3 border-b border-slate-200 pb-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white" aria-hidden="true">2</span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{text("تفاصيل التذكرة", "Ticket Details")}</h2>
            <p className="text-sm text-slate-600">{text("حدد المشكلة وأولوية المعالجة ومرفقات الدعم.", "Describe the issue, set its priority, and attach supporting files.")}</p>
          </div>
        </header>

        {lookupError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <span>{lookupError}</span>
            <button type="button" onClick={() => setLookupRetry((value) => value + 1)} className="font-semibold underline underline-offset-2">
              {text("إعادة المحاولة", "Retry")}
            </button>
          </div>
        )}

        <CentralizedSelect
          id="intake-title"
          mode="single"
          label={text("عنوان التذكرة", "Ticket title")}
          value={title}
          onChange={setTitle}
          options={issueOptions}
          placeholder={text("اختر مشكلة متكررة أو اكتب عنوانًا مخصصًا", "Choose a recurring issue or type a custom title")}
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
          error={fieldErrors.title}
          canCreate={canManageLookups}
          onCreate={canManageLookups ? addRecurringIssue : undefined}
          allowCustom
          useCustomLabel={(name) => text(`استخدام عنوان «${name}»`, `Use “${name}” as the title`)}
          createLabel={(name) => text(`إضافة «${name}» إلى المشاكل المتكررة`, `Add “${name}” to recurring issues`)}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <label htmlFor="intake-category" className="block text-sm font-medium text-slate-800">
            {text("التصنيف", "Category")} <span className="text-red-600" aria-hidden="true">*</span>
            <select
              id="intake-category"
              value={category}
              onChange={(event) => setCategory(event.target.value as TicketCategory)}
              className={`mt-1.5 ${inputClass}`}
            >
              {categories.map((value) => (
                <option key={value} value={value}>
                  {isEnglish ? ticketCategoryLabelsEnglish[value] : ticketCategoryLabels[value]}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="intake-priority" className="block text-sm font-medium text-slate-800">
            {text("الأولوية", "Priority")} <span className="text-red-600" aria-hidden="true">*</span>
            <select
              id="intake-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value as TicketPriority)}
              className={`mt-1.5 ${inputClass}`}
            >
              {priorities.map((value) => (
                <option key={value} value={value}>
                  {value === "URGENT"
                    ? text("حرجة", "Critical")
                    : isEnglish ? ticketPriorityLabelsEnglish[value] : ticketPriorityLabels[value]}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-slate-500">
              {text("تحدد الأولوية أهداف الاستجابة والحل وفق سياسة SLA.", "Priority drives response and resolution targets under the SLA policy.")}
            </span>
          </label>
        </div>
        {category === "PRINTER" && (
          <div className="grid gap-4 md:grid-cols-2">
            <label htmlFor="intake-printer-name" className="block text-sm font-medium text-slate-800">
              {text("اسم الطابعة", "Printer name")} <span className="text-red-600" aria-hidden="true">*</span>
              <input
                id="intake-printer-name"
                required
                maxLength={120}
                value={printerName}
                onChange={(event) => setPrinterName(event.target.value)}
                className={`mt-1.5 ${inputClass} ${fieldErrors.printerName ? "border-red-400" : ""}`}
                placeholder={text("مثال: طابعة قسم الحسابات", "e.g. Accounting department printer")}
                aria-invalid={fieldErrors.printerName ? true : undefined}
              />
              {fieldErrors.printerName && (
                <span role="alert" className="mt-1 block text-xs font-normal text-red-700">{fieldErrors.printerName}</span>
              )}
            </label>
            <label htmlFor="intake-printer-model" className="block text-sm font-medium text-slate-800">
              {text("موديل الطابعة", "Printer model")} <span className="text-red-600" aria-hidden="true">*</span>
              <input
                id="intake-printer-model"
                required
                maxLength={120}
                value={printerModel}
                onChange={(event) => setPrinterModel(event.target.value)}
                className={`mt-1.5 ${inputClass} ${fieldErrors.printerModel ? "border-red-400" : ""}`}
                placeholder={text("مثال: HP LaserJet Pro M404", "e.g. HP LaserJet Pro M404")}
                aria-invalid={fieldErrors.printerModel ? true : undefined}
              />
              {fieldErrors.printerModel && (
                <span role="alert" className="mt-1 block text-xs font-normal text-red-700">{fieldErrors.printerModel}</span>
              )}
            </label>
          </div>
        )}

        <div>
          <label htmlFor="intake-description" className="block text-sm font-medium text-slate-800">
            {text("وصف المشكلة", "Problem description")} <span className="text-red-600" aria-hidden="true">*</span>
            <textarea
              id="intake-description"
              required
              minLength={5}
              maxLength={10000}
              rows={5}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className={`mt-1.5 ${inputClass} ${fieldErrors.description ? "border-red-400" : ""}`}
              placeholder={text("اشرح المشكلة وما حدث وما تم تجربته حتى الآن.", "Describe the problem, what happened, and what has been tried so far.")}
              aria-invalid={fieldErrors.description ? true : undefined}
              aria-describedby="intake-description-help"
            />
          </label>
          <div id="intake-description-help" className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className={fieldErrors.description ? "text-red-700" : "text-slate-500"}>
              {fieldErrors.description || text("اذكر رسائل الخطأ وأي خطوات لإعادة إنتاج المشكلة.", "Include error messages and any steps to reproduce the issue.")}
            </span>
            <span className="text-slate-400" dir="ltr">{description.length}/10000</span>
          </div>
        </div>

        <div>
          <label htmlFor="intake-attachment" className="block text-sm font-medium text-slate-800">
            {text("المرفق", "Attachment")}{" "}
            <span className="text-xs font-normal text-slate-500">{text("(اختياري)", "(optional)")}</span>
            <input
              id="intake-attachment"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              onChange={(event) => {
                const selected = event.target.files?.[0] ?? null;
                if (selected && (!allowedAttachmentTypes.includes(selected.type) || selected.size > maxAttachmentBytes)) {
                  setFileError(text(
                    "المرفق يجب أن يكون PDF أو PNG أو JPEG وألا يتجاوز 5MB.",
                    "The attachment must be a PDF, PNG, or JPEG file no larger than 5 MB.",
                  ));
                  event.target.value = "";
                  setFile(null);
                  return;
                }
                setFileError("");
                setFile(selected);
              }}
              className="mt-1.5 block w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:me-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
              aria-describedby="intake-attachment-help"
              aria-invalid={fileError ? true : undefined}
            />
          </label>
          <p id="intake-attachment-help" className={`mt-1 text-xs ${fileError ? "text-red-700" : "text-slate-500"}`}>
            {fileError || (file
              ? text(
                  `الملف المحدد: ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)`,
                  `Selected file: ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)`,
                )
              : text("ملف PDF أو PNG أو JPEG بحد أقصى 5MB.", "PDF, PNG, or JPEG file up to 5 MB."))}
          </p>
        </div>
      </section>

      <section className="ui-card space-y-5 p-5 sm:p-6">
        <header className="flex items-start gap-3 border-b border-slate-200 pb-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white" aria-hidden="true">3</span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{text("طريقة الدعم", "Support Method")}</h2>
            <p className="text-sm text-slate-600">
              {text("يمكن اختيار أكثر من طريقة في نفس الوقت (اختياري).", "Multiple support methods can be selected at the same time (optional).")}
            </p>
          </div>
        </header>
        <fieldset className="grid gap-4 md:grid-cols-3">
          <legend className="sr-only">{text("طرق الدعم", "Support methods")}</legend>
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <label htmlFor="intake-remote-vnc" className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                id="intake-remote-vnc"
                type="checkbox"
                checked={remoteMethods.includes("VNC")}
                onChange={() => toggleRemoteMethod("VNC")}
                className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
              />
              {text("الدعم عبر VNC", "Remote support via VNC")}
            </label>
            {remoteMethods.includes("VNC") && (
              <label htmlFor="intake-vnc-id" className="block text-sm font-medium text-slate-800">
                {text("رقم VNC", "VNC ID")} <span className="text-red-600" aria-hidden="true">*</span>
                <input
                  id="intake-vnc-id"
                  required
                  maxLength={100}
                  dir="ltr"
                  value={vncId}
                  onChange={(event) => setVncId(event.target.value)}
                  placeholder={text("أدخل رقم VNC", "Enter the VNC ID")}
                  className={`mt-1.5 ${inputClass} ${fieldErrors.vncId ? "border-red-400" : ""}`}
                  aria-invalid={fieldErrors.vncId ? true : undefined}
                  aria-describedby={fieldErrors.vncId ? "intake-vnc-id-error" : undefined}
                />
                {fieldErrors.vncId && (
                  <span id="intake-vnc-id-error" role="alert" className="mt-1 block text-xs font-normal text-red-700">{fieldErrors.vncId}</span>
                )}
              </label>
            )}
          </div>
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <label htmlFor="intake-remote-anydesk" className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                id="intake-remote-anydesk"
                type="checkbox"
                checked={remoteMethods.includes("ANYDESK")}
                onChange={() => toggleRemoteMethod("ANYDESK")}
                className="h-4 w-4 rounded border-slate-300 text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
              />
              {text("الدعم عبر AnyDesk", "Remote support via AnyDesk")}
            </label>
            {remoteMethods.includes("ANYDESK") && (
              <label htmlFor="intake-anydesk-id" className="block text-sm font-medium text-slate-800">
                {text("رقم AnyDesk", "AnyDesk ID")} <span className="text-red-600" aria-hidden="true">*</span>
                <input
                  id="intake-anydesk-id"
                  required
                  maxLength={100}
                  dir="ltr"
                  value={anydeskId}
                  onChange={(event) => setAnydeskId(event.target.value)}
                  placeholder={text("أدخل رقم AnyDesk", "Enter the AnyDesk ID")}
                  className={`mt-1.5 ${inputClass} ${fieldErrors.anydeskId ? "border-red-400" : ""}`}
                  aria-invalid={fieldErrors.anydeskId ? true : undefined}
                  aria-describedby={fieldErrors.anydeskId ? "intake-anydesk-id-error" : undefined}
                />
                {fieldErrors.anydeskId && (
                  <span id="intake-anydesk-id-error" role="alert" className="mt-1 block text-xs font-normal text-red-700">{fieldErrors.anydeskId}</span>
                )}
              </label>
            )}
          </div>
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <label htmlFor="intake-remote-onsite" className="flex min-h-11 cursor-pointer items-start gap-2 text-sm font-medium text-slate-800">
              <input
                id="intake-remote-onsite"
                type="checkbox"
                checked={remoteMethods.includes("ON_LOCATION")}
                onChange={() => toggleRemoteMethod("ON_LOCATION")}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
              />
              <span>
                {text("زيارة ميدانية", "On-site visit")}
                <span className="block text-xs font-normal text-slate-500">
                  {text("زيارة الموظف في موقعه.", "Visit the employee on site.")}
                </span>
              </span>
            </label>
            {remoteMethods.includes("ON_LOCATION") && (
              <label htmlFor="intake-visit-location" className="block text-sm font-medium text-slate-800">
                {text("موقع الزيارة", "Visit location")}{" "}
                <span className="text-xs font-normal text-slate-500">{text("(اختياري)", "(optional)")}</span>
                <input
                  id="intake-visit-location"
                  maxLength={160}
                  value={visitLocation}
                  onChange={(event) => setVisitLocation(event.target.value)}
                  placeholder={text("افتراضيًا فرع الموظف؛ حدد موقعًا مختلفًا إن وجد", "Defaults to the employee branch; enter a different location if needed")}
                  className={`mt-1.5 ${inputClass}`}
                  aria-describedby="intake-visit-location-help"
                />
                <span id="intake-visit-location-help" className="mt-1 block text-xs font-normal text-slate-500">
                  {text("يُسجل كموقع البلاغ / الزيارة في التذكرة.", "Recorded as the ticket's reporting/visit location.")}
                </span>
              </label>
            )}
          </div>
        </fieldset>
      </section>

      <section className="ui-card space-y-5 p-5 sm:p-6">
        <header className="flex items-start gap-3 border-b border-slate-200 pb-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white" aria-hidden="true">4</span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{text("معلومات الإبلاغ والتدقيق", "Reporting Information")}</h2>
            <p className="text-sm text-slate-600">
              {text("ميّز الموظف المتأثر عن الشخص المُبلِغ وعن منشئ التذكرة.", "Distinguish the affected employee, the person who reported the issue, and the ticket creator.")}
            </p>
          </div>
        </header>

        <dl className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-slate-500">{text("الموظف المتأثر", "Affected employee")}</dt>
            <dd className="font-medium text-slate-900">{employee ? employee.fullName : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">{text("أنشئت بواسطة (Created By)", "Created by")}</dt>
            <dd className="text-slate-900">{user.fullName} <span className="text-slate-500">({user.role})</span></dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">{text("مسندة إلى (Assigned To)", "Assigned to")}</dt>
            <dd className="text-slate-900">
              {user.fullName}{" "}
              <span className="text-xs text-slate-500">
                {text("(تُسند تلقائيًا للمنشئ ويمكن إعادة إسنادها لاحقًا)", "(auto-assigned to the creator; can be reassigned later)")}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">{text("وقت الإنشاء", "Creation time")}</dt>
            <dd className="text-slate-900">{text("يُنشأ من الخادم عند الإرسال", "Generated by the server on submission")}</dd>
          </div>
        </dl>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <label htmlFor="intake-reporter-same" className="flex min-h-11 cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm font-medium text-slate-800">
              <input
                id="intake-reporter-same"
                type="checkbox"
                checked={reporterSame}
                onChange={(event) => {
                  setReporterSame(event.target.checked);
                  if (event.target.checked) setReporter(null);
                }}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
              />
              <span>
                {text("مُبلِغ المشكلة هو نفس الموظف المتأثر", "The reporter is the affected employee")}
                <span className="block text-xs font-normal text-slate-500">
                  {text("ألغِ التحديد إذا أبلغ شخص آخر عن المشكلة.", "Uncheck if someone else reported the problem.")}
                </span>
              </span>
            </label>
            {!reporterSame && (
              <EmployeePicker
                id="intake-reporter"
                label={text("الشخص المُبلِغ (Reported By)", "Reported by")}
                value={reporter}
                onChange={(selected) => {
                  setReporter(selected);
                  setFieldErrors((current) => ({ ...current, reporter: "" }));
                }}
                placeholder={text("ابحث عن الشخص المُبلِغ", "Search for the reporter")}
                helperText={text("اختر الحساب النشط الذي أبلغ عن المشكلة.", "Select the active account that reported the problem.")}
                required
                error={fieldErrors.reporter}
              />
            )}
          </div>
          <label htmlFor="intake-reported-via" className="block text-sm font-medium text-slate-800">
            {text("مصدر البلاغ (Reported Via)", "Reported via")} <span className="text-red-600" aria-hidden="true">*</span>
            <select
              id="intake-reported-via"
              value={reportedVia}
              onChange={(event) => setReportedVia(event.target.value as ReportedVia)}
              className={`mt-1.5 ${inputClass}`}
            >
              {reportedViaOptions.map((value) => (
                <option key={value} value={value}>
                  {value === "Phone"
                    ? text("هاتف", "Phone")
                    : value === "Walk-in" ? text("زيارة مباشرة", "Walk-in") : text("أخرى", "Other")}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-slate-500">
              {text("كيف وصل البلاغ إلى فريق الدعم.", "How the report reached the support team.")}
            </span>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <p className="text-xs text-slate-500">
            {text("الحقول المعلّمة بـ", "Fields marked with")} <span className="text-red-600">*</span>{" "}
            {text("مطلوبة. يُسجّل المنشئ والوقت بواسطة الخادم.", "are required. The creator and timestamp are recorded by the server.")}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/admin/tickets"
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            >
              {text("إلغاء", "Cancel")}
            </Link>
            <button
              type="submit"
              disabled={saving}
              aria-busy={saving}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-700 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? text("جارٍ إنشاء التذكرة...", "Creating ticket...") : text("إنشاء التذكرة", "Create Ticket")}
            </button>
          </div>
        </div>
      </section>
    </form>
    <EmployeeCreateDialog
      open={employeeCreateOpen}
      initialFullName={employeeCreateName}
      user={user}
      onClose={() => setEmployeeCreateOpen(false)}
      onCreated={handleCreatedEmployee}
    />
    </>
  );
}
