# RBAC End-to-End Test Report — 2026-12-15

## Executive summary

- Environment verified as local Docker development only: frontend `http://127.0.0.1:5173`, backend `http://127.0.0.1:3000/api/v1`, database `itam_platform`. Production was not contacted.
- Real Chrome headless browser sessions were used. **Rerun with corrected passwords: all four accounts logged in successfully** (SUPER_ADMIN, ADMIN, MANAGER, EMPLOYEE), each landing on `/tickets` with a different permission-driven sidebar. The earlier 401 results were superseded by the corrected credentials.
- Roles & Permissions remains hard-gated to SUPER_ADMIN in service code (`PermissionsService.assertCanManageRoles`); the rerun therefore used the SUPER_ADMIN browser session to perform the real grant/revoke cycle. Normal ADMIN correctly receives Access denied on `/settings/permissions`.
- **Employee grant/revoke cycle PASSED in live browser sessions** (see Rerun section): baseline denied, grant `inventory.view` made Devices appear and load in the same open Employee session, view-without-delete hid delete, revoke removed access again in the same session, and MANAGER was unaffected throughout.
- Final before/after assignment exports are identical (SHA-256 `861ecac435c80c44e2c2c84ad9150c33ae3a6ce4dae34dd9051622b7b48a76ff`, 75 rows: EMPLOYEE=6, ADMIN=49, MANAGER=20). Original configuration restored exactly.

## Counts

| Measure | Count |
|---|---:|
| Real browser login attempts (rerun) | 4 |
| Successful browser logins (rerun) | 4 (SUPER_ADMIN, ADMIN, MANAGER, EMPLOYEE) |
| Browser route sweeps completed | ADMIN + MANAGER × 27 paths = 54 page visits, plus sidebar/route evidence for all four accounts |
| Employee grant/revoke cycle | Executed live: baseline denied → grant → same-session allowed → view-without-delete → revoke → same-session denied; MANAGER unaffected |
| API matrix checks executed in preceding ADMIN run | 58 |
| Failed security checks observed | 0 |
| Blocked after rerun | None for the executed cycle; direct DELETE on a real device and destructive writes were intentionally not executed |

## Accounts

| Label | Local role | Active | Browser login | Landing page | Sidebar evidence |
|---|---|---:|---|---|---|
| Super Admin | SUPER_ADMIN | yes | 201 | `/tickets` | Manager dashboard, Branch tickets, Reports Center, Knowledge base, My equipment, My tickets, Assets, Maintenance, Maintenance log, Windows Agents, Agent updates, Device inventory, Software, Settings |
| Admin | ADMIN | yes | 201 | `/tickets` | Manager dashboard, Branch tickets, Knowledge base, My equipment, My tickets, Assets, Maintenance, Maintenance log, Windows Agents, Device inventory, Software, Settings |
| Manager | MANAGER | yes | 201 | `/tickets` | Branch tickets, Reports Center, Knowledge base, My tickets, Settings |
| Employee | EMPLOYEE | yes | 201 | `/tickets` | My equipment, My tickets, Settings (no Devices at baseline) |

## Permission keys actually implemented

Catalog contains 62 keys. The task names `devices.view` / `devices.delete`, but the implemented keys are `inventory.view` / `inventory.delete`. All rerun scenarios must use implemented keys.

- Devices: `inventory.view`, `inventory.delete`, `inventory.edit`, `inventory.export`, `inventory.assign`, `inventory.manage_scans`, `inventory.view_own`
- Assets: `assets.view`, `assets.create`, `assets.edit`, `assets.delete`, `assets.retire`, `assets.export`, `assets.manage_types`, `assets.analytics.view`
- Maintenance: `maintenance.view`, `maintenance.create`, `maintenance.edit`, `maintenance.export`, `maintenance.manage_catalog`, `maintenance.costs.view`
- Branches: `branches.manage`, `branch_patterns.manage`

## ADMIN browser results

Real Chrome navigation outcomes (representative):

