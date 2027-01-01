# Authorization and RBAC

## Roles (verified)

Enum `UserRole` in `backend/prisma/schema.prisma`: `EMPLOYEE`, `ADMIN`, `MANAGER`, `SUPER_ADMIN`.

`AdminAccount` also carries `branch` (single home branch) and `managedBranches[]` (manager scope). Branch scope is part of authorization, not just display filtering.

## Authentication mechanisms (verified)

| Actor | Mechanism | Storage |
|---|---|---|
| Users (all roles) | Cookie `itam_session`, random 32-byte token | SHA-256 hash in `AdminSession`; HttpOnly, SameSite=Strict, Secure in production |
| Windows Agent | `Authorization: Bearer <secret>` | SHA-256 `secretHash` in `WindowsAgent` |
| Agent configuration password | Password sent by Agent/admin UI, checked server-side | `scrypt` hash + salt in `WindowsAgentConfigurationPassword` |
| Registration/reset codes | 6-digit code by email | HMAC hash, 10-min TTL, 5 attempts |

There is no user JWT. `JWT_SECRET` appears in `.env.example` but **no JWT verification was found in the audited auth path** — treat it as legacy/unused unless code inspection proves otherwise (not verified beyond the auth module search).

## Dynamic permissions (Phase 1 — implemented 2026-12-15)

A catalog-driven layer now sits **on top of** the guards above; nothing was removed.

- **Catalog:** `backend/src/modules/permissions/permission-catalog.ts` is the source of truth for permission keys. It has 76 entries in the 2027-01-01 source-tree count; this is not the count of effective permissions in any database. Each entry has Arabic/English labels, a sensitive flag, and sort order. Branch/ownership scope in services remains authoritative.
- **Storage:** `Permission` + `RolePermission` tables (migration `20261215130000_dynamic_role_permissions`, additive + idempotent seed). Roles remain the `UserRole` enum. `UserPermissionOverride` (`ALLOW`/`DENY` per user+permission) is added by `20261215190000_granular_user_permissions`. Database rows and effective counts are environment-specific and were not queried in this task.
- **Loading:** `AuthGuard` attaches effective `user.permissions[]` on every request. SUPER_ADMIN receives the full current source catalog synthetically; others are evaluated centrally: explicit user DENY → explicit ALLOW → role permission → legacy derivation for selected keys. `inventory.devices.view_all` has no derivation, so nobody gains cross-branch device access automatically. Changes apply on the next request — no cache, no restart. Prior live checks are historical evidence, not a current environment verification.
- **Enforcement (Phase 2, 2026-12-15):** `PermissionsGuard` is a **Global Guard** (registered after `AuthGuard`); current user-facing endpoints carry `@Permissions(...)` mapped to catalog keys (AND semantics), on top of the unchanged `@Roles` and service checks. `@Public` routes and Agent-secret endpoints (`/windows-agent/*`) are unaffected by the user permission guard. Removing a key from a role returns 403 on a subsequent request when the current environment has the relevant permission rows. The only catalog-only key is `tickets.view_all` (scope semantics remain in services). `permission-enforcement.spec.ts` checks source annotations.
- **Historical note (Phase 1):** initially only `/roles/permissions/*` was guarded and revoking a permission had no effect on legacy endpoints — that gap is closed by Phase 2 above.
- **Management API:** catalog + per-role read/update under prefix `/roles/permissions`. **Phase-1 gate is hard-coded to SUPER_ADMIN** in both the guard (`roles.permissions.manage`) and `PermissionsService.assertCanManageRoles`, regardless of assignments. Updates are audited via `LogsService.audit` (“Role permissions updated” with targetRole/added/removed/beforeCount/afterCount). Unknown keys → 400; modifying SUPER_ADMIN → 400; non-SUPER_ADMIN managers → 403; self-escalation paths are additionally blocked in service logic for future roles.
- **SUPER_ADMIN invariant:** no `RolePermission` rows are ever created for it, `permissionsForRole` returns the full catalog, and both guards bypass — verified by source and unit tests. Effective database permissions are environment-specific.
- **Frontend:** `PermissionProvider`/`usePermissions` (`hasPermission`, `hasAnyPermission`, `hasAllPermissions`) in `frontend/src/lib/permissions.tsx`, fed by `GET /auth/me` (`permissions[]` added compatibly). Route `/settings/permissions` and its Navigation link are SUPER_ADMIN-only. Existing role-based routes/navigation are unchanged in Phase 1 (parallel-run strategy).

