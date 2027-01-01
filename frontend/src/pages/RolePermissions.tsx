import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Lock, RotateCcw, Save, Search, ShieldCheck } from "lucide-react";
import { apiClient as api } from "../lib/api";
import { useLanguage } from "../lib/locale";

type RoleKey = "EMPLOYEE" | "MANAGER" | "ADMIN" | "SUPER_ADMIN";

interface PermissionItem {
  key: string; module: string; action: string;
  labelAr: string; labelEn: string; isSensitive: boolean; sortOrder: number;
}

interface CatalogResponse {
  modules: Array<{ key: string; labelAr: string; labelEn: string }>;
  permissions: PermissionItem[];
  roles: RoleKey[];
  lockedRole: RoleKey;
}

const ROLE_LABELS: Record<RoleKey, { ar: string; en: string }> = {
  EMPLOYEE: { ar: "موظف", en: "Employee" },
  MANAGER: { ar: "مدير", en: "Manager" },
  ADMIN: { ar: "مسؤول", en: "Admin" },
  SUPER_ADMIN: { ar: "المسؤول العام", en: "Super Admin" },
};

type ManagementMode = "role" | "user";
type OverrideEffect = "INHERIT" | "ALLOW" | "DENY";

interface PermissionUser {
  id: string;
  username: string;
  fullName: string;
  role: RoleKey;
  branch: string | null;
  isActive: boolean;
}

interface UserOverridesResponse {
  userId: string;
  username: string;
  fullName: string;
  role: RoleKey;
  branch: string | null;
  locked: boolean;
  rolePermissionKeys: string[];
  allowKeys: string[];
  denyKeys: string[];
  effectivePermissionKeys: string[];
}