| Path | UI result | API evidence |
|---|---|---|
| `/` | redirects to `/tickets` | tickets data 200 |
| `/tickets` | Branch Ticket Management rendered | tickets/branches/dashboard 200 |
| `/my-equipment` | rendered | `inventory/mine` 200 |
| `/knowledge-base` | rendered | `knowledge-base` 200 |
| `/manager/dashboard` | rendered | manager dashboard/tickets/admins/branches 200 |
| `/reports` | Access denied | only `auth/me` refresh; no reports data call |
| `/users` | rendered | `auth/users` 200 |
| `/settings/lists?tab=departments` | rendered | lookups 200 |
| `/settings/lists?tab=maintenance` | rendered | maintenance items 200 after correct `pageSize=10` probe |
| `/settings/asset-types` | rendered | `assets.view` + `assets.manage_types` present |
| `/devices/branch-rules` | Access denied | no branch-pattern data call; keys absent for ADMIN |
| `/settings/permissions` | Access denied | correct; ADMIN lacks manage key and service requires SUPER_ADMIN |
| `/settings` | rendered | `auth/settings` 200 |

ADMIN API matrix: `/auth/me` returned 49 permissions. Allowed read/export endpoints returned 200 after correcting three pagination probes (`pageSize` minimum is 10). Denied endpoints returned 403. Empty-body write probes returned 400 for permitted callers (guard passed, validation failed) and 403 for denied callers. No business records were created, updated, or deleted.

## MANAGER browser results

| Path | UI result | API evidence |
|---|---|---|
| `/` | redirects to `/tickets` | tickets data 200 |
| `/tickets` | Branch Ticket Management rendered | tickets data 200 |
| `/knowledge-base` | rendered | knowledge data 200 |
| `/reports` | rendered | reports data calls authorized |
| `/settings/lists` | Departments tab rendered | `lookups?kind=DEPARTMENT` 200 |
| `/settings/lists?tab=asset-types` | redirected to departments tab | no asset-types data call |
| `/settings/lists?tab=maintenance` | redirected to departments tab | no maintenance catalog data call |
| `/settings/asset-types` | Access denied | no asset-types data call |
| `/devices/branch-rules` | Access denied | no branch-pattern data call |
| `/settings/permissions` | Access denied | correct |
| `/settings` | rendered | settings 200 |

Manager sidebar did not show Assets, Windows Agents, Device inventory, Software, My equipment, cPanel, or Branch rules. This matches the current MANAGER assignment set (20 keys) and does not inherit ADMIN assets/agents permissions.

## Employee scenarios A–D — RERUN PASSED

Executed in three simultaneous real Chrome sessions (SUPER_ADMIN, EMPLOYEE, MANAGER), using implemented key `inventory.view` (no `devices.view` key exists):

| Test | Action | Sidebar | Direct `/devices` | Browser API | Result |
|---|---|---|---|---|---|
| A baseline | EMPLOYEE has no `inventory.view` | Devices absent | Access denied, page not rendered | no `/inventory` data call | PASS |
| B grant | SUPER_ADMIN UI enables `inventory.view` for EMPLOYEE and saves | Devices appears in the still-open Employee session after focus refresh/navigation | Devices page renders | `GET /inventory?skip=0&take=10` → 200 | PASS |
| B reload | Reload `/devices` in Employee session | Devices remains | renders | inventory 200 | PASS |
| C granular | `inventory.delete` remains OFF for EMPLOYEE | Devices visible | page works | no delete action rendered (`حذف` absent from page text) | PASS (UI); direct DELETE on a real device intentionally not executed to avoid data loss — backend guard is covered by the 403 pattern in the ADMIN matrix |
| D revoke | SUPER_ADMIN UI disables `inventory.view` and saves | Devices disappears from the still-open Employee session | Access denied again | no new inventory data success | PASS |
| Manager isolation | Same cycle while Manager session stays open | Manager sidebar unchanged; Manager still denied on `/devices` before and after | Access denied throughout | no inventory data call | PASS |

Super Admin save evidence in-page: `تم حفظ الصلاحيات بنجاح وستسري على المستخدمين من الطلب التالي.` Enabled count for EMPLOYEE went 6 → 7 on grant and 7 → 6 on revoke.