## Guards and decorators (verified)

- `AuthGuard` — global via `APP_GUARD` (`auth.module.ts`). Skips `@Public()` routes; otherwise requires valid session cookie and active account. Attaches `request.user` + `request.adminSessionId`.
- `RolesGuard` — reads `@Roles(...)` metadata; **allows the request when no roles metadata is present** (`roles.guard.ts:28`). It is applied per-controller/route with `@UseGuards(RolesGuard)`, not globally.
- `WindowsAgentGuard` — for Agent-secret endpoints; note Agent controllers combine `@Public()` (to bypass user AuthGuard) with `@UseGuards(WindowsAgentGuard)`.
- `@Public()` inventory (verified by grep): auth login/registration/password-reset endpoints; all `windows-agent` endpoints (enroll + config authorize + secret-protected ones); health live/ready.

## Permissions matrix (verified highlights — not exhaustive)

| Capability | EMPLOYEE | ADMIN | MANAGER | SUPER_ADMIN | Enforcement |
|---|:---:|:---:|:---:|:---:|---|
| Login / own settings / logout | ✓ | ✓ | ✓ | ✓ | AuthGuard |
| Self-register | ✓ (creates EMPLOYEE) | — | — | — | Public + email code |
| View own equipment (`/inventory/mine`) | ✓ | ✓ | ✓ | ✓ | Route + service scoping |
| General inventory/software admin | — | ✓ | —* | ✓ | `@Roles` on inventory controller (class-level) |
| Branch patterns management | — | — | — | ✓ | `@Roles(SUPER_ADMIN)` routes |
| Assets CRUD/maintenance/types | — | ✓ | —* | ✓ | Class-level `@Roles(ADMIN, SUPER_ADMIN)` |
| Lookups read | ✓ | ✓ | ✓ | ✓ | Route `@Roles(all)` |
| Lookups write | — | ✓ | — | ✓ | Route `@Roles` |
| Tickets create (own/for colleague) | ✓ | ✓ | ✓ | ✓ | Service branch rules |
| Tickets assisted create / set opening date | — | ✓ | ✓ | ✓ | Service |
| Ticket progress (internal) | — | ✓ | ✓ | ✓ | Service (`assertSupportStaff`-style checks) |
| Ticket assignment/transfer actions | — | ✓ (scoped) | ✓ | ✓ | Service (assignee/branch rules) |
| SLA policies | — | — | ✓ | ✓ | `@Roles(MANAGER, SUPER_ADMIN)` |
| Ticket analytics | — | — | ✓ | ✓ | `@Roles(MANAGER, SUPER_ADMIN)` |
| Knowledge base read | — | ✓ | ✓ | ✓ | Service support-staff check |
| Knowledge edit/delete | — | ✓ | — | ✓ | Service `assertAdministrator` |
| Logs list/analytics | — | — | ✓ (scoped) | ✓ | Service role + branch scope |
| cPanel registry admin | — | ✓ | — | ✓ | `@Roles(ADMIN, SUPER_ADMIN)` |
| User management / admin branch assign | (self only) | ✓ per service | —* | ✓ | Controller + service checks (**verify per-route**) |
| Agent management (enable/delete/publish) | — | ✓ (+ config password) | — | ✓ (+ config password) | `@Roles` + `verifyConfigurationPassword` |
| Agent automatic-enrollment control (`/agent-management/enrollment-policy` GET/PUT) | — | ✓ via `agents.enrollment.manage` (2026-12-31, key reused from the removed token UI) | — | ✓ | `@Permissions("agents.enrollment.manage")` + service `hasPermission` check + audit. Replaces the removed `/agent-management/enrollment-tokens` endpoints. |
| Manual device identity resolution (`/agent-management/identity-resolution/*`) | — | ✓ via derived `agents.identity.resolve` (2026-12-31) | — | ✓ | `@Permissions("agents.identity.resolve")` + service check + confirmation/proof |
| Agent credential rotation/revocation, rollout pause, forced update check, server address (`/agent-management/:id/credential/*`, `:id/update-check`, `:id/update-paused`, `:id/server-url`) | — | ✓ via `agents.manage` (2026-12-31) | — | ✓ | `@Permissions("agents.manage")` + service `hasPermission` + Agent management password. No new permission key was added and no role assignment changed. |
| Agent config password set/change | — | ✓ | — | ✓ | Management controller (verify in code) |
| Software compliance: view dashboard / policy detail / device section / reports (`/software-compliance/*` GET) | — | ✓ via `software.compliance.view` (2027-01-01) | — | ✓ | `@Permissions("software.compliance.view")` + branch-scoped service checks; employees receive no key |
| Inventory device detail / barcode / movements (`/inventory/:id`, `/inventory/barcode/:code`, `/inventory/:id/movements`) | own devices only (`Device.ownerId`, 2027-01-01) | own branch (2027-01-01) | own branch + `managedBranches` (2027-01-01) | ✓ | `@Permissions("inventory.view","inventory.devices.view")` + `deviceReadScope`/`assertActorCanAccessDevice` (out-of-scope → 404). `inventory.devices.view_all` is the only bypass. Covers the nested physical disks and storage volumes. |
| Inventory device list / CSV export (`/inventory`, `/inventory/export`) | own devices only | own branch | own branch + `managedBranches` | ✓ | Same `deviceReadScope`: list filters by `ownerId`/branch-pattern rules; export additionally re-checks the resolved branch. `view_all` is the only bypass. |
| Software compliance CSV export (`/software-compliance/report/export.csv`) | — | ✓ via `software.compliance.view` **and** `software.compliance.export` | — | ✓ | `@Permissions` (AND semantics) |
| Create software policy | — | ✓ via `software.policies.create` (sensitive) | — | ✓ | `@Permissions` + audit + history |
| Edit software policy / approved version / scope / aliases / exemptions | — | ✓ via `software.policies.update` (sensitive) | — | ✓ | `@Permissions` + service checks + audit + history |
| Enable/disable software policy | — | ✓ via `software.policies.disable` (sensitive) | — | ✓ | `@Permissions` + service-level `assertPermission` when `isActive` is changed through PATCH; disabling never deletes inventory |
| Health live/ready | Public | Public | Public | Public | `@Public()` (new) |

