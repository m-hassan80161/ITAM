/**
 * Single source of truth for frontend route authorization.
 * Every protected route maps to the catalog permission(s) the backend
 * enforces on its data endpoints (AND semantics). Keep in sync with
 * backend/src/modules/permissions/permission-catalog.ts.
 *
 * ROUTE_PERMISSION_GROUPS is the exception for composite pages whose
 * sections require different permissions: the route is available when
 * the user can access ANY complete section, and the page itself renders
 * only sections whose required permissions are fully present.
 */
export const ROUTE_PERMISSIONS: Record<string, string[]> = {
  "/": [],
  "/tickets": ["tickets.view"],
  "/tickets/new": ["tickets.create"],
  "/admin/tickets": ["dashboard.view", "tickets.view"],
  "/admin/tickets/new": ["tickets.create", "tickets.progress"],
  "/my-equipment": ["inventory.view_own"],
  "/knowledge-base": ["knowledge.view"],
  "/knowledge-base/new": ["knowledge.create"],
  "/manager/dashboard": ["dashboard.view"],
  "/reports": ["reports.view"],
  "/tickets/analytics": ["reports.view", "tickets.analytics.view", "reports.tickets.view"],
  "/manager/logs": ["logs.view"],
  "/logs": ["logs.view"],
  "/users": ["users.view"],
  "/users/cpanel": ["cpanel.view"],
  "/devices/branch-rules": ["branches.manage", "branch_patterns.manage"],
  "/assets": ["assets.view"],
  "/assets/new": ["assets.create"],
  "/assets/maintenance": ["maintenance.view"],
  "/assets/maintenance/log": ["maintenance.view"],
  "/assets/analytics": ["reports.view", "assets.analytics.view", "reports.assets.view"],
  "/assets/report": ["reports.view", "assets.analytics.view", "reports.assets.view"],
  "/assets/:id": ["assets.view"],
  "/agents": ["agents.view"],
  "/agents/pending-identities": ["agents.identity.resolve"],
  "/agent-updates": ["agents.releases.manage"],
  "/devices/scans": ["agents.view", "inventory.manage_scans"],
  "/devices": ["inventory.view", "inventory.devices.view"],
  "/devices/:id": ["inventory.view", "inventory.devices.view"],
  "/software": ["inventory.view", "inventory.devices.view"],
  "/software/compliance": ["software.compliance.view"],
  "/software/compliance/report": ["software.compliance.view"],
  "/software/compliance/:id": ["software.compliance.view"],
  "/settings/lists": ["lookups.view"],
  "/settings/asset-types": ["assets.view", "assets.manage_types"],
  "/settings/permissions": ["roles.permissions.manage"],
  "/settings": [],
};

/** Resolve required permissions for a concrete pathname (handles :param segments). */
export function permissionsForPath(pathname: string): string[] | undefined {
  if (pathname in ROUTE_PERMISSIONS) return ROUTE_PERMISSIONS[pathname];
  for (const [pattern, permissions] of Object.entries(ROUTE_PERMISSIONS)) {
    if (!pattern.includes(":")) continue;
    const rx = new RegExp("^" + pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[^/]+/g, "[^/]+") + "$");
    if (rx.test(pathname)) return permissions;
  }
  return undefined;
}

export const FALLBACK_ROUTE = "/tickets";

/**
 * Composite routes: access requires at least one complete group.
 * /settings/lists contains branches, asset types, lookups, and maintenance
 * sections, each with its own backend permission requirements.
 */
export const ROUTE_PERMISSION_GROUPS: Record<string, string[][]> = {
  "/settings/lists": [
    ["branches.manage", "branch_patterns.manage"],
    ["assets.view", "assets.manage_types"],
    ["lookups.view"],
    ["maintenance.view"],
  ],
};

export function permissionGroupsForPath(pathname: string): string[][] | undefined {
  return ROUTE_PERMISSION_GROUPS[pathname];
}

export function canAccessPermissionGroups(
  pathname: string,
  hasPermission: (permission: string) => boolean,
): boolean | undefined {
  const groups = permissionGroupsForPath(pathname);
  if (!groups) return undefined;
  return groups.some((group) => group.every((permission) => hasPermission(permission)));
}
