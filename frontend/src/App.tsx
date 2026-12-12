import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { authApi, AppUser } from "./lib/api";
import { Navigation } from "./components/Navigation";
import { useLanguage } from "./lib/locale";
import { useResizableFrames } from "./hooks/useResizableFrames";

const AdminDashboard = lazy(() => import("./pages/AdminDashboard").then(({ AdminDashboard }) => ({ default: AdminDashboard })));
const AdminTicketCreate = lazy(() => import("./pages/AdminTicketCreate").then(({ AdminTicketCreate }) => ({ default: AdminTicketCreate })));
const BranchPatternSettings = lazy(() => import("./pages/BranchPatternSettings").then(({ BranchPatternSettings }) => ({ default: BranchPatternSettings })));
const EmployeeTickets = lazy(() => import("./pages/EmployeeTickets").then(({ EmployeeTickets }) => ({ default: EmployeeTickets })));
const MyEquipment = lazy(() => import("./pages/MyEquipment").then(({ MyEquipment }) => ({ default: MyEquipment })));
const DeviceDetail = lazy(() => import("./pages/DeviceDetail").then(({ DeviceDetail }) => ({ default: DeviceDetail })));
const DeviceList = lazy(() => import("./pages/DeviceList").then(({ DeviceList }) => ({ default: DeviceList })));
const DeviceScans = lazy(() => import("./pages/DeviceScans").then(({ DeviceScans }) => ({ default: DeviceScans })));
const Assets = lazy(() => import("./pages/Assets").then(({ Assets }) => ({ default: Assets })));
const AssetCreate = lazy(() => import("./pages/AssetCreate").then(({ AssetCreate }) => ({ default: AssetCreate })));
const AssetDetail = lazy(() => import("./pages/AssetDetail").then(({ AssetDetail }) => ({ default: AssetDetail })));
const AssetMaintenance = lazy(() => import("./pages/AssetMaintenance").then(({ AssetMaintenance }) => ({ default: AssetMaintenance })));
const AssetMaintenanceLog = lazy(() => import("./pages/AssetMaintenanceLog").then(({ AssetMaintenanceLog }) => ({ default: AssetMaintenanceLog })));
const ReportsCenter = lazy(() => import("./pages/ReportsCenter").then(({ ReportsCenter }) => ({ default: ReportsCenter })));
const ReportsCenterRedirect = lazy(() => import("./pages/ReportsCenter").then(({ ReportsCenterRedirect }) => ({ default: ReportsCenterRedirect })));
const WindowsAgents = lazy(() => import("./pages/WindowsAgents").then(({ WindowsAgents }) => ({ default: WindowsAgents })));
const WindowsAgentUpdates = lazy(() => import("./pages/WindowsAgentUpdates").then(({ WindowsAgentUpdates }) => ({ default: WindowsAgentUpdates })));
const Home = lazy(() => import("./pages/Home").then(({ Home }) => ({ default: Home })));
const Login = lazy(() => import("./pages/Login").then(({ Login }) => ({ default: Login })));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword").then(({ ForgotPassword }) => ({ default: ForgotPassword })));
const Register = lazy(() => import("./pages/Register").then(({ Register }) => ({ default: Register })));
const Settings = lazy(() => import("./pages/Settings").then(({ Settings }) => ({ default: Settings })));
const ListsSettings = lazy(() => import("./pages/ListsSettings").then(({ ListsSettings }) => ({ default: ListsSettings })));
const AssetTypeSettings = lazy(() => import("./pages/AssetTypeSettings").then(({ AssetTypeSettings }) => ({ default: AssetTypeSettings })));
const SoftwareInventory = lazy(() => import("./pages/SoftwareInventory").then(({ SoftwareInventory }) => ({ default: SoftwareInventory })));
const LocalUsers = lazy(() => import("./pages/LocalUsers").then(({ LocalUsers }) => ({ default: LocalUsers })));
const CpanelUsers = lazy(() => import("./pages/CpanelUsers").then(({ CpanelUsers }) => ({ default: CpanelUsers })));
const KnowledgeBase = lazy(() => import("./pages/KnowledgeBase").then(({ KnowledgeBase }) => ({ default: KnowledgeBase })));
const KnowledgeArticleDetail = lazy(() => import("./pages/KnowledgeArticleDetail").then(({ KnowledgeArticleDetail }) => ({ default: KnowledgeArticleDetail })));
const KnowledgeArticleCreate = lazy(() => import("./pages/KnowledgeArticleCreate").then(({ KnowledgeArticleCreate }) => ({ default: KnowledgeArticleCreate })));

type AuthState = "checking" | "authenticated" | "unauthenticated" | "error";

