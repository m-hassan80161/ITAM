import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { authApi } from "./lib/api";
import { AppUser } from "./lib/api";
import { AdminDashboard } from "./pages/AdminDashboard";
import { AdminTicketCreate } from "./pages/AdminTicketCreate";
import { BranchPatternSettings } from "./pages/BranchPatternSettings";
import { EmployeeTickets } from "./pages/EmployeeTickets";
import { SystemLogs } from "./pages/SystemLogs";
import { DeviceDetail } from "./pages/DeviceDetail";
import { DeviceList } from "./pages/DeviceList";
import { Assets } from "./pages/Assets";
import { AssetCreate } from "./pages/AssetCreate";
import { AssetDetail } from "./pages/AssetDetail";
import { AssetMaintenance } from "./pages/AssetMaintenance";
import { AssetsReport } from "./pages/AssetsReport";
import { WindowsAgents } from "./pages/WindowsAgents";
import { WindowsAgentUpdates } from "./pages/WindowsAgentUpdates";
import { Home } from "./pages/Home";
import { Login } from "./pages/Login";
import { ForgotPassword } from "./pages/ForgotPassword";
import { Register } from "./pages/Register";
import { Settings } from "./pages/Settings";
import { SoftwareInventory } from "./pages/SoftwareInventory";
import { LocalUsers } from "./pages/LocalUsers";
import { CpanelUsers } from "./pages/CpanelUsers";
import { KnowledgeBase } from "./pages/KnowledgeBase";
import { KnowledgeArticleDetail } from "./pages/KnowledgeArticleDetail";
import { KnowledgeArticleCreate } from "./pages/KnowledgeArticleCreate";
import { Navigation } from "./components/Navigation";
import { useLanguage } from "./lib/locale";

type AuthState = "checking" | "authenticated" | "unauthenticated" | "error";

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
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [authError, setAuthError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);

  const checkSession = () => {
    setAuthState("checking");
    setAuthError("");
    authApi.me()
      .then(({ data }) => {
        if (!isAppUser(data)) {
          throw new Error("Authentication endpoint returned an invalid user profile");
        }
        setCurrentUser(data);
        setAuthState("authenticated");
      })
      .catch((error: { response?: { status?: number } }) => {
        if (error.response?.status === 401) {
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
      return <Register />;
    }
    if (location.pathname === "/forgot-password") {
      return <ForgotPassword />;
    }
    return (
      <Login
        key={location.pathname}
        onLogin={checkSession}
      />
    );
  }
  if (!currentUser) return <div role="alert" className="p-6 text-center text-red-700">{isEnglish ? "Unable to load user profile." : "تعذر تحميل بيانات المستخدم."}</div>;

  const isAdmin = currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN";
  const canMonitor = currentUser.role === "MANAGER" || currentUser.role === "SUPER_ADMIN";

  return (
    <div className="min-h-screen bg-slate-50">
      <a className="ui-skip-link" href="#main-content">
        {isEnglish ? "Skip to main content" : "انتقل إلى المحتوى الرئيسي"}
      </a>
      <Navigation user={currentUser} loggingOut={loggingOut} onLogout={handleLogout} />
      <div className="app-shell-content min-h-screen pt-16 md:pt-0">
        {authError && (
          <div role="alert" className="mx-auto mt-4 max-w-7xl rounded bg-red-100 p-3 text-red-700">
            {authError}
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-8">
          <Routes>
          <Route path="/" element={<Navigate to={isAdmin || canMonitor ? "/manager/dashboard" : "/tickets"} replace />} />
          <Route path="/tickets" element={
            currentUser.role === "EMPLOYEE"
              ? <EmployeeTickets user={currentUser} />
              : currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN"
                ? <AdminDashboard user={currentUser} />
                : <Navigate to="/manager/dashboard" replace />
          } />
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
          <Route path="/knowledge-base/:id" element={isAdmin || canMonitor ? <KnowledgeArticleDetail /> : <Navigate to="/tickets" replace />} />
          <Route path="/manager/dashboard" element={isAdmin || canMonitor ? <Home user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/manager/logs" element={canMonitor ? <SystemLogs /> : <Navigate to="/tickets" replace />} />
          <Route path="/monitoring" element={<Navigate to="/manager/dashboard" replace />} />
          <Route path="/users" element={currentUser.role === "MANAGER" ? <Navigate to="/tickets" replace /> : <LocalUsers user={currentUser} onCredentialsChanged={() => {
            setCurrentUser(null);
            setAuthState("unauthenticated");
          }} />} />
          <Route path="/users/cpanel" element={currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN" ? <CpanelUsers /> : <Navigate to="/tickets" replace />} />
          <Route path="/logs" element={canMonitor ? <Navigate to="/manager/logs" replace /> : <Navigate to="/tickets" replace />} />
          <Route path="/devices/branch-rules" element={currentUser.role === "SUPER_ADMIN" ? <BranchPatternSettings /> : <Navigate to="/devices" replace />} />
          <Route path="/assets" element={isAdmin ? <Assets /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/new" element={isAdmin ? <AssetCreate /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/maintenance" element={isAdmin ? <AssetMaintenance /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/report" element={isAdmin ? <AssetsReport /> : <Navigate to="/tickets" replace />} />
          <Route path="/assets/:id" element={isAdmin ? <AssetDetail /> : <Navigate to="/tickets" replace />} />
          <Route path="/agents" element={isAdmin ? <WindowsAgents /> : <Navigate to="/tickets" replace />} />
          <Route path="/agent-updates" element={isAdmin ? <WindowsAgentUpdates /> : <Navigate to="/tickets" replace />} />
          <Route path="/devices" element={isAdmin ? <DeviceList user={currentUser} /> : <Navigate to="/tickets" replace />} />
          <Route path="/devices/:id" element={isAdmin ? <DeviceDetail /> : <Navigate to="/tickets" replace />} />
          <Route path="/software" element={isAdmin ? <SoftwareInventory /> : <Navigate to="/tickets" replace />} />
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
        </main>
      </div>
    </div>
  );
}