## Synchronization — RERUN PASSED

The Employee browser session was **not** logged out or recreated between grant and revoke. After the Super Admin saved each change:
- Grant: focusing the Employee tab refreshed permissions via `GET /auth/me`; sidebar gained Device inventory and `/devices` loaded with API 200.
- Revoke: the same open session lost Devices from the sidebar and direct navigation returned Access denied.
- Manager session checked at both points remained denied and unchanged, proving EMPLOYEE changes do not leak into MANAGER.

Note: an initial automated attempt failed because parallel Chrome instances collided on debug ports/profiles; after fixing the test harness ports, the cycle above passed. The application itself was not changed for the test.

## Restoration verification

- Original assignment snapshot: 75 rows.
- After browser/API testing: 75 rows.
- Diff: none.
- SHA-256 before/after: `861ecac435c80c44e2c2c84ad9150c33ae3a6ce4dae34dd9051622b7b48a76ff`.
- No users, assets, tickets, devices, branches, lookups, or knowledge records were created, updated, or deleted by test probes.
- This report contains no passwords, cookies, or tokens.

## Final verification matrix

| Question | Answer |
|---|---|
| Navigation permissions work? | Yes, verified in real browser for all four accounts; Employee sidebar gained/lost Devices live during grant/revoke |
| Direct URL protection works? | Yes: denied routes show Access denied without rendering the page or calling its data APIs |
| Backend authorization works? | Yes: 403 where keys absent, 200 where present, 400 validation for permitted empty probes |
| Dynamic permission updates work? | Yes: SUPER_ADMIN UI grant/revoke propagated to the already-open Employee session without re-login; Manager unaffected |
| Granular action permissions work? | Yes for the executed case: Employee with `inventory.view` and without `inventory.delete` saw no delete action; direct DELETE on a real device was intentionally not executed to avoid data loss |
| Super Admin behavior works in browser? | Yes after corrected password: full sidebar including Agent updates, locked role in Roles page, successful saves |
| Original permissions restored? | Yes: final export diff is empty; SHA-256 identical before/after |

## Overall RBAC status

**Verified functional end-to-end for the executed scenarios on local dev.**

Sidebar, frontend route guard, and backend API agreed at baseline, after grant, and after revoke, including same-session synchronization and role isolation. Remaining intentional non-executions: destructive DELETE/PUT actions on real business records were not performed; those endpoints were covered by empty-body probes and 403 patterns in the ADMIN matrix rather than by mutating live data.


## Problems found

| ID | Severity | Problem | Layer | Evidence | Recommended fix |
|---|---|---|---|---|---|
| RBAC-E2E-01 | Blocker | SUPER_ADMIN supplied password returns 401 locally | Environment/accounts | Browser + API login 401; DB account exists/active | Provide correct local dev SUPER_ADMIN password or approve a local-only reset for the test account |
| RBAC-E2E-02 | Blocker | EMPLOYEE supplied password returns 401 locally | Environment/accounts | Browser stayed on `/login` with invalid-credentials message | Provide correct local password or approve local-only reset |
| RBAC-E2E-03 | High | Normal ADMIN cannot manage role permissions | Backend policy | `PermissionsService.assertCanManageRoles` requires SUPER_ADMIN |either use SUPER_ADMIN for role administration or redesign delegation policy intentionally |
| RBAC-E2E-04 | Medium | Task key names differ from implementation | Test specification | Task `devices.view`; implemented `inventory.view` | Update scenarios to implemented keys |
| RBAC-E2E-05 | Info | ADMIN lacks `reports.view`, so reports summaries deny despite analytics keys | Permission assignment | Browser `/reports` Access denied; API summary 403 | Grant `reports.view` via approved SUPER_ADMIN flow if business expects ADMIN reports access |

- Agents: `agents.view`, `agents.analytics.view`, `agents.manage`, `agents.releases.manage`, `agents.config_password.manage`
- Reports/logs: `reports.view`, `logs.view`, `logs.analytics.view`

---

