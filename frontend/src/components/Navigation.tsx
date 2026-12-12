import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { BarChart3, BookOpen, ChevronDown, LayoutDashboard, LogOut, Menu, Settings as SettingsIcon, Ticket as TicketIcon, X } from "lucide-react";
import { AppUser } from "../lib/api";
import { useLanguage } from "../lib/locale";

interface NavigationProps {
  user: AppUser;
  loggingOut: boolean;
  onLogout: () => void;
}

export function Navigation({
  user,
  loggingOut,
  onLogout,
}: NavigationProps) {
  const { language, setLanguage, isEnglish } = useLanguage();
  const location = useLocation();
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const canMonitor = user.role === "MANAGER" || user.role === "SUPER_ADMIN";
  const isEmployee = user.role === "EMPLOYEE";

  useEffect(() => {
    if (!settingsMenuOpen) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !settingsMenuRef.current?.contains(event.target)) {
        setSettingsMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsMenuOpen(false);
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [settingsMenuOpen]);

  const closeMobileMenu = () => setMobileMenuOpen(false);
  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
      isActive ? "bg-blue-800 font-semibold text-white" : "text-blue-100 hover:bg-blue-800/70 hover:text-white"
    }`;
  const activeTicketSection = new URLSearchParams(location.search).get("section") ??
    (canMonitor ? "manager" : "branches");

  return (
    <>
      <button
        type="button"
        aria-label={isEnglish ? (mobileMenuOpen ? "Close menu" : "Open menu") : (mobileMenuOpen ? "إغلاق القائمة" : "فتح القائمة")}
        aria-expanded={mobileMenuOpen}
        onClick={() => setMobileMenuOpen((open) => !open)}
        className="app-mobile-menu-button fixed top-4 min-h-11 min-w-11 rounded-lg bg-blue-900 p-2.5 text-white shadow md:hidden"
      >
        {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label={isEnglish ? "Close menu" : "إغلاق القائمة"}
          onClick={closeMobileMenu}
          className="app-overlay fixed inset-0 bg-slate-950/40 md:hidden"
        />
      )}
      <nav
        aria-label={isEnglish ? "Main navigation" : "التنقل الرئيسي"}
        data-open={mobileMenuOpen}
        className="app-sidebar fixed inset-y-0 flex w-64 flex-col bg-blue-950 text-white shadow-xl transition-transform duration-200"
      >
        <Link to={canMonitor || isAdmin ? "/manager/dashboard" : isEmployee ? "/my-equipment" : "/tickets"} onClick={closeMobileMenu} className="border-b border-blue-800 px-5 py-6 text-lg font-bold text-white hover:bg-blue-900">
          IT Asset Platform
        </Link>
        <div className="border-b border-blue-800 px-4 py-3">
          <button
            type="button"
            lang={language === "ar" ? "en" : "ar"}
            onClick={() => setLanguage(language === "ar" ? "en" : "ar")}
            className="w-full rounded-lg border border-blue-700 px-3 py-2 text-sm font-medium text-blue-50 hover:bg-blue-900"
          >
            {language === "ar" ? "English" : "العربية"}
          </button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {(isAdmin || canMonitor) && (
            <div aria-label={isEnglish ? "Dashboards" : "لوحات المتابعة"} className="space-y-1">
              <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-blue-300">{isEnglish ? "Ticket dashboards" : "لوحات التذاكر"}</p>
              {canMonitor && (
                <Link
                  to="/manager/dashboard?section=manager"
                  onClick={closeMobileMenu}
                  aria-current={location.pathname === "/manager/dashboard" && activeTicketSection === "manager" ? "page" : undefined}
                  className={navLinkClass({ isActive: location.pathname === "/manager/dashboard" && activeTicketSection === "manager" })}
                >
                  <LayoutDashboard className="h-4 w-4 shrink-0" /> {isEnglish ? "Manager dashboard" : "لوحة متابعة المدير"}
                </Link>
              )}
              {isAdmin && (
                <Link
                  to="/manager/dashboard?section=branches"
                  onClick={closeMobileMenu}
                  aria-current={location.pathname === "/manager/dashboard" && activeTicketSection === "branches" ? "page" : undefined}
                  className={navLinkClass({ isActive: location.pathname === "/manager/dashboard" && activeTicketSection === "branches" })}
                >
                  <TicketIcon className="h-4 w-4 shrink-0" /> {isEnglish ? "Branch tickets" : "إدارة تذاكر الفروع"}
                </Link>
              )}
            </div>
          )}

          {(isAdmin || canMonitor) && (
            <NavLink to="/reports" onClick={closeMobileMenu} className={navLinkClass}>
              <BarChart3 className="h-4 w-4 shrink-0" /> {isEnglish ? "Reports Center" : "مركز التقارير"}
            </NavLink>
          )}

          {(isAdmin || canMonitor) && (
            <NavLink to="/knowledge-base" onClick={closeMobileMenu} className={navLinkClass}>
              <BookOpen className="h-4 w-4 shrink-0" /> {isEnglish ? "Knowledge base" : "قاعدة المعرفة"}
            </NavLink>
          )}

          {isEmployee && (
            <>
              <NavLink to="/my-equipment" onClick={closeMobileMenu} className={navLinkClass}>
                {isEnglish ? "My devices & equipment" : "أجهزتي ومعداتي"}
              </NavLink>
              <NavLink to="/tickets" onClick={closeMobileMenu} className={navLinkClass}>
                {isEnglish ? "My tickets" : "طلباتي"}
              </NavLink>
            </>
          )}

          {isAdmin && (
            <div className="space-y-1 pt-4">
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-blue-300">{isEnglish ? "Assets" : "الأصول"}</p>
              <NavLink to="/assets" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Asset register" : "سجل الأصول"}</NavLink>
              <NavLink to="/assets/maintenance" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Maintenance & movements" : "الصيانات والتحركات"}</NavLink>
              <NavLink to="/assets/maintenance/log" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Maintenance log" : "سجل الصيانات"}</NavLink>
              <NavLink to="/agents" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Windows Agents" : "أجهزة Agent ويندوز"}</NavLink>
              <NavLink to="/agent-updates" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Agent updates" : "تحديثات Agent"}</NavLink>
              <NavLink to="/devices" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Device inventory" : "جرد الأجهزة الآلي"}</NavLink>
              <NavLink to="/software" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Software" : "البرامج"}</NavLink>
            </div>
          )}

          {(user.role === "SUPER_ADMIN" || canMonitor || user.role === "ADMIN" || isEmployee) && (
            <div ref={settingsMenuRef} className="space-y-1 pt-4">
              <button
                type="button"
                aria-expanded={settingsMenuOpen}
                onClick={() => setSettingsMenuOpen((open) => !open)}
                className="flex w-full items-center justify-between rounded px-3 py-2 text-xs font-semibold uppercase tracking-wide text-blue-300 hover:bg-blue-900"
              >
                <span className="flex items-center gap-2"><SettingsIcon className="h-4 w-4" /> {isEnglish ? "Settings" : "الإعدادات"}</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${settingsMenuOpen ? "rotate-180" : ""}`} />
              </button>
              {settingsMenuOpen && (
                <div className="space-y-1 border-r border-blue-800 pr-2">
                  <NavLink to="/settings" onClick={() => { setSettingsMenuOpen(false); closeMobileMenu(); }} className={navLinkClass}>{isEnglish ? "Account settings" : "إعدادات الحساب"}</NavLink>
                  {isAdmin && (
                    <NavLink to="/settings/lists" onClick={() => { setSettingsMenuOpen(false); closeMobileMenu(); }} className={navLinkClass}>
                      {isEnglish ? "Lists & rules" : "القوائم والقواعد"}
                    </NavLink>
                  )}
                  {isAdmin && (
                    <NavLink to="/settings/asset-types" onClick={() => { setSettingsMenuOpen(false); closeMobileMenu(); }} className={navLinkClass}>
                      {isEnglish ? "Asset types" : "أنواع الأصول"}
                    </NavLink>
                  )}
                  {(user.role === "ADMIN" || user.role === "SUPER_ADMIN") && (
                    <NavLink to="/users/cpanel" onClick={() => { setSettingsMenuOpen(false); closeMobileMenu(); }} className={navLinkClass}>{isEnglish ? "cPanel mail records" : "cPanel Mails"}</NavLink>
                  )}
                  {(user.role === "ADMIN" || isEmployee) && (
                    <NavLink to="/users" onClick={closeMobileMenu} className={navLinkClass}>
                      {isEnglish ? (isEmployee ? "My account" : "Branch employees") : (isEmployee ? "حسابي" : "موظفو الفرع")}
                    </NavLink>
                  )}
                  {user.role === "SUPER_ADMIN" && (
                    <>
                      <NavLink to="/devices/branch-rules" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "Branches & device rules" : "الفروع وقواعد الأجهزة"}</NavLink>
                      <NavLink to="/users" onClick={closeMobileMenu} className={navLinkClass}>{isEnglish ? "User accounts" : "الحسابات"}</NavLink>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-blue-800 p-4">
          <span className="block truncate font-semibold">{user.fullName}</span>
          <span className="block truncate text-xs text-blue-300" dir="ltr">@{user.username}</span>
          <button
            type="button"
            onClick={onLogout}
            disabled={loggingOut}
            className="mt-3 inline-flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-blue-100 hover:bg-blue-900 hover:text-white disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" />
            {loggingOut ? (isEnglish ? "Signing out..." : "جارٍ تسجيل الخروج...") : (isEnglish ? "Sign out" : "تسجيل الخروج")}
          </button>
        </div>
      </nav>
    </>
  );
}