function PageLoadingFallback({ isEnglish }: { isEnglish: boolean }) {
  return (
    <div className="ui-card mx-auto w-full max-w-3xl space-y-3 p-6" role="status" aria-live="polite">
      <div className="ui-skeleton h-5 w-2/3" />
      <div className="ui-skeleton h-4 w-full" />
      <div className="ui-skeleton h-4 w-4/5" />
      <span className="sr-only">{isEnglish ? "Loading page..." : "جارٍ تحميل الصفحة..."}</span>
    </div>
  );
}

function isAppUser(value: unknown): value is AppUser {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AppUser>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.username === "string" &&
    typeof candidate.fullName === "string" &&
    ["EMPLOYEE", "ADMIN", "MANAGER", "SUPER_ADMIN"].includes(candidate.role ?? "") &&
    (candidate.branch === null || typeof candidate.branch === "string") &&
    Array.isArray(candidate.managedBranches)
  );
}

export default function App() {
  const { isEnglish } = useLanguage();
  const location = useLocation();
  const appRootRef = useRef<HTMLElement | null>(null);
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [authError, setAuthError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => {
    appRootRef.current = document.getElementById("root");
  }, []);
  useResizableFrames(appRootRef, location.pathname, authState !== "checking");

  const checkSession = () => {
    setAuthState("checking");
    setAuthError("");
    authApi.me()
      .then(async ({ data }) => {
        if (!isAppUser(data)) {
          throw new Error("Authentication endpoint returned an invalid user profile");
        }
        setCurrentUser(data);
        setAuthState("authenticated");
      })
      .catch((error: { response?: { status?: number } }) => {
        if (error.response?.status === 401) {
          setCurrentUser(null);
          setAuthState("unauthenticated");
        } else {
          setAuthError(isEnglish ? "Unable to connect to the server to verify your sign-in." : "تعذر الاتصال بالخادم للتحقق من تسجيل الدخول.");
          setAuthState("error");
        }
      });
  };

  useEffect(() => {
    checkSession();
  }, []);

  useEffect(() => {
    if (authState !== "authenticated") return;
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [authState, location.pathname]);

  const handleLogout = async () => {
    setLoggingOut(true);
    setAuthError("");
    try {
      await authApi.logout();
      setCurrentUser(null);
      setAuthState("unauthenticated");
    } catch {
      setAuthError(isEnglish ? "Unable to sign out. Check your connection and try again." : "تعذر تسجيل الخروج. تحقق من اتصال الخادم وحاول مرة أخرى.");
    } finally {
      setLoggingOut(false);
    }
  };

  if (authState === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className="ui-card w-full max-w-sm space-y-3 p-6" role="status" aria-live="polite">
          <div className="ui-skeleton h-5 w-2/3" />
          <div className="ui-skeleton h-4 w-full" />
          <div className="ui-skeleton h-4 w-4/5" />
          <span className="sr-only">{isEnglish ? "Checking session..." : "جارٍ التحقق من الجلسة..."}</span>
        </div>
      </main>
    );
  }

  if (authState === "error") {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className="max-w-md rounded-lg bg-white p-6 text-center shadow">
          <p role="alert" className="mb-4 text-red-700">{authError}</p>
          <button
            onClick={checkSession}
            className="rounded bg-blue-700 px-4 py-2 text-white hover:bg-blue-800"
          >
            {isEnglish ? "Retry" : "إعادة المحاولة"}
          </button>
        </div>
      </main>
    );
  }

  if (authState === "unauthenticated") {
    if (location.pathname === "/register") {
      return (
        <Suspense fallback={<PageLoadingFallback isEnglish={isEnglish} />}>
          <Register />
        </Suspense>
      );
    }
    if (location.pathname === "/forgot-password") {
      return (
        <Suspense fallback={<PageLoadingFallback isEnglish={isEnglish} />}>
          <ForgotPassword />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<PageLoadingFallback isEnglish={isEnglish} />}>
        <Login
          key={location.pathname}
          onLogin={checkSession}
        />
      </Suspense>
    );
  }
  if (!currentUser) return <div role="alert" className="p-6 text-center text-red-700">{isEnglish ? "Unable to load user profile." : "تعذر تحميل بيانات المستخدم."}</div>;

  const isAdmin = currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN";
  const canMonitor = currentUser.role === "MANAGER" || currentUser.role === "SUPER_ADMIN";
  const isEmployee = currentUser.role === "EMPLOYEE";

  return (
    <div className="min-h-screen bg-slate-50">
      <a className="ui-skip-link" href="#main-content">
        {isEnglish ? "Skip to main content" : "انتقل إلى المحتوى الرئيسي"}
      </a>
      <Navigation
        user={currentUser}
        loggingOut={loggingOut}
        onLogout={handleLogout}
      />
      <div className="app-shell-content min-h-screen">
        {authError && (
          <div role="alert" className="mx-auto mt-4 max-w-7xl rounded bg-red-100 p-3 text-red-700">
            {authError}
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="app-page-container">
          <Suspense fallback={<PageLoadingFallback isEnglish={isEnglish} />}>
          <Routes>
          <Route path="/" element={<Navigate to={isAdmin || canMonitor ? "/manager/dashboard" : isEmployee ? "/my-equipment" : "/tickets"} replace />} />
          <Route path="/tickets" element={
            currentUser.role === "EMPLOYEE"
              ? <EmployeeTickets user={currentUser} />
              : currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN"
                ? <AdminDashboard user={currentUser} />
                : <Navigate to="/manager/dashboard" replace />
          } />
          <Route path="/my-equipment" element={currentUser.role === "EMPLOYEE" ? <MyEquipment /> : <Navigate to="/tickets" replace />} />
          <Route path="/tickets/new" element={
            currentUser.role === "EMPLOYEE"
              ? <EmployeeTickets user={currentUser} create />
              : <Navigate to="/tickets" replace />
          } />
          <Route path="/admin/tickets" element={
            currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN"
              ? <AdminDashboard user={currentUser} />
              : <Navigate to="/tickets" replace />
          } />
          <Route path="/admin/tickets/new" element={
            currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN"
              ? <AdminTicketCreate user={currentUser} />
              : <Navigate to="/tickets" replace />
          } />
          <Route path="/knowledge-base" element={isAdmin || canMonitor ? <KnowledgeBase /> : <Navigate to="/tickets" replace />} />
          <Route path="/knowledge-base/new" element={isAdmin || canMonitor ? <KnowledgeArticleCreate user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/knowledge-base/:id" element={isAdmin || canMonitor ? <KnowledgeArticleDetail user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/manager/dashboard" element={isAdmin || canMonitor ? <Home user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/reports" element={isAdmin || canMonitor ? <ReportsCenter user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/tickets/analytics" element={canMonitor ? <ReportsCenterRedirect tab="tickets" /> : <Navigate to="/tickets" replace />} />
          <Route path="/manager/logs" element={canMonitor ? <ReportsCenterRedirect tab="activity" /> : <Navigate to="/tickets" replace />} />
          <Route path="/monitoring" element={<Navigate to="/manager/dashboard" replace />} />
          <Route path="/users" element={currentUser.role === "MANAGER" ? <Navigate to="/tickets" replace /> : <LocalUsers user={currentUser} onCredentialsChanged={() => {
            setCurrentUser(null);
            setAuthState("unauthenticated");
          }} />} />
          <Route path="/users/cpanel" element={currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN" ? <CpanelUsers /> : <Navigate to="/tickets" replace />} />
          <Route path="/logs" element={canMonitor ? <ReportsCenterRedirect tab="activity" /> : <Navigate to="/tickets" replace />} />
          <Route path="/devices/branch-rules" element={currentUser.role === "SUPER_ADMIN" ? <BranchPatternSettings /> : <Navigate to="/devices" replace />} />
          <Route path="/assets" element={isAdmin ? <Assets /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/new" element={isAdmin ? <AssetCreate user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/maintenance" element={isAdmin ? <AssetMaintenance /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/maintenance/log" element={isAdmin ? <AssetMaintenanceLog /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/analytics" element={isAdmin ? <ReportsCenterRedirect tab="assets" /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/report" element={isAdmin ? <ReportsCenterRedirect tab="overview" /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/:id" element={isAdmin ? <AssetDetail user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/agents" element={isAdmin ? <WindowsAgents /> : <Navigate to="/tickets" replace />} />
          <Route path="/agent-updates" element={isAdmin ? <WindowsAgentUpdates /> : <Navigate to="/tickets" replace />} />
          <Route path="/devices/scans" element={isAdmin ? <DeviceScans /> : <Navigate to="/tickets" replace />} />
          <Route path="/devices" element={isAdmin ? <DeviceList user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/devices/:id" element={isAdmin ? <DeviceDetail /> : <Navigate to="/tickets" replace />} />
          <Route path="/software" element={isAdmin ? <SoftwareInventory /> : <Navigate to="/tickets" replace />} />
          <Route path="/settings/lists" element={isAdmin ? <ListsSettings isSuperAdmin={currentUser.role === "SUPER_ADMIN"} /> : <Navigate to="/tickets" replace />} />
          <Route path="/settings/asset-types" element={isAdmin ? <AssetTypeSettings /> : <Navigate to="/tickets" replace />} />
          <Route
            path="/settings"
            element={
              <Settings
                isAdmin={isAdmin}
                onCredentialsChanged={() => setAuthState("unauthenticated")}
              />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
