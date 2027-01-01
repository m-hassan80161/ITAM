import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { authApi, type AppUser } from "./api";
import { canAccessPermissionGroups, permissionsForPath } from "./route-permissions";

export interface PermissionContextValue {
  user: AppUser | null;
  permissions: string[];
  loading: boolean;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
  hasAllPermissions: (permissions: string[]) => boolean;
  canAccessRoute: (pathname: string) => boolean;
  canPerformAction: (permission: string) => boolean;
  refreshPermissions: () => Promise<void>;
  isSuperAdmin: boolean;
}

const PermissionContext = createContext<PermissionContextValue>({
  user: null,
  permissions: [],
  loading: true,
  hasPermission: () => false,
  hasAnyPermission: () => false,
  hasAllPermissions: () => false,
  canAccessRoute: () => false,
  canPerformAction: () => false,
  refreshPermissions: async () => undefined,
  isSuperAdmin: false,
});

export function PermissionProvider({
  user,
  onUserChange,
  children,
}: {
  user: AppUser | null;
  onUserChange?: (user: AppUser | null) => void;
  children: ReactNode;
}) {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(user);
  const [loading, setLoading] = useState(true);
  const refreshingRef = useRef(false);

  useEffect(() => {
    setCurrentUser(user);
    setLoading(false);
  }, [user]);

  const refreshPermissions = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const { data } = await authApi.me();
      setCurrentUser((prev) => {
        const next = { ...(prev ?? data), ...data } as AppUser;
        onUserChange?.(next);
        return next;
      });
    } catch {
      // Session problems are handled by App's auth flow; refreshing is best-effort.
    } finally {
      refreshingRef.current = false;
      setLoading(false);
    }
  }, [onUserChange]);

  useEffect(() => {
    if (!currentUser) return;
    const refresh = () => { void refreshPermissions(); };
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", refresh);
    };
  }, [currentUser, refreshPermissions]);

  const permissions = useMemo(() => currentUser?.permissions ?? [], [currentUser]);
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";

  const hasPermission = useCallback(
    (permission: string) => isSuperAdmin || permissions.includes(permission),
    [isSuperAdmin, permissions],
  );
  const hasAnyPermission = useCallback(
    (required: string[]) => isSuperAdmin || required.some((p) => permissions.includes(p)),
    [isSuperAdmin, permissions],
  );
  const hasAllPermissions = useCallback(
    (required: string[]) => isSuperAdmin || required.every((p) => permissions.includes(p)),
    [isSuperAdmin, permissions],
  );
  const canAccessRoute = useCallback(
    (pathname: string) => {
      if (isSuperAdmin) return true;
      const groupedAccess = canAccessPermissionGroups(
        pathname,
        (permission) => permissions.includes(permission),
      );
      if (groupedAccess !== undefined) return groupedAccess;
      const required = permissionsForPath(pathname);
      if (!required) return false;
      return required.every((p) => permissions.includes(p));
    },
    [isSuperAdmin, permissions],
  );
  const canPerformAction = hasPermission;

  const value = useMemo(
    () => ({
      user: currentUser,
      permissions,
      loading,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
      canAccessRoute,
      canPerformAction,
      refreshPermissions,
      isSuperAdmin,
    }),
    [currentUser, permissions, loading, hasPermission, hasAnyPermission, hasAllPermissions, canAccessRoute, canPerformAction, refreshPermissions, isSuperAdmin],
  );

  return <PermissionContext.Provider value={value}>{children}</PermissionContext.Provider>;
}

export function usePermissions() {
  return useContext(PermissionContext);
}

export const ROLE_PERMISSIONS_MANAGE = "roles.permissions.manage";
