# RBAC Audit — 2026-12-15 (Phase 1)

Scope: complete permission architecture audit before the Permission-Driven UI refactor.
Evidence: source inspection + local dev DB counts (EMPLOYEE=24, ADMIN=50, MANAGER=17, permissions=62).
Statuses are updated in `SECURITY_AUDIT.md`/`AUTHORIZATION_AND_RBAC.md` after implementation.

## Existing implementation (verified)

### Backend
- `AuthGuard` (global): session cookie → `request.user` + `user.permissions[]` per request (SUPER_ADMIN synthetic full catalog).
- `PermissionsGuard` (global, after AuthGuard): enforces `@Permissions(...)` where declared (AND), bypasses `@Public` and SUPER_ADMIN.
- Endpoint coverage is broad (verified by `permission-enforcement.spec.ts`). Intentionally unannotated authenticated endpoints: `GET /auth/me`, `GET|PUT /auth/settings`, `POST /auth/logout`, `POST /logs/client`.
- **Parallel legacy layer:** `@Roles` remains on Assets, AssetAnalytics, Inventory, SLA, TicketAnalytics, AgentManagement, Lookups, CPanel routes. `RolesGuard` is allow-by-default without metadata.
- **Service-level hardcoded checks:**
  - Tickets: `isSupportActor` (non-EMPLOYEE), `assertSupportRole`, `assertManager`, `assertPersonalHistoryRole`, `assertCanAccessBranch` (ADMIN/MANAGER/SUPER_ADMIN), `assertCanManageBranch` (non-EMPLOYEE), ADMIN-assignee rule in `assertCanManageTicket`, per-role `resolveCreateBranch`, support-call gating (ADMIN/SUPER_ADMIN), colleague gating (EMPLOYEE), transfer ADMIN-only branches, `scopeWhere` (EMPLOYEE own-only; others unrestricted), dashboard role gates.
  - Knowledge: `assertSupportStaff` = non-EMPLOYEE; `assertAdministrator` = ADMIN/SUPER_ADMIN.
  - CPanel: `assertSupportStaff` = ADMIN/SUPER_ADMIN.
  - Auth/Users: `listUsers` MANAGER denial + ADMIN branch/employee scoping; `listAdmins`/`updateAdminBranch` MANAGER/SUPER_ADMIN + managed-branch scope; user CRUD invariants (last-SUPER_ADMIN must stay).
  - Logs: `assertCanViewLogs` MANAGER/SUPER_ADMIN + manager branch-scoped query rewriting.

### Frontend (the broken layer)
- `PermissionProvider`/`usePermissions` exist but are consumed **nowhere** except the provider wrap in `App.tsx`.
- `App.tsx` routes and `Navigation.tsx` are entirely role-gated (`isAdmin`/`canMonitor`/`isEmployee`); **67 role-check occurrences in 15 files**.
- Pages fetch on mount regardless of permission (`DeviceList`→`/inventory`, `WindowsAgents`/`DeviceScans`→`/agent-management`, `SoftwareInventory`, `ReportsCenter` tabs, dashboards, `Settings`→agent password status). A correct backend 403 therefore renders as a load error (“Unable to load Windows Agent devices”, `Something went wrong` via `ErrorState`) instead of hiding the feature.
- `ReportsCenter`/`Home` pick sections by role and fire analytics calls guarded only by role booleans.
- Action visibility (delete/export/create) is role-based or unconditional, not permission-based.

## Findings

| # | Problem | Impact | Evidence |
|---|---|---|---|
| A1 | `@Roles` conflicts with grants (permission granted, role still blocked) | Granted features invisible/unusable | Assets/Inventory/AgentMgmt/SLA/Analytics/Lookups/CPanel `@Roles` |
| A2 | Service role checks conflict with catalog (MANAGER denied `listUsers` despite `users.view`; KB attachment needs edit but MANAGER lacks it; CPanel needs ADMIN role beyond `cpanel.manage`) | Inconsistent allow/deny | tickets/KB/cpanel/auth services |
| A3 | Defaults drifted from code behavior (MANAGER lacks `users.manage_branches` used by `updateAdminBranch`; EMPLOYEE holds 24 keys after later UI grants) | Dead permissions / surprising denials | DB counts vs `DEFAULT_ROLE_PERMISSIONS` |
| A4 | Frontend navigation/routes/pages ignore `permissions[]` | Hidden-after-grant, visible-after-revoke, direct-URL errors | App.tsx, Navigation.tsx, page effects |
| A5 | Pages fire unauthorized calls on mount; 403 shown as generic load errors | “Something went wrong / Unable to load …” | DeviceList, WindowsAgents, DeviceScans, SoftwareInventory, ReportsCenter, dashboards, Settings |
| A6 | No centralized frontend route→permission registry; sidebar/route logic duplicated | Inconsistency guaranteed | App.tsx + Navigation.tsx |
| A7 | Permission state loads once (no refresh on focus/route/403) | Stale UI after another admin changes a role | `checkSession` on mount/login only |
| A8 | Naming is mostly consistent `module.action`; composite keys (`manage_*`, `*_own`, `*_assigned`) are intentional — keep documented | Low | permission-catalog.ts |

## Architecture decision (Phase 2+)

1. Backend catalog stays the single source of truth (62 keys, DB role rows, SUPER_ADMIN synthetic). No new tables.
2. Remove all `@Roles` route restrictions (leave `RolesGuard` code unused-by-default-marked). Convert service role predicates to permission predicates while preserving branch/ownership scope semantics exactly. Keep last-SUPER_ADMIN/account invariants role-based.
3. Adjust defaults **only** where a converted predicate would otherwise break today's working access (each adjustment listed in the final report), via one additive dev migration. Production is **not** touched.
4. Frontend: one `ROUTE_PERMISSIONS` registry feeds both `Navigation` and route guards; `PermissionGuard` + clean `AccessDenied`; silent permission refresh on focus/visibility/403; pages never mount/fetch without their view permission. Self-service (`/settings`, `/auth/me`, `POST /logs/client`) stays permission-free by design.
5. Testing: backend unit/coverage specs + live API matrix (EMPLOYEE with/without `inventory.view`, view-without-delete, dynamic same-session grant/revoke, SUPER_ADMIN). Frontend has no test runner — verified by build + live API + code audit; browser visuals are **not** claimed.

## Out of scope
- Session auth mechanism, Agent-secret endpoints/`WindowsAgentGuard`, enrollment (C-02), signing keys (C-01), branch/ownership data rules, production DB.

