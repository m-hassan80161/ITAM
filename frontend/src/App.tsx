import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { authApi, AppUser } from "./lib/api";
import { Navigation } from "./components/Navigation";
import { PermissionProvider } from "./lib/permissions";
import { PermissionGuard, HomeRedirect } from "./components/permissions/PermissionGuard";
import { useLanguage } from "./lib/locale";

const AdminDashboard = lazy(() => import("./pages/AdminDashboard").then(({ AdminDashboard }) => ({ default: AdminDashboard })));
const AdminTicketCreate = lazy(() => import("./pages/AdminTicketCreate").then(({ AdminTicketCreate }) => ({ default: AdminTicketCreate })));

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
const PendingDeviceIdentities = lazy(() => import("./pages/PendingDeviceIdentities").then(({ PendingDeviceIdentities }) => ({ default: PendingDeviceIdentities })));
const WindowsAgentUpdates = lazy(() => import("./pages/WindowsAgentUpdates").then(({ WindowsAgentUpdates }) => ({ default: WindowsAgentUpdates })));
const Home = lazy(() => import("./pages/Home").then(({ Home }) => ({ default: Home })));
const Login = lazy(() => import("./pages/Login").then(({ Login }) => ({ default: Login })));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword").then(({ ForgotPassword }) => ({ default: ForgotPassword })));
const Register = lazy(() => import("./pages/Register").then(({ Register }) => ({ default: Register })));
const Settings = lazy(() => import("./pages/Settings").then(({ Settings }) => ({ default: Settings })));
const ListsSettings = lazy(() => import("./pages/ListsSettings").then(({ ListsSettings }) => ({ default: ListsSettings })));