# Hardening Addendum — 2026-12-15 (Safe Mutations + Catalog Audit)

## H-1. `reports.view` investigation (no assignment changed)

Finding: ADMIN currently has `assets.analytics.view` and `tickets.analytics.view`, but **not** `reports.view` in the live DB assignment (`MANAGER:reports.view` exists; `ADMIN:reports.view` does not). The catalog default for ADMIN *does* include `reports.view`, so this is a later UI-driven assignment state, not a code bug.

Where `reports.view` is required (AND semantics):

| Surface | Required keys |
|---|---|
| Route `/reports` | `reports.view` |
| Route `/tickets/analytics` | `reports.view` + `tickets.analytics.view` |
| Route `/assets/analytics`, `/assets/report` | `reports.view` + `assets.analytics.view` |
| `GET /assets/analytics/summary` | `reports.view` + `assets.analytics.view` |
| `GET /tickets/analytics/summary` | `reports.view` + `tickets.analytics.view` |
| All other analytics endpoints (`table`, `maintenance*`, logs analytics, agent analytics) | module-specific keys only; `reports.view` is **not** required |

Conclusion: module analytics keys are independent for table/detail endpoints, but the *summary* endpoints and the Reports Center shell intentionally require the umbrella `reports.view`. ADMIN therefore can call analytics tables/exports where keys allow, yet cannot open `/reports` or summaries. This is consistent least-privilege design **if** Reports Center is meant to be Manager/Super-Admin oriented; it is an assignment gap **if** ADMIN is expected to see the Reports Center.

Recommendation (no change applied): if business expects ADMIN to use Reports Center, grant `reports.view` to ADMIN via SUPER_ADMIN UI (one key). Do not remove the umbrella requirement from summary endpoints without a product decision, because the route and API currently agree.

## H-2. Role-management policy (unchanged)

`PermissionsService.assertCanManageRoles` requires `SUPER_ADMIN` in addition to the `roles.permissions.manage` guard. Verified layers in the rerun:
- ADMIN browser: `/settings/permissions` → Access denied.
- ADMIN API: catalog/get/update → 403.
- SUPER_ADMIN browser: page loads, SUPER_ADMIN tab locked, EMPLOYEE grant/revoke saves succeed.

The restriction is intentional defense-in-depth (guard + service + locked role + audit). No weakening was applied. Delegation to ADMIN would be a product/security decision requiring removal of the service role check plus self-escalation tests; it is **not** recommended as a test convenience.


## H-3. Safe destructive API testing (isolated disposable records)

Executed on local dev DB only, with unique `RBAC Test … 436e921e` records that were created, exercised, soft-deactivated through the API, and then hard-deleted by exact ID/name match. Final DB check returned `0:0:0:0` (no residue).

| Record | Flow | Result |
|---|---|---|
| AssetTypeOption (disposable) | SA create 201 → EMPLOYEE PATCH 403 → MANAGER PATCH 403 → ADMIN PATCH 200 → EMPLOYEE DELETE 403 → still active → SA DELETE 200 soft-off | PASS |
| MaintenanceCatalogItem (disposable) | SA create 201 → EMPLOYEE PATCH 403 → unchanged verified → ADMIN PATCH price 200 → ADMIN PATCH `isActive=false` 200 | PASS |
| LookupOption DEPARTMENT (disposable) | ADMIN create 201 → EMPLOYEE PATCH 403 → MANAGER DELETE 403 → unchanged verified → ADMIN PATCH 200 → ADMIN DELETE 200 soft-off | PASS |

Script result 18/19 checks passed; the one non-pass was a test-harness limitation (EMPLOYEE cannot `GET /assets/types` without `assets.view`, so “unchanged” could not be read back through that account). It was verified instead through SA list + DB. Cleanup verification: all three disposable IDs and the unique suffix count returned 0. No real assets, tickets, devices, branches, users, or knowledge articles were mutated. Destructive endpoints without a safe disposable equivalent (real device/user/branch/knowledge/release deletes) were **not** executed against real records; their guard behavior is covered by 403 probes and the disposable pattern above.

