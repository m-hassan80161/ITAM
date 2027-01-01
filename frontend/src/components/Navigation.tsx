import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { BarChart3, BookOpen, ChevronDown, LayoutDashboard, LogOut, Menu, Settings as SettingsIcon, Ticket as TicketIcon, X } from "lucide-react";
import { AppUser } from "../lib/api";
import { useLanguage } from "../lib/locale";
import { usePermissions } from "../lib/permissions";
import { NotificationsBell } from "./NotificationsBell";

interface NavigationProps {
  user: AppUser;
  loggingOut: boolean;
  onLogout: () => void;
}

export function Navigation({ user, loggingOut, onLogout }: NavigationProps) {
  const { language, setLanguage, isEnglish } = useLanguage();
  const location = useLocation();
  const { hasPermission, canAccessRoute, isSuperAdmin } = usePermissions();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const navScrollRef = useRef<HTMLDivElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const pathname = location.pathname;
  const isSettingsRoute = pathname === "/settings" || pathname.startsWith("/settings/");

  // Keep the Settings group expanded whenever a settings page is current.
  useEffect(() => { if (isSettingsRoute) setSettingsMenuOpen(true); }, [isSettingsRoute]);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

  // Route change always closes the drawer.
  useEffect(() => { setMobileMenuOpen(false); }, [pathname]);

  // Desktop layout: force the drawer closed so it never traps focus there.
  // The closed mobile drawer is also hidden from assistive tech and made
  // inert (below lg only) so its links are unreachable while closed.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => {
      const el = navRef.current;
      if (!el) return;
      const hiddenOnMobile = !mq.matches && !mobileMenuOpen;
      el.setAttribute("aria-hidden", String(hiddenOnMobile));
      if (hiddenOnMobile) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    };
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileMenuOpen(false);
      apply();
    };
    apply();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mobileMenuOpen]);

  // While the drawer is open: lock body scroll (compensating for the
  // scrollbar to avoid layout shift), move focus inside, support Esc,
  // and trap Tab within the drawer. Focus returns to the hamburger on close.
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setMobileMenuOpen(false); return; }
      if (event.key !== "Tab" || !navRef.current) return;
      const focusable = [...navRef.current.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)')].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      mobileMenuButtonRef.current?.focus();
    };
  }, [mobileMenuOpen]);

  // Scroll the active item into view inside the nav scroll area.
  useEffect(() => {
    const active = navScrollRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [pathname, location.search]);
  const getNavLinkClass = (active: boolean) =>
    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
      active
        ? "bg-sidebar-active font-semibold text-on-sidebar-active"
        : "text-on-sidebar hover:bg-sidebar-hover hover:text-on-sidebar-hover"
    }`;

  const canSee = (path: string) => canAccessRoute(path);
  const hasAny = (...perms: string[]) => isSuperAdmin || perms.some((p) => hasPermission(p));
  const showManagerDash = canSee("/manager/dashboard") && hasPermission("tickets.analytics.view");
  const showBranchDash = canSee("/manager/dashboard") && hasPermission("tickets.assign");
  const activeTicketSection = new URLSearchParams(location.search).get("section") ?? (showManagerDash ? "manager" : "branches");
  const homePath = canSee("/manager/dashboard") ? "/manager/dashboard" : canSee("/my-equipment") ? "/my-equipment" : "/tickets";

  const settingsItems: Array<{ to: string; ar: string; en: string; visible: boolean }> = [
    { to: "/settings", ar: "إعدادات الحساب", en: "Account settings", visible: true },
    { to: "/settings/lists", ar: "القوائم والقواعد", en: "Lists & rules", visible: canSee("/settings/lists") },
    { to: "/users/cpanel", ar: "cPanel Mails", en: "cPanel mail records", visible: canSee("/users/cpanel") },
    { to: "/users", ar: "الحسابات", en: "User accounts", visible: canSee("/users") && hasAny("users.create", "users.edit", "users.delete") },
    { to: "/users", ar: "حسابي", en: "My account", visible: canSee("/users") && !hasAny("users.create", "users.edit", "users.delete") },
    { to: "/settings/permissions", ar: "الأدوار والصلاحيات", en: "Roles & permissions", visible: canSee("/settings/permissions") },
  ];
  const visibleSettingsItems = settingsItems.filter((item) => item.visible);
  const showAssetsGroup = ["/assets", "/assets/maintenance", "/assets/maintenance/log", "/agents", "/agents/pending-identities", "/agent-updates", "/devices", "/software", "/software/compliance"].some((p) => canSee(p));

  return (
    <>
      <div className="app-mobile-topbar sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white px-3 text-slate-900 shadow-sm lg:hidden">
        <button ref={mobileMenuButtonRef} type="button" aria-label={isEnglish ? "Open menu" : "فتح القائمة"} aria-expanded={mobileMenuOpen} aria-controls="primary-navigation" onClick={() => setMobileMenuOpen(true)} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 hover:text-slate-950">
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
        <span className="min-w-0 flex-1 truncate text-base font-semibold">IT Asset Platform</span>
      </div>
      {mobileMenuOpen && <button type="button" aria-label={isEnglish ? "Close menu" : "إغلاق القائمة"} onClick={closeMobileMenu} className="app-overlay fixed inset-0 bg-slate-950/40 lg:hidden" />}
      <nav id="primary-navigation" ref={navRef} aria-label={isEnglish ? "Main navigation" : "التنقل الرئيسي"} data-open={mobileMenuOpen} className="app-sidebar fixed inset-y-0 start-auto end-auto flex h-dvh w-64 flex-col bg-sidebar text-on-sidebar shadow-xl transition-[transform,visibility] duration-200">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-4 py-3">
          <Link to={homePath} onClick={closeMobileMenu} className="min-w-0 flex-1 truncate text-base font-bold text-white hover:text-white">{isEnglish ? "IT Asset Platform" : "منصة إدارة الأصول التقنية"}</Link>
          <button ref={closeButtonRef} type="button" aria-label={isEnglish ? "Close menu" : "إغلاق القائمة"} onClick={closeMobileMenu} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-on-sidebar hover:bg-sidebar-hover hover:text-on-sidebar-hover lg:hidden">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="shrink-0 border-b border-sidebar-border px-4 py-3">
          <button type="button" lang={language === "ar" ? "en" : "ar"} onClick={() => setLanguage(language === "ar" ? "en" : "ar")} className="w-full rounded-lg border border-primary-700 bg-transparent px-3 py-2 text-sm font-medium text-on-sidebar hover:bg-sidebar-hover hover:text-on-sidebar-hover">{language === "ar" ? "English" : "العربية"}</button>
        </div>
        <div ref={navScrollRef} className="app-sidebar-scroll min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-4">
          {(showManagerDash || showBranchDash) && (
            <div aria-label={isEnglish ? "Dashboards" : "لوحات المتابعة"} className="space-y-1">
              <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-blue-300">{isEnglish ? "Ticket dashboards" : "لوحات التذاكر"}</p>
              {showManagerDash && (
                <Link to="/manager/dashboard?section=manager" onClick={closeMobileMenu} aria-current={location.pathname === "/manager/dashboard" && activeTicketSection === "manager" ? "page" : undefined} className={getNavLinkClass(location.pathname === "/manager/dashboard" && activeTicketSection === "manager")}>
                  <LayoutDashboard className="h-4 w-4 shrink-0" /> {isEnglish ? "Manager dashboard" : "لوحة متابعة المدير"}
                </Link>
              )}
              {showBranchDash && (
                <Link to="/manager/dashboard?section=branches" onClick={closeMobileMenu} aria-current={location.pathname === "/manager/dashboard" && activeTicketSection === "branches" ? "page" : undefined} className={getNavLinkClass(location.pathname === "/manager/dashboard" && activeTicketSection === "branches")}>
                  <TicketIcon className="h-4 w-4 shrink-0" /> {isEnglish ? "Branch tickets" : "إدارة تذاكر الفروع"}
                </Link>
              )}
            </div>
          )}
          {canSee("/reports") && (
            <NavLink to="/reports" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/reports")}><BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" /> {isEnglish ? "Reports Center" : "مركز التقارير"}</NavLink>
          )}
          {canSee("/knowledge-base") && (
            <NavLink to="/knowledge-base" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/knowledge-base")}><BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" /> {isEnglish ? "Knowledge base" : "قاعدة المعرفة"}</NavLink>
          )}
          {canSee("/my-equipment") && (
            <NavLink to="/my-equipment" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/my-equipment")}>{isEnglish ? "My devices & equipment" : "أجهزتي ومعداتي"}</NavLink>
          )}
          {(canSee("/tickets") || canSee("/my-equipment")) && (
            <NavLink to="/tickets" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/tickets")}>{isEnglish ? "My tickets" : "طلباتي"}</NavLink>
          )}
          {showAssetsGroup && (
            <div className="space-y-1 pt-4">
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-blue-300">{isEnglish ? "Assets" : "الأصول"}</p>
              {canSee("/assets") && <NavLink to="/assets" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/assets")}>{isEnglish ? "Asset register" : "سجل الأصول"}</NavLink>}
              {canSee("/assets/maintenance") && <NavLink to="/assets/maintenance" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/assets/maintenance")}>{isEnglish ? "Maintenance & movements" : "الصيانات والتحركات"}</NavLink>}
              {canSee("/assets/maintenance/log") && <NavLink to="/assets/maintenance/log" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/assets/maintenance/log")}>{isEnglish ? "Maintenance log" : "سجل الصيانات"}</NavLink>}
              {canSee("/agents") && <NavLink to="/agents" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/agents")}>{isEnglish ? "Windows Agents" : "أجهزة Agent ويندوز"}</NavLink>}
              {canSee("/agents/pending-identities") && <NavLink to="/agents/pending-identities" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/agents/pending-identities")}>{isEnglish ? "Pending device identities" : "هويات الأجهزة المعلقة"}</NavLink>}
              {canSee("/agent-updates") && <NavLink to="/agent-updates" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/agent-updates")}>{isEnglish ? "Agent updates" : "تحديثات Agent"}</NavLink>}
              {canSee("/devices") && <NavLink to="/devices" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/devices")}>{isEnglish ? "Device inventory" : "جرد الأجهزة الآلي"}</NavLink>}
              {canSee("/software") && <NavLink to="/software" end onClick={closeMobileMenu} className={getNavLinkClass(location.pathname === "/software")}>{isEnglish ? "Software" : "البرامج"}</NavLink>}
              {canSee("/software/compliance") && <NavLink to="/software/compliance" onClick={closeMobileMenu} className={getNavLinkClass(location.pathname.startsWith("/software/compliance"))}>{isEnglish ? "Software compliance" : "توافق البرامج"}</NavLink>}
            </div>
          )}
          {visibleSettingsItems.length > 0 && (
            <div className="space-y-1 pt-4">
              <button type="button" aria-expanded={settingsMenuOpen} onClick={() => setSettingsMenuOpen((open) => !open)} className={`flex w-full items-center justify-between rounded px-3 py-2 text-xs font-semibold uppercase tracking-wide transition ${isSettingsRoute ? "text-on-sidebar" : "text-on-sidebar-muted hover:bg-sidebar-hover hover:text-on-sidebar-hover"}`}>
                <span className="flex items-center gap-2"><SettingsIcon className="h-4 w-4" aria-hidden="true" /> {isEnglish ? "Settings" : "الإعدادات"}</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${settingsMenuOpen ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
              {settingsMenuOpen && (
                <div className="space-y-1 border-s-2 border-sidebar-border ps-2">
                  {visibleSettingsItems.map((item, index) => (
                    <NavLink key={`${item.to}:${index}`} to={item.to} end onClick={() => { setSettingsMenuOpen(false); closeMobileMenu(); }} className={getNavLinkClass(location.pathname === item.to)}>{isEnglish ? item.en : item.ar}</NavLink>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="shrink-0 border-t border-sidebar-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span className="block truncate font-semibold">{user.fullName}</span>
          <span className="block truncate text-xs text-blue-300" dir="ltr">@{user.username}</span>
          <NotificationsBell />
          <button type="button" onClick={onLogout} disabled={loggingOut} className="mt-2 inline-flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-on-sidebar hover:bg-sidebar-hover hover:text-on-sidebar-hover disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled disabled:border disabled:border-disabled-border">
            <LogOut className="h-4 w-4" aria-hidden="true" /> {loggingOut ? (isEnglish ? "Signing out..." : "جارٍ تسجيل الخروج...") : (isEnglish ? "Sign out" : "تسجيل الخروج")}
          </button>
        </div>
      </nav>
    </>
  );
}