const SoftwareInventory = lazy(() => import("./pages/SoftwareInventory").then(({ SoftwareInventory }) => ({ default: SoftwareInventory })));
const SoftwareCompliance = lazy(() => import("./pages/SoftwareCompliance").then(({ SoftwareCompliance }) => ({ default: SoftwareCompliance })));
const SoftwareComplianceDetail = lazy(() => import("./pages/SoftwareComplianceDetail").then(({ SoftwareComplianceDetail }) => ({ default: SoftwareComplianceDetail })));
const SoftwareComplianceReport = lazy(() => import("./pages/SoftwareComplianceReport").then(({ SoftwareComplianceReport }) => ({ default: SoftwareComplianceReport })));
const LocalUsers = lazy(() => import("./pages/LocalUsers").then(({ LocalUsers }) => ({ default: LocalUsers })));
const CpanelUsers = lazy(() => import("./pages/CpanelUsers").then(({ CpanelUsers }) => ({ default: CpanelUsers })));
const KnowledgeBase = lazy(() => import("./pages/KnowledgeBase").then(({ KnowledgeBase }) => ({ default: KnowledgeBase })));
const KnowledgeArticleDetail = lazy(() => import("./pages/KnowledgeArticleDetail").then(({ KnowledgeArticleDetail }) => ({ default: KnowledgeArticleDetail })));
const KnowledgeArticleCreate = lazy(() => import("./pages/KnowledgeArticleCreate").then(({ KnowledgeArticleCreate }) => ({ default: KnowledgeArticleCreate })));
const RolePermissions = lazy(() => import("./pages/RolePermissions").then(({ RolePermissions }) => ({ default: RolePermissions })));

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
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [authError, setAuthError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);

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

  return (
    <PermissionProvider user={currentUser} onUserChange={setCurrentUser}>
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
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/tickets" element={<PermissionGuard>{currentUser.role === "EMPLOYEE" ? <EmployeeTickets user={currentUser} /> : <AdminDashboard user={currentUser} />}</PermissionGuard>} />
          <Route path="/my-equipment" element={<PermissionGuard><MyEquipment /></PermissionGuard>} />
          <Route path="/tickets/new" element={<PermissionGuard><EmployeeTickets user={currentUser} create /></PermissionGuard>} />
          <Route path="/admin/tickets" element={<PermissionGuard><AdminDashboard user={currentUser} /></PermissionGuard>} />
          <Route path="/admin/tickets/new" element={<PermissionGuard><AdminTicketCreate user={currentUser} /></PermissionGuard>} />
          <Route path="/knowledge-base" element={<PermissionGuard><KnowledgeBase /></PermissionGuard>} />
          <Route path="/knowledge-base/new" element={<PermissionGuard><KnowledgeArticleCreate user={currentUser} /></PermissionGuard>} />
          <Route path="/knowledge-base/:id" element={<PermissionGuard><KnowledgeArticleDetail user={currentUser} /></PermissionGuard>} />
          <Route path="/manager/dashboard" element={<PermissionGuard><Home user={currentUser} /></PermissionGuard>} />
          <Route path="/reports" element={<PermissionGuard><ReportsCenter user={currentUser} /></PermissionGuard>} />
          <Route path="/tickets/analytics" element={<PermissionGuard><ReportsCenterRedirect tab="tickets" /></PermissionGuard>} />
          <Route path="/manager/logs" element={<PermissionGuard><ReportsCenterRedirect tab="activity" /></PermissionGuard>} />
          <Route path="/monitoring" element={<PermissionGuard><Navigate to="/manager/dashboard" replace /></PermissionGuard>} />
          <Route path="/users" element={<PermissionGuard><LocalUsers user={currentUser} onCredentialsChanged={() => {
            setCurrentUser(null);
            setAuthState("unauthenticated");
          }} /></PermissionGuard>} />
          <Route path="/users/cpanel" element={<PermissionGuard><CpanelUsers /></PermissionGuard>} />
          <Route path="/logs" element={<PermissionGuard><ReportsCenterRedirect tab="activity" /></PermissionGuard>} />
          <Route path="/devices/branch-rules" element={<PermissionGuard><Navigate to="/settings/lists?tab=branches" replace /></PermissionGuard>} />
          <Route path="/assets" element={<PermissionGuard><Assets /></PermissionGuard>} />
          <Route path="/assets/new" element={<PermissionGuard><AssetCreate user={currentUser} /></PermissionGuard>} />
          <Route path="/assets/maintenance" element={<PermissionGuard><AssetMaintenance /></PermissionGuard>} />
          <Route path="/assets/maintenance/log" element={<PermissionGuard><AssetMaintenanceLog /></PermissionGuard>} />
          <Route path="/assets/analytics" element={<PermissionGuard><ReportsCenterRedirect tab="assets" /></PermissionGuard>} />
          <Route path="/assets/report" element={<PermissionGuard><ReportsCenterRedirect tab="overview" /></PermissionGuard>} />
          <Route path="/assets/:id" element={<PermissionGuard><AssetDetail user={currentUser} /></PermissionGuard>} />
          <Route path="/agents" element={<PermissionGuard><WindowsAgents /></PermissionGuard>} />
          <Route path="/agents/pending-identities" element={<PermissionGuard><PendingDeviceIdentities /></PermissionGuard>} />
          <Route path="/agent-updates" element={<PermissionGuard><WindowsAgentUpdates /></PermissionGuard>} />
          <Route path="/devices/scans" element={<PermissionGuard><DeviceScans /></PermissionGuard>} />
          <Route path="/devices" element={<PermissionGuard><DeviceList user={currentUser} /></PermissionGuard>} />
          <Route path="/devices/:id" element={<PermissionGuard><DeviceDetail /></PermissionGuard>} />
          <Route path="/software" element={<PermissionGuard><SoftwareInventory /></PermissionGuard>} />
          <Route path="/software/compliance" element={<PermissionGuard><SoftwareCompliance /></PermissionGuard>} />
          <Route path="/software/compliance/report" element={<PermissionGuard><SoftwareComplianceReport /></PermissionGuard>} />
          <Route path="/software/compliance/:id" element={<PermissionGuard><SoftwareComplianceDetail /></PermissionGuard>} />
          <Route path="/settings/lists" element={<PermissionGuard><ListsSettings isSuperAdmin={currentUser.role === "SUPER_ADMIN"} /></PermissionGuard>} />
          <Route path="/settings/asset-types" element={<PermissionGuard><Navigate to="/settings/lists?tab=asset-types" replace /></PermissionGuard>} />
          <Route path="/settings" element={<Settings isAdmin={isAdmin} onCredentialsChanged={() => setAuthState("unauthenticated")} />} />
          <Route path="/settings/permissions" element={<PermissionGuard><RolePermissions /></PermissionGuard>} />
          <Route path="*" element={<HomeRedirect />} />
          </Routes>
          </Suspense>
        </main>
      </div>
    </div>
    </PermissionProvider>
  );
}