`*` “—” means no verified grant from this pass; do not infer access. Manager access to assets/inventory-admin screens is **not verified** — check controllers/services before changing UI redirects.

## Service-level authorization (critical pattern)

Most sensitive rules live in services, e.g.:

- Tickets: requester vs assignee vs manager, branch membership, transfer target acceptance, support-staff-only fields (`tickets.service.ts` many `ForbiddenException` sites).
- Logs: manager sees only managed-branch users’ logs; others forbidden.
- Knowledge: support-staff read, administrator write.
- Inventory/assets: branch/assignment scoping per query.

**Rule for future agents:** adding a controller route without a matching service check (or explicit `@Roles`) is a security bug in this codebase.

## Security rules to preserve

- Registration never elevates role; elevation is an administrator operation. At least one active `SUPER_ADMIN` must remain (service invariant).
- Changing username clears `verifiedEmail`; password/settings changes invalidate all sessions for the account.
- Disabling/deleting an account invalidates its sessions; Agent disable/delete rejects its secret immediately (`WindowsAgentGuard` checks `isEnabled`/`isDeleted`).
- Agent configuration password gates server-change authorization, Agent enable/delete, and release publish/delete — in addition to ADMIN/SUPER_ADMIN session.
- Internal ticket progress must never be serialized into employee ticket responses.

## Areas requiring additional RBAC testing (not verified)

1. Full route × role matrix (401 vs 403 vs 200) — no such live matrix test was run.
2. Manager cross-branch boundaries (tickets, logs, analytics, inventory visibility).
3. Employee IDOR attempts on tickets/assets/devices by UUID guessing/enumeration.
4. cPanel registry and assignment-email endpoints for non-admin roles.
5. Agent-management endpoints with valid admin session but wrong/missing configuration password.
6. Guard unit tests: there are service specs, but no dedicated `AuthGuard`/`RolesGuard` spec was found.