## H-4. Full 62-key catalog audit

Method: extracted all keys from `permission-catalog.ts` (62 keys, 0 duplicates), then counted literal references in backend controllers, all backend TS, and frontend TS/TSX; cross-checked route registry and DB assignments (EMPLOYEE=6, ADMIN=49, MANAGER=20 at audit start).

Top-level result:
- **61/62 keys are enforced on at least one backend controller endpoint.** The sole exception is `tickets.view_all`, which is not a controller `@Permissions` key but **is** enforced in service scope logic (`tickets.service.ts` uses `hasPerm(actor, "tickets.view_all")` to widen ticket list/access scope). It is therefore functional for ticket scoping, but metadata-style: no dedicated endpoint and no frontend route key. Recommend keeping it documented as a scope modifier; do not rename/delete without migration analysis.
- **22 keys have no literal frontend `hasPermission(...)` reference.** Most are still enforced by the backend and by route-level gating or page-internal scope logic; the UI simply does not hide every individual button by that exact key. This is a granular-visibility coverage gap, not a backend bypass: direct API calls still return 403. Keys: `inventory.edit`, `inventory.manage_components`, `inventory.assign`, `assets.edit`, `assets.delete`, `assets.retire`, `assets.export`, `assets.manage_photos`, `maintenance.create`, `maintenance.edit`, `maintenance.costs.view`, `tickets.view_all`, `tickets.view_assigned`, `tickets.edit`, `tickets.delete`, `tickets.comment`, `tickets.export`, `tickets.analytics.export`, `tickets.sla.manage`, `knowledge.delete`, `cpanel.manage`, `logs.analytics.view`.
- **No duplicate keys. No unknown keys in DB** (62 catalog = 62 DB permissions).
- **Naming:** mostly `module.action`; composite/scope keys (`view_own`, `view_assigned`, `view_all`, `manage_*`) are intentional. The only naming trap is `inventory.*` vs colloquial “devices.*” — there is no `devices.view` key.
- **Features without a dedicated key:** account self-settings (`/settings`, `/auth/me`, `/auth/settings`) are intentionally permission-free for any authenticated user; Windows Agent enrollment/heartbeat uses the separate agent-secret mechanism by design (see C-02).


## H-5. Permission-to-feature coverage matrix (condensed, all modules)

Status key: **V** = verified live in this campaign, **A** = API/403 verified, **C** = code-enforced but UI action not individually clicked, **NT** = not tested destructively (by design).

| Module | Key(s) | Sidebar | Route | API | Actions | Status |
|---|---|---|---|---|---|---|
| Dashboard | `dashboard.view` | V | V | V | manager/admin dashboards load | V |
| Tickets | `tickets.view`, `view_assigned`, `create`, `edit`, `delete`, `assign`, `approve`, `comment`, `progress`, `export`, `analytics.view`, `analytics.export`, `sla.manage` | V | V | V/A | create/comment/assign/progress exist; destructive delete NT | V/A, delete NT |
| Tickets scope | `tickets.view_all` | — | — | C (service scope) | widens ticket visibility | C |
| Inventory/Devices | `inventory.view`, `delete`, `edit`, `export`, `assign`, `manage_scans`, `manage_components` | V (grant/revoke live) | V | V/A | view proven; delete hidden without key; real-device delete NT | V/A |
| My equipment | `inventory.view_own` | V | V | V | own scope | V |
| Branches | `branches.manage`, `branch_patterns.manage` | V (denied correctly) | V | A (403) | create/update/delete NT | A/NT |
| Assets | `assets.view/create/edit/delete/retire/export/manage_photos/manage_types/analytics.view` | V | V | V/A | disposable type create/patch/soft-delete tested | V/A; real asset delete NT |
| Maintenance | `maintenance.view/create/edit/export/manage_catalog/costs.view` | V | V | V/A | disposable catalog tested | V/A |
| Knowledge | `knowledge.view/create/edit/delete` | V | V | V/A | create probe; real-article delete NT | A/NT |
| Users | `users.view/create/edit/delete/manage_branches` | V | V | V/A | empty probes; branch scoping in service | A/NT |
| cPanel | `cpanel.view/manage` | V | V | V/A | import/delete NT | A/NT |
| Agents | `agents.view/analytics.view/manage/releases.manage/config_password.manage` | V | V | V/A | enable/delete/release NT (config-password gated) | A/NT |
| Reports | `reports.view` + module analytics keys | V | V | V/A | summaries require umbrella key | V/A |
| Logs | `logs.view`, `logs.analytics.view` | V (Manager) | V | A | read only | A |
| Settings/lookups | `lookups.view/manage` | V | V | V (disposable lookup tested) | create/patch/soft-delete tested | V |
| Role management | `roles.permissions.manage` + SUPER_ADMIN gate | V | V | V | grant/revoke live-proven | V |