export function RolePermissions() {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => (isEnglish ? en : ar);
  const [mode, setMode] = useState<ManagementMode>("role");
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [role, setRole] = useState<RoleKey>("EMPLOYEE");
  const [saved, setSaved] = useState<string[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [permissionUsers, setPermissionUsers] = useState<PermissionUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<PermissionUser | null>(null);
  const [userOverrides, setUserOverrides] = useState<UserOverridesResponse | null>(null);
  const [userAllowDraft, setUserAllowDraft] = useState<string[]>([]);
  const [userDenyDraft, setUserDenyDraft] = useState<string[]>([]);

  const locked = mode === "role" ? role === "SUPER_ADMIN" : Boolean(userOverrides?.locked);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<CatalogResponse>("/roles/permissions/catalog");
        if (!cancelled) setCatalog(data);
      } catch {
        if (!cancelled) setError(t("تعذر تحميل كتالوج الصلاحيات.", "Unable to load the permission catalog."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!catalog || mode !== "role") return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<{ permissionKeys: string[] }>("/roles/permissions", { params: { role } });
        if (!cancelled) { setSaved(data.permissionKeys); setDraft(data.permissionKeys); }
      } catch {
        if (!cancelled) setError(t("تعذر تحميل صلاحيات الدور المحدد.", "Unable to load permissions for the selected role."));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, role, catalog]);

  useEffect(() => {
    if (mode !== "user") return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.get<PermissionUser[]>("/roles/users", {
          params: userSearch.trim() ? { search: userSearch.trim() } : {},
        });
        if (!cancelled) setPermissionUsers(data);
      } catch {
        if (!cancelled) setError(t("تعذر تحميل قائمة المستخدمين.", "Unable to load the user list."));
      }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, userSearch]);

  useEffect(() => {
    if (mode !== "user" || !selectedUser) {
      setUserOverrides(null);
      setUserAllowDraft([]);
      setUserDenyDraft([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<UserOverridesResponse>("/roles/user-overrides", {
          params: { userId: selectedUser.id },
        });
        if (!cancelled) {
          setUserOverrides(data);
          setUserAllowDraft(data.allowKeys);
          setUserDenyDraft(data.denyKeys);
        }
      } catch {
        if (!cancelled) setError(t("تعذر تحميل صلاحيات المستخدم المحدد.", "Unable to load permissions for the selected user."));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selectedUser]);

  const draftSet = useMemo(() => new Set(draft), [draft]);
  const savedSet = useMemo(() => new Set(saved), [saved]);
  const added = draft.filter((key) => !savedSet.has(key));
  const removed = saved.filter((key) => !draftSet.has(key));
  const userAllowSet = useMemo(() => new Set(userAllowDraft), [userAllowDraft]);
  const userDenySet = useMemo(() => new Set(userDenyDraft), [userDenyDraft]);
  const savedAllowKeys = userOverrides?.allowKeys ?? [];
  const savedDenyKeys = userOverrides?.denyKeys ?? [];
  const userDirty = Boolean(userOverrides) && (
    userAllowDraft.length !== savedAllowKeys.length ||
    userDenyDraft.length !== savedDenyKeys.length ||
    userAllowDraft.some((key) => !savedAllowKeys.includes(key)) ||
    userDenyDraft.some((key) => !savedDenyKeys.includes(key))
  );
  const dirty = mode === "role" ? added.length > 0 || removed.length > 0 : userDirty;

  function userOverrideEffect(key: string): OverrideEffect {
    if (userDenySet.has(key)) return "DENY";
    if (userAllowSet.has(key)) return "ALLOW";
    return "INHERIT";
  }

  function userEffective(key: string): boolean {
    if (!userOverrides) return false;
    if (userOverrides.locked) return true;
    const effect = userOverrideEffect(key);
    if (effect === "DENY") return false;
    if (effect === "ALLOW") return true;
    return userOverrides.rolePermissionKeys.includes(key);
  }

  function setUserEffect(key: string, effect: OverrideEffect) {
    if (locked) return;
    setNotice("");
    setUserAllowDraft((prev) => {
      const without = prev.filter((item) => item !== key);
      return effect === "ALLOW" ? [...without, key] : without;
    });
    setUserDenyDraft((prev) => {
      const without = prev.filter((item) => item !== key);
      return effect === "DENY" ? [...without, key] : without;
    });
  }

  const grouped = useMemo(() => {
    if (!catalog) return [];
    const term = search.trim().toLowerCase();
    return catalog.modules
      .map((module) => ({
        ...module,
        items: catalog.permissions.filter((item) =>
          item.module === module.key &&
          (!term || item.key.toLowerCase().includes(term) || item.labelAr.includes(term) || item.labelEn.toLowerCase().includes(term)),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [catalog, search]);

  function toggle(key: string) {
    if (locked) return;
    setNotice("");
    setDraft((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  }

  function setModule(moduleKey: string, enabled: boolean) {
    if (locked || !catalog) return;
    const moduleKeys = catalog.permissions.filter((item) => item.module === moduleKey).map((item) => item.key);
    setDraft((prev) => enabled
      ? [...new Set([...prev, ...moduleKeys])]
      : prev.filter((key) => !moduleKeys.includes(key)));
  }

  async function save() {
    if (locked || saving) return;
    if (mode === "user") {
      if (!userOverrides) return;
      const confirmed = window.confirm(
        `${t("حفظ التخصيص للمستخدم", "Save overrides for")} ${userOverrides.fullName}؟\n` +
        `${t("سماح", "Allow")}: ${userAllowDraft.length}\n${t("منع", "Deny")}: ${userDenyDraft.length}`,
      );
      if (!confirmed) return;
      setSaving(true); setError(""); setNotice("");
      try {
        const { data } = await api.put<UserOverridesResponse>("/roles/user-overrides", {
          userId: userOverrides.userId,
          allowKeys: userAllowDraft,
          denyKeys: userDenyDraft,
        });
        setUserOverrides(data);
        setUserAllowDraft(data.allowKeys);
        setUserDenyDraft(data.denyKeys);
        setNotice(t("تم حفظ تخصيصات المستخدم بنجاح وستسري من الطلب التالي.", "User overrides saved successfully and apply from the next request."));
      } catch (requestError) {
        const status = (requestError as { response?: { status?: number } })?.response?.status;
        setError(status === 403
          ? t("ليس لديك صلاحية تعديل صلاحيات المستخدمين.", "You do not have permission to edit user permissions.")
          : t("تعذر حفظ تخصيصات المستخدم. تحقق من الاتصال وحاول مجددًا.", "Unable to save user overrides. Check your connection and try again."));
      } finally {
        setSaving(false);
      }
      return;
    }
    const confirmed = window.confirm(
      `${t("حفظ صلاحيات", "Save permissions for")} ${ROLE_LABELS[role].ar}؟\n` +
      `${t("إضافة", "Added")}: ${added.length || "—"}\n${t("إزالة", "Removed")}: ${removed.length || "—"}`,
    );
    if (!confirmed) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const { data } = await api.put<{ permissionKeys: string[] }>("/roles/permissions", { role, permissionKeys: draft });
      setSaved(data.permissionKeys); setDraft(data.permissionKeys);
      setNotice(t("تم حفظ الصلاحيات بنجاح وستسري على المستخدمين من الطلب التالي.", "Permissions saved successfully and apply from the next request."));
    } catch (requestError) {
      const status = (requestError as { response?: { status?: number } })?.response?.status;
      setError(status === 403
        ? t("ليس لديك صلاحية تعديل صلاحيات الأدوار.", "You do not have permission to edit role permissions.")
        : t("تعذر حفظ الصلاحيات. تحقق من الاتصال وحاول مجددًا.", "Unable to save permissions. Check your connection and try again."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="ui-card p-6 text-sm" role="status">{t("جارٍ تحميل الصلاحيات...", "Loading permissions...")}</div>;
  }
  if (!catalog) {
    return <div className="ui-card p-6 text-sm text-red-700" role="alert">{error || t("تعذر تحميل الصفحة.", "Unable to load this page.")}</div>;
  }

  return (
    <div className="space-y-4">
      <header className="ui-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold">
              <ShieldCheck className="h-5 w-5 text-blue-700" />
              {t("إدارة الأدوار والصلاحيات", "Role & Permission Management")}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {mode === "role"
                ? t("اختر دورًا ثم فعّل أو ألغِ صلاحياته، واحفظ التغييرات صراحةً. قيود الفروع والملكية تبقى فعالة دائمًا.",
                    "Select a role, toggle its permissions, then save explicitly. Branch and ownership restrictions always remain enforced.")
                : t("اختر مستخدمًا ثم حدد لكل صلاحية: وراثة من الدور، سماح صريح، أو منع صريح. تظهر الصلاحية الفعلية بعد كل الاختيارات.",
                    "Select a user, then choose Inherit, Allow, or Deny per permission. The effective result is shown for every permission.")}
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
            {mode === "role"
              ? `${t("المفعّلة", "Enabled")}: ${draft.length} / ${catalog.permissions.length}`
              : `${t("الفعلية", "Effective")}: ${userOverrides ? catalog.permissions.filter((item) => userEffective(item.key)).length : 0} / ${catalog.permissions.length}`}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label={t("وضع الإدارة", "Management mode")}>
          <button type="button" role="tab" aria-selected={mode === "role"} onClick={() => setMode("role")} className={`rounded-lg px-3 py-2 text-sm font-semibold ${mode === "role" ? "bg-blue-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
            {t("صلاحيات الدور", "Role Permissions")}
          </button>
          <button type="button" role="tab" aria-selected={mode === "user"} onClick={() => setMode("user")} className={`rounded-lg px-3 py-2 text-sm font-semibold ${mode === "user" ? "bg-blue-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
            {t("صلاحيات المستخدم", "User Permissions")}
          </button>
        </div>
        {mode === "role" ? (
        <div className="mt-4 flex flex-wrap items-center gap-2" role="tablist" aria-label={t("الأدوار", "Roles")}>
          {catalog.roles.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={role === item}
              onClick={() => setRole(item)}
              className={`rounded-lg px-3 py-2 text-sm font-semibold ${role === item ? "bg-blue-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
            >
              {isEnglish ? ROLE_LABELS[item].en : ROLE_LABELS[item].ar}
              {item === "SUPER_ADMIN" && <Lock className="ms-1 inline h-3.5 w-3.5" aria-label={t("مقفل", "Locked")} />}
            </button>
          ))}
        </div>
        ) : (
          <div className="mt-4 space-y-3">
            <label className="flex max-w-md items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
              <Search className="h-4 w-4 text-slate-500" />
              <input value={userSearch} onChange={(event) => { setUserSearch(event.target.value); setSelectedUser(null); }} placeholder={t("ابحث عن مستخدم بالاسم أو البريد...", "Search a user by name or email...")} className="w-full bg-transparent text-sm outline-none" dir="auto" />
            </label>
            <div className="it-floating-scroll flex max-h-80 flex-wrap gap-2 overflow-y-auto overscroll-contain" role="listbox" aria-label={t("المستخدمون", "Users")}>
              {permissionUsers.map((item) => (
                <button key={item.id} type="button" role="option" aria-selected={selectedUser?.id === item.id} onClick={() => setSelectedUser(item)} className={`rounded-lg px-3 py-2 text-start text-sm ${selectedUser?.id === item.id ? "bg-blue-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                  <span className="block font-semibold">{item.fullName}</span>
                  <span className="block text-xs opacity-80" dir="ltr">{item.username}</span>
                  <span className="block text-xs opacity-80">{isEnglish ? ROLE_LABELS[item.role].en : ROLE_LABELS[item.role].ar}{item.branch ? ` · ${item.branch}` : ""}</span>
                </button>
              ))}
              {permissionUsers.length === 0 && <p className="text-sm text-slate-500">{t("لا يوجد مستخدمون مطابقون.", "No matching users.")}</p>}
            </div>
            {userOverrides && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                {t("المستخدم المحدد", "Selected user")}: <strong>{userOverrides.fullName}</strong> · {isEnglish ? ROLE_LABELS[userOverrides.role].en : ROLE_LABELS[userOverrides.role].ar}
                {userOverrides.locked ? ` · ${t("مقفل كمسؤول عام", "Locked as Super Admin")}` : ""}
              </p>
            )}
          </div>
        )}
        <label className="mt-4 flex max-w-md items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
          <Search className="h-4 w-4 text-slate-500" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("ابحث عن صلاحية أو مفتاح...", "Search a permission or key...")}
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>
      </header>

      {locked && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="note">
          <Lock className="h-5 w-5 shrink-0" />
          <span>{t("صلاحيات المسؤول العام ثابتة وكاملة دائمًا ولا يمكن تعديلها.", "Super Admin permissions are always complete and cannot be modified.")}</span>
        </div>
      )}
      {error && <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700" role="alert">{error}</div>}
      {notice && <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800" role="status"><Check className="h-4 w-4" />{notice}</div>}

      {mode === "user" && !selectedUser && (
        <div className="ui-card p-5 text-sm text-slate-600">{t("اختر مستخدمًا من القائمة أعلاه لعرض صلاحياته وتخصيصها.", "Select a user above to view and customize their permissions.")}</div>
      )}
      {(mode === "role" || userOverrides) && grouped.map((group) => {
        const groupEnabled = mode === "role"
          ? group.items.filter((item) => draftSet.has(item.key)).length
          : group.items.filter((item) => userEffective(item.key)).length;
        return (
          <section key={group.key} className="ui-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">{isEnglish ? group.labelEn : group.labelAr} <span className="text-xs font-normal text-slate-500">({groupEnabled}/{group.items.length})</span></h2>
              {mode === "role" && !locked && (
                <div className="flex gap-2 text-xs font-semibold">
                  <button type="button" className="rounded bg-slate-100 px-2 py-1 hover:bg-slate-200" onClick={() => setModule(group.key, true)}>{t("تفعيل الكل", "Enable all")}</button>
                  <button type="button" className="rounded bg-slate-100 px-2 py-1 hover:bg-slate-200" onClick={() => setModule(group.key, false)}>{t("إلغاء الكل", "Disable all")}</button>
                </div>
              )}
            </div>
            <ul className="mt-3 divide-y divide-slate-100">
              {group.items.map((item) => {
                const checked = draftSet.has(item.key);
                const effect = userOverrideEffect(item.key);
                const effective = userEffective(item.key);
                const roleHas = Boolean(userOverrides?.rolePermissionKeys.includes(item.key));
                return (
                  <li key={item.key} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    {mode === "role" ? (
                      <label className={`flex items-center gap-3 ${locked ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                        <input type="checkbox" checked={checked} disabled={locked} onChange={() => toggle(item.key)} className="h-4 w-4" />
                        <span>
                          <span className="block text-sm font-medium">{isEnglish ? item.labelEn : item.labelAr}</span>
                          <span className="block text-xs text-slate-500" dir="ltr">{item.key}</span>
                        </span>
                        {item.isSensitive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                            <AlertTriangle className="h-3 w-3" />{t("حساسة", "Sensitive")}
                          </span>
                        )}
                      </label>
                    ) : (
                      <div className="flex min-w-0 items-center gap-3">
                        <span>
                          <span className="block text-sm font-medium">{isEnglish ? item.labelEn : item.labelAr}</span>
                          <span className="block text-xs text-slate-500" dir="ltr">{item.key}</span>
                        </span>
                        {item.isSensitive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                            <AlertTriangle className="h-3 w-3" />{t("حساسة", "Sensitive")}
                          </span>
                        )}
                      </div>
                    )}
                    {mode === "role" ? (
                      <span className={`text-xs font-semibold ${checked ? "text-emerald-700" : "text-slate-400"}`}>{checked ? t("مفعّلة", "Enabled") : t("معطّلة", "Disabled")}</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-500">{t("الدور", "Role")}: {roleHas ? t("مسموح", "Allowed") : t("غير مسموح", "Denied")}</span>
                        <div className="flex gap-1" role="radiogroup" aria-label={`${item.key} override`}>
                          {(["INHERIT", "ALLOW", "DENY"] as OverrideEffect[]).map((value) => (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={effect === value}
                              disabled={locked}
                              onClick={() => setUserEffect(item.key, value)}
                              className={`rounded px-2 py-1 text-xs font-semibold disabled:opacity-50 ${effect === value ? (value === "DENY" ? "bg-red-700 text-white" : value === "ALLOW" ? "bg-emerald-700 text-white" : "bg-blue-800 text-white") : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                            >
                              {value === "INHERIT" ? t("وراثة", "Inherit") : value === "ALLOW" ? t("سماح", "Allow") : t("منع", "Deny")}
                            </button>
                          ))}
                        </div>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${effective ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                          {t("الفعلية", "Effective")}: {effective ? t("مسموح", "Allowed") : t("ممنوع", "Denied")}
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {!locked && (
        <div className="ui-card flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-slate-600">
            {dirty
              ? `${t("تغييرات غير محفوظة", "Unsaved changes")}: +${added.length} / −${removed.length}`
              : t("لا توجد تغييرات غير محفوظة.", "No unsaved changes.")}
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={!dirty || saving} onClick={() => { if (mode === "role") { setDraft(saved); } else if (userOverrides) { setUserAllowDraft(userOverrides.allowKeys); setUserDenyDraft(userOverrides.denyKeys); } }} className="inline-flex items-center gap-2 rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold disabled:opacity-50">
              <RotateCcw className="h-4 w-4" />{t("تراجع", "Undo")}
            </button>
            <button type="button" disabled={!dirty || saving} onClick={save} className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              <Save className="h-4 w-4" />{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ التغييرات", "Save changes")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

