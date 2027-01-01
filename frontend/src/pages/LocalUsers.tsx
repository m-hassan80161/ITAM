import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AppUser,
  authApi,
  CreateLocalUserInput,
  UpdateLocalUserInput,
  UserRole,
  inventoryApi,
  lookupsApi,
} from "../lib/api";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";
import { CentralizedSelect, CentralizedSelectOption } from "../components/ui/CentralizedSelect";

const localize = (isEnglish: boolean, arabic: string, english: string) =>
  isEnglish ? english : arabic;

const roleLabel = (isEnglish: boolean, role: UserRole) =>
  localize(
    isEnglish,
    {
      EMPLOYEE: "موظف",
      ADMIN: "مسؤول فرع",
      MANAGER: "مدير",
      SUPER_ADMIN: "مسؤول عام",
    }[role],
    {
      EMPLOYEE: "Employee",
      ADMIN: "Branch Admin",
      MANAGER: "Manager",
      SUPER_ADMIN: "Super Admin",
    }[role],
  );

const fieldClass =
  "mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";

type ManagedUser = AppUser & {
  isActive: boolean;
  createdAt: string;
  deleteAfter: string | null;
};

interface LocalUsersProps {
  user: AppUser;
  onCredentialsChanged: () => void;
}

export function LocalUsers({ user, onCredentialsChanged }: LocalUsersProps) {
  const { isEnglish } = useLanguage();
  const { hasPermission, isSuperAdmin: permIsSuperAdmin } = usePermissions();
  const isEnglishRef = useRef(isEnglish);
  isEnglishRef.current = isEnglish;
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("EMPLOYEE");
  const [department, setDepartment] = useState("");
  const [branch, setBranch] = useState("");
  const [managedBranches, setManagedBranches] = useState("");
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editRole, setEditRole] = useState<UserRole>("EMPLOYEE");
  const [editDepartment, setEditDepartment] = useState("");
  const [editBranch, setEditBranch] = useState("");
  const [editManagedBranches, setEditManagedBranches] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<ManagedUser | null>(null);
  const [permanentlyAfter30Days, setPermanentlyAfter30Days] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadRetry, setLoadRetry] = useState(0);
  const [search, setSearch] = useState("");
  const [branches, setBranches] = useState<Array<{ name: string; isActive: boolean }>>([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchError, setBranchError] = useState("");
  const [departments, setDepartments] = useState<string[]>([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [departmentError, setDepartmentError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const isSuperAdmin = permIsSuperAdmin;
  const canEditDepartment = isSuperAdmin || hasPermission("users.edit");
  const canDelete = hasPermission("users.delete");
  const query = search.trim().toLocaleLowerCase();
  const filteredUsers = users.filter((account) =>
    !query ||
    account.fullName.toLocaleLowerCase().includes(query) ||
    account.username.toLocaleLowerCase().includes(query) ||
    (account.phone ?? "").toLocaleLowerCase().includes(query) ||
    (account.department ?? "").toLocaleLowerCase().includes(query) ||
    account.role.toLocaleLowerCase().includes(query) ||
    (account.branch ?? "").toLocaleLowerCase().includes(query) ||
    account.managedBranches.some((value) => value.toLocaleLowerCase().includes(query)),
  ).sort((a, b) => a.fullName.localeCompare(b.fullName, "ar", { sensitivity: "base" }));
  const pagination = usePagination(filteredUsers, {
    storageKey: "local-users",
    defaultSize: 10,
    resetKey: query,
  });

  const loadUsers = async () => {
    setLoadError("");
    setLoading(true);
    try {
      const { data } = await authApi.users();
      setUsers(data);
    } catch {
      setLoadError(localize(isEnglishRef.current, "تعذر تحميل الحسابات.", "Unable to load accounts."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setLoadError("");
    void loadUsers();
    if (isSuperAdmin) {
      setBranchesLoading(true);
      setBranchError("");
      inventoryApi.branches(true)
        .then(({ data }) => setBranches(data.map(({ name, isActive }) => ({ name, isActive: Boolean(isActive) }))))
        .catch(() => setBranchError(localize(isEnglishRef.current, "تعذر تحميل قائمة الفروع.", "Unable to load the branch list.")))
        .finally(() => setBranchesLoading(false));
    }
    if (canEditDepartment && hasPermission("lookups.view")) {
      setDepartmentsLoading(true);
      setDepartmentError("");
      lookupsApi.list("DEPARTMENT")
        .then(({ data }) => setDepartments(data.map((item) => item.name)))
        .catch(() => setDepartmentError(localize(isEnglishRef.current, "تعذر تحميل قائمة الإدارات.", "Unable to load the department list.")))
        .finally(() => setDepartmentsLoading(false));
    }
  }, [isSuperAdmin, loadRetry, canEditDepartment]);

  const departmentOptions: CentralizedSelectOption[] = useMemo(
    () => departments.map((name) => ({ value: name, label: name })),
    [departments],
  );
  const editDepartmentOptions: CentralizedSelectOption[] = useMemo(
    () => {
      const names = editDepartment && !departments.includes(editDepartment)
        ? [...departments, editDepartment].sort((a, b) => a.localeCompare(b))
        : departments;
      return names.map((name) => ({
        value: name,
        label: name,
        ...(!departments.includes(name)
          ? { secondaryLabel: localize(isEnglish, "غير نشط — محفوظ في السجل الحالي", "Inactive — retained on the current account") }
          : {}),
      }));
    },
    [departments, editDepartment, isEnglish],
  );

  const activeBranchOptions: CentralizedSelectOption[] = branches
    .filter(({ isActive }) => isActive)
    .map(({ name }) => ({ value: name, label: name }));
  const editBranchOptions: CentralizedSelectOption[] = branches
    .filter(({ name, isActive }) => isActive || name === editBranch || editManagedBranches.split(",").map((value) => value.trim()).includes(name))
    .map(({ name, isActive }) => ({
      value: name,
      label: name,
      ...(!isActive ? { secondaryLabel: localize(isEnglish, "غير نشط — محفوظ في السجل الحالي", "Inactive — retained on the current account") } : {}),
    }));

  const addBranch = async (name: string): Promise<CentralizedSelectOption> => {
    try {
      const { data } = await inventoryApi.createBranch(name);
      const option = { value: data.name, label: data.name };
      setBranches((current) =>
        current.some((branchOption) => branchOption.name === data.name)
          ? current.map((branchOption) => branchOption.name === data.name ? { ...branchOption, isActive: true } : branchOption)
          : [...current, { name: data.name, isActive: true }].sort((a, b) => a.name.localeCompare(b.name)),
      );
      return option;
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } }).response?.status;
      throw new Error(status === 400
        ? localize(isEnglish, "الفرع موجود بالفعل أو أن الاسم غير صالح.", "The branch already exists or the name is invalid.")
        : localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add the branch."));
    }
  };

  const createUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const input: CreateLocalUserInput = {
      fullName,
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(department.trim() ? { department: department.trim() } : {}),
      username,
      password,
      role,
      ...(role === "EMPLOYEE" || role === "ADMIN" ? { branch: branch.trim() } : {}),
      ...(role === "MANAGER"
        ? { managedBranches: managedBranches.split(",").map((value) => value.trim()).filter(Boolean) }
        : {}),
    };
    try {
      await authApi.createUser(input);
      setFullName("");
      setPhone("");
      setUsername("");
      setPassword("");
      setDepartment("");
      setBranch("");
      setManagedBranches("");
      setCreateOpen(false);
      pagination.setPage(1);
      setNotice(localize(isEnglish, "تم إنشاء الحساب.", "Account created."));
      await loadUsers();
    } catch {
      setError(localize(isEnglish, "تعذر إنشاء الحساب. راجع اسم المستخدم والدور والفرع.", "Unable to create the account. Check the username, role, and branch."));
    }
  };

  const beginEdit = (account: ManagedUser) => {
    setEditing(account);
    setEditName(account.fullName);
    setEditPhone(account.phone ?? "");
    setEditUsername(account.username);
    setEditPassword("");
    setEditRole(account.role);
    setEditDepartment(account.department ?? "");
    setEditBranch(account.branch ?? "");
    setEditManagedBranches(account.managedBranches.join(", "));
    setEditIsActive(account.isActive);
    setDeleteTarget(null);
    setError("");
    setNotice("");
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    setError("");
    setNotice("");
    const payload: UpdateLocalUserInput = {
      fullName: editName.trim(),
      phone: editPhone.trim() || null,
      username: editUsername.trim(),
      ...(editPassword ? { password: editPassword } : {}),
      ...(canEditDepartment ? { department: editDepartment.trim() || null } : {}),
      ...(isSuperAdmin
        ? {
            role: editRole,
            branch: editRole === "EMPLOYEE" || editRole === "ADMIN" ? editBranch.trim() : null,
            managedBranches: editRole === "MANAGER"
              ? editManagedBranches.split(",").map((value) => value.trim()).filter(Boolean)
              : [],
            isActive: editIsActive,
          }
        : {}),
    };
    try {
      await authApi.updateUser(editing.id, payload);
      const editingSelf = editing.id === user.id;
      setEditing(null);
      setNotice(editingSelf
        ? localize(isEnglish, "تم تحديث حسابك. سجّل الدخول مرة أخرى بالبيانات المحدثة.", "Your account has been updated. Sign in again with your new credentials.")
        : localize(isEnglish, "تم تحديث الحساب.", "Account updated."));
      if (editingSelf) {
        window.setTimeout(onCredentialsChanged, 800);
        return;
      }
      await loadUsers();
    } catch {
      setError(localize(isEnglish, "تعذر تحديث الحساب. تحقق من الصلاحيات والبيانات.", "Unable to update the account. Check your permissions and the account details."));
    }
  };

  const deactivateAccount = async () => {
    if (!deleteTarget) return;
    setError("");
    setNotice("");
    try {
      const { data } = await authApi.deleteUser(deleteTarget.id, permanentlyAfter30Days);
      const deletingSelf = deleteTarget.id === user.id;
      setNotice(data.deleteAfter
        ? localize(
            isEnglish,
            `تم تعطيل الحساب وجدولة حذفه نهائيًا في ${new Date(data.deleteAfter).toLocaleDateString("ar")}.`,
            `The account has been deactivated. Permanent deletion is scheduled for ${new Date(data.deleteAfter).toLocaleDateString("en-US")}.`,
          )
        : localize(isEnglish, "تم تعطيل الحساب مع الاحتفاظ بتذاكر وتعليقات صاحبه.", "The account has been deactivated. The owner's tickets and comments have been retained."));
      setDeleteTarget(null);
      setPermanentlyAfter30Days(false);
      if (deletingSelf) {
        window.setTimeout(onCredentialsChanged, 800);
        return;
      }
      await loadUsers();
    } catch {
      setError(localize(isEnglish, "تعذر تعطيل الحساب. تحقق من الصلاحيات ومن وجود مسؤول نظام آخر نشط.", "Unable to deactivate the account. Check your permissions and make sure another active super admin exists."));
    }
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title={isSuperAdmin ? localize(isEnglish, "إدارة حسابات التطبيق", "Application Accounts") : hasPermission("users.edit") ? localize(isEnglish, "حسابات موظفي الفرع", "Branch Employee Accounts") : localize(isEnglish, "حسابي", "My Account")}
        description={isSuperAdmin
          ? localize(isEnglish, "إدارة جميع الحسابات والصلاحيات.", "Manage all accounts and permissions.")
          : hasPermission("users.edit")
            ? localize(isEnglish, `يمكنك تعديل أو تعطيل حسابات الموظفين في فرع ${user.branch ?? "الخاص بك"} فقط.`, `You can edit or deactivate employee accounts in your branch (${user.branch ?? "your branch"}) only.`)
            : localize(isEnglish, "يمكنك تعديل بيانات حسابك فقط.", "You can only edit your own account details.")}
        actions={hasPermission("users.create") && (
          <button
            type="button"
            onClick={() => { setCreateOpen(true); setEditing(null); setError(""); }}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            {localize(isEnglish, "إضافة حساب", "Add Account")}
          </button>
        )}
      />
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {loadError && <ErrorState description={loadError} onRetry={() => setLoadRetry((current) => current + 1)} />}
      {notice && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}

      {isSuperAdmin && createOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 pt-8">
        <form role="dialog" aria-modal="true" aria-labelledby="create-account-title" onSubmit={createUser}         className="my-auto grid max-h-[calc(100dvh-2rem)] w-full max-w-2xl gap-5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 md:grid-cols-2">
          <h2 id="create-account-title" className="text-xl font-semibold text-slate-900 md:col-span-2">{localize(isEnglish, "إضافة حساب", "Add Account")}</h2>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "الاسم الكامل", "Full Name")}
            <input required maxLength={120} value={fullName} onChange={(event) => setFullName(event.target.value)} className={fieldClass} />
          </label>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "رقم الهاتف (اختياري)", "Phone Number (optional)")}
            <input type="tel" inputMode="tel" maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} className={fieldClass} dir="ltr" />
          </label>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "اسم المستخدم", "Username")}
            <input required minLength={3} maxLength={64} pattern="[a-zA-Z0-9._@-]+" value={username} onChange={(event) => setUsername(event.target.value)} className={fieldClass} dir="ltr" />
          </label>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "كلمة المرور (6 أحرف على الأقل)", "Password (at least 6 characters)")}
            <input required type="password" minLength={6} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} className={fieldClass} dir="ltr" />
          </label>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "الدور", "Role")}
            <select value={role} onChange={(event) => setRole(event.target.value as UserRole)} className={fieldClass}>
              <option value="EMPLOYEE">{localize(isEnglish, "موظف", "Employee")}</option><option value="ADMIN">{localize(isEnglish, "مسؤول فرع", "Branch Admin")}</option><option value="MANAGER">{localize(isEnglish, "مدير", "Manager")}</option><option value="SUPER_ADMIN">{localize(isEnglish, "مسؤول النظام", "Super Admin")}</option>
            </select>
          </label>
          <CentralizedSelect
            id="create-user-department"
            className="md:col-span-2"
            mode="single"
            label={localize(isEnglish, "الإدارة (اختياري)", "Department (optional)")}
            value={department}
            onChange={setDepartment}
            options={departmentOptions}
            placeholder={localize(isEnglish, "ابحث عن الإدارة", "Search departments")}
            emptyMessage={localize(isEnglish, "لا توجد إدارات مطابقة.", "No matching departments.")}
            loadingMessage={localize(isEnglish, "جارٍ تحميل الإدارات...", "Loading departments...")}
            retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
            createErrorFallback={localize(isEnglish, "تعذر تحميل الإدارات.", "Unable to load departments.")}
            requiredMessage={localize(isEnglish, "اختر إدارة من القائمة.", "Select a department from the list.")}
            selectedLabel={localize(isEnglish, "الإدارة المحددة", "Selected department")}
            removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
            clearLabel={(label) => localize(isEnglish, `مسح ${label}`, `Clear ${label}`)}
            loading={departmentsLoading}
            error={departmentError}
            onRetry={() => setLoadRetry((current) => current + 1)}
          />
          {(role === "EMPLOYEE" || role === "ADMIN") && (
            <CentralizedSelect
              id="create-user-branch"
              className="md:col-span-2"
              mode="single"
              label={localize(isEnglish, "الفرع", "Branch")}
              value={branch}
              onChange={setBranch}
              options={activeBranchOptions}
              placeholder={localize(isEnglish, "ابحث عن الفرع", "Search branches")}
              emptyMessage={localize(isEnglish, "لا توجد فروع مطابقة.", "No matching branches.")}
              loadingMessage={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")}
              retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
              createErrorFallback={localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add the branch.")}
              requiredMessage={localize(isEnglish, "اختر فرعًا من القائمة.", "Select a branch from the list.")}
              selectedLabel={localize(isEnglish, "الفروع المحددة", "Selected branches")}
              removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
              required
              loading={branchesLoading}
              error={branchError}
              onRetry={() => setLoadRetry((current) => current + 1)}
              canCreate
              onCreate={addBranch}
              createLabel={(name) => localize(isEnglish, `إضافة فرع «${name}»`, `Add branch “${name}”`)}
            />
          )}
          {role === "MANAGER" && (
            <CentralizedSelect
              id="create-user-managed-branches"
              className="md:col-span-2"
              mode="multiple"
              label={localize(isEnglish, "الفروع المدارة", "Managed branches")}
              value={managedBranches.split(",").map((value) => value.trim()).filter(Boolean)}
              onChange={(values) => setManagedBranches(values.join(", "))}
              options={activeBranchOptions}
              placeholder={localize(isEnglish, "ابحث واختر الفروع", "Search and select branches")}
              emptyMessage={localize(isEnglish, "لا توجد فروع مطابقة.", "No matching branches.")}
              loadingMessage={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")}
              retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
              createErrorFallback={localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add the branch.")}
              requiredMessage={localize(isEnglish, "اختر فرعًا واحدًا على الأقل.", "Select at least one branch.")}
              selectedLabel={localize(isEnglish, "الفروع المحددة", "Selected branches")}
              removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
              required
              loading={branchesLoading}
              error={branchError}
              onRetry={() => setLoadRetry((current) => current + 1)}
              canCreate
              onCreate={addBranch}
              createLabel={(name) => localize(isEnglish, `إضافة فرع «${name}»`, `Add branch “${name}”`)}
            />
          )}
          <div className="flex gap-2 md:col-span-2">
            <button className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{localize(isEnglish, "إنشاء الحساب", "Create Account")}</button>
            <button type="button" onClick={() => setCreateOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">{localize(isEnglish, "إلغاء", "Cancel")}</button>
          </div>
        </form>
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 pt-8"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditing(null);
          }}
        >
        <form
          onSubmit={saveEdit}
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-account-title"
          className="my-auto grid max-h-[calc(100dvh-2rem)] w-full max-w-2xl gap-5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 md:grid-cols-2"
        >
          <h2 id="edit-account-title" className="text-xl font-semibold text-slate-900 md:col-span-2">{localize(isEnglish, `تعديل حساب ${editing.fullName}`, `Edit account: ${editing.fullName}`)}</h2>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "الاسم الكامل", "Full Name")}
            <input required maxLength={120} value={editName} onChange={(event) => setEditName(event.target.value)} className={fieldClass} />
          </label>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "رقم الهاتف (اختياري)", "Phone Number (optional)")}
            <input type="tel" inputMode="tel" maxLength={32} value={editPhone} onChange={(event) => setEditPhone(event.target.value)} className={fieldClass} dir="ltr" />
          </label>
          <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "اسم المستخدم", "Username")}
            <input required minLength={3} maxLength={64} pattern="[a-zA-Z0-9._@-]+" value={editUsername} onChange={(event) => setEditUsername(event.target.value)} className={fieldClass} dir="ltr" />
          </label>
          <label className="text-sm font-semibold text-slate-800 md:col-span-2">{localize(isEnglish, "كلمة مرور جديدة (اختياري، 6 أحرف على الأقل)", "New Password (optional, at least 6 characters)")}
            <input type="password" minLength={6} maxLength={256} value={editPassword} onChange={(event) => setEditPassword(event.target.value)} className={fieldClass} dir="ltr" />
          </label>
          {canEditDepartment && (
            <CentralizedSelect
              id="edit-user-department"
              className="md:col-span-2"
              mode="single"
              label={localize(isEnglish, "الإدارة (اختياري)", "Department (optional)")}
              value={editDepartment}
              onChange={setEditDepartment}
              options={editDepartmentOptions}
              placeholder={localize(isEnglish, "ابحث عن الإدارة", "Search departments")}
              emptyMessage={localize(isEnglish, "لا توجد إدارات مطابقة.", "No matching departments.")}
              loadingMessage={localize(isEnglish, "جارٍ تحميل الإدارات...", "Loading departments...")}
              retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
              createErrorFallback={localize(isEnglish, "تعذر تحميل الإدارات.", "Unable to load departments.")}
              requiredMessage={localize(isEnglish, "اختر إدارة من القائمة.", "Select a department from the list.")}
              selectedLabel={localize(isEnglish, "الإدارة المحددة", "Selected department")}
              removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
              clearLabel={(label) => localize(isEnglish, `مسح ${label}`, `Clear ${label}`)}
              loading={departmentsLoading}
              error={departmentError}
              onRetry={() => setLoadRetry((current) => current + 1)}
            />
          )}
          {isSuperAdmin && (
            <>
              <label className="text-sm font-semibold text-slate-800">{localize(isEnglish, "الدور", "Role")}
                <select value={editRole} onChange={(event) => setEditRole(event.target.value as UserRole)} className={fieldClass}>
                  <option value="EMPLOYEE">{localize(isEnglish, "موظف", "Employee")}</option><option value="ADMIN">{localize(isEnglish, "مسؤول فرع", "Branch Admin")}</option><option value="MANAGER">{localize(isEnglish, "مدير", "Manager")}</option><option value="SUPER_ADMIN">{localize(isEnglish, "مسؤول النظام", "Super Admin")}</option>
                </select>
              </label>
              {(editRole === "EMPLOYEE" || editRole === "ADMIN") && (
                <CentralizedSelect
                  id="edit-user-branch"
                  mode="single"
                  label={localize(isEnglish, "الفرع", "Branch")}
                  value={editBranch}
                  onChange={setEditBranch}
                  options={editBranchOptions}
                  placeholder={localize(isEnglish, "ابحث عن الفرع", "Search branches")}
                  emptyMessage={localize(isEnglish, "لا توجد فروع مطابقة.", "No matching branches.")}
                  loadingMessage={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")}
                  retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
                  createErrorFallback={localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add the branch.")}
                  requiredMessage={localize(isEnglish, "اختر فرعًا من القائمة.", "Select a branch from the list.")}
                  selectedLabel={localize(isEnglish, "الفروع المحددة", "Selected branches")}
                  removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
                  required
                  loading={branchesLoading}
                  error={branchError}
                  onRetry={() => setLoadRetry((current) => current + 1)}
                  canCreate
                  onCreate={addBranch}
                  createLabel={(name) => localize(isEnglish, `إضافة فرع «${name}»`, `Add branch “${name}”`)}
                />
              )}
              {editRole === "MANAGER" && (
                <CentralizedSelect
                  id="edit-user-managed-branches"
                  className="md:col-span-2"
                  mode="multiple"
                  label={localize(isEnglish, "الفروع المدارة", "Managed branches")}
                  value={editManagedBranches.split(",").map((value) => value.trim()).filter(Boolean)}
                  onChange={(values) => setEditManagedBranches(values.join(", "))}
                  options={editBranchOptions}
                  placeholder={localize(isEnglish, "ابحث واختر الفروع", "Search and select branches")}
                  emptyMessage={localize(isEnglish, "لا توجد فروع مطابقة.", "No matching branches.")}
                  loadingMessage={localize(isEnglish, "جارٍ تحميل الفروع...", "Loading branches...")}
                  retryLabel={localize(isEnglish, "إعادة المحاولة", "Retry")}
                  createErrorFallback={localize(isEnglish, "تعذر إضافة الفرع.", "Unable to add the branch.")}
                  requiredMessage={localize(isEnglish, "اختر فرعًا واحدًا على الأقل.", "Select at least one branch.")}
                  selectedLabel={localize(isEnglish, "الفروع المحددة", "Selected branches")}
                  removeLabel={(label) => localize(isEnglish, `إزالة ${label}`, `Remove ${label}`)}
                  required
                  loading={branchesLoading}
                  error={branchError}
                  onRetry={() => setLoadRetry((current) => current + 1)}
                  canCreate
                  onCreate={addBranch}
                  createLabel={(name) => localize(isEnglish, `إضافة فرع «${name}»`, `Add branch “${name}”`)}
                />
              )}
              <label className="flex min-h-11 items-center gap-3 text-sm text-slate-700 md:col-span-2">
                <input type="checkbox" checked={editIsActive} onChange={(event) => setEditIsActive(event.target.checked)} className="h-5 w-5 rounded border-slate-300 text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600" />
                {localize(isEnglish, "الحساب نشط", "Account is active")}
              </label>
            </>
          )}
          <div className="flex gap-2 md:col-span-2">
            <button className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700">{localize(isEnglish, "حفظ التعديلات", "Save Changes")}</button>
            <button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">{localize(isEnglish, "إلغاء", "Cancel")}</button>
          </div>
        </form>
        </div>
      )}

      {deleteTarget && (
        <section className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-5" aria-labelledby="deactivate-account-title">
          <h2 id="deactivate-account-title" className="font-semibold text-red-950">{localize(isEnglish, `تعطيل حساب ${deleteTarget.fullName}`, `Deactivate account: ${deleteTarget.fullName}`)}</h2>
          <p className="text-sm text-slate-700">{localize(isEnglish, "سيُمنع الحساب من تسجيل الدخول فورًا، وتظل التذاكر والتعليقات محفوظة.", "This account will lose access immediately. Its tickets and comments will be retained.")}</p>
          <label className="flex items-start gap-3 text-sm leading-6 text-slate-800">
            <input type="checkbox" checked={permanentlyAfter30Days} onChange={(event) => setPermanentlyAfter30Days(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 rounded border-slate-300 text-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600" />
            <span>{localize(isEnglish, "حذف الحساب نهائيًا بعد 30 يومًا. سيتم فصل اسمه عن سجل الحساب مع الاحتفاظ بنصوص التذاكر والتعليقات لأغراض التدقيق.", "Permanently delete the account after 30 days. Its name will be detached from the account record while ticket and comment text is retained for auditing.")}</span>
          </label>
          <div className="flex gap-2">
            <button onClick={() => void deactivateAccount()} className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white transition hover:bg-red-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">
              {permanentlyAfter30Days ? localize(isEnglish, "تعطيل وجدولة الحذف", "Deactivate and Schedule Deletion") : localize(isEnglish, "تعطيل الحساب", "Deactivate Account")}
            </button>
            <button onClick={() => setDeleteTarget(null)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">{localize(isEnglish, "إلغاء", "Cancel")}</button>
          </div>
        </section>
      )}

      <section className="ui-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="text-xl font-semibold text-slate-900">{localize(isEnglish, `الحسابات (${filteredUsers.length} من ${users.length})`, `Accounts (${filteredUsers.length} of ${users.length})`)}</h2>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={localize(isEnglish, "ابحث بالاسم أو البريد أو الهاتف أو الدور أو الفرع", "Search by name, email, phone, role, or branch")}
            aria-label={localize(isEnglish, "البحث في الحسابات", "Search accounts")}
            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:max-w-md"
          />
        </div>
        {loading ? <div className="p-5"><Skeleton label={localize(isEnglish, "جارٍ تحميل الحسابات...", "Loading accounts...")} /></div> : (
          <div className="overflow-x-auto">
          <ResizableTable storageKey="local-users" className="w-full min-w-[52rem] text-start text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-700"><tr>
              <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "الاسم", "Name")}</th>
              <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "المستخدم", "Username")}</th>
              <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "الهاتف", "Phone")}</th>
              <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "الدور", "Role")}</th>
              <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "النطاق", "Scope")}</th>
              <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "الحالة", "Status")}</th>
              <th scope="col" className="p-3 text-start font-semibold">{localize(isEnglish, "إجراءات", "Actions")}</th>
            </tr></thead>
            <tbody className="divide-y">
              {pagination.pageItems.map((account) => (
                <tr key={account.id} className={!account.isActive ? "bg-slate-50 text-slate-500" : ""}>
                  <td className="p-3">{account.fullName}</td>
                  <td className="p-3" dir="ltr">{account.username}</td>
                  <td className="p-3" dir="ltr">{account.phone ?? "—"}</td>
                  <td className="p-3">{roleLabel(isEnglish, account.role)}</td>
                  <td className="p-3">{account.branch ?? (account.managedBranches.join(", ") || "—")}</td>
                  <td className="p-3">
                    {account.isActive
                      ? localize(isEnglish, "نشط", "Active")
                      : localize(
                          isEnglish,
                          `معطل${account.deleteAfter ? ` · حذف ${new Date(account.deleteAfter).toLocaleDateString("ar")}` : ""}`,
                          `Inactive${account.deleteAfter ? ` · deletion ${new Date(account.deleteAfter).toLocaleDateString("en-US")}` : ""}`,
                        )}
                  </td>
                  <td className="p-3">
                    <div className="flex gap-2">
                      <button onClick={() => beginEdit(account)} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-3 py-2 font-medium text-blue-700 transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">{localize(isEnglish, "تعديل", "Edit")}</button>
                      {canDelete && account.isActive && (isSuperAdmin || account.role === "EMPLOYEE") && (
                        <button onClick={() => { setDeleteTarget(account); setEditing(null); setPermanentlyAfter30Days(false); }} className="inline-flex min-h-11 items-center rounded-lg border border-red-300 px-3 py-2 font-medium text-red-700 transition hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600">{localize(isEnglish, "حذف", "Delete")}</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!filteredUsers.length && <tr><td colSpan={7} className="p-5"><EmptyState title={users.length ? localize(isEnglish, "لا توجد حسابات مطابقة للبحث", "No accounts match your search") : localize(isEnglish, "لا توجد حسابات ضمن صلاحيتك", "No accounts are available within your permissions")} /></td></tr>}
            </tbody>
          </ResizableTable>
          </div>
        )}
        {!loading && <Pagination {...pagination} onPage={pagination.setPage} onPageSize={pagination.setPageSize} />}
      </section>
    </section>
  );
}