## H-6. Error-handling review

- Denied routes render the clean `AccessDenied` component; in live browser sweeps they produced **no generic “Something went wrong”** on denied pages and no data-API calls for the denied page. Generic strings still exist in shared UI/load-error states (`Ui.tsx`, `WindowsAgents.tsx`, `DeviceScans.tsx`, `ReportsCenter.tsx`) for genuine load failures (network/500), where they remain distinguishable from permission denial because denied pages never mount those loaders.
- Residual risk: if a future page mounts before its guard or calls an endpoint requiring a second key not in the route registry, a 403 could still surface as a generic load error. Extend frontend action checks first for the 22 keys in H-4 if button-level hiding everywhere becomes a product requirement.
- Loading state: permission provider starts in `loading` and guards render nothing until `/auth/me` resolves; refresh on focus/visibility was live-proven during grant/revoke.

## H-7. Fixes applied in this hardening pass

- **No application code was changed.** The verified architecture was preserved; only the test harness (parallel Chrome ports) was fixed to complete the live cycle.
- **No permission assignments were changed permanently.** Temporary grant/revoke during the cycle was fully restored (diff empty).
- **Disposable test records were hard-cleaned** and verified absent (`0:0:0:0`).
- Documentation updated: this addendum + corrected `reports.view` recommendation. No key renames/deletes, no new permission system.

## H-8. Remaining untested / not executed (explicit)

- Direct DELETE/PUT on real devices, assets, users, branches, knowledge articles, tickets, and agent releases (intentionally avoided on live data; disposable equivalents verified guard + soft-delete pattern).
- Full button-by-button UI click-through for all 22 frontend-literal-missing keys in H-4.
- Production environment (not contacted), Windows Agent enrollment/heartbeat with a real agent, and committed screenshots (evidence captured under `/tmp` during the run only).

## Final regression statement

After hardening tests, role assignments remain EMPLOYEE=6 / ADMIN=49 / MANAGER=20 with identical SHA-256 to the original snapshot, disposable records are absent, and the previously verified behaviors (sidebar, direct URL, backend 403s, live grant/revoke, same-session sync, role isolation, SUPER_ADMIN lock) remain intact. Overall RBAC status remains **verified functional for executed scenarios on local dev**, with the explicit exceptions in H-8. Coverage is **not** claimed as 100%.


---

# Granular Permissions Addendum — User Overrides + Reports Sections + Inventory Scope

## Implemented architecture

