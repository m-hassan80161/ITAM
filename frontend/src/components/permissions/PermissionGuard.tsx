import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { usePermissions } from "../../lib/permissions";
import { useLanguage } from "../../lib/locale";
import { FALLBACK_ROUTE } from "../../lib/route-permissions";

export function AccessDenied() {
  const { isEnglish } = useLanguage();
  return (
    <div className="ui-card mx-auto w-full max-w-xl p-8 text-center" role="alert">
      <ShieldAlert className="mx-auto h-10 w-10 text-amber-600" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-bold">{isEnglish ? "Access denied" : "تم رفض الوصول"}</h1>
      <p className="mt-2 text-sm text-slate-600">
        {isEnglish
          ? "You do not have permission to open this page. Contact an administrator if you believe this is a mistake."
          : "ليست لديك صلاحية لفتح هذه الصفحة. تواصل مع المسؤول إذا كنت تعتقد أن هذا خطأ."}
      </p>
    </div>
  );
}

/** Renders children only when the current pathname is permitted; otherwise a clean denied state (no page APIs fire). */
export function PermissionGuard({ children }: { children: ReactNode }) {
  const { canAccessRoute, loading } = usePermissions();
  const location = useLocation();
  if (loading) return null;
  if (!canAccessRoute(location.pathname)) return <AccessDenied />;
  return <>{children}</>;
}

export function RequirePermission({
  permission,
  children,
  fallback = null,
}: {
  permission: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { hasPermission } = usePermissions();
  return hasPermission(permission) ? <>{children}</> : <>{fallback}</>;
}

export function firstAccessibleRoute(canAccessRoute: (path: string) => boolean): string {
  const candidates = [
    FALLBACK_ROUTE,
    "/my-equipment",
    "/manager/dashboard",
    "/settings",
    "/assets",
    "/devices",
    "/reports",
    "/knowledge-base",
    "/users",
    "/agents",
  ];
  return candidates.find((path) => canAccessRoute(path)) ?? FALLBACK_ROUTE;
}

export function HomeRedirect() {
  const { canAccessRoute } = usePermissions();
  return <Navigate to={firstAccessibleRoute(canAccessRoute)} replace />;
}