- **Catalog:** 62 → 69 keys. Added `inventory.devices.view`, `inventory.devices.view_all`, `reports.overview.view`, `reports.assets.view`, `reports.tickets.view`, `reports.inventory.view`, `reports.activity.view`. Legacy keys (`inventory.view`, module analytics keys, `reports.view`) remain for compatibility. No role rows were seeded for the new keys.
- **Storage:** `UserPermissionOverride` (`userId`, `permissionId`, `effect ALLOW|DENY`, `assignedById`) + composite PK. Migration `20261215190000_granular_user_permissions` applied **only to local dev DB** after verified backup `/tmp/pre-granular-permissions.sql.gz`. Production not touched.
- **Evaluation (central):** `SUPER_ADMIN` always passes → explicit `DENY` → explicit `ALLOW` → role permission → legacy derivation for `inventory.devices.view` (from `inventory.view`) and each `reports.*.view` section (from its pre-existing module key). `inventory.devices.view_all` has **no derivation**, so nobody gained cross-branch device access automatically. `AuthGuard` and `AuthService.getSettings` both compute effective keys per request via `effectivePermissionKeys`.
- **Management API (SUPER_ADMIN-only, audited):** `GET /roles/users`, `GET /roles/user-overrides?userId=`, `PUT /roles/user-overrides {userId, allowKeys, denyKeys}`. SUPER_ADMIN targets reject with 400; overlap ALLOW+DENY rejects with 400; audit action `User permission overrides updated`.
- **Frontend management:** `/settings/permissions` now has Role/User modes. User mode searches users, shows Role value, Inherit/Allow/Deny radios per key, and the live Effective result. Role mode behavior unchanged.
- **Reports hierarchy:** every Reports API now requires parent `reports.view` + section key (+ legacy module key where it already applied). Tabs in `ReportsCenter` derive from section keys; direct `?tab=` to a denied section redirects to the first allowed tab without calling that section API.
- **Inventory hierarchy/scope:** list/detail/barcode/movements/export require `inventory.view` + `inventory.devices.view`. Without `inventory.devices.view_all`, a branch ADMIN list/export is forced to his own branch regardless of the `branch` query parameter, and detail/barcode/movements for an out-of-scope device return 404. With `view_all`, the requested branch is honored. Create/update/delete permissions are unchanged and independent.

## Live verification (local dev, real accounts, temporary overrides restored)

| Scenario | Result |
|---|---|
| Inheritance (no overrides) | ADMIN effective includes derived `reports.assets.view` + `inventory.devices.view`, excludes `inventory.devices.view_all`. MANAGER shows only Overview+Activity report tabs in browser (derived from its current keys). |
| CEO-like MANAGER (ALLOW assets section; DENY overview/tickets/inventory/activity) | Effective parent+assets present, other sections absent. Tickets summary 403, Logs 403, Agents analytics 403. PASS |
| EMPLOYEE section-only ALLOW without parent | `reports.assets.view` effective but `reports.view` absent; assets summary API still 403 (hierarchy enforced). PASS |
| EMPLOYEE parent+section+legacy ALLOW | Assets summary 200; tickets summary still 403. PASS |
| ADMIN DENY `reports.assets.view` | Effective section removed; assets summary 403. PASS |
| ADMIN inventory without `view_all` | Requesting another branch returned only own-scope result (0 rows in local data) and the UI shows the fixed own-branch label instead of “All branches”. PASS (scope), row-level proof limited by local data (only 2 devices, one domain) |
| ADMIN with `view_all` ALLOW | Effective key present; other-branch query accepted by API (0 rows in local data for that branch). PASS for authorization/scope acceptance; **not** proof of visible cross-branch rows because local dev has only 2 devices on one domain |
| SUPER_ADMIN | Override attempt on SUPER_ADMIN → 400; `/auth/me` still returns 69 keys. PASS |
| ADMIN bypass attempt | `GET /roles/user-overrides` as ADMIN → 403. PASS |
| Restoration | All test overrides cleared. Final DB: 0 override rows, 69 catalog keys, role assignments EMPLOYEE=6/ADMIN=49/MANAGER=20 identical to before-granular snapshot. PASS |

Backend tests after the change: **27 suites passed, 2 skipped; 162 tests passed, 2 skipped**. Frontend production build passed. Containers rebuilt locally; frontend/backend health 200.

## Known limits (explicit)

- Cross-branch *row visibility* with `view_all` could not be demonstrated on rows because local dev contains only 2 devices (single domain). Authorization and branch-parameter handling were proven; rerun on a DB with devices in ≥2 branches to capture row evidence.
- Reports Overview has no dedicated backend endpoint; it is a frontend section gate composed of the module summaries, each of which still enforces parent+section+module keys.
- Production migration not applied; code must not be deployed expecting overrides before `prisma migrate deploy` runs in that environment.

- Role management: `roles.permissions.manage` plus SUPER_ADMIN-only service gate
