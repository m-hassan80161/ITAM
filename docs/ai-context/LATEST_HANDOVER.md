# Latest Handover

> **Living handoff note between AI agents.** Update at the end of every significant task: refresh the snapshot, move items to Completed, record actual test results. Never invent results.
>
> Last updated: **2027-01-01** (completed primary-checkout builds and targeted tests after promoting the pre-merge DEVOLP source). Current primary `devolp` is at `cafb9e3`; see [`DEVOLP_RESTORATION_REPORT.md`](./DEVOLP_RESTORATION_REPORT.md).

## Current snapshot (2027-01-01)

- **Primary-checkout validation:** backend and frontend `npm ci` succeeded; backend build and frontend type-check/build passed; 6 targeted Inventory/Software Compliance suites passed (93 tests). Compiled NestJS initialized modules and registered XLSX/Software Compliance routes, but startup did not complete because `DATABASE_URL` was unavailable in the process environment. No DB or production service was touched. Exact evidence is in [`DEVOLP_RESTORATION_REPORT.md`](./DEVOLP_RESTORATION_REPORT.md).
- Runtime architecture: React 18/TypeScript/Vite, NestJS 10/Prisma 5/PostgreSQL 16, .NET 10 Windows Agent + WiX MSI, Docker Compose/Nginx, GitHub Actions. [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) is canonical; this directory's `ARCHITECTURE.md` is an entry point.
- Agent enrollment is public, HTTPS, and tokenless by approved design. Public access alone is not a Critical finding; fake-registration/resource-exhaustion risks remain. Source includes Nginx/application limits, but deployed effectiveness is **Not Verified**. Policy-table read failure defaults enrollment to enabled with a warning.
- M-14 anti-takeover fix: a fresh install ID matching a Device already associated with any Agent row is routed to administrator identity resolution. A revoked existing Install ID now returns `409` without changing the Agent or issuing a replacement credential (H-07); focused tests and backend type-check passed.
- Software Compliance migration file exists; current DB status is **Not Verified**. A historical handover records a local development backend startup that applied it. The current read-only status check could not connect because `DATABASE_URL` was unavailable.
- TLS endpoint SAN/MSI trust matching, Windows Agent/GPO operation, signing-key rotation and old-key rejection, and staging/production configuration are **Not Verified**. Treat C-01 historical signing-key exposure as unresolved.
- Frontend helper tests: 29 passed. `npm run lint` fails because ESLint 9.39.5 cannot find flat config; no frontend test script/component harness/CI execution.
- Current source-tree measurements and exact commands are in [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md). They are not database or deployed-system counts.
- Physical inventory now merges OS/physical records only on a one-to-one exact `MSFT_StorageObject.UniqueId`, de-duplicates volumes using stable identity, and staggers recurring automatic update checks hourly; implementation and evidence are in [`PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md`](./PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md).
- Both the Reports Center Inventory & Agents export and the export in `/devices` now download the Hardware Inventory XLSX workbook. The device-page action replaced the former CSV control and preserves its selected branch/software/device-name filters through the XLSX endpoint. Latest local build/browser evidence is in the newest handover section below; backend, database, and production/staging remain unchanged.
- The reflog records `cafb9e3` pushed before merge commit `41390d4`, then records `41390d4` pushed at 22:47. The primary local `devolp` checkout is now at `cafb9e3`; merge/target backup refs and the separate `restore/devolp-last-pushed` worktree remain. The original uncommitted diff and untracked report are preserved under the protected session backup directory. No fetch or production operation was performed; details are in [`DEVOLP_RESTORATION_REPORT.md`](./DEVOLP_RESTORATION_REPORT.md).
- The worktree was already heavily modified before this remediation. Preserve every pre-existing modification and untracked file. The final status is recorded below by the new handover section.

> **Historical-note boundary:** the sections that follow contain snapshots from earlier tasks. In particular, older token-required enrollment descriptions, migration “not applied” statements, counts, and security live-probe results are historical unless the current snapshot or the latest dated handover explicitly re-verifies them. Do not treat those sections as current operational instructions.

## 1. Last known project state

- Multi-tier ITAM platform: React 18/Vite frontend, NestJS 10 + Prisma 5 + PostgreSQL 16 backend, .NET 10 Windows Agent + tray + WiX MSI, Docker Compose + Nginx, GitHub Actions CI/CD. See [`PROJECT_OVERVIEW.md`](./PROJECT_OVERVIEW.md), [`ARCHITECTURE.md`](./ARCHITECTURE.md).
- Source counts are dated and scope-specific; use [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md) rather than these older count summaries.
- **C-01** signing-key rotation/containment remains **Not Verified**. C-02 is approved public tokenless enrollment, not a Critical finding solely because public; M-14 anti-takeover fix is source/test verified. Live MSI/GPO enrollment remains **Not Verified**.
- The AI knowledge base is indexed in [`README.md`](./README.md); current file counts are intentionally kept in the dated report.

## 2. Historical uncommitted Git changes snapshot (not current; verify `git status` before acting)

**Modified (tracked) — never reset/stash/checkout without instruction:**
- Phase-1 hardening: `.env.example`, `backend/src/app.module.ts`, `backend/src/main.ts`, `backend/src/modules/auth/auth.controller.ts`, `backend/src/modules/auth/auth.service.ts`, `backend/src/modules/windows-agent/windows-agent.service.ts`, `docker-compose.yml`, `nginx/default.conf`, `nginx/production.conf`.
- Pre-existing user work (untouched): `frontend/src/index.css`, `frontend/src/pages/MyEquipment.tsx`, `frontend/src/pages/TicketAnalytics.tsx`.

**Modified by Dynamic Permissions (2026-12-15):** `backend/prisma/schema.prisma`, `backend/src/app.module.ts`, `backend/src/modules/auth/auth.guard.ts`, `auth.service.ts` (`getSettings` permissions), `authenticated-user.ts`, spec fixtures (`permissions: []`), `frontend/src/App.tsx`, `frontend/src/components/Navigation.tsx`, `frontend/src/lib/api.ts` (`AppUser.permissions?`). The three pre-existing user frontend files remain untouched.
**Modified by Ticket Intake Redesign (2026-12-18):** `backend/src/modules/tickets/{tickets.controller.ts,tickets.service.ts,dto/create-ticket.dto.ts}` + new `dto/employee-lookup.dto.ts`, `tickets-create.service.spec.ts`; `frontend/src/{pages/AdminTicketCreate.tsx,lib/api.ts,lib/ticketsApi.ts}` + new `components/AdminTicketIntakeForm.tsx`, `components/tickets/EmployeePicker.tsx`; docs `MODULES.md`, `DATABASE.md`, `LATEST_HANDOVER.md`. `TicketForm.tsx` and employee self-service remain unchanged.
**Modified by Inline Employee Account Creation (2026-12-18):** `backend/src/modules/auth/{auth.controller.ts,auth.service.ts}` + new `dto/create-employee.dto.ts`, `employee-creation.service.spec.ts`; `frontend/src/lib/api.ts`, `frontend/src/components/AdminTicketIntakeForm.tsx`, `frontend/src/components/tickets/EmployeePicker.tsx` + new `components/tickets/EmployeeCreateDialog.tsx`, `components/tickets/employeeCreationHelpers.ts`, `frontend/tests/employeeCreationHelpers.test.ts`; docs `MODULES.md`, `DATABASE.md`, `LATEST_HANDOVER.md`. No Prisma schema/migration changes; no RBAC default changes.
**Modified by Application Account Department (2026-12-18):** `backend/src/modules/auth/{auth.service.ts,dto/create-local-user.dto.ts,dto/update-local-user.dto.ts}` + new `local-user-department.service.spec.ts`; `frontend/src/pages/LocalUsers.tsx`, `frontend/src/lib/api.ts`; docs `LATEST_HANDOVER.md`. Reuses `AdminAccount.department` + active `LookupOption(DEPARTMENT)` catalog and the shared `CentralizedSelect`; no schema/migration/RBAC changes.

**Untracked (new):** hardening code `backend/src/common/health/`, `backend/src/common/security/`; permissions `backend/src/modules/permissions/`, `backend/prisma/migrations/20261215130000_dynamic_role_permissions/`, `frontend/src/lib/permissions.tsx`, `frontend/src/pages/RolePermissions.tsx`; documentation `AGENTS.md`, `docs/ai-context/`.

**No commit/push made.** Local `*.sql` backups and `agent/agent-release-private.pem` are git-ignored; permissions tightened to 600; contents never inspected.

## 3. Completed tasks

- [x] Technical audit (Security/Performance/Quality/Testing/Agent) → [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md).
- [x] Phase-1 Hardening: CORS allowlist, Swagger gating, `x-powered-by` off, login + config-password throttling, security headers (CSP Report-Only), per-location body limits, loopback dev ports, session purge, `/health/live|ready`.
- [x] AI Knowledge Base created + final-reviewed (page count corrected 30→33).
- [x] Sensitive local files set to mode 600.
- [x] **Dynamic Role & Permission Management Phase 1** (2026-12-15): additive migration (dev DB only, backups verified, 459 accounts preserved), 62-key catalog, defaults EMPLOYEE=7 / ADMIN=40 / MANAGER=17, SUPER_ADMIN synthetic full access + tamper-proof, `PermissionsGuard`/`@Permissions`, SUPER_ADMIN-only management APIs with audit logging, `PermissionProvider`/`usePermissions`, Arabic RTL management page at `/settings/permissions`. Classic `@Roles` + service scope checks untouched (parallel-run).
- [x] **Dynamic Permissions Phase 2 enforcement** (2026-12-15, after user report that revocations did not apply): `PermissionsGuard` became a Global Guard after `AuthGuard`; every user-facing endpoint now carries `@Permissions(...)` (AND semantics) mapped to defaults so current access is unchanged until a SUPER_ADMIN revokes a key — then the endpoint returns 403 on the next request of the same session. `@Public` and Agent-secret endpoints unaffected; service scope/ownership checks unchanged. Only `tickets.view_all` remains catalog-only. Coverage spec added.
- [x] **Granular user permissions + Reports sections + Inventory scope** (2026-12-15, local dev only): catalog 62→69 keys (`inventory.devices.view`, `inventory.devices.view_all`, five `reports.*.view` sections); additive `UserPermissionOverride` ALLOW/DENY with central evaluation (DENY → ALLOW → role → legacy derivation; SUPER_ADMIN bypass; `view_all` never derived); SUPER_ADMIN-only user search/get/update APIs with audit; `/settings/permissions` Role/User modes with Inherit/Allow/Deny + Effective; Reports APIs require parent+section; Inventory list/detail/barcode/movements/export branch-scope enforced unless `view_all`. No role assignments were seeded or changed; test overrides were cleared (0 rows). Backend tests 162 passed (2 skipped); frontend build passed. Production migration **not** applied. See `RBAC_E2E_TEST_REPORT_2026-12-15.md` Granular Addendum.
- [x] **Floating UI dropdown standardization + semantic control tokens** (2026-12-15, local preview only): `@floating-ui/react-dom` 2.1.9 added as a direct dependency; shared `FloatingPanel` (body Portal, `offset/flip/shift/size`, `fixed`, `autoUpdate`, `--z-floating: 70`, print-hidden) adopted by `CentralizedSelect`, `CpanelEmployeePicker`, `TicketForm` email suggestions, and the `DeviceList` row-actions menu; measured +134px open-shift eliminated (document height unchanged on open); native selects kept native with unified token-based height/border/focus/disabled/placeholder treatment in `index.css`; Dark Mode deferred (tokens only). No backend, RBAC, API, or business-logic changes; component APIs unchanged. See D-13 in `DECISIONS.md`.
- [x] **Manual resize removed platform-wide** (2026-12-15): `useResizableFrames` hook deleted (frame corner handles on every card/panel) and its `App.tsx` wiring removed; `ResizableTable` converted to a plain fixed-width table (no column handles, no pointer/keyboard resizing, no `localStorage` widths; `initialWidths` still applied; name kept for call-site compatibility across 13 pages); handle CSS deleted from `index.css` and textareas set to `resize: none` centrally. Sizing now comes from CSS Grid/Flex, `min-w-*` + `overflow-x-auto` containers, and breakpoints. No backend, RBAC, API, or business-logic changes. See D-14 in `DECISIONS.md`.
- [x] **Uniform dropdown max-height + internal scrolling** (2026-12-15): `FloatingPanel` now enforces `min(320px, availableHeight)` via Floating UI `size()` for every floating panel (flips upward near the viewport bottom, never overflows); only the `.it-floating-scroll` body scrolls (thin token scrollbar, wheel + touch, `overscroll-contain`); `header`/`footer` slots pin search and pagination outside the scroll region (`CentralizedSelect` pagination moved to the footer slot); legacy per-component caps (208/256/420px) and nested scroll wrappers removed. Accordions/disclosures exempt. No backend, RBAC, API, or business-logic changes. See D-15 in `DECISIONS.md`.
- [x] **Inline employee account creation from ticket intake** (2026-12-18): added `POST /auth/employees` requiring `tickets.create` + `tickets.progress` + `users.view` with service-level branch scope (SUPER_ADMIN any active branch, ADMIN own branch, MANAGER own/managed branches). Creates one active `AdminAccount` row (`role = EMPLOYEE`, `authProvider = LOCAL`, `managedBranches = []`, `isActive = true`, `deleteAfter = null`); `username` is a required lowercased email login identity, `verifiedEmail` is intentionally not populated, password (≥6) is scrypt-hashed and never returned/logged, department must be an active `LookupOption(DEPARTMENT)` stored canonically, and account creation + audit log are transactional. Frontend `EmployeePicker` offers “Create New Employee” when no match and authorized; `EmployeeCreateDialog` (body portal) creates the account; successful creation closes dialog, refreshes picker, selects employee, fills employee/contact fields, and preserves all unrelated ticket form state without submitting. No schema/migration/RBAC-default changes. Automated tests added for backend service/DTO validation and pure frontend helpers (Node built-in test runner, no new dependency).
- [x] **Ticket creation workflow redesign** (2026-12-18): new `GET /tickets/employees` staff-scoped employee lookup (requires `tickets.create` + `tickets.progress`; Admin=self branch, Manager=managed branches, Super Admin=all; searches name/username/email/id). `TicketsService.createTicket` now validates `affectedEmployeeId` (active EMPLOYEE + actor branch scope) and derives requester name/username/email/phone/branch/location/department from the employee record; explicit empty email/phone clears saved contact values; `reportedBy` validated active account and defaults to the affected employee; non-support employees cannot set `affectedEmployeeId`/`reportedBy`; legacy unregistered-caller phone ticket and employee self-service paths preserved. Frontend `/admin/tickets/new` uses new `AdminTicketIntakeForm` (4 sections: Employee Information, Ticket Details, Support Method, Reporting Information) with searchable `EmployeePicker`, cPanel saved-email suggestions, dynamic recurring issues, PDF/PNG/JPEG ≤5MB validation, VNC/AnyDesk/On-site combinations, duplicate-submit guard, inline errors, server-generated timestamp (no `createdAt` sent), and success state with ticket number. `TicketForm` remains for `/tickets/new` self-service. No new permissions, no schema changes beyond the pre-existing additive migration `20261218100000_add_ticket_affected_reported_fields` (production apply not verified).

- [x] **Application account department management** (2026-12-18): Application Accounts (`LocalUsers.tsx`) create and edit forms now include a searchable Department `CentralizedSelect` fed by `GET /lookups?kind=DEPARTMENT` (active options only, same source/component as Ticket Creation). `POST /auth/users` accepts optional `department` resolved against active `LookupOption(DEPARTMENT)` (canonical name stored on `AdminAccount.department`, null when omitted); `PATCH /auth/users/:id` changes/clears it with the same validation, keeps the existing value when omitted or unchanged (including legacy/inactive values), and forbids employees without `users.edit` from changing it. Edit dialog preloads the account's current department and retains inactive current values for display. No new departments are auto-created; usernames, passwords, roles, branch scope, and RBAC unchanged.

## 4. Incomplete / open tasks

- [x] **C-02 remediation — secure Agent enrollment** (2026-12-31): enrollment now requires an administrator-issued token. Backend: `AgentEnrollmentMethod` enum + `WindowsAgent.enrollmentMethod/enrollmentTokenId/credentialRevokedAt/credentialRotatedAt`; `WindowsAgentEnrollment.label/deviceId/revokedAt/revokedById/usedByAgentId` (migration `20261231010000_secure_agent_enrollment`, additive, seeds `agents.enrollment.manage` and grants it to ADMIN); `EnrollmentTokenService` (32-byte base64url token, SHA-256 hash only, expiry/maxUses/device binding/revocation, audit logs); `POST /windows-agent/enroll` requires `enrollmentToken` and reserves it **inside** the enrollment transaction via a compare-and-swap (failed enrollment rolls back, concurrent requests cannot double-spend) then links `usedByAgentId`; `WindowsAgentGuard` rejects `credentialRevokedAt`. Admin API: `GET/POST /agent-management/enrollment-tokens`, `POST .../:id/revoke` (`agents.enrollment.manage`). Frontend: new `/agents/enrollment-tokens` page (`AgentEnrollmentTokens.tsx`, route-permissions + nav + link from `/agents`) with one-time token display/copy, MSI/GPO instructions, filters, server-side pagination and revoke confirmation. Agent: `AgentConfiguration.ReadEnrollmentToken/DeleteEnrollmentToken`, `AgentWorker.EnrollAsync` sends the token and backs off 15 minutes on `401`; MSI `ENROLLMENT_TOKEN` property (`Hidden="yes"`) + `Install-ITAMAgent-Gpo.ps1 -EnrollmentToken`. Existing Agents keep `LEGACY` credentials. Migration apply + live Windows MSI/GPO enrollment **not verified**.
- [ ] **C-01:** Agent signing-key rotation + trust migration + history coordination (permissions-only mitigation so far).
- [ ] H-03 backups relocation; H-04 RBAC test matrix; H-05 Agent-list pagination; H-06 restore/rollback drills.
- [ ] M-04 Origin checks; M-07 index (EXPLAIN first); M-08 attachment storage; M-09 Agent streaming/timeouts; M-10 DPAPI/ACL/pipes; M-11 static frontend serving; M-12 CI triggers.
- [ ] Redeploy/restart containers; verify hardening live; promote CSP only after browser validation.
- [ ] Permissions Phase 2: migrate `@Roles`/service checks to `@Permissions` endpoint-by-endpoint with the RBAC matrix (H-04); wire `tickets.view_all` scope semantics if approved.
- [ ] Apply permissions migration to production **only** via the normal CD flow with explicit approval (never applied there yet).

## 5. Known issues (summary)

Full list: [`KNOWN_ISSUES.md`](./KNOWN_ISSUES.md). Headlines: C-01 open (C-02 fixed in code; migration + live Windows enrollment pending); per-instance in-memory rate limiter; RBAC untested live; image-only rollback (no auto DB restore); Base64 attachments grow PostgreSQL; oversized service files; legacy tables retained intentionally; stale SETUP wording — code + `docs/CI-CD.md` win conflicts. Agent credential lifecycle gaps (rotation/revocation/401 handling/backoff/interrupted updates) are **fixed in code (2026-12-31)** but require the additive `20261231120000_agent_credential_lifecycle` migration and Windows validation; M-10 is only partially remediated (ACL code, no runtime proof).

## 6. Tests run and actual results

| When | Check | Actual result |
|---|---|---|
| 2026-12-15 (hardening) | Backend `npm test -- --runInBand` | 24 suites passed, 2 skipped; 142 tests passed, 2 skipped |
| 2026-12-15 (KB creation) | Markdown relative-link check (69 links) | 0 broken |
| 2026-12-15 (KB creation) | Secret-pattern scan (`AGENTS.md`, `docs/ai-context/`) | No patterns found |
| 2026-12-15 (final review) | Backend `npm test -- --runInBand` **re-run** | **24 suites passed, 2 skipped; 142 tests passed, 2 skipped** |
| 2026-12-15 (final review) | Counts/statuses vs code (controllers, pages, models, migrations, indexes, C-01/C-02, key mode) | Match; 1 fix applied (pages 30→33) |
| 2026-12-15 (hardening) | `nginx -t` (both configs, temp containers) | Successful |
| 2026-12-15 (permissions) | `prisma migrate deploy` on LOCAL dev DB (after verified backup `/tmp/pre-permissions-migration.sql.gz`) | Applied; Permission=62, EMPLOYEE=7/ADMIN=40/MANAGER=17, accounts still 459 |
| 2026-12-15 (permissions) | Backend `npm test -- --runInBand` (incl. new guard+service specs; 9 spec fixtures gained `permissions: []`) | **26 suites passed, 2 skipped; 152 tests passed, 2 skipped** |
| 2026-12-15 (permissions) | Frontend `npm run build` (tsc + Vite) | Passed (incl. lazy `RolePermissions` chunk) |
| 2026-12-15 (permissions) | Live API checks with temporary EMPLOYEE/ADMIN/MANAGER accounts (deleted after) | EMPLOYEE /me=200 (7 perms), catalog=403, PUT=403, tickets=200; ADMIN /me=200 (40 perms, no manage key), catalog=403; MANAGER /me=200 (17 perms), SLA=200 |
| 2026-12-15 (permissions) | Live SUPER_ADMIN checks (env credentials, never printed) | /me=200 (62 perms); catalog=200 (62/13 modules); SUPER_ADMIN locked=true; tamper PUT=400; unknown key=400; grant `assets.view`→EMPLOYEE=200 then restored=200; audit rows present with added/removed diffs |
| 2026-12-15 (permissions) | Same-session propagation check | Employee cookie saw `tickets.sla.manage` immediately after grant (false→true) and immediately after restore (→false), no re-login |
| 2026-12-15 (regression) | Backend tests + frontend build re-run after cleanup | Backend 26/152 passed (2 skipped); frontend build passed; containers healthy; `/settings/permissions` HTTP 200 (SPA shell) |
| 2026-12-15 (permissions Phase 2) | Backend build + full tests (incl. new `permission-enforcement.spec.ts`) | Build passed; **27 suites passed, 2 skipped; 155 tests passed, 2 skipped** |
| 2026-12-15 (permissions Phase 2) | Live verification with the user's real ADMIN account (`m.hassan@…`, credentials never printed/stored) | Before: inventory=200, tickets=200, assets=403 (key already absent from ADMIN's current 44 assignments — user-side state preserved/restored). After SUPER_ADMIN revoked `inventory.view`: same cookie → **403**; tickets still 200. After restore: **200**. Revoking `tickets.view`: tickets **403**, restored **200** |
| 2026-12-15 (permissions Phase 2) | Frontend build + assignment counts after cleanup | Build passed; role assignments restored to EMPLOYEE=24 / ADMIN=44 / MANAGER=17 (user-modified state preserved, not reset to migration defaults) |
| 2026-12-15 (Floating UI) | Baseline layout-shift measurement (real typing, old build) | `/devices` height 939→1073 (+134px) and `/manager/dashboard` 1768→1902 (+134px) on opening `CentralizedSelect` |
| 2026-12-15 (Floating UI) | Real-mouse CDP checks on 4173 preview (new build) | `CentralizedSelect`: opens in body portal outside `#root`, height unchanged (1125→1125, 1768→1768), selection applies (`Rowad`). `DeviceList` menu: opens/closes (toggle + outside click), delete item present, height 1125→1125 (8/8 checks). `TicketForm` suggestions on `/admin/tickets/new`: 12 suggestions in portal, selection sets email. `CpanelEmployeePicker` on `/assets/new`: 12 options in portal, selection sets email + display name |
| 2026-12-15 (Floating UI) | Frontend `npx tsc --noEmit` + `npm run build` (final) | Type-check passed (exit 0); production build passed (exit 0, Vite built in 5.56s). Targeted ESLint could not run because the repo still uses legacy `.eslintrc.cjs` while ESLint 9 expects `eslint.config.*` (pre-existing configuration/tooling mismatch, unrelated to this change) |
| 2026-12-15 (no manual resize) | Codebase search + `npx tsc --noEmit` + single final `npm run build` + real-browser DOM/visual check on the 4173 preview | No `useResizableFrames`/`ui-resize-handle`/`ui-resizable-frame`/`cursor-*-resize`/`ResizeObserver` remains in `frontend/src` (only the intended `resize: none` and a `FloatingPanel` comment); type-check passed (exit 0); production build passed (exit 0, Vite built in 5.41s). Browser: `/devices`, `/assets`, `/users`, `/tickets` → 0 handles, 0 frames, 0 column-resize buttons, 0 resize cursors; computed `textarea` resize = `none` on `/admin/tickets/new`; enlarged card-corner crops show borders only (no handle glyphs) |
| 2026-12-15 (dropdown max-height) | `npx tsc --noEmit` + single final `npm run build` + real-mouse CDP browser checks on the 4173 preview | Type-check passed (exit 0); production build passed (exit 0, Vite built in 6.67s, preview serves `index-BBMi2uS2.js`). Browser: `TicketForm` panel 320px with 624px scroll content and internal thin scrollbar, selection applied; `CpanelEmployeePicker` 320px flipped up inside the viewport (content 720px), selection applied; `CentralizedSelect` branches panel 320px, page height unchanged (1125→1125), selection applied, department select (6 items) 250px without page shift; `DeviceList` action menu 46px with delete item present; `Navigation` settings disclosure opens in sidebar flow with 0 floating panels (exempt as designed); embedded `RolePermissions` user list 320px viewport (`scrollHeight` 1892) with shared thin scrollbar. Screenshots inspected visually |
| 2026-12-18 (ticket intake) | Backend `npx tsc --noEmit -p tsconfig.json` | Passed (exit 0) |
| 2026-12-18 (ticket intake) | Backend `npx jest --runInBand` (incl. new `tickets-create.service.spec.ts`, 27 tests) | **28 suites passed, 2 skipped; 189 tests passed, 2 skipped** |
| 2026-12-18 (ticket intake) | Frontend `npx tsc --noEmit` | Passed (exit 0) |
| 2026-12-18 (ticket intake) | Frontend production build (`npm run build`) | Passed (exit 0, Vite built in 5.35s, lazy `AdminTicketCreate` chunk 41.01 kB) |
| 2026-12-18 (ticket intake) | Backend production build (`npm run build`) | Passed (exit 0) |
| 2026-12-18 (employee creation) | Backend targeted `npx jest src/modules/auth/employee-creation.service.spec.ts --runInBand` | 1 suite passed; 14 tests passed |
| 2026-12-18 (employee creation) | Backend full `npx jest --runInBand` | **29 suites passed, 2 skipped; 203 tests passed, 2 skipped** |
| 2026-12-18 (employee creation) | Backend `npx tsc --noEmit -p tsconfig.json` + `npm run build` | Passed (exit 0) |
| 2026-12-18 (employee creation) | Frontend `npx tsc --noEmit` | Passed (exit 0) |
| 2026-12-18 (employee creation) | Frontend pure helper tests `node --test tests/employeeCreationHelpers.test.ts` | 4 tests passed (no new test dependency) |
| 2026-12-18 (employee creation) | Frontend production build (`npm run build`, final after password-state clear) | Passed (exit 0, Vite built in 6.67s, lazy `AdminTicketCreate` chunk 54.02 kB) |
| 2026-12-18 (employee creation) | Live UI/API browser checks | **Not run** — modal flow and real account creation were not exercised in a browser |
| 2026-12-18 (account department) | Backend targeted `npx jest src/modules/auth/local-user-department.service.spec.ts --runInBand` | 1 suite passed; 9 tests passed (create with/without/inactive department, edit change/keep-legacy/clear/reject-inactive, employee self-edit forbidden) |
| 2026-12-18 (account department) | Backend `npx jest src/modules/auth --runInBand` | 6 passed, 2 skipped suites; 53 passed, 2 skipped tests |
| 2026-12-18 (account department) | Backend `npx tsc --noEmit -p tsconfig.json` | Passed (exit 0) |
| 2026-12-18 (account department) | Frontend `npx tsc --noEmit` | Passed (exit 0) |
| 2026-12-18 (account department) | Live UI/database verification | **Not run** — form flows were not exercised against a running app/DB |
| 2026-12-31 (agent lifecycle) | Backend `npx tsc --noEmit -p tsconfig.json` | Passed (exit 0) |
| 2026-12-31 (agent lifecycle) | Backend `npx jest --runInBand` | **36 suites passed, 2 skipped; 323 tests passed, 2 skipped** (+35 new: guard 4, enrollment-payload 7, credential lifecycle 24) |
| 2026-12-31 (agent lifecycle) | Backend `npm run build` | Passed (exit 0) |
| 2026-12-31 (agent lifecycle) | Prisma `npx prisma validate` (dummy URL) + `npx prisma generate` | Passed / succeeded |
| 2026-12-31 (agent lifecycle) | Frontend `npx tsc --noEmit` | Passed (exit 0) |
| 2026-12-31 (agent lifecycle) | Frontend helper tests `node --test tests/*.test.ts` | 8 passed |
| 2026-12-31 (agent lifecycle) | Frontend `npm run build` | Passed (exit 0, built in 5.37 s) |
| 2026-12-31 (agent lifecycle) | Agent `dotnet build -p:EnableWindowsTargeting=true -t:Rebuild` | Succeeded, 0 warnings / 0 errors (cross-target compile only) |
| 2026-12-31 (agent lifecycle) | Migration `20261231120000_agent_credential_lifecycle` | **Not applied** anywhere (by design) |
| 2026-12-31 (agent lifecycle) | Windows MSI build, GPO, live enrollment, rotation/revocation, DPAPI/ACL, update install/rollback | **Not run** — no Windows host |

**Not run / not verified:** live behavior after container restart; Windows Agent flows; production/load checks; delete confirmation execution in the browser test (menu item verified present, but the destructive click was intentionally not executed); real touchscreen gesture scrolling (touch scrolling is native CSS on the panel body; verified via wheel/scroll APIs in the browser test, not a physical touch device); per-page visual pass of all 13 former `ResizableTable` pages at tablet/mobile widths after resize removal (storage keys remain harmless in `localStorage` and are ignored). Exempt by design from the dropdown cap: in-flow accordions, the sidebar nav scroll region, and the embedded `RolePermissions` user list. The 2 skipped suites are pre-existing — identify them before relying on coverage.

## 7. Suggested next step

**Phase 0 decisions for C-01/C-02, plus Permissions Phase 2 scoping** ([`ROADMAP.md`](./ROADMAP.md)): (1) harden live-verification leftovers (containers now running new code — capture header/CORS evidence when convenient); (2) decide C-01 rotation mechanics and C-02 enrollment model with the user; (3) approve Permissions Phase 2 endpoint migration order. Do not start C-01/C-02 or production migration without explicit approval + rollout plan.

## 8. Important files to review first

- [`../../AGENTS.md`](../../AGENTS.md) — entry point + mandatory rules.
- [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) — C-01/C-02 before Agent/signing work.
- [`AUTHORIZATION_AND_RBAC.md`](./AUTHORIZATION_AND_RBAC.md) — before auth/ticket/log endpoint work.
- [`WINDOWS_AGENT.md`](./WINDOWS_AGENT.md), `backend/src/modules/windows-agent/`, `agent/ITAM.WindowsAgent/AgentWorker.cs`.
- [`DATABASE.md`](./DATABASE.md), `backend/prisma/schema.prisma` — before query/schema work.
- [`INFRASTRUCTURE_AND_DEPLOYMENT.md`](./INFRASTRUCTURE_AND_DEPLOYMENT.md), `docs/SETUP.md`, `docs/CI-CD.md`.
- `.github/copilot-instructions.md` + `.github/skills/*/SKILL.md` — before UI/performance changes.


## Ticket Ownership, Assignment & Visibility Workflow (2026-12-18)

**Implemented (working tree, uncommitted):**
- **Visible statuses**: only `OPEN` / `IN_PROGRESS` / `CLOSED`. Legacy enum values remain in PostgreSQL; input/read mapping normalizes `WAITING_USER`→`IN_PROGRESS` and `RESOLVED`→`CLOSED`. SLA/utils treat `RESOLVED` as a legacy terminal alias.
- **New access layer**: `backend/src/modules/tickets/ticket-access.service.ts` centralizes visibility/scope (`visibilityWhere`, `scopePredicate`, `viewWhere`, `availableWhere`, `ownWhere`, `transferredHistoryWhere`, branch scope, view/manage assertions). SUPER_ADMIN = global; MANAGER = managed branches only; ADMIN = own tickets, unassigned employee-created tickets, and read-only transferred history; EMPLOYEE = own tickets.
- **Assignment**: ADMIN can only claim unassigned employee-created tickets (atomic `updateMany` guarded on `assignedAdminId`/status); MANAGER assigns ADMINs in own branch immediately; SUPER_ADMIN can assign ADMIN/MANAGER. Assignment never mutates `ticket.branch` (origin branch preserved).
- **Transfer requests**: only current owning ADMIN may request (reason required) to an active ADMIN; target accepts/rejects; requester or scoped manager/SUPER_ADMIN can cancel; no status/branch mutation.
- **Audit + notifications**: `TicketAssignmentHistory` records claim/assign/reassign/transfer/status/close/reopen; `NotificationsService` (list/read/read-all + `GET/POST /notifications`) notifies only relevant users. Existing `ApplicationLog` audit retained.
- **Analytics/reports**: actor-scoped via `TicketAccessService` SQL predicate; three-status KPIs (legacy `waitingUser`/`resolved` kept as 0; `closed` includes mapped legacy rows in summary); `TicketAnalyticsController` passes authenticated user to summary/table/export.
- **Frontend**: 3-status labels/badges/filters; TicketCard supports claim, immediate manager assignment with reason, ADMIN transfer request (reason required), cancel pending transfer; employee close-resolution button removed; dashboards/reports/analytics use 3 statuses; sidebar `NotificationsBell` added.
- **Migrations (applied and verified on the local Docker development database 2026-12-18; production apply not verified)**:
  - `backend/prisma/migrations/20261218110000_ticket_workflow_schema/migration.sql` — additive columns `createdById`/`assignedById`, transfer enum values `ACCEPTED`/`CANCELLED`, `TicketAssignmentHistory`, `Notification` tables/enums/indexes/FKs.
  - `backend/prisma/migrations/20261218120000_ticket_workflow_data/migration.sql` — restores `branch = originBranch`, best-effort creator/assigner backfill from `ApplicationLog`, normalizes legacy statuses in `Ticket`/`TicketStatusHistory`, maps `APPROVED`→`ACCEPTED`. Its initial deployment failed with PostgreSQL `42P10` because the two backfill `UPDATE ... FROM LATERAL` statements referenced the target alias `t."id"` inside the lateral subquery; it was fixed to deterministic `UPDATE ... FROM` subqueries (`DISTINCT ON` per ticket, earliest valid `Ticket created` log / latest valid `Ticket assigned` log, joined to existing `AdminAccount` ids), marking it rolled back and re-deploying after verifying the failed run made no data changes. Local DB: backup at `/tmp/itam-pre-ticket-workflow-data-20261218.dump` (mode 600), `prisma migrate status` up to date, 21 tickets intact, 0 creator/assigner mismatches, transfer `APPROVED` rows normalized to `ACCEPTED`.

**Verification run:**
- Backend `npx tsc --noEmit` — passed.
- Frontend `npx tsc --noEmit` — passed.
- Backend `npx jest src/modules/tickets src/modules/notifications --runInBand` — 7 suites passed, 67 tests passed.
- 2026-12-18 migration recovery: corrected SQL dry-run in `BEGIN ... ROLLBACK` passed; `migrate resolve --rolled-back` + `migrate deploy` + `migrate status` passed; backend started and `/api/v1/health/live` + `/ready` returned 200.

**Remaining/follow-ups:** production apply still requires approval + backup; `prisma migrate diff` reports pre-existing drift from earlier raw-SQL indexes (`Ticket_affectedEmployeeId_idx`/`Ticket_reportedBy_idx` from `20261218100000`, plus `AssetTypeOption`/`Branch`/`WindowsAgent` indexes and `UserPermissionOverride.updatedAt` default) that are not declared in `schema.prisma` — unrelated to the ticket workflow migrations and left unchanged; update `MODULES.md`/`DATABASE.md`/`AUTHORIZATION_AND_RBAC.md` for the new workflow; notification bell has no dedicated route (inline panel only); attachment/storage unchanged.

## Hardware-Based Device Identity & Manual Reassociation (2026-12-31)

**Implemented (working tree, uncommitted; migration NOT applied to any database; nothing committed/pushed/deployed):**
- **Identity model:** additive migration `backend/prisma/migrations/20261231000000_device_identity` adds enums `AgentIdentityStatus`/`DeviceIdentityType`/`DeviceIdentityStatus`, `DeviceIdentity` (active-unique identifier partial index + `REPLACED` history), immutable `DeviceIdentityResolution`, and `WindowsAgent` fields `deviceId`/`biosSerial`/`identityStatus`/`identityConflictReason`/`identityProofAt`. Backfills unique valid BIOS identities from existing `Device.computerSerialNumber` only (no merges/Asset/Device mutation). Inserts `agents.identity.resolve` Permission row idempotently.
- **Backend:** `common/identity/device-identity.util.ts` (BIOS primary / physical MAC fallback normalization + decision rules); `WindowsAgentService.enroll` resolves identity transactionally with advisory locks, reuses Device on unique BIOS/MAC even with new `installId`, and routes conflicts/duplicates/missing identifiers to `PENDING_IDENTITY_RESOLUTION` without creating Device/TrackedAsset. Heartbeat accepts pending Agents and records credential-possession `identityProofAt`; pending Agents get no scans/updates. Inventory scans resolve/sync identities, support legacy already-enrolled Agents, and update computerName when verified/uncontested. `InventoryService.ingest` accepts `targetDeviceId`/`hardwareIdentity`/`assetMode: "preserveOnly"`; `syncDeviceIdentities` marks old identifiers `REPLACED` and blocks cross-device overwrites; manual reassociation preserves Device ID, TrackedAsset ID/relationship and previous Agent rows; immutable resolution + ApplicationLog audit (no secrets). New admin APIs under `/agent-management/identity-resolution/{pending,candidates,history}` and `POST /:agentId/resolve` gated by `@Permissions("agents.identity.resolve")` (catalog key derived from `agents.manage`; ADMIN default list updated).
- **Windows Agent:** `DeviceInventoryCollector` collects/normalizes BIOS serial and physical MACs (virtual/VPN/loopback/Bluetooth adapter and multicast/zero/locally-administered MAC filtering; multiple adapters); enrollment/heartbeat/inventory-scan send `biosSerial`/`physicalMacAddresses` while keeping legacy fields and snapshot compatibility; pending enrollment is logged. `install-id`/`credential.bin` remain unmanaged ProgramData files (no MSI cleanup added).
- **Frontend:** `/agents/pending-identities` (`PendingDeviceIdentities.tsx`, lazy route, Navigation link, `agents.identity.resolve` route guard) with pending list (search/reason filter/pagination + all required fields + associated devices), existing-Device search/candidates (fields + Agent status/history), confirmation view (NEW AGENT vs EXISTING DEVICE, mismatch warning, mandatory reason, exact confirmation checkbox), and paginated resolution history. `deviceIdentityApi` + types in `lib/api.ts`; pure comparison/labels helper + Node tests.
- **Docs updated:** `MODULES.md`, `DATABASE.md`, `WINDOWS_AGENT.md`, `AUTHORIZATION_AND_RBAC.md`, `INFRASTRUCTURE_AND_DEPLOYMENT.md`, `DECISIONS.md` (D-16), `KNOWN_ISSUES.md`.

**Verification run (2026-12-31):**
- Backend `npx tsc --noEmit -p tsconfig.json` — passed (after clearing stale `tsconfig.tsbuildinfo`).
- Backend `npx jest --runInBand` — **32 suites passed, 2 skipped; 266 tests passed, 2 skipped** (includes new `device-identity.util.spec.ts`, `windows-agent-identity.service.spec.ts`, extended `inventory.service.spec.ts`; `permission-enforcement.spec.ts` passed). Backend `npm run build` — passed.
- Frontend `npx tsc --noEmit` — passed.
- Frontend helper tests `node --test tests/deviceIdentityHelpers.test.ts tests/employeeCreationHelpers.test.ts` — 8 passed.
- Prisma `npx prisma generate` — succeeded; `npx prisma validate` with dummy `DATABASE_URL` — passed.
- **Not run / not verified:** migration `prisma migrate deploy` (not applied anywhere, by design), production/local DB integration, Windows Agent build/runtime (physical adapter filtering, MSI upgrade preservation), live UI/API browser flow, real concurrency/rollback against PostgreSQL.

**Rollout/rollback:** see `INFRASTRUCTURE_AND_DEPLOYMENT.md` "Device identity migration rollout" (backup → approved `migrate deploy` → publish upgraded Agent → additive schema allows image rollback without dropping objects).


## Secure Agent Enrollment — C-02 Remediation (2026-12-31)

**Implemented (working tree, uncommitted; migration NOT applied to any database; nothing committed/pushed/deployed):**

- **Data model:** additive migration `backend/prisma/migrations/20261231010000_secure_agent_enrollment` adds enum `AgentEnrollmentMethod` (`LEGACY`|`TOKEN`), `WindowsAgent.enrollmentMethod` (default `LEGACY`)/`enrollmentTokenId` (+index)/`credentialRevokedAt`/`credentialRotatedAt`, and `WindowsAgentEnrollment.label/deviceId` (+index)/`revokedAt` (+index)/`revokedById`/`usedByAgentId`. It also inserts the `agents.enrollment.manage` permission and grants it to `ADMIN` idempotently.
- **Backend:** `enrollment-token.service.ts` (32-byte base64url token; SHA-256 hash only; expiry/maxUses/device binding/revocation; audit events `ENROLLMENT_TOKEN_CREATE`/`ENROLLMENT_TOKEN_REVOKE`), `enrollment-token.dto.ts` (`CreateEnrollmentTokenDto`, `EnrollmentTokenQueryDto`, `EnrollWithTokenDto`). `WindowsAgentService.enroll` now requires a token, resolves it **inside** the `$transaction` via `EnrollmentTokenService.consume` (compare-and-swap; rollback on failure), sets `enrollmentMethod: TOKEN` + `enrollmentTokenId`, binds `usedByAgentId` after Agent creation, rejects a device-bound token matched to another Device, and keeps `TOKEN_DEVICE_MISMATCH` pending behaviour. `WindowsAgentGuard` rejects `credentialRevokedAt`. New endpoints `POST/GET /agent-management/enrollment-tokens` and `POST /agent-management/enrollment-tokens/:id/revoke` are gated by `@Permissions("agents.enrollment.manage")`; `EnrollmentTokenService` is registered in `windows-agent.module.ts`.
- **Frontend:** new lazy page `/agents/enrollment-tokens` (`AgentEnrollmentTokens.tsx`) with issue form (label, expiry, max uses, optional device binding via inventory search), one-time token panel with copy + MSI/GPO commands, filters (label search, show used/revoked), server-side pagination via the shared `Pagination`, revoke confirmation dialog, and defensive 403 messaging. Wired in `App.tsx`, `lib/route-permissions.ts` (`agents.enrollment.manage`), `Navigation.tsx`, plus a link from `/agents`. `windowsAgentApi.enrollmentTokens/createEnrollmentToken/revokeEnrollmentToken` + types in `lib/api.ts`.
- **Windows Agent:** `AgentConfiguration.ReadEnrollmentToken()` / `DeleteEnrollmentToken()` (startup no longer deletes the registry value), `AgentWorker.EnrollAsync` sends `enrollmentToken`, logs a missing/rejected token and retries after a 15-minute backoff (token left in the registry so operators can inspect it), and deletes it after successful enrollment. `Package.wxs` adds the `ENROLLMENT_TOKEN` property (`Hidden="yes"`, persisted to `HKLM\SOFTWARE\ITAM\WindowsAgent\EnrollmentToken`); `Install-ITAMAgent-Gpo.ps1` accepts `-EnrollmentToken` with format validation and forwards it to `msiexec`.
- **Docs updated:** `SECURITY_AUDIT.md` (C-02), `WINDOWS_AGENT.md`, `MODULES.md`, `DATABASE.md`, `AUTHORIZATION_AND_RBAC.md`, `KNOWN_ISSUES.md`, `DEVICE_IDENTITY_PRODUCTION_READINESS_AUDIT.md` (S-01/B-01, S-03, S-04, S-06, §7), `LATEST_HANDOVER.md`.

**Verification run (2026-12-31):**
- Backend `npx tsc --noEmit -p tsconfig.json` — passed.
- Backend `npx jest --runInBand` — **33 suites passed, 2 skipped; 288 tests passed, 2 skipped** (new `enrollment-token.service.spec.ts` = 20 tests; `windows-agent.service.spec.ts` gained token-in-transaction and rejected-token cases; `permission-enforcement.spec.ts` passed with the new `agents.enrollment.manage` key).
- Backend `npm run build` — passed.
- Frontend `npx tsc --noEmit` — passed; `node --test tests/*.test.ts` — 8 passed; `npm run build` — passed (emits `AgentEnrollmentTokens-*.js`).
- Prisma `npx prisma validate` (dummy `DATABASE_URL`) — passed; `npx prisma generate` was run earlier in this task.
- **Not run / not verified:** `prisma migrate deploy` (not applied anywhere, by design), PostgreSQL-level concurrency/rollback behaviour, Windows Agent/MSI build and real enrollment (GPO/MSI/registry provisioning, 401 backoff, DPAPI storage) and live browser UI/API flows.

**Rollout order (recommended, not executed):** verified DB backup → approved `migrate deploy` → deploy backend+aplication image → publish MSI built from this change → provision `ENROLLMENT_TOKEN` per host. Existing enrolled Agents keep working (`LEGACY`); reinstalled/re-enrolling hosts need a freshly issued token. Add Nginx `limit_req` for `/enroll` separately (not implemented here).

## Windows Agent Connectivity, Authentication & Zero‑Touch Update Lifecycle (2026-12-31)

**Implemented (working tree, uncommitted; migration NOT applied; nothing committed/pushed/deployed; no keys touched):**

- **Credential lifecycle:** `POST /windows-agent/credential/rotate` (agent-generated secret, staged locally, CAS swap on `secretHash`, 24 h administrator-opened window, no plaintext server storage) + `GET /windows-agent/credential/status`; admin APIs `POST /agent-management/:id/credential/rotation|revoke`; revoked-credential **in-place re-enrollment** (same Agent row/Device; hardware change forces `PENDING_IDENTITY_RESOLUTION`, never a silent re-bind); `AGENT_REENROLLMENT`/`AGENT_CREDENTIAL_*` audit categories.
- **Auth hardening:** guard returns machine-readable `code` (`AGENT_CREDENTIAL_MISSING|INVALID|DISABLED|DELETED|REVOKED`). Agent no longer deletes its credential on the first `401`: an unknown credential is replaced only after 3 rejections over ≥10 min **and** only when a token exists; revoked/disabled/deleted Agents keep the credential and back off 15 min; transport failures back off 2/4/8/15 min. Auth and network failures are logged differently.
- **Configuration sync:** `POST /agent-management/:id/server-url` → heartbeat `pendingServerUrl` → Agent applies it (registry `ServerUrlPrevious`) and **auto-reverts after 5 consecutive transport failures**, reporting `rejectedServerUrl` so the server stops re-delivering (audited `AGENT_SERVER_URL_MIGRATION_APPLIED|REVERTED`). No reinstall required.
- **Update lifecycle:** `publishRelease` rejects non-increasing versions; the Agent refuses to install a version that is not newer; `update-state.json` marker + `RecoverInterruptedUpdateAsync` report interrupted/rolled-back installs; `update-failure.json` suppresses retrying a failed version for 24 h; `PAUSED` honoured; `POST /agent-management/:id/update-paused` and `:id/update-check` (one-shot heartbeat directive) added.
- **Local security:** atomic DPAPI secret writes, staged rotation blob, ACL hardening of `%ProgramData%\ITAM\WindowsAgent` (SYSTEM + Administrators) and `HKLM\SOFTWARE\ITAM\WindowsAgent` (SYSTEM/Administrators full, Users read-only). DPAPI `CurrentUser` intentionally kept (`LocalMachine` would let any interactive user decrypt) — see D‑18.
- **MSI/GPO:** `Package.wxs` documents and preserves token/config semantics (credential + install-id are not MSI components; `ENROLLMENT_TOKEN` is seeded by `RegistrySearch`, so upgrades never clear a provisioned token or re-enroll). `Install-ITAMAgent-Gpo.ps1` stays idempotent and can now provision a token to an installed-but-unenrolled host (registry write + service restart) without reinstalling; tokens never reach the log.
- **Frontend:** `/agents` gained password-confirmed actions (rotate/revoke credential, check for updates, pause/resume updates, server address) plus badges for revoked credential, paused rollout and pending identity; `windowsAgentApi` + `WindowsAgent` types extended. No new permission key, no RBAC change (all under `agents.manage`).
- **Docs:** `AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md` (new), `WINDOWS_AGENT.md`, `MODULES.md`, `DATABASE.md`, `AUTHORIZATION_AND_RBAC.md`, `SECURITY_AUDIT.md` (M‑10 partial, new M‑13), `KNOWN_ISSUES.md`, `DECISIONS.md` (D‑17/18/19), `INFRASTRUCTURE_AND_DEPLOYMENT.md`.

**Verification run (2026-12-31):** backend `tsc` ✅, `jest` **36 suites / 323 tests passed, 2 skipped** ✅, `npm run build` ✅, `prisma validate`/`generate` ✅, frontend `tsc` ✅ + `node --test tests/*.test.ts` (8) ✅ + `npm run build` ✅, Agent `dotnet build` ✅ (0 warnings/0 errors).

**Not run / not verified:** `prisma migrate deploy` (not applied anywhere), MSI/WiX build, GPO execution, live enrollment, DPAPI across restart/reboot, ACL results, rotation/revocation/update drills, tray behaviour, fleet upgrade with existing Agents. **C‑01 signing-key rotation remains open.** See `AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md` §13–§16 for the full A–E breakdown.

## Nginx Proxy Bind Address Portability (2026-12-31)

- **Problem:** development `docker-compose.yml` published Nginx as `10.22.28.82:8080/8443`. On any other network (or after a DHCP change) `docker compose up` failed with `bind: cannot assign requested address` and `itam_proxy` never started, leaving the frontend/backend unreachable.
- **Change:** Nginx mappings are now `"${NGINX_BIND_IP:-0.0.0.0}:8080:80"` / `"${NGINX_BIND_IP:-0.0.0.0}:8443:443"` with the new `NGINX_BIND_IP` documented in `.env.example` (`0.0.0.0` = any network, `127.0.0.1` = local only, fixed IP = restricted). Host ports stay 8080/8443 because the HTTP→HTTPS 308 redirect in `nginx/default.conf` targets `:8443`; other service ports remain loopback.
- **Unchanged:** `docker-compose.prod.yml` already publishes `8080:80` / `8443:443` without an IP, so production is unaffected; `scripts/production-compose.sh`/`write-production-env.py` and CI health checks still target `:8443`.
- **Docs updated:** `docs/SETUP.md`, `INFRASTRUCTURE_AND_DEPLOYMENT.md`, `LATEST_HANDOVER.md`.
- **Verified (2026-12-31):** `docker compose config` resolves `host_ip: 0.0.0.0`; `itam_proxy` running with `0.0.0.0:8080->80`, `0.0.0.0:8443->443`; `nginx -t` ok; from another host IP on the LAN — `GET https://192.168.8.102:8443/` 200, `GET /api/v1/health/live` 200, `http://192.168.8.102:8080/` 308. **Not verified:** production stack, DHCP-change re-run, browsers trusting the self-signed cert (`nginx/certs/server.crt` SAN still covers `10.22.28.82`, not the current network address — regenerate with `./scripts/setup-local-https.sh <ip> --replace`).



## Comprehensive Security, Dead-Code and UI/UX Audit (2026-12-31)

**Read-only audit + one strictly safe cosmetic cleanup. Nothing committed, pushed, deployed, migrated; no key, certificate or secret was read, generated or modified.**

### Deliverables created
| File | Content |
|---|---|
| `COMPREHENSIVE_SECURITY_AUDIT.md` | Full-repository audit (backend auth/session/CSRF/CORS/RBAC/IDOR/DTO/SQL/XSS/SSRF/uploads/responses/logging/deps; Windows Agent enrollment/storage/IPC/TLS/update/MSI/GPO; complete 12-endpoint Agent→Server inventory with 8 required checks; frontend; infra; repository secrets) + `SA-01…SA-12` findings, a false-positive section and an explicit "not verified" list |
| `SECURITY_REMEDIATION_PLAN.md` | Phase 0 (blocking) → Phase 4 (UI) with effort/risk/approval/acceptance criteria and a "production-ready" checklist |
| `DEAD_CODE_AND_CLEANUP_REPORT.md` | 3 definitely-unused files, 1 dead CSS class (removed), 2+7 unused dependencies, obsolete artefacts, and the full "verified required — keep" list |
| `UI_UX_CLEANUP_REPORT.md` | Consistency census (PageHeader 29/36, Pagination 50, EmptyState 43), what was removed, and reported UI debt `UI-01…UI-05` |

### Code change made (only one)
- `frontend/src/index.css`: deleted the dead `.app-mobile-menu-button` rule and its selector inside the `@media print` hide-list (0 elements carried the class; 0 grep matches afterwards). **No other source file was modified in this task.**

### Verified live against the running dev stack (read-only probes)
- `http://localhost:8080/` → **308** to `https://localhost:8443/`; TLS **1.3** negotiated; `-tls1_1` → *no protocols available*.
- Certificate is **self-signed** (`CN=10.22.28.82`) → new finding **SA-03**: real Agents would fail TLS validation; use a CA-issued certificate, never disable validation.
- Headers present: HSTS, `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, CSP-Report-Only. `X-Powered-By` absent. `/api/docs` → **404**. `/api/v1/health/ready` → **200**.
- Unauthenticated `GET /api/v1/tickets` → **401**. Foreign `Origin` → **no** `Access-Control-Allow-Origin`.
- `POST /api/v1/windows-agent/enroll` without a token → **400**, nothing created (C-02 confirmed at the validation layer).

### Test runs (this task)
| Check | Actual result |
|---|---|
| Backend `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| Backend `npx jest --runInBand` | **36 suites passed, 2 skipped; 323 tests passed, 2 skipped** (7.7 s) |
| Frontend `npx tsc --noEmit --noUnusedLocals` | **exit 0** (no unused imports/locals anywhere) |
| Frontend helper tests `node --test tests/*.test.ts` | **8 passed** |
| Frontend `npm run build` (after the CSS edit) | **exit 0**, built in 6.11 s |
| `npm audit` backend (`--omit=dev`) | 0 critical / 2 high / 5 moderate (`js-yaml` via Swagger — unreachable in prod; `@nestjs/core` 6.1; `qs`; `file-type`) |
| `npm audit` frontend | 0 critical / 1 high / 2 moderate — all build/dev tooling |
| Secret pattern scan (334 tracked files, values never printed) | **0 real secrets** |
| Git history check for key material | `agent/agent-release-private.pem` still present in `4d5aec0`, `82dd19e`, `742ac3a`, `25af50e`, `dcf3fe4` → **C-01 stays Open** |

### Remaining risks after this pass
1. **C-01** — signing key compromised in history; rotation is the only real remedy.
2. **SA-03** — self-signed certificate blocks real Agent enrollment/updates.
3. Pending migrations `20261231000000_device_identity`, `20261231010000_secure_agent_enrollment`, `20261231120000_agent_credential_lifecycle` — still **not applied anywhere**.
4. **M-11** + **SA-06** — production SPA served by `vite preview`, all containers root.
5. **SA-04/SA-05** — enrollment token readable by local users; server-URL migration has no host allowlist.
6. **SA-01** — 2 high advisories need a `@nestjs/*` major upgrade (or written acceptance).
7. Windows validation matrix has still never been executed.

### Next step
Execute `SECURITY_REMEDIATION_PLAN.md` Phase 0 items **in order** (key rotation → CA certificate → static frontend → approved migrations → enroll rate limit), each with its own approval and its own commit. Do **not** start Phase 2/3 work before Phase 0 is closed.


## Fix: Agent enrollment tokens page could not load (2026-12-31)

**Symptom:** `/agents/enrollment-tokens` showed «Something went wrong — Unable to load enrollment tokens» with a Retry button. Creating a token worked; only listing failed.

**Root cause (reproduced, not guessed):** `EnrollmentTokenQueryDto.showConsumed` was declared with `@IsBoolean()` but **no** `@Transform`, while the page always sends the flag as a query string (`?showConsumed=false|true`, because Axios stringifies booleans). Under the global `ValidationPipe({ whitelist: true, transform: true })` the value stayed the string `"false"`, so `@IsBoolean()` rejected it and `GET /api/v1/agent-management/enrollment-tokens` returned **400 Bad Request** for every request — never a data problem. `CreateEnrollmentTokenDto` was unaffected because it receives a JSON body (real booleans), which is why issuing a token succeeded.

**Reproduction evidence:** new spec `backend/src/modules/windows-agent/dto/enrollment-token-query-validation.spec.ts` drives the **real** `ValidationPipe` with `{ type: "query", metatype: EnrollmentTokenQueryDto }`. Before the fix both `showConsumed=false` and `showConsumed=true` threw `BadRequestException`; after the fix all three cases pass. The service query itself was also executed against the running dev database (same `where`/`orderBy`/`skip`/`take`/`select`): `rows 3, total 3` — the data path was always healthy.

**Changes:**
- `backend/src/modules/windows-agent/dto/enrollment-token.dto.ts` — added `Transform` to the import and to `showConsumed`, using the existing repo convention (`ticket-query.dto.ts`, `notification-query.dto.ts`): `@Transform(({ value }) => (value === "true" ? true : value === "false" ? false : value))` before `@IsBoolean()`. No API contract change: the accepted query shape is unchanged, invalid values are still rejected.
- `backend/src/modules/windows-agent/dto/enrollment-token-query-validation.spec.ts` — new regression test (3 cases) covering the exact query the page sends, plus `showConsumed=true`, plus rejection of a bad boolean and out-of-range `skip`/`take`.
- `frontend/src/pages/AgentEnrollmentTokens.tsx` — the loader now reports the real failure via the page's existing `getErrorMessage` helper instead of always saying "Unable to load enrollment tokens", so a rejected query can never again look like a network outage. Behaviour (404/403/permission gate, pagination, filters, revoke flow, one-time token panel) is unchanged.

**Verification:** backend `tsc --noEmit` exit 0; backend `jest --runInBand` **37 suites passed, 2 skipped; 326 tests passed, 2 skipped** (was 36/323); frontend `tsc --noEmit --noUnusedLocals` exit 0. The dev backend container (`nest start --watch`) recompiled and restarted automatically at 18:42:58 UTC, so the running API already serves the fix. **Not verified:** a browser click-through of the page with a real ADMIN session (no credentials were used in this task) — retry the page to confirm.

**Database state correction:** the local Docker development database **is** up to date — `prisma migrate status` reports *65 migrations, schema up to date*, and `WindowsAgentEnrollment` already has `label`/`deviceId`/`revokedAt`/`revokedById`/`usedByAgentId`, with `agents.enrollment.manage` present and granted to `ADMIN`. The dev compose service runs `prisma migrate deploy` on start, so the three previously "unapplied" migrations (`20261231000000_device_identity`, `20261231010000_secure_agent_enrollment`, `20261231120000_agent_credential_lifecycle`) were applied to the **dev** database when the container restarted. **Production remains unapplied/unverified** — earlier statements about "not applied anywhere" now refer to production only.


## Automatic Agent Enrollment, Service Protection & Cleanup (2026-12-31)

**Goal:** one universal Agent MSI, no per-device enrollment tokens, automatic enrollment, per-device credentials, Windows service protection, obsolete-code removal. **Working tree only — nothing committed/pushed/deployed, no migration applied, no key/certificate touched.**

### What changed
- **Enrollment is now tokenless.** `POST /api/v1/windows-agent/enroll` accepts `installId` + hardware identity and **no secret**. The server enforces a global kill switch (`WindowsAgentEnrollmentPolicy`), per-IP (default 60/h, `AGENT_ENROLL_IP_HOURLY_LIMIT`) and global (1200/h) rate limits, resolves identity transactionally under advisory locks, refuses to take over a Device that still has an active Agent (`DEVICE_ALREADY_HAS_ACTIVE_AGENT` → manual resolution), issues a unique 32-byte credential per device (SHA-256 hash stored only) and audits `AGENT_ENROLLMENT`. Nginx adds `limit_req` (30 r/m, burst 10) + a 2 MB body cap on the exact location in both configs.
- **Removed:** `EnrollmentTokenService` (+spec), `enrollment-token.dto.ts` (+validation spec), the three `/agent-management/enrollment-tokens` endpoints, `/agents/enrollment-tokens` page + route + nav + route-permission + API client, MSI `ENROLLMENT_TOKEN` property/registry value, GPO `-EnrollmentToken`, Agent token reader/deleter and all token branches.
- **Retained deliberately (deprecated, unused):** `WindowsAgentEnrollment` table, `WindowsAgent.enrollmentTokenId`, `AgentEnrollmentMethod.TOKEN`. New additive migration `20261231140000_automatic_agent_enrollment` adds the `AUTOMATIC` enum value + the policy table and relabels `agents.enrollment.manage` (key reused for the new `GET|PUT /agent-management/enrollment-policy`). **Not applied to any database.**
- **Agent:** `AgentWorker.EnrollAsync` without tokens (distinct handling for 429 / 403 `AGENT_ENROLLMENT_DISABLED` / 400 / 401 / 409, 15-min backoff); a **revoked** credential is never self-recovered (revocation cannot be bypassed by automatic enrollment); unknown credentials re-enroll only after 3 rejections over ≥10 min. `AgentConfiguration.RemoveLegacyEnrollmentToken()` deletes leftover token registry values.
- **New `agent/ITAM.WindowsAgent/AgentServiceProtection.cs`:** on every start the service rewrites its own DACL (`D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)` → no stop/pause/config/delete/WRITE_DAC for users; SYSTEM keeps the full mask so the SYSTEM-run `msiexec` self-update can still reconfigure/delete the service — corrected 2027-01-01, see D-22), configures recovery (restart 60 s → restart 300 s → none, reset 1 h, `FailureActionsOnNonCrashFailures`) and restricts the install dir (SYSTEM/Admins full, Users RX) and ProgramData (SYSTEM/Admins only).
- **Frontend:** `/agents` gained a fleet-wide automatic-enrollment card (status + toggle, Arabic RTL, `agents.enrollment.manage`); token page removed.

### Verification (actual)
- Backend `tsc --noEmit` exit 0; `jest --runInBand` **35 suites passed, 2 skipped; 304 tests passed, 2 skipped**; `npm run build` exit 0; `prisma generate` OK.
- Frontend `tsc --noEmit --noUnusedLocals` exit 0; helper tests exit 0; `npm run build` exit 0 (4.90 s, no enrollment chunk).
- Agent `dotnet build -p:EnableWindowsTargeting=true -t:Rebuild` → succeeded (cross-target compile only).
- **Live dev-stack probes:** enroll without token → **409 duplicate** (no row created, agents still 5); bad UUID → **400**; old token endpoint → **404**; `enrollment-policy` unauthenticated → **401**; `nginx -t` inside the running proxy → OK; after `nginx -s reload`, 45 rapid enrolls → **11×409 / 34×429**; backend log shows the expected one-time “policy could not be read” warning (migration not applied) and continues.
- **Not verified:** migration apply, PostgreSQL concurrency, MSI/WiX build, GPO run, live Windows enrollment, DPAPI/ACL/service-DACL/recovery, tray flows, real TLS (self-signed `CN=10.22.28.82`, SA-03).

### Docs
New: `AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`, `AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md`, `AGENT_SERVICE_PROTECTION_DESIGN.md`, `AGENT_SERVICE_PROTECTION_TEST_REPORT.md`, `REPOSITORY_CLEANUP_REPORT.md`, `FINAL_SECURITY_VALIDATION_REPORT.md`. Updated: `README.md` (index), `WINDOWS_AGENT.md`, `MODULES.md`, `DATABASE.md`, `AUTHORIZATION_AND_RBAC.md`, `SECURITY_AUDIT.md` (C-02), `KNOWN_ISSUES.md`, `DECISIONS.md` (D-20/D-21), `INFRASTRUCTURE_AND_DEPLOYMENT.md`, this file.

### Next step
Deploy a CA-issued certificate (SA-03) → apply `20261231140000_automatic_agent_enrollment` via CD after a verified backup → build/publish the new MSI → run the Windows matrix in `AGENT_SERVICE_PROTECTION_TEST_REPORT.md`. `C-01` (signing-key rotation) is still open.

## Re-validation of Automatic Enrollment + Service Protection (2027-01-01)

**Scope:** independent second pass over the 2026-12-31 change set. The code was
re-read instead of trusting the reports, every check was re-run, and one real
defect was found and fixed. No commit, push, deploy, migration apply, key or
certificate operation, and no change to business workflows or RBAC.

### Defect fixed (code)
`agent/ITAM.WindowsAgent/AgentServiceProtection.cs`:
1. **`SY` ACE corrected to the full mask** `CCDCLCSWRPWPDTLOCRSDRCWDWO` (was the
   Windows default `CCLCSWRPWPDTLOCRRC`). The default lacks
   `SERVICE_CHANGE_CONFIG`/`DELETE`, so the Agent's **own SYSTEM-run
   `msiexec` major upgrade** (which must stop, reconfigure and delete the service
   object) would have failed with access denied on every already-installed device.
   Interactive-user rights are unchanged (still no stop/pause/config/delete/
   WRITE_DAC/WRITE_OWNER/start).
2. **`SERVICE_CONFIG_FAILURE_ACTIONS_FLAG` enabled** (`FailureActionsOnNonCrashFailures`)
   so a non-zero, non-crash exit is recovered too; a clean `Stop-Service` or the
   authorized maintenance exit is still never restarted.

### Verification actually run
| Check | Result |
|---|---|
| Backend `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| Backend `npx jest --runInBand` | **35 suites passed, 2 skipped; 304 tests passed, 2 skipped** |
| Frontend `npx tsc --noEmit` | exit 0 |
| Frontend `node --test tests/*.test.ts` | 8 passed |
| Agent `dotnet build ITAM.WindowsAgent.csproj -p:EnableWindowsTargeting=true -t:Rebuild` | Build succeeded, **0 warnings / 0 errors** |
| Sweep for enrollment-token code (`backend/src`, `agent`, `frontend/src`, nginx, compose, `.env.example`) | no functional reference; only `RemoveLegacyEnrollmentToken()`, one DTO regression test, docs/UI copy |
| Sweep for hardcoded lab address in Agent sources | none |
| TLS hooks (`ServerCertificateCustomValidationCallback`, `DangerousAcceptAnyServerCertificateValidator`) | absent; `AllowAutoRedirect=false`; `http://` rejected |

**Still not verified (no Windows host):** migration apply, MSI/WiX build, GPO run,
live enrollment against a CA-issued certificate, DPAPI across reboot, `sc.exe
sdshow`, NTFS/registry ACL inspection, service recovery observation, rotation/
revocation/self-update drills. `SA-03`, `C-01` and `NEW-01` remain open; verdict is
still **not production ready** (see `FINAL_SECURITY_VALIDATION_REPORT.md` §7–§8).

### Docs updated in this pass
`AGENT_SERVICE_PROTECTION_DESIGN.md` (§3 SDDL/table, §4 recovery flag),
`AGENT_SERVICE_PROTECTION_TEST_REPORT.md` (§1 re-run table),
`AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md` (§8),
`REPOSITORY_CLEANUP_REPORT.md` (§8), `FINAL_SECURITY_VALIDATION_REPORT.md` (§8),
`DECISIONS.md` (D-22), this file.

### Environment note — stale image showed the removed enrollment-token page (2027-01-01)
The browser still showed `/agents/enrollment-tokens` ("رموز تسجيل الوكلاء") and failed
with `Cannot GET /api/v1/agent-management/enrollment-tokens`. Cause was **not** leftover
code: `frontend/src` has no such page and `/api/v1/agent-management/enrollment-tokens`
correctly returns 404. `itam_frontend` was running the image built **2026-12-31 20:44**,
i.e. from source that still contained the page, while the backend image was current
(mixed deployment). Fixed by `docker compose build frontend` + `docker compose up -d
--no-deps frontend`; the served `/app/dist` is now clean (no `AgentEnrollmentTokens`
chunk, no `enrollment-tokens`/`showConsumed` strings; only the new `enrollmentPolicy`
call remains in the `WindowsAgents` chunk). Lesson: **restarting a container does not
pick up code changes** — rebuild the service image, then recreate the container.

## "Agent installed but nothing appears" — root cause and fixes (2027-01-01)

**Observed:** a freshly installed Agent never appeared in `/agents`.
**Diagnosis (live evidence):** the Agent *did* reach the server (`POST /windows-agent/heartbeat`
→ `401`, body length 94 bytes = exactly `{"statusCode":401,…, "code":"AGENT_DELETED"}`), no
`POST /enroll` was ever sent, and all 5 `WindowsAgent` rows were `isDeleted = true` +
`isEnabled = false`. The device was replaying a **stale local credential** (leftover
`%ProgramData%\ITAM\WindowsAgent\credential.bin` + `install-id`, which the MSI deliberately
never deletes), so `AgentWorker` took the `AGENT_DELETED` branch, kept the credential and
never re-enrolled — by design (automatic enrollment must not undo an administrative delete).
The migration, the `AUTOMATIC` enum, the policy row (`global = true`) and the enroll endpoint
were all verified healthy; the problem was entirely client-side state.

**Resolution:** on the device (administrator) stop the service, delete `credential.bin`,
`credential.bin.next` and `install-id`, start the service → `POST /windows-agent/enroll 201`
at 08:07:01, `heartbeat 201` at 08:08:01, row `STL-IT02 / ACTIVE / AUTOMATIC / agentVersion 5.3.0`
linked to Device `0f5bcd48-…`, inventory ingested. Confirmed in nginx logs and PostgreSQL.

**Code fixes made because of this incident**
1. `windows-agent.service.ts` (`enroll`): a soft-deleted row previously produced the misleading
   `409 "This agent installation is already enrolled"`. It now returns a typed conflict
   `AGENT_INSTALLATION_DELETED` naming the exact recovery steps (verified live: `409` for a
   real deleted `installId`, **no row created**; new unit test in
   `windows-agent.service.spec.ts` → 35 suites / **305** tests pass).
2. `AgentWorker.cs`: the `AGENT_DELETED` log and the `409` log now give the correct remediation
   (delete the local state and restart; a plain reinstall/repair is **not** enough) instead of
   "reinstall the Agent".
3. `WINDOWS_AGENT.md`: new **Troubleshooting** section (nginx → 401 code → local-state reset) and a
   corrected "recovery after revocation" paragraph.

Both images were rebuilt and recreated (`frontend`, `backend`); `/health/live|ready` = 200.
The updated MSI still has to be built/published for the new Agent log messages to reach devices —
the behaviour fix is server-side and already live.

## Agent console — row actions now only "إزالة Agent" + "فحص التحديث" (2027-01-01)

Final decision (after a first pass that hid them in a `⋯` menu): the other per-agent actions are
**removed from the console entirely** on explicit user request — `تعطيل/تفعيل`, `تدوير الاعتماد`,
`إلغاء الاعتماد`, `إيقاف/استئناف التحديثات`, `عنوان الخادم`.

- `WindowsAgents.tsx`: `AgentActionType` reduced to `"delete" | "update-check"`, `AgentMessage`
  reduced to `removed | update-check | enrollment`, and the dialog/submit/message branches plus
  `serverUrlInput` were deleted (no dead code, verified with `tsc --noEmit --noUnusedLocals`).
- **Nothing was removed server-side** — that is the important part for security: `PATCH /:id/enabled`,
  `POST /:id/credential/rotation`, `POST /:id/credential/revoke`, `POST /:id/update-paused` and
  `POST /:id/server-url` still exist, still require `agents.manage` + the management password, and
  are still audited (live check: all five return **401** unauthenticated, i.e. routes intact).
  `windowsAgentApi` keeps the client methods so the capability can be re-exposed from the UI, a
  script or a future screen without backend work.
- Impact: **connectivity is unaffected** (agents enroll/heartbeat independently of this screen) and
  **no server-side control is weakened**; what changes is that an administrator can no longer
  disable/rotate/revoke/kill-switch a device *from this page* — those actions now require the API
  (or re-adding the buttons).

Verified: `npx tsc --noEmit` and `tsc --noEmit --noUnusedLocals` exit 0; frontend image rebuilt and
recreated; served bundle (`index-c0YqLctQ.js`) contains `إزالة Agent` ×1 and `فحص التحديث` ×1 and
**zero** occurrences of the removed labels. **Not verified visually** (no authenticated browser
session) — a manual click-through of the two remaining dialogs is pending.

## Inventory "Assigned employee" vs Asset Register assignment (2027-01-01)

**Reported:** assigning a device to an employee in the Asset Register shows the employee there, but
the inventory (`/devices`) still shows **غير مسند / Unassigned**.

**Root cause (two different records, both "correct"):**
`TrackedAsset.employeeId → AssetEmployee` is written by the Asset Register, while the inventory
column rendered `Device.owner → AdminAccount` (set only through the inventory's own
`assignDeviceEmail`/`assignDeviceOwner`). Live data before the fix:

| computerName | ownerId | assignedEmail | assetCode | asset employee |
|---|---|---|---|---|
| STL-IT02 | *null* | *null* | LAP-000001 | Mohamed hassan |

**Fix (read-only, additive):** `InventoryService.listDevices` now includes
`linkedAsset.employee { id, name, email }`, and `DeviceList` falls back to that employee (labelled
"من سجل الأصول" + email) when `Device.owner` is empty. No write path, schema, permission or
assignment logic changed; the API only gains an optional field.

**Verified:** backend `tsc` 0, `jest` **35 suites / 305 tests**, inventory suite 12/12; a live Prisma
query inside the container returns `owner: null,
linkedAsset.employee: { name: "Mohamed hassan", email: "m.hassan@…" }`; frontend `tsc
--noUnusedLocals` 0; both images rebuilt, `/health/live|ready` = 200; served `DeviceList-*.js`
contains "من سجل الأصول". **Not verified visually.**

**Still open (needs a product decision):** the two assignment stores are not synchronised — an
inventory assignment does not appear in the Asset Register, and the CSV export has no
"assigned employee" column (unchanged on purpose).

## Software Compliance Management (2027-01-01)

**Implemented (working tree, uncommitted; migration NOT applied to any database; nothing committed/pushed/deployed):**

- **Reuse, not duplication:** the existing `MasterSoftware` catalog became the software-policy table (added
  `publisher`, `category`, `approvedVersion`, `comparisonMode`, `criticality`, `scopeMode`, `isActive`);
  `minRequiredVersion` keeps its data and is now the optional minimum acceptable version (backfilled into
  `approvedVersion`). `InstalledSoftware` gained `normalizedName` (+ index) so policies match the existing inventory
  through an index. New tables: `SoftwarePolicyAlias`, `SoftwarePolicyTarget` (BRANCH/DEVICE), `SoftwarePolicyExemption`,
  `SoftwarePolicyHistory`; new enums for comparison mode, criticality, scope mode/target type and history actions.
- **Backend:** `modules/software-compliance/` (controller, service, pure evaluator, DTOs) plus
  `common/software/{version-compare.ts,software-matching.ts}`. Statuses: CRITICAL (mandatory missing), ERROR (outdated),
  COMPLIANT, UNKNOWN (no/stale inventory, unreadable version), EXEMPT (out of scope or approved exemption). Disabled
  policies are excluded from active compliance and never delete inventory. Results are derived per request from the
  latest inventory + active policies (no duplicated result table, no recalculation job).
- **Versioning:** component-wise numeric comparison (never lexicographic), trailing-zero equality, vendor-prefix
  tolerance, invalid versions → UNKNOWN; `EXACT_VERSION` and `MINIMUM_VERSION` modes; approved-version edits write
  `VERSION_CHANGED` history + `ApplicationLog` audit and are reflected on the next request.
- **RBAC:** five new catalog keys (`software.compliance.view|export`, `software.policies.create|update|disable`),
  ADMIN defaults via the migration, SUPER_ADMIN synthetic, no employee capability. Branch scope enforced in the
  service for device-level data.
- **Frontend:** `/software/compliance` dashboard (six KPI cards, search/category/criticality/status filters, sorting,
  server pagination), `/software/compliance/:id` policy detail (info, counts, device table with status/installed/required/
  last inventory, change history, exemptions with confirmation), `/software/compliance/report` (state/policy/branch/search
  filters + CSV export), a policy create/edit dialog with aliases and scope selection, and a new “Software Compliance”
  tab inside device details. Arabic RTL with LTR versions/codes.
- **Agent:** unchanged (no protocol, auth, identity or TLS change); only the inventory ingest also stores the derived
  normalized software name.

**Verification run (2027-01-01):** backend `prisma generate` + `prisma validate` passed; `npx tsc --noEmit` exit 0;
`npx jest --runInBand` **39 suites passed / 2 skipped, 344 tests passed / 2 skipped** (new: version/identification 14,
evaluation 15, service 6, controller 4 — 39 new tests); `npm run build` exit 0; frontend `npx tsc --noEmit` exit 0;
`node --test tests/softwareComplianceHelpers.test.ts` 8 passed; `npm run build` exit 0 (5.62 s).

**Not run / not verified:** `prisma migrate deploy` (migration not applied anywhere, by design), PostgreSQL backfill
correctness, live API/browser/RTL flows, CSV download, real Windows Agent inventory. See
[`SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md`](./SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md).

**Suggested next step:** review/approve migration `20270101100000_software_compliance`, apply it through the normal
CD flow with a verified backup, then validate one policy end-to-end against a real device.

### Bug fix — policy dialog reset loop (2027-01-01)

- **Root cause:** `SoftwarePolicyDialog` initialised its form in a `useEffect` whose dependency list included
  `policy`, `initialBranches`, `initialDeviceIds` and `initialDeviceNames`. Those props had array/object defaults
  (`= []`, `= {}`) and the parents created new arrays on every render, so the effect ran after **every** render and
  reset all fields — typed characters disappeared, selects reverted and the dialog kept re-rendering.
- **Fix:** initialisation is keyed by a primitive session key (`policyFormResetKey(open, policyId)`), `initial*`
  values are read from a ref, and a ref guard (`shouldInitializePolicyForm`) initialises only when the dialog opens or
  the edited policy changes. Parents memoise the dialog props. Form initialisation, validation and payload building
  moved to the pure, unit-tested `frontend/src/components/software/softwarePolicyForm.ts`. Aliases are now pre-filled
  on edit (a save could previously clear them).
- **Verified:** frontend `npx tsc --noEmit` exit 0; `node --test tests/*.test.ts` **29 passed** (13 new dialog tests
  incl. a source-level guard against identity-based effect deps and implicit submits); `npm run build` exit 0 (5.48 s).
  No schema, backend, RBAC or Agent change.

### Browser acceptance verification (2027-01-01)

- Real Chrome 159 (`--headless=new`, CDP) against the working-tree dev server (React StrictMode active) plus a fresh
  production-bundle preview: **65 browser checks, 0 failures**. Per-character typing retained every keystroke
  (`G → Google Chrome`), selects/aliases/branch scope persisted, 0 API calls and 0 navigations while editing, the
  dialog re-rendered without remounting, parent/data refetches did not reset it, save/edit/reload persisted values,
  and the console stayed clean (0 errors/warnings/exceptions).
- Records: test policies `ZZZ Browser Verification 2027-01-01` and `ZZZ Refetch Check 2027-01-01` were created in the
  **local dev DB** and deleted afterwards (the three pre-existing user policies were untouched; one audit log row
  retained). No application code changed for the verification. Full report:
  [`SOFTWARE_COMPLIANCE_DIALOG_BROWSER_VERIFICATION.md`](./SOFTWARE_COMPLIANCE_DIALOG_BROWSER_VERIFICATION.md).
- Environment note: the backend container's startup command (`prisma migrate deploy`) had already applied
  `20270101100000_software_compliance` to the local dev DB at 10:54; no migration/deploy was run by this task.

## Unified AI Collaboration Workflow (2027-01-01)

### 1. Task title and objective
- Title: Unified AI collaboration workflow (Cline + GitHub Copilot, sequential model)
- Objective: one shared, repository-based engineering methodology so either assistant can start, stop and continue the
  other's work **without access to the other's conversation history**.
- Assistant: Cline. Requested by: project owner.

### 2. Current phase
**Complete** — Investigation → Requirements → Planning → Implementation → Validation → Code review → Documentation →
Handover. Nothing is half-written.

### 3. Scope and acceptance criteria
- In scope: two new documents in `docs/ai-context/` plus short pointers in existing instruction files.
- Out of scope: any application code, schema, migration, API, Agent or security change; fixing the stale statements
  listed in guide §11 (owner decision).
- Acceptance: identical mandatory rules for both assistants; sequential (not parallel) workflow; handover sufficient to
  resume an interrupted task; no conflicting instructions; existing restrictions preserved.
- Must not change: any existing instruction or rule; API contracts; RBAC; security posture; existing uncommitted work.

### 4. Files inspected
- `AGENTS.md`, `.clinerules`, `.github/copilot-instructions.md`, `.github/skills/{itam-ui-standards,speed-engineer}/SKILL.md`
- `.github/workflows/main.yaml`; `backend/package.json`, `backend/jest.config.js`, `frontend/package.json`
- `docs/ai-context/`: `README.md`, `LATEST_HANDOVER.md` (full), `DEVELOPMENT_GUIDELINES.md`, `ARCHITECTURE.md`,
  `AUTHORIZATION_AND_RBAC.md`, `MODULES.md`, `DECISIONS.md` (index/format)
- `docs/SETUP.md` (migrations/deployment), the `frontend/src` structure, and verified code facts
  (`LogsService.audit`, `agentUnauthorized(message, code)`, per-page `getErrorMessage`, `git status`, `git log`).

### 5. Files created
- `docs/ai-context/AI_COLLABORATION_GUIDE.md` — unified methodology (13 sections).
- `docs/ai-context/AI_TASK_HANDOVER_TEMPLATE.md` — mandatory 17-field handover template.

### 6. Files modified
- `AGENTS.md` — "Start here" step 2 now requires the guide (binding for all assistants).
- `docs/ai-context/README.md` — index rows for the guide and the handover template.
- `.github/copilot-instructions.md` — "Shared AI assistant workflow" section (the file Copilot loads automatically).
- `docs/ai-context/LATEST_HANDOVER.md` — this section.

### 7. Implementation details
- Guide structure: §1 authority/precedence · §2 mandatory reading · §3 the methodology actually followed (labels
  verified / documented / recommendation; task analysis; architecture investigation; planning and approval gates;
  database; cross-tier coordination; RBAC; testing; documentation; handover; error reporting; mandatory rules vs Cline
  preferences) · §4 unified conventions (architecture, naming, error handling/logging, API contracts, database, RBAC,
  RTL/UI, testing, documentation, dependencies/performance) · §5 nine-phase lifecycle + task status block · §6 sequential
  collaboration rules · §7 handover protocol · §8 safety hard stops · §9 Copilot onboarding · §10 evidence labelling ·
  §11 known documentation inconsistencies · §12 open owner decisions · §13 validation command reference + checklists.
- Template: 17 numbered fields, a quality checklist, and an "explicit actions not performed" section.
- Operating model recorded as **sequential**: one assistant at a time; the repository and the handover are the only
  shared state.

### 8. Completed work
- [x] Guide written and corrected to the sequential model with the 9-phase lifecycle.
- [x] Standalone handover template created (17 fields) and referenced from the guide and the README index.
- [x] Pointers added in `AGENTS.md` and `.github/copilot-instructions.md`; no wholesale duplication.
- [x] Documentation inconsistencies reported (guide §11) instead of silently rewritten.

### 9. Incomplete work
- None for this task. Open owner decisions are listed in guide §12 (decisions, not implementation work).

### 10. Exact stopping point
Task finished. Last actions: relative-link check of the 6 touched files (62 links, 0 broken), fence/heading validation
of the new documents, and `git status` scope review. No file is in a partially edited state and no command is running.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Relative-link check (6 touched files) | `python3 /tmp/mdlinkcheck.py` (temporary script outside the repo) | **62 links checked, 0 broken**, exit 0 |
| Markdown fence balance (guide + template) | `awk` counter on `` ``` `` markers | balanced (even count) |
| Handover template completeness | `grep -c '^### [0-9]\+\.' AI_TASK_HANDOVER_TEMPLATE.md` | **17** numbered fields present |
| Guide heading sequence | `grep -n '^#\+ ' AI_COLLABORATION_GUIDE.md` | §1…§13 in order, no gaps/duplicates |
| Code-change scope | `git status --short -- AGENTS.md .github/copilot-instructions.md docs` | only the 6 documentation/instruction paths above |
| Build / tests / Prisma | not run | documentation-only task; no code changed (`.clinerules` build policy) |

### 12. Tests not executed
- No builds, unit tests, Prisma commands, container operations or live probes — nothing executable changed.
- The workflow has not yet been exercised by a Copilot session; parity is designed but untested in practice.

### 13. Known issues and blockers
- Pre-existing documentation drift is listed in guide §11 (stale `docs/SETUP.md` enrollment wording, the C-02 line in
  §1 above, "no frontend test runner" in `DEVELOPMENT_GUIDELINES.md`, `docs/ai-context` file-count drift, ESLint 9 vs
  `.eslintrc.cjs`). Each needs an owner decision before being rewritten.
- No blockers for this task.

### 14. Security and compatibility considerations
- No secrets, keys, tokens, connection strings or `.env` values were read, created or documented.
- No RBAC, authentication, Agent, API or schema change; existing security restrictions are restated, never weakened
  (guide §8).
- Existing uncommitted work is untouched; no commit, push, deploy or migration; installed-Agent compatibility unaffected.

### 15. Important technical decisions
- **Sequential operating model** (owner instruction): no parallel ownership/locking system; `git status` + handover are
  the coordination state.
- The handover template lives in its **own file** (`AI_TASK_HANDOVER_TEMPLATE.md`) instead of being duplicated inline.
- Methodology statements are labelled **Verified / Documented / Recommendation**, so personal preference is never
  promoted to a mandatory rule without approval.
- Stale statements are reported (guide §11), not silently corrected — consistent with D-11 ("code truth over stale
  wording").

### 16. Next recommended steps
1. Owner review of guide §12: adopt the guide as the binding process (optional `D-23` in `DECISIONS.md`), decide whether
   to fix §11 items 1–5, CI coverage for frontend helper tests, ESLint 9 flat config, container-operation permission.
2. First assistant of the next task: read this section, record the task status block (guide §5) and hand over with
   `AI_TASK_HANDOVER_TEMPLATE.md` at the end.

### 17. Explicit actions not performed
- [x] No migration applied to any database
- [x] No production/staging deployment
- [x] No commit
- [x] No push
- [x] No container rebuild/recreate or service restart
- [x] No signing key / certificate / secret touched

## Documentation remediation and Agent anti-takeover fix (2027-01-01)

### 1. Task title and objective
- Title: ITAM documentation consistency remediation and Agent anti-takeover correction
- Objective: Reconcile DCA-01 through DCA-08 against current source, make environment-specific claims explicit, and implement the separately approved narrow anti-takeover fix.
- Requested by: project owner | Assistant: GitHub Copilot

### 2. Current phase
Handover
Documentation and targeted code change are complete. Remaining environment-specific verification is listed below.

### 3. Scope and acceptance criteria
- In scope: Agent enrollment/security docs, Software Compliance migration claims, TLS/key state, frontend test/lint directions, architecture ownership, volatile source counts, handover/report.
- Out of scope: enrollment architecture changes, API/schema/permission behavior changes, migration/deployment/key/certificate operations, Windows runtime test.
- Acceptance criteria: source-backed distinctions; no inferred DB/deployment state; focused anti-takeover regression test and backend type-check; preserve original consistency audit.
- Must not change: route paths, DTO/API contracts, permission meanings, user-visible enrollment design, database schema, existing dirty worktree.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/README.md`, `AI_COLLABORATION_GUIDE.md`, `AI_TASK_HANDOVER_TEMPLATE.md`, `LATEST_HANDOVER.md`, `.github/copilot-instructions.md`.
- `docs/ai-context/DOCUMENTATION_CONSISTENCY_AUDIT.md`, `SECURITY_AUDIT.md`, `KNOWN_ISSUES.md`, `SECURITY_REMEDIATION_PLAN.md`, `DATABASE.md`, `WINDOWS_AGENT.md`, `AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`, `AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md`, `SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md`, `FINAL_SECURITY_VALIDATION_REPORT.md`, `COMPREHENSIVE_SECURITY_AUDIT.md`, `AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md`, `DEVICE_IDENTITY_PRODUCTION_READINESS_AUDIT.md`, `AGENT_SECURITY_DEEP_DIVE.md`, `INFRASTRUCTURE_AND_DEPLOYMENT.md`, `PROJECT_OVERVIEW.md`, `TECH_STACK.md`, `MODULES.md`, `DEVELOPMENT_GUIDELINES.md`, `PERFORMANCE.md`, and related architecture/setup docs.
- `backend/src/modules/windows-agent/windows-agent.service.ts`, `agent-credential-lifecycle.service.spec.ts`, `windows-agent.controller.ts`, enrollment DTO/policy lookup, Agent TLS/installer source, Nginx source config, Prisma schema/migration directory, frontend test layout and package scripts.

### 5. Files created
- `docs/ai-context/DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md` — current findings, verification outcomes, source counts and remaining environment gaps.
- No migration or other generated application file.

### 6. Files modified
- Code: `backend/src/modules/windows-agent/windows-agent.service.ts`; `backend/src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts`.
- Current docs: `docs/ARCHITECTURE.md`; `docs/SETUP.md`; `docs/ai-context/ARCHITECTURE.md`; `AI_COLLABORATION_GUIDE.md`; `README.md`; `LATEST_HANDOVER.md`; `PROJECT_OVERVIEW.md`; `TECH_STACK.md`; `MODULES.md`; `DATABASE.md`; `AUTHORIZATION_AND_RBAC.md`; `DEVELOPMENT_GUIDELINES.md`; `PERFORMANCE.md`; `WINDOWS_AGENT.md`; `AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`; `AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md`; `SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md`; `INFRASTRUCTURE_AND_DEPLOYMENT.md`; `SECURITY_AUDIT.md`; `KNOWN_ISSUES.md`; `SECURITY_REMEDIATION_PLAN.md`; `FINAL_SECURITY_VALIDATION_REPORT.md`; `COMPREHENSIVE_SECURITY_AUDIT.md`; `AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md`; `DEVICE_IDENTITY_PRODUCTION_READINESS_AUDIT.md`; `AGENT_SECURITY_DEEP_DIVE.md`; `REPOSITORY_CLEANUP_REPORT.md`.
- `DOCUMENTATION_CONSISTENCY_AUDIT.md` was preserved unchanged.

### 7. Implementation details
- Backend: a fresh install ID whose claimed identity matches a Device associated with any Agent row is routed to identity resolution. The established conflict reason remains for compatibility; same-install revoked recovery was not changed.
- Frontend: unchanged.
- Agent: protocol and MSI unchanged.
- Database: schema/migrations unchanged; status probe was read-only and could not connect.
- Docs: public tokenless enrollment/residual risks, C-01 key status, TLS conditions, migration uncertainty, frontend checks, architecture canonical location, and dated source counts are reconciled. Historical audits are labelled rather than erased.

### 8. Completed work
- [x] Reconciled DCA-01 through DCA-08 with current-source vs environment evidence.
- [x] Fixed the fresh-install anti-takeover filter and added a regression assertion.
- [x] Updated current operational and security summaries; preserved historical audit evidence.
- [x] Created the remediation report and refreshed this handover.

### 9. Incomplete work
- [ ] Verify Software Compliance and other migration states on each authorized environment; requires DB access and approval, not this task.
- [ ] Verify deployed TLS/SAN/MSI trust and real Windows enrollment; requires an authorized Windows/staging environment.
- [ ] Complete C-01 signing-key rotation and prove old-key rejection; owner/security approval and controlled fleet plan required.
- [ ] Migrate ESLint to flat config and add frontend helper tests to CI only as a separate approved task.

### 10. Exact stopping point
The approved source change and documentation reconciliation are on disk. No deployment-facing work was started. `git diff --check` reports four blank-line-at-EOF warnings in the existing dirty worktree (`agent/Install-ITAMAgent-Gpo.ps1`, `backend/src/modules/tickets/tickets.service.spec.ts`, `backend/src/modules/windows-agent/windows-agent.guard.ts`, and `frontend/src/lib/api.ts`); these were left untouched because they are unrelated and pre-existing.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Focused backend test | `cd backend && ./node_modules/.bin/jest src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts --runInBand` | 1 suite, 24 tests passed |
| Backend type-check | `cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.json` | Exit code 0 |
| Frontend helper tests | `cd frontend && node --test tests/*.test.ts` | 29 passed |
| Frontend lint | `cd frontend && npm run lint` | Failed: ESLint 9.39.5 cannot find `eslint.config.*` |
| Migration status | `cd backend && ./node_modules/.bin/prisma migrate status --schema=prisma/schema.prisma` | Could not connect because `DATABASE_URL` is unavailable; no DB state determined |
| Diff whitespace check | `git diff --check` | Nonzero due four unrelated blank-line-at-EOF warnings listed in §10 |

### 12. Tests not executed
- No full backend suite, frontend build, .NET build, MSI build, Windows runtime/GPO test, browser test, production/staging probe, or Nginx runtime test was run in this documentation pass.
- No current database migration status could be obtained; no database was queried or changed.

### 13. Known issues and blockers
- Enrollment-policy read defaults to enabled with warning when its table is unavailable; this is source behavior, not fail-closed. Changing it needs a separate availability/behavior decision.
- Current migration state is unknown without authorized `DATABASE_URL`.
- TLS endpoint SAN, MSI certificate match, Windows trust, deployed limits and real enrollment remain unverified.
- Signing-key rotation, public-key alignment, and old-key rejection remain unverified; historical exposure remains unresolved.
- Existing worktree has extensive unrelated modifications and untracked files. Do not clean, stage, reset, or overwrite them.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: narrow anti-takeover correction; no new enrollment secret/token, route, payload field, or permission.
- Secrets: no secret or private-key contents read or written; signing-key path was checked only for existence and was absent.
- Compatibility: conflict code retained; same-install revoked-credential recovery preserved; no API/schema changes.
- Data safety: no migration or database operation.

### 15. Important technical decisions
- Keep public tokenless enrollment as approved; distinguish that accepted design from its residual abuse risks — no architecture change was authorized or made.
- Treat any existing Agent association with a matched Device as an identity-resolution conflict for a fresh install; this closes inactive-row bypass without altering API shapes.
- Keep `docs/ARCHITECTURE.md` canonical and the AI-context architecture doc as an entry point.
- No new `DECISIONS.md` entry was added.

### 16. Next recommended steps
1. On an explicitly authorized target, verify migration status and backups before any later migration operation.
2. In an authorized Windows/staging environment, verify exact TLS certificate/SAN/trust, deployed Nginx limits, new-install conflict, and same-install recovery.
3. Perform the owner-approved signing-key rotation/trust migration and test both new-key acceptance and old-key rejection.

### 17. Explicit actions not performed
- [x] No migration applied to any database (`prisma migrate deploy` not run)
- [x] No production/staging deployment
- [x] No commit
- [x] No push
- [x] No container rebuild/recreate
- [x] No signing key / certificate / secret contents touched
- [x] No stage, reset, stash, delete, or cleanup of pre-existing work
- [x] No Windows runtime or MSI execution

## Revoked Agent credential recovery fix (2027-01-01)

### 1. Task title and objective
- Title: Blocking public re-issuance of revoked Agent credentials
- Objective: Prevent unauthenticated automatic enrollment from clearing an existing Agent credential revocation or issuing a replacement secret.
- Requested by: Project owner | Assistant: GitHub Copilot

### 2. Current phase
Handover
Implementation, targeted validation, documentation and worktree review are complete. Runtime behavior on Windows and a live database remains unverified.

### 3. Scope and acceptance criteria
- In scope: Existing Install ID enrollment handling, regression tests, Agent/security documentation.
- Out of scope: Enrollment-policy fallback, cross-Install-ID concurrency race, schema/migrations, deployment, Windows runtime tests.
- Acceptance criteria: A revoked existing Install ID returns 409 without updating the row, clearing revocation, issuing a new secret, or ingesting inventory; existing deleted-row handling and new-ID identity resolution remain intact.
- Must not change: Routes, request fields, permissions, schema, enrollment policy behavior, or unrelated worktree changes. The revoked-ID success behavior was intentionally removed under owner approval.

### 4. Files inspected
- `AGENTS.md` — repository rules, preservation and documentation requirements.
- `docs/ai-context/AI_COLLABORATION_GUIDE.md` — workflow, testing and handover requirements.
- `docs/ai-context/LATEST_HANDOVER.md` — current state and prior stopping point.
- `docs/ai-context/README.md` — document index.
- `backend/src/modules/windows-agent/windows-agent.service.ts` — enrollment implementation.
- `backend/src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts` — revoked credential tests.
- `backend/src/modules/windows-agent/windows-agent.service.spec.ts` — enrollment test mocks and behavior.
- `backend/src/modules/windows-agent/windows-agent.controller.ts` — public enrollment route context.
- `backend/prisma/schema.prisma` — Install ID and Device association constraints.
- `docs/ai-context/WINDOWS_AGENT.md`, `AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`, `SECURITY_AUDIT.md`, `KNOWN_ISSUES.md`, and `AI_TASK_HANDOVER_TEMPLATE.md` — existing behavior/security documentation.

### 5. Files created
- None.
- No migration created.

### 6. Files modified
- `backend/src/modules/windows-agent/windows-agent.service.ts` — reject an existing Install ID and remove in-place revoked-row recovery; retain deleted-row handling and fresh-ID identity resolution.
- `backend/src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts` — assert revoked Install IDs are rejected with and without a Device link, including the unlinked-row/occupied-Device case.
- `backend/src/modules/windows-agent/windows-agent.service.spec.ts` — align the pre-existing Prisma mock with enrollment selecting only `isDeleted`.
- `docs/ai-context/WINDOWS_AGENT.md` — document 409 refusal and administrator recovery options.
- `docs/ai-context/AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md` — reconcile anti-takeover and reinstall behavior.
- `docs/ai-context/SECURITY_AUDIT.md` — add H-07 and update the tokenless enrollment test description.
- `docs/ai-context/KNOWN_ISSUES.md` — record H-07 as source-fixed and retain runtime verification caveat.
- `docs/ai-context/LATEST_HANDOVER.md` — update current snapshot and append this 17-field handover.

### 7. Implementation details
- Backend: Existing non-deleted Install IDs, including revoked rows, now fail with the existing 409 conflict response before hardware identity resolution or enrollment writes. No Agent update or secret replacement is possible through public enrollment.
- Frontend: Unchanged.
- Agent: No Agent executable or protocol fields changed; existing Agent retry behavior remains unchanged.
- Database: No schema/query contract changes; the duplicate lookup selects only `isDeleted`; no migration or DB operation.
- Docs: Updated Agent behavior, enrollment design, security audit, known issues and handover.

### 8. Completed work
- [x] Removed public self-recovery of revoked Agent credentials.
- [x] Added no-write regression coverage, including revoked rows with and without Device links.
- [x] Preserved the fresh Install ID anti-takeover path and existing deleted-row response.
- [x] Updated current documentation and recorded exact validation results.

### 9. Incomplete work
- None in the source/test/doc scope.
- Live PostgreSQL concurrency behavior and Windows Agent runtime behavior remain unverified.

### 10. Exact stopping point
The `WindowsAgentService.enroll` duplicate check rejects an existing Install ID before `resolveHardwareIdentity`; all recovery-specific updates and success logging were removed. Focused tests, backend type-check and full backend Jest suite completed. No deployment-facing work was started.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Focused Agent lifecycle spec | `cd backend && ./node_modules/.bin/jest src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts --runInBand` | 1 suite passed; 25 tests passed |
| Backend type-check | `cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.json` | Exit code 0 |
| Full backend suite | `cd backend && ./node_modules/.bin/jest --runInBand` | 39 suites passed, 2 skipped; 345 tests passed, 2 skipped |

### 12. Tests not executed
- No live PostgreSQL test, transaction race test, Windows runtime/GPO test, Agent MSI build, or staging/production probe was performed.
- Prisma-mock tests do not establish database isolation/constraint behavior or deployed endpoint behavior.

### 13. Known issues and blockers
- Enrollment-policy reads still fail open when the policy row is missing or the query throws; this was outside the selected fix.
- Different Install IDs with disjoint advisory-lock key sets may still race when linking to the same Device; no uniqueness constraint on `deviceId` was added.
- The affected public endpoint and Agent retry behavior were not exercised on a live Windows deployment.

### 14. Security and compatibility considerations
- Auth/RBAC impact: No role or permission changes.
- Agent security: Revocation cannot be undone by public enrollment; an administrator may re-enable the Agent or deliberately delete it before fresh enrollment.
- Secrets: No secrets, tokens, private keys or connection strings were read or written.
- Compatibility: No route or payload changes. Re-enrollment of an existing Install ID now returns 409; this is the intended security behavior change. Pre-existing worktree changes were preserved.
- Data safety: No database operation, migration or data mutation.

### 15. Important technical decisions
- Reject automatic enrollment for any existing non-deleted Install ID rather than adding an unauthenticated recovery grant. This keeps the current API/schema and leaves recovery under administrator-controlled existing operations; recorded in `SECURITY_AUDIT.md` as H-07.

### 16. Next recommended steps
1. If desired, separately address enrollment-policy fail-open behavior after reviewing its availability trade-off.
2. Separately assess a same-Device concurrency guarantee before introducing schema constraints or lock-key changes.
3. Verify enrollment/recovery behavior on an authorized Windows/staging environment before production reliance.

### 17. Explicit actions not performed
- [x] No migration applied to any database (`prisma migrate deploy` not run)
- [x] No production/staging deployment
- [x] No commit
- [x] No push
- [x] No container rebuild/recreate
- [x] No signing key / certificate / secret touched
- [x] No live database query or write
- [x] No staging, reset, stash, deletion, or cleanup of pre-existing work
- [x] No Windows runtime or MSI execution

## Software Compliance Reporting in the Reports Center (2027-01-01)

**Implemented (working tree, uncommitted; no schema/migration, RBAC, Agent, dependency or Docker change):**

- **Reports Center integration:** `frontend/src/pages/ReportsCenter.tsx` gained a lazy `software` tab (`/reports?tab=software`) gated by the existing `software.compliance.view` permission, and the Overview tab gained a "Software compliance" card section (overall rate, critical, update required, unknown) fed by `GET /software-compliance/overview`. Cards deep-link to the section with `?state=CRITICAL|ERROR|UNKNOWN`.
- **New section:** `frontend/src/components/reports/SoftwareComplianceReportSection.tsx` — backend summary metrics, server-side per-software breakdown, device-level table (device, serial, branch, department, assigned user where authorized, required software, installed/approved version, status + reason, last inventory + freshness) with `/devices/:id` links, filters (software, compliance status, criticality, inventory freshness, branch, department, device name or serial), shared server-side pagination, loading/empty/error states, and CSV export with identical filters.
- **Backend (additive only):** `SoftwareComplianceReportQueryDto` gained optional `department`, `device`, `criticality`, `freshness`; `GET /software-compliance/report` response gained `software[]` (per-policy compliant/outdated/missing/unknown rollup) and rows gained `serialNumber`, `department`, `assignedUser`, `freshness`. `assignedUser` is only populated for actors holding `inventory.view` + `inventory.devices.view`. Classification rules, CSV columns and all existing parameters are unchanged; no new endpoint and no new permission key.
- **Frontend client/types:** `frontend/src/lib/api.ts` (`SoftwareComplianceReportRow`, `SoftwareComplianceBreakdownRow`, `SoftwareComplianceReportResponse`, `SoftwareComplianceReportParams`, `SoftwareComplianceFreshness`); `frontend/src/lib/softwareComplianceHelpers.ts` gained pure `freshnessLabel` and `softwareComplianceReportParams`.
- **Tests added:** 5 backend cases in `software-compliance.service.spec.ts` (breakdown, freshness derivation, department/device/criticality/state filters, assigned-user authorization, filtered CSV export) and `frontend/tests/softwareComplianceReportFilters.test.ts` (4 cases).
- **Docs:** `MODULES.md`, `SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md` (§13), this handover.

**Verification run (2027-01-01):**

| Check | Result |
|---|---|
| Backend `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| Backend `npx jest src/modules/software-compliance --runInBand` | 3 suites, **30 tests passed** |
| Backend `npx jest --runInBand` (full suite) | **39 suites passed, 2 skipped (39 of 41 total); 350 tests passed, 2 skipped (352 total)** |
| Frontend `npx tsc --noEmit` | exit 0 |
| Frontend `node --test tests/*.test.ts` | **33 tests passed** (4 new) |
| Frontend `npm run build` | exit 0, built in 5.70 s (emits `SoftwareComplianceReportSection-*.js`) |

**Not verified:** live browser walkthrough against a running API/database (tab visibility, deep links, CSV download, RTL visual review), real compliance data, and production behaviour. No migration was applied, nothing was deployed, committed, pushed or staged, and no container was rebuilt.

**Next step:** when a running environment is available, open `/reports?tab=software` with an ADMIN session, check the four Overview cards against `GET /software-compliance/overview`, exercise each filter (including `state` deep links), confirm device links and the exported CSV rows match the filtered table, and verify the tab is hidden for roles without `software.compliance.view`.


## Software Compliance report freshness fix (2027-01-01)

**Defect fixed (confirmed by the independent Copilot review):** the report's `freshness` column was derived from the compliance
evaluation **reason** (`no reason`→`FRESH` default). Because `evaluatePolicyForDevice` checks approved exemptions **before** the
inventory checks, an exempt device always reports reason `EXEMPT`, so an exempt device with an old `lastInventoryAt` was shown as
`FRESH`.

**Implemented (working tree, uncommitted; no schema/migration/RBAC/Agent change):**

- `backend/src/modules/software-compliance/software-compliance-evaluation.ts` — new pure helper
  `resolveInventoryFreshness(lastInventoryAt, { now, staleAfterMs })` + `SoftwareInventoryFreshness` type: `null`/missing/invalid
  timestamp → `NEVER`, age `>` threshold → `STALE`, otherwise `FRESH` (same `>` comparison and UTC epoch arithmetic as the
  evaluator).
- `backend/src/modules/software-compliance/software-compliance.service.ts` — `buildReportRows` now calls the helper with the
  existing `this.staleAfterMs` (`SOFTWARE_COMPLIANCE_STALE_HOURS`, default 168 h); the obsolete private `reportFreshness(reason)`
  was removed and the `EvaluationRow.freshness` comment corrected. No second threshold, no evaluator change; compliance
  state/reason, filters, summary, software breakdown, pagination and CSV columns are untouched (report + CSV export both fixed
  through the shared builder).
- `backend/src/modules/software-compliance/dto/software-compliance-query.dto.ts` — comment-only correction (contract unchanged).
- Tests: `software-compliance-evaluation.spec.ts` gains an `inventory freshness` block (NEVER for `null`/`undefined`/invalid,
  STALE beyond the threshold, FRESH at/inside the threshold, timestamp-only derivation); `software-compliance.service.spec.ts`
  gains exempt-device cases (exempt + no/stale/fresh inventory → `NEVER`/`STALE`/`FRESH`, all still `EXEMPT`/`EXEMPT`),
  exempt-device freshness filtering, a non-exempt-unchanged case, and the existing freshness test was renamed/strengthened.

**Verification run:**
- `cd backend && npx jest src/modules/software-compliance --runInBand` → **3 suites passed, 37 tests passed** (30 before).
- `cd backend && npx tsc --noEmit -p tsconfig.json` → exit 0.
- Regression proof: with the old reason-based mapping temporarily restored, both exemption tests failed
  (`Expected "NEVER", Received "FRESH"`); the service file was then restored byte-identically (sha256 verified).
- **Not run:** full backend suite, frontend build/tests (no frontend or cross-module code changed), live API/browser walkthrough.

**Documentation:** `SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md` §13 corrected + new §14 (bug fix, tests, verification);
`KNOWN_ISSUES.md` gained the explicit full-fleet-evaluation-before-pagination limitation.

**Known limitation (intentionally not addressed):** the report still evaluates the whole filtered fleet before pagination.
`summary` and the `software` breakdown must stay aggregated over the full filtered result set; any future optimization must
preserve that (and the all-filtered-rows CSV export). No caching, materialized table or pagination redesign was added.

**Not performed:** no migration applied, nothing committed/pushed/staged/deployed, no container rebuilt, no Prisma schema change.


## Accurate Physical Storage Inventory — Agent + Workspace (2027-01-01)

**Implemented (working tree, uncommitted; migration `20270101120000_physical_storage_inventory` NOT applied to any database; nothing committed/pushed/staged/deployed).**

- **Root cause (verified in source):** `DeviceInventoryCollector.GetDiskType` returned `"HDD"` for every disk whose model did not contain `SSD`/`NVME` and whose `Win32_DiskDrive.MediaType` was not "solid state". Most SSDs report `MediaType = "Fixed hard disk media"` and `InterfaceType = "SCSI"` there, so a `SanDisk SD8SN8U - 256G` SSD fell through to HDD. Separately, `totalSpaceGb` was `Size / 1024^3` (binary GiB) but the Workspace printed it as `GB` (`HDD - 238.47 GB`) and derived the free-space percentage from it.
- **Agent:** new `agent/ITAM.WindowsAgent/PhysicalStorageClassifier.cs` (rules + `PhysicalDiskSnapshot`/`PhysicalDiskVolumeSnapshot` records). `DeviceInventoryCollector` now reads `MSFT_PhysicalDisk` from `root\Microsoft\Windows\Storage`, joins it to `Win32_DiskDrive` on the Windows disk number, collects volumes via `Win32_DiskDriveToDiskPartition` → `Win32_LogicalDiskToPartition`, and reports `type` (HDD/SSD/UNKNOWN), `storageInterface`, `formFactor`, `mediaType`/`busType`/`interfaceType` evidence, model/manufacturer/serial/firmware, exact `physicalCapacityBytes`, `diskNumber` and per-volume records. `Query` gained an optional WMI namespace; every query stays individually guarded so a missing namespace cannot fail the scan. `totalSpaceGb`/`freeSpaceGb` are still emitted as binary GiB for older servers. The `GetDiskType` model-name heuristic is deleted.
- **Backend:** `inventory/storage-classification.util.ts` (classification, capacity and volume normalization; never classifies from a model name, never defaults to HDD, rejects unusable capacities, keeps exact bytes) + `normalizePhysicalDisk`; `DiskDriveDto`/`DiskVolumeDto` optional fields; `windows-agent.service.ts#toInventoryPayload` parses the new fields defensively (legacy payloads unchanged, legacy `type = NVME` becomes SSD + NVME interface); `inventory.service.ts#ingest` deletes volumes before disks inside the same transaction, creates each disk to obtain its id and links volumes by disk number; `getDeviceDetail` includes `volumes` ordered by `diskNumber`.
- **Schema:** additive migration `20270101120000_physical_storage_inventory` — seven nullable `DiskDrive` columns + new `StorageVolume` table (FKs `Device` cascade / `DiskDrive` SetNull, two indexes). No column, row or enum value is dropped or rewritten; `DiskType.NVME` is retained for old rows.
- **Frontend:** new `frontend/src/lib/storageLabels.ts` (type/interface/form-factor labels, combined label such as `M.2 NVMe SSD` / `SATA SSD` / `NVMe SSD` / `USB HDD` / `SSD — Form Factor Unknown` / `Unknown Storage`, decimal-GB nominal capacity, explicit GiB for legacy values, volume helpers). `DeviceDetail` storage card rebuilt: model, combined label, type/interface/form-factor, nominal physical capacity, serial, firmware, plus a separate paginated `Volumes / Partitions` table (drive letter, physical disk, filesystem, capacity, used, free, free %). `DeviceList` CSV uses the combined label and nominal capacity and labels legacy free space `GiB`. `ExportDevice.disks` type extended.

**Verification run (actual):**
- `cd backend && npx prisma validate` (dummy `DATABASE_URL`) → schema valid; `npx prisma generate` → succeeded.
- `cd backend && npx jest src/modules/inventory src/modules/windows-agent --runInBand` → **7 suites passed, 118 tests passed** (new `storage-classification.util.spec.ts` + new ingest/normalizer cases).
- `cd backend && npx jest --runInBand` → **40 suites passed, 2 skipped; 382 tests passed, 2 skipped**.
- `cd backend && npx tsc --noEmit -p tsconfig.json` → exit 0.
- `cd frontend && npx tsc --noEmit` → exit 0.
- `cd frontend && node --test tests/*.test.ts` → **42 tests passed** (new `storageLabels.test.ts` = 9).
- `cd agent/ITAM.WindowsAgent && dotnet build -p:EnableWindowsTargeting=true -t:Rebuild` → **Build succeeded, 0 warnings / 0 errors** (cross-target compile only).
- `cd frontend && npm run build` → passed (exit 0, Vite built in 5.74 s).

**Not run / not verified:** the migration was not applied anywhere; no PostgreSQL-level check of the new transaction/FK order; no Windows host (real `MSFT_PhysicalDisk` media/bus values, the SanDisk SD8SN8U device, Storage namespace on older Windows, multi-disk machines, USB disks, M.2 detection); no live browser/RTL walkthrough of the rebuilt storage card; production behavior unknown.

**Known limitation:** the Windows APIs used expose no per-disk physical form factor, so `formFactor` is always `UNKNOWN` — M.2 is never inferred from NVMe/SSD/model name. See `KNOWN_ISSUES.md` and `DECISIONS.md` D-23.

**Rollout order (recommended, not executed):** verified DB backup → approved `prisma migrate deploy` → deploy backend → publish the MSI built from this change. Older Agents keep ingesting (all new fields optional); devices keep their last inventory until the new Agent scans them. The change is additive, so an image rollback does not require a down-migration.

**Actions not performed:** no `prisma db push`/reset/drop, no migration applied, no commit/push/stage/reset/stash/clean, no deploy, no Docker rebuild, no Agent identity/enrollment/TLS/credential change, no new permission key.


## Physical Storage Inventory — Copilot Audit Remediation (2027-01-01)

**Implemented (working tree, uncommitted; migrations NOT applied to any database; nothing committed/pushed/staged/deployed).** There is no separate Copilot audit file in the repository — the confirmed findings were supplied in the task and are recorded in `SECURITY_AUDIT.md` (M-15), `DECISIONS.md` (D-24), `DATABASE.md`, `WINDOWS_AGENT.md`, `KNOWN_ISSUES.md` and `AUTHORIZATION_AND_RBAC.md`.

**1. Device scope authorization (`inventory.service.ts`).**
- Root cause: `assertActorCanAccessDevice` returned early for every non-ADMIN role, and list/export only branch-filtered ADMINs.
- Fix: one `deviceReadScope(actor)` policy drives detail, barcode, movements, list and export — `inventory.devices.view_all` is the only bypass; EMPLOYEE → own devices (`Device.ownerId`); MANAGER → own branch + `managedBranches`; ADMIN → own branch (no branch → `400` on detail/export, empty list). Out-of-scope detail reads return `404`. Disks/volumes are nested in that response and therefore covered. No new permission key, no role assignment change, no route change.

**2. Storage completeness (`Device` + `DiskDrive`/`StorageVolume` + ingest).**
- Agent reports `storageCollectionStatus` (`COMPLETE`|`PARTIAL`|`FAILED`) + `storageCollectionIssues`; `TryQuery`/`TryAssociated` now report query success instead of returning an empty list for failures.
- Missing/invalid required OS disk identifiers and failed required associations are `PARTIAL`; unexpected storage exceptions are isolated as a `FAILED` storage result so later inventory sections can continue.
- Ingest replaces storage rows only for `COMPLETE`; `PARTIAL`/`FAILED` preserve them (`FAILED` writes nothing); a snapshot without a status (older Agent) only seeds a device with no rows. The delete/recreate stays inside the inventory transaction.
- Missing free space stays `NULL` (column relaxed to nullable), never `0`; the UI shows "unknown".

**3. Disk identity (Agent; the earlier heuristic implementation is superseded).**
- Sources include documented `MSFT_Disk` + `MSFT_DiskToPartition` + `MSFT_PartitionToVolume` + `MSFT_PhysicalDisk`. Physical-device rows and OS-disk rows remain independent: there is no join by disk number, size, bus, RAID, or virtualization. OS rows retain OS capacity and never borrow physical model/manufacturer/serial/firmware. Win32 fallback identity fields are not treated as physical evidence.

**4. Capacity provenance.** `capacitySource` = `PHYSICAL_DEVICE`|`OS_DISK`|`UNKNOWN`; `physicalCapacityBytes` is persisted/displayed as physical only with an explicit `PHYSICAL_DEVICE` source. Missing/null/invalid provenance cannot be inferred from byte presence. Exact bytes are preserved; volumes stay separate.

**5. Volume associations.** Volumes are grouped by storage-object identity through documented associations: exactly one claimant → `LINKED`; none → `UNASSOCIATED`; several → `AMBIGUOUS` with `associatedDiskNumbers`. Device-level volumes are preserved (`storageVolumes`), duplicate records dropped, nothing attached arbitrarily. The one-to-many model cannot represent a multi-disk volume — documented with the recommended `StorageVolumeDisk` join table (not implemented).

**6. BusType correction + Agent rule checks.** BusType `0`/empty → `UNKNOWN`; USB evidence may only fill an unknown bus; a known non-USB bus is never overridden. New zero-dependency project `agent/ITAM.StorageRules.Checks` compiles the production classifier and asserts 35 rules.

**7. UI / export.** `storageLabels.ts` gained `diskCapacityText` (nominal decimal GB only for confirmed physical capacity, otherwise OS capacity in GiB), `capacitySourceLabel`, `storageCollectionNotice`, `volumeAssociationLabel`, `volumeFreeText`/`volumeUsedText`, `storageVolumeRows`; `formatLegacyGibibytes(0)` now returns `null`. `DeviceDetail` shows the source caption, the incompleteness banner, unassociated-device marker, an association column and explicit "unknown" values. `DeviceList` CSV carries the source label, per-volume rows and device-level volumes (export include gained `disks.volumes` + `storageVolumes`).

**Schema/migration:** additive `20270101140000_physical_storage_integrity` (Device status columns; `DiskDrive.capacitySource`/`associationStatus`; `freeSpaceGb` `DROP NOT NULL`; `StorageVolume.associationStatus`/`associatedDiskNumbers`). DDL verified against `prisma migrate diff --from-empty`.

**Verification run (actual):**
- `cd backend && npx prisma validate` (dummy `DATABASE_URL`) → valid; `npx prisma generate` → succeeded.
- `cd backend && npx jest src/modules/inventory --runInBand` → **2 suites passed, 62 tests passed**.
- `cd backend && npx jest src/modules/windows-agent --runInBand` → **5 suites passed, 86 tests passed**.
- `cd backend && npx jest --runInBand` → **40 suites passed, 2 skipped; 412 tests passed, 2 skipped**.
- `cd backend && npx tsc --noEmit -p tsconfig.json` → exit 0.
- `cd frontend && npx tsc --noEmit` → exit 0; `node --test tests/*.test.ts` → **47 tests passed** (storageLabels 14).
- `cd frontend && npm run build` → passed (exit 0, Vite built in 5.90 s).
- `cd agent/ITAM.WindowsAgent && dotnet build -p:EnableWindowsTargeting=true -t:Rebuild` → Build succeeded, 0 warnings / 0 errors.
- `cd agent/ITAM.StorageRules.Checks && dotnet run` → **35/35 checks passed**.

**Not run / not verified at that earlier handover:** migrations not applied; no PostgreSQL execution of the new gate/queries; no Windows host (real `MSFT_*` values, physical/OS row behavior, RAID/Storage Spaces, USB, SanDisk SD8SN8U); no live RBAC or browser/RTL walkthrough. See the latest remediation section below for updated source/test/build results; hardware and live-environment checks remain unverified.

**Actions not performed:** no `prisma db push`/reset/drop, no migration applied, no commit/push/stage/reset/stash/clean, no deploy, no Docker rebuild, no Agent identity/enrollment/TLS/credential change.

## Physical Storage Integrity & Branch Scope Remediation (2027-01-01)

### 1. Task title and objective
- Title: Physical Storage Integrity & Branch Scope Remediation
- Objective: Remediate the five technical storage/scope findings; investigate but do not change ADMIN scope or nullable `freeSpaceGb` without business sign-off.
- Requested by: project owner | Assistant: GitHub Copilot

### 2. Current phase
Handover
Implementation, regression coverage, docs, and listed source/build checks are complete. Business decisions and real-environment verification remain open.

### 3. Scope and acceptance criteria
- In scope: exact branch resolution in list; removal of physical/OS identity heuristics; incomplete storage status and failure isolation; backend volume association invariants; explicit capacity provenance; targeted tests; remediation report.
- Out of scope: changing ADMIN `view_all` grants or nullable `freeSpaceGb`; schema/API/route/permission changes; MSI packaging/signing; migration application; deployment.
- Acceptance criteria: no false branch/disk exposure; no fabricated physical identity; incomplete snapshots preserve previous complete inventory; backend does not persist ambiguous/unassociated volume links; capacity is physical only with explicit source.
- Must not change: external API contracts, routes, field names, role/permission behavior, existing user work, print/CSV formats, or production configuration.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `LATEST_HANDOVER.md`, `AI_TASK_HANDOVER_TEMPLATE.md`, `README.md`.
- `DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`, `DOCUMENTATION_CONSISTENCY_AUDIT.md`, `SECURITY_AUDIT.md`, `AUTHORIZATION_AND_RBAC.md`, `DATABASE.md`, `WINDOWS_AGENT.md`, `MODULES.md`, `KNOWN_ISSUES.md`, `DECISIONS.md`.
- Inventory backend service/DTO/normalization and tests; Windows Agent collector and storage rules; frontend storage labels, list CSV, detail consumers, and tests; Prisma schema and both physical storage migration sources; permission catalog and ADMIN role seed.
- The repository did not contain a separate Copilot physical-storage verification report; earlier implementation/verification evidence was in this file's prior storage section.

### 5. Files created
- `backend/src/modules/inventory/dto/inventory-payload.dto.spec.ts` — DTO/status and forged nested-ID regression coverage.
- `agent/ITAM.WindowsAgent/StorageCollectionRules.cs` — production storage status, identifier, composition, and exception-isolation rules.
- `agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj`, `Program.cs` — dependency-free checks compiling production rule sources.
- `docs/ai-context/PHYSICAL_STORAGE_REMEDIATION_REPORT.md` — detailed findings, evidence, migration impact, business blockers, and not-verified items.
- Migrations: none created, modified, or applied.

### 6. Files modified
- `backend/src/modules/inventory/inventory.service.ts` — exact resolver before list paging and full-record/disk reads; volume association persistence invariants.
- `backend/src/modules/inventory/inventory.service.spec.ts` — branch overlap/tie/whitespace fallback and safe disk-fetch tests; storage persistence tests.
- `backend/src/modules/inventory/storage-classification.util.ts` and `.spec.ts` — explicit source requirement and regression coverage.
- `backend/src/modules/inventory/dto/inventory-payload.dto.ts` — storage source/status/identifier validation.
- `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs` — independent OS/physical records, incomplete identifiers/associations, fallback identity safety, isolated storage failures.
- `agent/ITAM.StorageRules.Checks/Program.cs` — expanded rule regression checks.
- `frontend/src/lib/storageLabels.ts` and `frontend/tests/storageLabels.test.ts` — provenance-safe capacity labels and tests.
- `docs/ai-context/{DATABASE,DECISIONS,KNOWN_ISSUES,LATEST_HANDOVER,MODULES,README,SECURITY_AUDIT,WINDOWS_AGENT}.md` — current behavior, superseding decision, residual risks, and index updates.

### 7. Implementation details
- Backend: list candidate patterns are not access decisions; each candidate passes `resolveBranch` before pagination and before full records (including disks) are loaded. Ingestion prevents AMBIGUOUS/UNASSOCIATED links and safely de-links conflicting nested claims.
- Frontend: capacity labels and device-list CSV use the same explicit-provenance rules; the nullable free-space output remains unchanged.
- Agent: `MSFT_PhysicalDisk` and OS-disk observations are retained independently. Missing/invalid identifiers and required association failures are PARTIAL; storage exceptions yield isolated FAILED results. No MSI was built.
- Database: schema and migrations unchanged; the two existing migration sources were reviewed, neither applied.
- Docs: added D-25, corrected obsolete correlation and branch-list descriptions, indexed the remediation report, and appended this handover.

### 8. Completed work
- [x] Finding 1 exact list scope and regression coverage.
- [x] Finding 2 heuristic physical/OS correlation removed; separate observations retained.
- [x] Finding 3 missing identifiers/associations prevent COMPLETE; storage failure isolation and replacement protection covered.
- [x] Finding 4 backend association invariants and malformed payload coverage.
- [x] Finding 5 physical capacity requires explicit PHYSICAL_DEVICE provenance in backend and frontend.
- [x] Finding 6 investigated and kept blocked without changing business behavior.
- [x] Migration sources reviewed without edits/application; detailed report created and indexed.

### 9. Incomplete work
- [ ] Product-owner sign-off for ADMIN fleet-wide behavior and nullable `freeSpaceGb` contract.
- [ ] Live RBAC verification with effective database role/account overrides.
- [ ] Windows hardware matrix and live Agent-to-backend storage persistence verification.
- [ ] Browser visual/CSV download verification and external-client compatibility inventory.

### 10. Exact stopping point
Implementation, documentation, and validation are complete for this task. All changes are on disk in the existing dirty worktree; no other commands are running. No branch, staging, migration, database, or deployment action was taken. Continue only after business decisions or when Windows/live-environment access is available.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Targeted backend tests | `cd backend && ./node_modules/.bin/jest src/modules/inventory/inventory.service.spec.ts src/modules/inventory/storage-classification.util.spec.ts src/modules/inventory/dto/inventory-payload.dto.spec.ts --runInBand` | 3 suites passed; 66 tests passed |
| Backend type-check | `cd backend && ./node_modules/.bin/tsc --noEmit` | Exit 0 |
| Full backend suite | `cd backend && npm test -- --runInBand` | 41 suites passed, 2 skipped; 416 tests passed, 2 skipped |
| Backend build | `cd backend && npm run build` | Exit 0 |
| Agent rules | `dotnet run --project agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj` | 73/73 checks passed |
| Windows Agent project build | `dotnet build agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj --no-restore` | Succeeded, 0 warnings, 0 errors; not MSI packaging |
| Frontend storage tests | `cd frontend && node --experimental-strip-types --test tests/storageLabels.test.ts` | 14 passed, 0 failed |
| Frontend build/type-check | `cd frontend && npm run build` | Exit 0; `tsc` and Vite production build passed |
| Diff whitespace check | `git diff --check` | Reports four existing trailing blank lines in unrelated files; see remediation report. No unrelated file was edited to silence it. |

### 12. Tests not executed
- No live DB/migration validation; no migrations applied.
- No Windows hardware or older-Windows fallback run; no real HDD/SATA SSD/NVMe/RAID/virtual/USB matrix.
- No live Agent-to-backend partial/failed snapshot integration test.
- No live multi-account RBAC test; no browser visual walkthrough or downloaded CSV/Excel check.
- External API consumers of nullable `freeSpaceGb` are unknown.

### 13. Known issues and blockers
- Business sign-off required before changing ADMIN fleet scope or `freeSpaceGb` nullability.
- Current behavior, permission defaults, serialization/frontend/CSV behavior, and unknown external-consumer risk are detailed in `PHYSICAL_STORAGE_REMEDIATION_REPORT.md`.
- Real-world hardware classification and deployed database migration state remain unverified.

### 14. Security and compatibility considerations
- Auth/RBAC impact: no grants or roles changed; existing `inventory.devices.view_all` remains the only all-devices bypass. Live effective grants are not verified.
- Agent security: no enrollment, credential, TLS, update, signing, or service protection changes.
- Secrets: none created, read, or modified for this task.
- Compatibility: no payload field names, API routes, response fields, or CSV format changed. Existing broad worktree changes were preserved.
- Data safety: no data rewrite; partial/failed snapshots remain non-replacing; migrations were not applied.

### 15. Important technical decisions
- D-25: never infer physical identity from an OS-disk relationship; preserve separate observations and require explicit physical capacity provenance. Alternatives based on number/capacity/bus/RAID were rejected because they do not prove identity. Recorded in `DECISIONS.md`.
- Finding 6 remains blocked pending explicit product-owner approval.

### 16. Next recommended steps
1. Obtain product-owner decision for ADMIN-wide access and the nullable free-space API contract.
2. Verify effective permission rows and endpoint behavior in a controlled live environment.
3. Run the documented Windows hardware matrix and live inventory ingestion checks before claiming device-level hardware validation.
4. Review the current worktree with the next task owner; do not clean, stage, or revert this shared work.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment.
- [x] No commit.
- [x] No push.
- [x] No container rebuild/recreate.
- [x] No signing key, certificate, or production secret touched.
- [x] No MSI build, sign, or release.
- [x] No stage, reset, clean, stash, or branch switch.

## Agent release upload signing-key parsing fix (2027-01-01)

### 1. Task title and objective
- Title: Agent release upload signing-key parsing fix
- Objective: Diagnose and fix the upload error “The configured signing key or detached signature is invalid.”
- Requested by: project owner | Assistant: GitHub Copilot

### 2. Current phase
Handover
Backend parser compatibility and regression tests are implemented; approval is not needed for this format-only compatibility fix.

### 3. Scope and acceptance criteria
- In scope: signing public-key decoding for Agent release uploads; clear key-vs-signature error distinction; tests and Agent update documentation.
- Out of scope: signing-key rotation, changing configured key material, MSI rebuild/sign/release, deployment.
- Acceptance criteria: accept configured RSA public PEM, base64-encoded public PEM, and base64-encoded RSA SPKI DER; reject private keys and malformed keys; preserve RSA/SHA-256 signature verification.
- Must not change: signing keys/secrets, upload route/API contract, release verification guarantees, or existing worktree changes.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `LATEST_HANDOVER.md`, `WINDOWS_AGENT.md`, `SECURITY_AUDIT.md`.
- `backend/src/modules/windows-agent/windows-agent.service.ts`, its service spec, management controller, frontend update form, `agent/build-agent.ps1`, `docker-compose.yml`, `docs/SETUP.md`, and `docs/CI-CD.md`.
- Current Git status was inspected; worktree was already broadly dirty. No pre-existing changes were reverted.

### 5. Files created
- None.
- Migrations: none.

### 6. Files modified
- `backend/src/modules/windows-agent/windows-agent.service.ts` — parses strict Base64 PEM or SPKI DER as well as direct PEM; rejects private/non-RSA keys; reports configured-key parsing separately from detached-signature failure.
- `backend/src/modules/windows-agent/windows-agent.service.spec.ts` — tests DER, documented Base64 PEM, malformed-key error, and private-key rejection alongside existing signature verification tests.
- `docs/ai-context/WINDOWS_AGENT.md` — documents accepted public-key encodings and error distinction.
- `docs/ai-context/LATEST_HANDOVER.md` — this handover.

### 7. Implementation details
- Backend: only the `AGENT_UPDATE_PUBLIC_KEY` parsing path changed. MSI signature verification remains RSA PKCS#1 v1.5 / SHA-256 over exact package bytes.
- Frontend: unchanged; it continues to upload the `.sig.txt` file contents as before.
- Agent/MSI: unchanged; no build, signing, packaging, or release occurred.
- Database: unchanged.
- Docs: describes accepted encodings; setup still recommends Base64-encoded PEM.
- Diagnosis: a sanitized, non-secret format check of the local `.env` value showed that its Base64-decoded contents are valid RSA SPKI DER, not PEM. The previous backend code interpreted all non-PEM settings as Base64-encoded PEM, causing a key parser exception before it could validate the uploaded signature. No key bytes or fingerprints were recorded.

### 8. Completed work
- [x] Added strict public-key parser supporting the configured DER form and documented PEM forms.
- [x] Rejected private-key material and non-RSA keys.
- [x] Distinguished configured-key parse errors from invalid detached signatures.
- [x] Added regression tests and updated Agent update documentation.

### 9. Incomplete work
- [ ] Re-upload the user's actual MSI and detached signature against the running backend to confirm the package/signature pair matches.
- [ ] If upload now reports `MSI signature verification failed`, confirm the signature was generated from the exact MSI bytes using the private key corresponding to the configured public key; the embedded Agent public key must match too.

### 10. Exact stopping point
Source, tests, and docs are updated. The pre-existing local environment key value was not changed. The actual MSI and signature were not available, so end-to-end publishing has not been attempted.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Release service tests | `cd backend && ./node_modules/.bin/jest src/modules/windows-agent/windows-agent.service.spec.ts --runInBand` | 1 suite passed, 40 tests passed, including PEM/DER formats and private-key rejection |
| Backend type-check | `cd backend && ./node_modules/.bin/tsc --noEmit` | Exit 0 |
| Backend build | `cd backend && npm run build` | Exit 0 |
| Config format diagnostic | Sanitized Node check of local `.env`; output contained only source, configured status, encoded length, parser result and key type | Valid RSA SPKI DER; old backend PEM parser rejected it |

### 12. Tests not executed
- Rerun service test suite after the last added base64-PEM test.
- Actual MSI upload with corresponding `.sig.txt`; no MSI/signature pair was supplied.
- Agent runtime verification of the released MSI.

### 13. Known issues and blockers
- Publishing still requires the uploaded signature to match the exact MSI and the configured public key.
- No production container configuration or environment was inspected; the local `.env` format observation is local-only.
- Historical C-01 signing-key exposure remains unresolved; this task did not inspect, rotate, or use any private key.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: signature verification requirements unchanged; parser accepts only RSA public key encodings and rejects private keys.
- Secrets: no private key, credential, or secret was read, modified, or emitted. Configured public key material was not displayed.
- Compatibility: no API, route, payload, field name, or release signature contract changed. Older PEM/base64-PEM configurations remain accepted.
- Data safety: no DB or release artifact was modified.

### 15. Important technical decisions
- Accept Base64 SPKI DER as a public-key encoding in addition to the documented Base64 PEM because the local configuration is DER; retain RSA-only verification and strict Base64 validation. This avoids changing local or production configuration.

### 16. Next recommended steps
1. Rerun `cd backend && ./node_modules/.bin/jest src/modules/windows-agent/windows-agent.service.spec.ts --runInBand`.
2. Deploy/restart the backend only through the approved deployment process, then retry with the exact MSI/signature pair.
3. If the error changes to signature verification failure, verify key-pair correspondence and regenerate the `.sig.txt` from the exact final MSI bytes without sharing the private key.

### 17. Explicit actions not performed
- [x] No signing key or configuration value changed.
- [x] No MSI built, signed, uploaded, or released.
- [x] No deployment, commit, push, stage, reset, clean, stash, or branch switch.
- [x] No migration or database operation.

## Agent update stalled at device check-in (2027-01-01)

### 1. Task title and objective
- Title: Agent 5.3.0 → 5.5.0 update lifecycle investigation.
- Objective: explain the reported 3.1.0/5.5.0 mismatch, trace update delivery and audit events, assess old-Agent signing trust, and stop before implementing fixes.
- Requested by: project owner | Assistant: GitHub Copilot.

### 2. Current phase
Investigation / Documentation / Handover.
Source investigation and report are complete; production evidence is still required to identify STL-IT02's exact update stage.

### 3. Scope and acceptance criteria
- In scope: screen field mapping, release targeting, Agent polling/install flow, update status transitions, Activity & Audit log generation/visibility, signing trust, regression-test recommendations.
- Out of scope: code fixes, production queries/changes, release/target manipulation, deployment, MSI build/sign/release.
- Acceptance criteria: a detailed evidence-backed report, explicit production-verification gaps, and no implementation before owner approval.
- Must not change: API contracts, routes, fields, permissions, update behavior, signing configuration, production data.

### 4. Files inspected
- `backend/src/modules/windows-agent/windows-agent.service.ts` — publication, targeting, heartbeat, latest release, update-status, timeout behavior.
- `backend/src/modules/windows-agent/windows-agent-management.controller.ts` and `windows-agent.controller.ts` — management and Agent release routes.
- `backend/src/modules/logs/logs.service.ts` and `logs.controller.ts` — persisted event shape, list query, access scope.
- `frontend/src/pages/SystemLogs.tsx`, `WindowsAgentUpdates.tsx`, `ReportsCenter.tsx` — status source, derived state, refresh and report filters.
- `agent/ITAM.WindowsAgent/AgentWorker.cs`, `AgentConfiguration.cs`, `agent/build-agent.ps1` — polling, verification, MSI execution, key loading.
- `backend/src/modules/windows-agent/windows-agent.service.spec.ts` — existing mocked tests for targeted releases and signature rejection.
- Documentation read: `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `LATEST_HANDOVER.md`, `WINDOWS_AGENT.md`, `AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md`, `SECURITY_AUDIT.md`, `AUTHORIZATION_AND_RBAC.md`, `DOCUMENTATION_CONSISTENCY_AUDIT.md`, `DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`, and `AI_TASK_HANDOVER_TEMPLATE.md`.

### 5. Files created
- `docs/ai-context/AGENT_UPDATE_STALLED_LIFECYCLE_INVESTIGATION.md` — detailed source findings, evidence limits, test/production checks, and remediation order.

### 6. Files modified
- `docs/ai-context/README.md` — indexed the new investigation report.
- `docs/ai-context/LATEST_HANDOVER.md` — appended this task handover.

### 7. Implementation details
- Backend: unchanged. Source shows no durable update-job row; release targets and Agent progress use existing records.
- Frontend: unchanged. Agent Update Status reads stored Agent status; Installation Status compares it to latest release and derives “Waiting for device check-in” when targets differ.
- Agent: unchanged. Heartbeats are one minute; update checks are startup/hourly or requested. Signature verification uses the public PEM installed beside the Agent.
- Database: unchanged. No migration created or applied.
- Docs: detailed lifecycle investigation added and indexed.

### 8. Completed work
- [x] Distinguished stored Agent target/status from current published release.
- [x] Traced update lifecycle and status transitions through source.
- [x] Identified lifecycle audit-event generation gaps and endpoint-based filtering.
- [x] Documented why recent heartbeats and ten-second UI refreshes do not prove update polling or delivery.
- [x] Ran targeted Windows Agent service tests: 1 suite / 40 tests passed.

### 9. Incomplete work
- [ ] Determine STL-IT02's exact lifecycle stage using read-only production rows, server request logs, and existing device/MSI logs.
- [ ] Confirm release target mode/approval and deployed 5.3.0 public-key compatibility.
- [ ] Implement nothing until explicit approval.

### 10. Exact stopping point
The investigation report is saved at `docs/ai-context/AGENT_UPDATE_STALLED_LIFECYCLE_INVESTIGATION.md`. No source code was modified for this investigation. The last stage supported by the supplied screen values is a recent heartbeat/last-seen; update polling, package delivery, installation, and 5.5.0 heartbeat are not established.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Targeted backend tests | `cd backend && ./node_modules/.bin/jest src/modules/windows-agent/windows-agent.service.spec.ts --runInBand` | 1 suite passed; 40 tests passed |
| Initial incorrect-root test invocation | `npx jest src/modules/windows-agent/windows-agent.service.spec.ts --runInBand` | Failed because no Jest config exists at repository root; rerun from backend succeeded |
| Build/type-check | Not run | Investigation-only; no code change |

### 12. Tests not executed
- No frontend test, full backend suite, build, or type-check was run.
- No production database/API/log query, Agent 5.3.0 device check, signature comparison, or Windows MSI-log inspection.
- No live Windows update or hardware verification.

### 13. Known issues and blockers
- Source confirms the UI's waiting label is a derived mismatch, not delivery evidence.
- The production target mode, approval state, Agent fields/timestamps, request history, and persisted logs are unavailable in this investigation.
- Event generation is absent for publish, assignment, package download, and verification as distinct lifecycle events.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none; permissions and service scoping were not changed.
- Agent security: no trust or update behavior changed; 5.3.0/5.5.0 key correspondence is **Not Verified**.
- Secrets: no key material, credentials, or `.env` values were read or emitted.
- Compatibility: no endpoint, payload, field name, status contract, or existing Agent compatibility behavior changed.
- Data safety: no production database access or mutation; existing dirty/untracked work was preserved.

### 15. Important technical decisions
- Keep the finding at “screen data-source mismatch confirmed; exact device failure stage unverified” rather than infer delivery from a label or heartbeat.
- No architectural/business decision was made; no entry in `DECISIONS.md` is warranted.

### 16. Next recommended steps
1. Perform the report's read-only production evidence checklist before changing assignments or requesting a check.
2. Correlate release `targetAll`/`approvedAt`, Agent status timestamps, `ApplicationLog`, and authenticated request logs.
3. Confirm deployed public-key correspondence through approved public-key fingerprint comparison; do not expose or rotate a key without owner approval.
4. Return with evidence and obtain explicit approval before implementing lifecycle logging, status clarity, or polling changes.

### 17. Explicit actions not performed
- [x] No database query or migration was run.
- [x] No production/staging deployment or configuration change.
- [x] No update request, assignment change, retry, reset, or forced update.
- [x] No MSI build, signing, release, or installation.
- [x] No signing key, certificate, credential, or secret touched.
- [x] No commit, push, stage, reset, clean, stash, or branch switch.

## Physical Storage Duplication and Automatic Agent Update Checks (2027-01-01)

### 1. Task title and objective
- Title: De-duplicate physical storage inventory and stagger automatic update checks
- Objective: Stop duplicate OS/physical disk and volume rows when Windows exposes reliable identity, keep association labels consistent, and make Agent update discovery automatic without adding polling traffic.
- Requested by: Project owner | Assistant: Copilot SDK

### 2. Current phase
Handover
Implementation and source-level validation are complete; Windows hardware verification remains pending.

### 3. Scope and acceptance criteria
- In scope: Agent storage identity/correlation, volume de-duplication, association consistency, recurring update-check scheduling, targeted tests, and documentation.
- Out of scope: API/DB schema, RBAC, routes, release assignments, production operations, and MSI build/sign/release.
- Acceptance criteria: Merge only exact unique one-to-one Windows storage identities; preserve unproven observations; never use capacity/name/bus/disk number/RAID as correlation; keep PARTIAL/FAILED replacement safety; hourly checks remain automatic and become phase-staggered.
- Must not change: API contracts, routes, field names, permissions, schema/migrations, signing configuration, production behavior or data.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md`, `docs/ai-context/PHYSICAL_STORAGE_REMEDIATION_REPORT.md`, `docs/ai-context/WINDOWS_AGENT.md`, `docs/ai-context/DECISIONS.md` — project workflow and existing storage/update decisions.
- `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs`, `StorageCollectionRules.cs`, `PhysicalStorageClassifier.cs`, `AgentWorker.cs` — current collector, associations, and update cadence.
- `agent/ITAM.StorageRules.Checks/Program.cs` and `.csproj` — rule regression harness.
- `backend/src/modules/inventory/inventory.service.spec.ts`, `storage-classification.util.spec.ts` — PARTIAL/FAILED retention tests.
- `frontend/src/lib/storageLabels.ts`, `frontend/tests/storageLabels.test.ts`, `frontend/src/pages/DeviceDetail.tsx` — diskless volume display and existing labels.
- `docs/ai-context/AI_TASK_HANDOVER_TEMPLATE.md`, `docs/ai-context/README.md` — required handover and report index.

### 5. Files created
- `agent/ITAM.WindowsAgent/AgentUpdateScheduleRules.cs` — deterministic per-device check phase calculation.
- `docs/ai-context/PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md` — detailed remediation and verification report.
- No migration created.

### 6. Files modified
- `agent/ITAM.WindowsAgent/StorageCollectionRules.cs` — canonical volume key, identity-conflict tracking, exact unique-ID merge.
- `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs` — consumes `UniqueId` evidence and marks missing/conflicting volume identities partial.
- `agent/ITAM.WindowsAgent/AgentWorker.cs` — keeps startup/hourly checks but schedules recurring checks at a stable hourly phase.
- `agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj`, `Program.cs` — includes and tests the production rules.
- `frontend/src/lib/storageLabels.ts`, `frontend/tests/storageLabels.test.ts` — prevent stale `LINKED` on a row with no disk and add regression coverage.
- `docs/ai-context/WINDOWS_AGENT.md`, `DECISIONS.md`, `PHYSICAL_STORAGE_REMEDIATION_REPORT.md`, `README.md`, `LATEST_HANDOVER.md` — update current behavior, decision, index, and evidence.

### 7. Implementation details
- Backend: unchanged. Existing inventory persistence replaces storage rows only for `COMPLETE`; the targeted persistence tests passed.
- Frontend: device-level rows with no disk cannot be labeled `LINKED`; other statuses remain intact. No visual browser session was available.
- Agent: exact non-empty `MSFT_StorageObject.UniqueId` matching is required, with exactly one occurrence in both the OS-disk and physical-disk results. Volume keys prefer `UniqueId`, then drive letter, then `ObjectId`/query path. Conflicting drive letter/capacity observations are left unassociated and make the collection `PARTIAL`. Recurring update checks remain hourly and use deterministic SHA-256 phase by machine name.
- Database: schema and existing migrations unchanged; no migration or database operation run.
- Docs: detailed report and module/decision/handover updates written.

### 8. Completed work
- [x] Added conservative one-to-one unique-ID disk correlation and retained unproven rows separately.
- [x] Fixed duplicate volume identity between enumerated and partition-associated query paths.
- [x] Prevented missing/conflicting volume identities from producing a disk association or replacing complete inventory.
- [x] Fixed diskless frontend rows showing `LINKED`.
- [x] Added stable hourly phase staggering without increasing check frequency.
- [x] Added targeted regression tests and updated documentation.

### 9. Incomplete work
- [ ] Verify actual `MSFT_Disk.UniqueId` and `MSFT_PhysicalDisk.UniqueId` values on the reported Windows device.
- [ ] Run the hardware matrix and visually verify Device Detail after a successful complete inventory.
- [ ] Observe update-check request distribution on a real fleet; startup checks remain immediate and may coincide during a coordinated restart.

### 10. Exact stopping point
Implementation, documentation, tests, and Agent/frontend builds are complete. No command remains running. The implementation report is `docs/ai-context/PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md`; no production device or database was queried or changed.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Agent storage/update rules | `dotnet run --project agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj` | 110/110 passed |
| Agent project build | `dotnet build agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj -p:EnableWindowsTargeting=true` | Passed; 0 warnings, 0 errors; no MSI |
| Focused frontend helper | `cd frontend && node --test tests/storageLabels.test.ts` | 15 passed, 0 failed |
| All frontend helpers | `cd frontend && node --test tests/*.test.ts` | 48 passed, 0 failed |
| Frontend type-check/build | `cd frontend && npm run build` | TypeScript and Vite production build passed |
| Backend inventory/storage tests | `cd backend && npx jest src/modules/inventory/inventory.service.spec.ts src/modules/inventory/storage-classification.util.spec.ts --runInBand` | 2 suites passed; 64 tests passed |

### 12. Tests not executed
- No WMI/Windows hardware integration test; no HDD, SATA SSD, NVMe, RAID, virtual, Storage Spaces, or USB test device.
- No full backend suite, full Agent installer/MSI build, or install/self-update test.
- No authenticated browser visual test.
- No production/staging request telemetry or database verification.

### 13. Known issues and blockers
- If Windows does not provide the same unique ID in both query results, the OS and physical rows intentionally remain separate rather than risking a false merge.
- Existing duplicate rows remain until a new `COMPLETE` Agent snapshot replaces them; PARTIAL/FAILED snapshots preserve old rows.
- A synchronized fleet restart can still make startup checks coincide; the recurring hourly checks are staggered.
- Real hardware evidence is needed to confirm that the reported device exposes correlatable IDs and that its volumes are emitted once.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: no trust, signing, release assignment, or endpoint behavior changed.
- Secrets: none read, changed, or emitted.
- Compatibility: no endpoint, payload field name, status contract, or schema changed; checks remain automatic hourly and manual/admin triggers remain available.
- Data safety: no data rewrite; only successful COMPLETE snapshots can replace prior storage inventory.

### 15. Important technical decisions
- Use exact, unique `MSFT_StorageObject.UniqueId` as the only OS/physical merge evidence. Do not correlate by disk number, capacity, model, bus, RAID, or virtualization.
- Retain ambiguous/unassociated records when identity cannot be proven; an uncertain merge is more harmful than two visible records.
- Keep hourly update-check volume unchanged and distribute recurring checks deterministically across the hour.
- Decision recorded in `docs/ai-context/DECISIONS.md` D-25.

### 16. Next recommended steps
1. On the reported Windows device, capture only non-sensitive WMI fields `MSFT_Disk.UniqueId`, `MSFT_Disk.Number`, `MSFT_PhysicalDisk.UniqueId`, volume `UniqueId`, `ObjectId`, drive letter, and association results.
2. Verify a successful `COMPLETE` inventory replaces its old duplicate storage rows; do not force or run this against production without the normal operational approval.
3. Exercise the hardware matrix and confirm the hourly request-phase distribution before claiming fleet-level load behavior.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment or configuration change.
- [x] No commit, push, or staging.
- [x] No MSI build, signing, packaging, release, or installation.
- [x] No signing key, certificate, credential, or secret touched.
- [x] No production update request, assignment change, retry, reset, or force-update.
- [x] No reset, clean, stash, or branch switch.

## IPv6 hidden in Workspace (2027-01-01)

### 1. Task title and objective
- Title: Hide IPv6 addresses in Workspace
- Objective: Show IPv4 only in device, Agent, and linked-asset views, including device CSV export, while retaining collected/stored addresses and API behavior.
- Requested by: project owner | Assistant: GitHub Copilot

### 2. Current phase
Handover
Implementation and source/build validation are complete; visual browser verification was not performed.

### 3. Scope and acceptance criteria
- In scope: shared frontend IPv4 display filtering for inventory, device detail, Windows Agents (including search), linked assets, and device CSV.
- Out of scope: Agent collection, Backend storage, API payloads, database, production configuration.
- Acceptance criteria: only valid IPv4 addresses are presented in those Workspace surfaces; records without IPv4 display the existing empty marker.
- Must not change: API contracts, routes, field names, roles/permissions, data collection/storage, filters other than hiding IPv6 from Agent search results, non-IP export columns.

### 4. Files inspected
- `AGENTS.md` — repository rules and safety constraints.
- `docs/ai-context/AI_COLLABORATION_GUIDE.md` — task lifecycle and validation directions.
- `docs/ai-context/LATEST_HANDOVER.md` — prior worktree and handover state.
- `.github/skills/itam-ui-standards/SKILL.md` — Arabic RTL/UI constraints, exports and validation.
- `.github/skills/speed-engineer/SKILL.md` — list/performance guardrails for this frontend change.
- `frontend/src/pages/DeviceList.tsx`, `DeviceDetail.tsx`, `WindowsAgents.tsx`, `AssetDetail.tsx` — existing IP display/search/export surfaces.
- `frontend/package.json`, `frontend/tsconfig.json` — available scripts and TypeScript setup.

### 5. Files created
- `frontend/src/lib/ipAddressDisplay.ts` — shared valid-IPv4 filter.
- `frontend/tests/ipAddressDisplay.test.ts` — helper regression tests.
- No migration created.

### 6. Files modified
- `frontend/src/pages/DeviceList.tsx` — filter IPv6 from the table and IP column in CSV.
- `frontend/src/pages/DeviceDetail.tsx` — filter IPv6 from the device detail IP field.
- `frontend/src/pages/WindowsAgents.tsx` — filter IPv6 from display and text search.
- `frontend/src/pages/AssetDetail.tsx` — filter IPv6 from the linked-device IP field.
- `docs/ai-context/LATEST_HANDOVER.md` — appended this handover; file was already untracked and was preserved.

### 7. Implementation details
- Backend: unchanged.
- Frontend: centralized filtering accepts four decimal octets in range 0–255; reused on all identified IP display surfaces and Agent search.
- Agent: unchanged; address collection behavior remains the same.
- Database: schema and migrations unchanged.
- Docs: latest handover appended.

### 8. Completed work
- [x] IPv6 hidden in device list/detail, Agent list, and linked asset detail.
- [x] Device CSV exports IPv4 only for its IP-address column; remaining CSV columns are unchanged.
- [x] Agent search does not match hidden IPv6 values.
- [x] Tests cover IPv4 retention, IPv6 rejection, malformed values, trimming, and empty/missing arrays.

### 9. Incomplete work
- [ ] Authenticated browser/manual visual verification on the four Workspace surfaces.

### 10. Exact stopping point
Changes are written to the helper, four frontend pages, the new helper test, and this handover. The initial validation attempt used the repository root as the command directory and failed to locate frontend files; commands were rerun from `frontend/` and passed. No other changes were made for this task.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Targeted helper tests | `cd frontend && node --test tests/ipAddressDisplay.test.ts` | Exit 0; 3 passed, 0 failed |
| All frontend helper tests | `cd frontend && node --test tests/*.test.ts` | Exit 0; 51 passed, 0 failed |
| Type-check + production build | `cd frontend && npm run build` | Exit 0; TypeScript check succeeded and Vite production build completed in 6.25s |
| Visual browser check | None | Not performed |

### 12. Tests not executed
- ESLint was not run; the repository handover documents an existing ESLint flat-config issue.
- Browser/UI behavior was not verified visually because no authenticated browser session was used.

### 13. Known issues and blockers
- IPv6 remains present in underlying device/Agent data and API responses by design; this is a display-only Workspace change.
- No known implementation blocker.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: no enrollment, credential, trust, signing, or update behavior changed.
- Secrets: none read or changed.
- Compatibility: API and backend payloads are unchanged; UI search intentionally excludes IPv6 values that are no longer displayed.
- Data safety: no database writes or data transformations.

### 15. Important technical decisions
- Filter at the frontend presentation boundary rather than changing Agent or Backend collection, preserving existing stored data and API compatibility.
- Apply the same helper to CSV so the Workspace export matches the visible address policy.

### 16. Next recommended steps
1. Sign in to Workspace and visually verify device inventory, device details, Windows Agents, linked asset details, and downloaded device CSV.
2. Keep the existing Agent/API address collection unchanged unless the owner later requests server-side suppression.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment or configuration change.
- [x] No commit, push, or staging.
- [x] No container rebuild/recreate.
- [x] No signing key, certificate, credential, or secret touched.
- [x] No reset, clean, stash, or branch switch.

## Show only linked storage volumes in device detail (2027-01-01)

### 1. Task title and objective
- Title: Hide duplicate unlinked volume rows in device detail
- Objective: Show only the three volume rows linked to the SanDisk disk, not additional device-level unlinked copies.
- Requested by: project owner | Assistant: GitHub Copilot

### 2. Current phase
Handover
Implementation and frontend verification are complete; no deployment was performed.

### 3. Scope and acceptance criteria
- In scope: device detail Volumes / Partitions table presentation.
- Out of scope: Agent collector, Backend persistence, API responses, database contents, inventory list and exports.
- Acceptance criteria: only volumes nested under a disk are displayed; explicitly ambiguous/unassociated nested rows are excluded; three valid partitions of the physical disk remain separate.
- Must not change: API contracts, schema, routes, permissions, physical disk capacity calculations, or persisted volume records.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md` — repository workflow and prior worktree state.
- `.github/skills/itam-ui-standards/SKILL.md`, `.github/skills/speed-engineer/SKILL.md` — UI/list requirements.
- `docs/ai-context/README.md`, `WINDOWS_AGENT.md`, `PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md`, `PHYSICAL_STORAGE_REMEDIATION_REPORT.md` — relevant module and storage behavior.
- `frontend/src/pages/DeviceDetail.tsx`, `frontend/src/lib/storageLabels.ts`, `frontend/tests/storageLabels.test.ts` — current volume row source and tests.
- `backend/src/modules/inventory/inventory.service.ts`, `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs` — confirm linked and device-level volumes are separate persisted/API paths; no data-path change made.

### 5. Files created
- None.
- No migration created.

### 6. Files modified
- `frontend/src/lib/storageLabels.ts` — added `linkedStorageVolumeRows`, which returns volumes nested under a disk, excludes explicitly ambiguous/unassociated rows, and treats legacy nested rows as linked by their parent relation.
- `frontend/src/pages/DeviceDetail.tsx` — the volume table now uses only disk-linked rows; the duplicate standalone device-level observations are not rendered there.
- `frontend/tests/storageLabels.test.ts` — added regressions for three linked partitions and for excluding explicit ambiguous/unassociated nested rows.
- `docs/ai-context/LATEST_HANDOVER.md` — appended this handover.

### 7. Implementation details
- Backend: unchanged. Device-level unlinked volumes remain in the database and API.
- Frontend: only the device detail Volumes / Partitions table is scoped to nested disk-linked volumes; physical capacity and volume capacity remain separate.
- Agent: unchanged.
- Database: schema and data unchanged.
- Docs: handover appended.

### 8. Completed work
- [x] Device detail shows the three linked SanDisk volume rows without the additional unlinked copies.
- [x] Separate partitions remain separate rows.
- [x] Explicit AMBIGUOUS/UNASSOCIATED nested volume records are not presented as linked.
- [x] Regression tests added and frontend build completed.

### 9. Incomplete work
- [ ] Visual verification against an authenticated Workspace session.
- [ ] Deploy/rebuild the frontend hosting image through the normal approved process before expecting the behavior in an already running environment.

### 10. Exact stopping point
The helper, Device Detail call site, regression tests, and handover are written. No Agent, backend, database, or runtime changes were made. The app build and tests completed successfully; no deployment was attempted.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Focused storage helper tests | `cd frontend && node --test tests/storageLabels.test.ts` | Exit 0; 17 passed, 0 failed |
| All frontend helpers | `cd frontend && node --test tests/*.test.ts` | Exit 0; 53 passed, 0 failed |
| Frontend type-check | `cd frontend && npx tsc --noEmit` | Exit 0 |
| Frontend type-check + production build | `cd frontend && npm run build` | Exit 0; Vite production build completed in 6.11s |
| Browser visual verification | None | Not performed |

### 12. Tests not executed
- No authenticated browser inspection.
- No Windows hardware or Agent collection test; the data collector was not changed.
- No Backend test; no backend behavior was changed.

### 13. Known issues and blockers
- Legitimate unassociated/ambiguous volumes will no longer be visible in this specific device-detail table; their stored records and API output remain intact.
- To observe the change in an existing deployed Workspace, the frontend must be rebuilt/redeployed through its normal release process. This task did not deploy.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: unchanged.
- Secrets: none read or modified; `.env` was not opened.
- Compatibility: API and database contracts unchanged.
- Data safety: no records deleted or modified.

### 15. Important technical decisions
- Use the disk relationship already present in the API to define the table rows; do not deduplicate using capacity, filesystem, free space, or other approximate volume identity.
- Keep unassociated records intact outside this presentation table, avoiding fabricated links or data deletion.

### 16. Next recommended steps
1. Rebuild/redeploy only the frontend using the repository's normal approved deployment process.
2. Verify Device Detail shows C: and the two system partitions once each, all under the SanDisk disk.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment or configuration change.
- [x] No commit, push, or staging.
- [x] No container rebuild/recreate.
- [x] No signing key, certificate, credential, or secret touched.
- [x] No reset, clean, stash, or branch switch.

## Hardware Inventory Excel (XLSX) Report (2027-01-01)

**Implemented (working tree, uncommitted; no migration, no deploy, no commit/push):**

- **New backend export:** `GET /api/v1/inventory/export/hardware-inventory.xlsx` (`inventory.controller.ts`) returns a real Excel workbook, registered before `:id`, with the same `@Permissions("inventory.export", "inventory.view", "inventory.devices.view")` as `GET /inventory/export`. The JSON/CSV export path and its response shape are unchanged.
- **Dependency-free XLSX writer:** `backend/src/common/xlsx/xlsx-writer.ts` builds the OOXML package (`[Content_Types].xml`, rels, `workbook.xml`, `styles.xml`, `worksheets/sheet1.xml`, docProps) and the ZIP container with `node:zlib` + CRC32. No new dependency (`exceljs`/`xlsx` were deliberately not installed).
- **Report content:** `backend/src/modules/inventory/hardware-inventory.util.ts` (7 columns: اسم الجهاز / الشاشة / SSD / HDD / RAM / Motherboard / Processor) — SSD/HDD list only `capacitySource = PHYSICAL_DEVICE` byte capacities (never volume/partition/OS-disk capacity), `UNKNOWN` technology excluded, each physical disk listed once (serial → OS disk number → row id), bytes formatted as decimal GB/TB, RAM total only, OEM placeholder motherboard models dropped, processor = model + base clock, `—` for missing values. `hardware-inventory.workbook.ts` adds the header band (title, optional company, branch, timestamp, device count), a `Disks` group band above the real sortable header row, autofilter, frozen header, RTL sheet, landscape fit-to-width, repeated print titles `$8:$9` and `&P / &N` footer, file name `Hardware_Inventory_YYYY-MM-DD.xlsx`.
- **Scope/filters:** `InventoryService.loadScopedExportDevices()` now holds the previously inline `exportDevices` query (identical rules) and is shared by both exports: same `deviceReadScope`, same branch narrowing/rejection, same `branch`/`softwareName`/`computerName` filters, batched 1000 rows per `findMany` with one `include` (no N+1).
- **Report Center:** `Export Excel (XLSX)` button in the Inventory & Agents tab (`InventoryAgentReport.tsx`, gated by `inventory.export`) + `inventoryApi.exportHardwareInventory` in `frontend/src/lib/api.ts`. No other Report Center layout change; the existing `Export CSV for Excel` on `/devices` is untouched.
- **Configuration:** optional `ITAM_COMPANY_NAME` (`.env.example`) fills the header company line; the system has no company-name setting in the database, so the line is omitted when unset.
- **Docs:** new [`HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`](./HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md), `MODULES.md` (inventory API + report rules), `README.md` index, this section.

**Verification run:**
- Backend `npx tsc --noEmit -p tsconfig.json` — passed (exit 0).
- `npx jest src/common/xlsx src/modules/inventory --runInBand` — new specs passed: `xlsx-writer.spec.ts` 7 tests, `hardware-inventory.util.spec.ts` 21 tests, `hardware-inventory.workbook.spec.ts` 3 tests, plus 6 new export tests in `inventory.service.spec.ts`.
- Real file: generated `Hardware_Inventory_2027-01-01.xlsx` (4 468 bytes); `python3 zipfile` integrity OK, all 8 parts well-formed XML, and LibreOffice (`soffice --headless --convert-to csv`) opened it and rendered every row including Arabic headers.
- Backend full suite `npx jest --runInBand` — 44 suites passed / 2 skipped; 452 tests passed / 2 skipped (exit 0).
- Frontend `npx tsc --noEmit` — passed (exit 0); `node --test tests/*.test.ts` — 54 passed (new `hardwareInventoryReport.test.ts`); `npm run build` — passed (exit 0, 5.67 s).

**Not run / not verified:** live API call against a running backend/PostgreSQL, browser click-through of the button, throughput at 10 000+ devices, production deployment. Report Center date-range filters intentionally do not apply (no device date dimension in that tab).

**Explicit non-actions:** no Prisma schema/model/migration change, no Agent collection change, no API-contract/RBAC/permission-key change, no dependency addition, no commit/push/stage/reset/stash/branch switch, no file deletions.

## Report Center Export Delivery Revalidation (2027-01-01)

### 1. Task title and objective
- Title: Report Center hardware export delivery-path fix
- Objective: Confirm the actual XLSX export flow, keep the old CSV export available beside it, and verify both through a browser.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover — source change and local browser verification completed; the current built frontend needs owner approval before it can be updated.

### 3. Scope and acceptance criteria
- In scope: Report Center Inventory & Agents CSV/XLSX buttons; shared legacy CSV builder; browser verification; deployment-boundary inspection.
- Out of scope: API/business logic, schema, authorization changes, production rebuild/deployment.
- Acceptance: XLSX calls the specified route and is a valid seven-column workbook; CSV remains the original Arabic 20-column CSV; both options are visibly distinct and authorized.
- Must not change: routes, request/response shapes, filters, RBAC, disk-content rules, or prior worktree edits.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/README.md`, `AI_COLLABORATION_GUIDE.md`, `LATEST_HANDOVER.md`, `AI_TASK_HANDOVER_TEMPLATE.md`
- `.github/copilot-instructions.md`, `.github/skills/itam-ui-standards/SKILL.md`, `.github/skills/speed-engineer/SKILL.md`
- `HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, frontend Report Center/report component, `DeviceList.tsx`, inventory API/controller/service, XLSX writer/workbook/util
- `docker-compose.yml`, `docker-compose.prod.yml`, `frontend/Dockerfile`, `.github/workflows/main.yaml`, `.github/workflows/deploy.yaml`

### 5. Files created
- `frontend/src/lib/exportDevicesCsv.ts` — shared 20-column CSV construction and download.
- `frontend/tests/exportDevicesCsv.test.ts` — CSV BOM, header count and escaping regression test.

### 6. Files modified
- `frontend/src/components/reports/InventoryAgentReport.tsx` — adds a distinct, permission-gated CSV action beside XLSX.
- `frontend/src/pages/DeviceList.tsx` — reuses the shared builder without changing its export request or behavior.
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md` — adds current browser/runtime evidence and deployment boundary.
- `docs/ai-context/LATEST_HANDOVER.md` — this handover and current snapshot.

### 7. Implementation details
- Backend: unchanged. XLSX uses `GET /api/v1/inventory/export/hardware-inventory.xlsx`; legacy CSV continues to use `GET /api/v1/inventory/export`.
- Frontend: both actions are shown in the Report Center Inventory & Agents tab and gated by `inventory.export`. XLSX remains `responseType: "blob"`; CSV JSON is converted to the legacy `text/csv;charset=utf-8` Blob with UTF-8 BOM.
- Agent: unchanged.
- Database: unchanged.
- Docs: implementation report and this handover updated.

### 8. Completed work
- [x] Traced the actual Report Center XLSX button to its API client, request, route, MIME, filename and downloaded bytes.
- [x] Parsed the actual XLSX ZIP/OOXML response: sheet name, seven required headers and a sample row were verified.
- [x] Added the old CSV action beside the XLSX action, without changing its endpoint, 20 columns, filters or permission gate.
- [x] Exercised both actions in the browser against the local backend; verified CSV MIME/BOM and XLSX MIME/extension.
- [x] Inspected Compose, frontend Dockerfile and CI/deployment workflow; after approval, rebuilt/recreated only the local Compose frontend service.

### 9. Incomplete work
- [ ] None for the approved local Compose scope. Production deployment was not requested or performed.

### 10. Exact stopping point
The frontend source and current local Compose image were updated after approval. `docker compose build frontend` and `docker compose up -d --no-deps frontend` completed successfully. Browser verification on port 5173 confirmed the two actions, CSV output and XLSX contents. Backend and production services were not changed.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Frontend type-check | `cd frontend && node_modules/.bin/tsc --noEmit` | Passed, exit 0 |
| Targeted helper tests | `cd frontend && node --test tests/exportDevicesCsv.test.ts tests/hardwareInventoryReport.test.ts` | 2 passed, 0 failed |
| All frontend helper tests | `cd frontend && node --test tests/*.test.ts` | 55 passed, 0 failed |
| Frontend image build | `docker compose build frontend` | Passed; Docker build ran `npm run build` (`tsc && vite build`) |
| Frontend service update | `docker compose up -d --no-deps frontend` | Passed; only `itam_frontend` recreated and started; named volumes left untouched |
| Browser XLSX (current Compose) | Clicked `تصدير Excel (XLSX)` | 200; correct XLSX MIME; `.xlsx` download; valid ZIP; seven headers; one sample data row |
| Browser CSV (current Compose) | Clicked Report Center CSV | `/inventory/export` 200 JSON; browser generated 20-column `text/csv;charset=utf-8`, filename `devices-by-branch.csv`, BOM bytes `EF BB BF` |
| Responsive UI | Browser widths 360 / 768 / 1280 px | Both actions visible at all widths; no horizontal document overflow |
| Diff whitespace | `git diff --check` on touched files | Passed |

### 12. Tests not executed
- Backend suite not rerun; backend code was unchanged and both existing endpoints were exercised in the browser.
- Production/staging browser verification and deployment were not performed; only the approved local Compose app was updated.

### 13. Known issues and blockers
- Local Compose now has both working actions. Any separate production/staging frontend image remains unchanged and was not verified or deployed.
- Repository-wide `git diff --check` reports trailing blank lines in five unrelated pre-existing modified files (`agent/Install-ITAMAgent-Gpo.ps1`, `backend/src/modules/inventory/inventory.service.spec.ts`, `backend/src/modules/tickets/tickets.service.spec.ts`, `backend/src/modules/windows-agent/windows-agent.guard.ts`, `frontend/src/lib/api.ts`). Task-touched tracked files passed the scoped diff check; unrelated whitespace was left untouched.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none; both buttons use the existing `inventory.export` UI gate and existing API authorization/scope.
- Agent security: none.
- Secrets: none read or modified.
- Compatibility: CSV route/shape/filters/20-column output preserved; XLSX route and response unchanged; pre-existing worktree edits preserved.
- Data safety: no DB operations, migration, or data writes.

### 15. Important technical decisions
- Extract the existing CSV generator into a shared utility rather than duplicating it, preserving the original 20 columns, escaping and BOM.
- No new backend route or dependency was needed.
- Do not rebuild the frontend service without explicit approval.

### 16. Next recommended steps
1. No further work is required for the approved local Compose scope.
2. If production/staging must receive this UI change, obtain separate deployment approval and update the frontend image only.
3. Keep the existing backend endpoint and authorization scope unchanged.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment or service modification.
- [x] No commit, push or staging.
- [x] Rebuilt and recreated only the local Compose `frontend` service after owner approval.
- [x] No signing key, certificate or secret touched.
- [x] No reset, clean, stash, checkout or branch switch.
- [x] No deletion of existing files.

## Report Center CSV Action Placement (2027-01-01)

### 1. Task title and objective
- Title: Keeping CSV export on automated device inventory
- Objective: Keep `Export CSV for Excel` on the automated device inventory page and remove its duplicate from the Report Center while retaining XLSX there.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover — source, local Compose frontend, documentation, build/tests, and browser placement checks are complete.

### 3. Scope and acceptance criteria
- In scope: Report Center action placement and related module/report documentation.
- Out of scope: API/backend behavior, CSV implementation, production/staging.
- Acceptance criteria: Report Center source has XLSX only; `/devices` keeps its existing CSV action, filters, permission checks and download format.
- Must not change: routes, request/response shapes, filters, RBAC, XLSX behavior, database, or pre-existing worktree edits.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/README.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md`, `docs/ai-context/AI_TASK_HANDOVER_TEMPLATE.md`
- `.github/copilot-instructions.md`, `.github/skills/itam-ui-standards/SKILL.md`, `.github/skills/speed-engineer/SKILL.md`
- `frontend/src/components/reports/InventoryAgentReport.tsx`, `frontend/src/pages/DeviceList.tsx`, `frontend/src/lib/exportDevicesCsv.ts`, `frontend/tests/exportDevicesCsv.test.ts`
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, `docs/ai-context/MODULES.md`

### 5. Files created
- None.

### 6. Files modified
- `frontend/src/components/reports/InventoryAgentReport.tsx` — removes the CSV button/handler while retaining the XLSX export and refresh action.
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md` — documents current placement and runtime verification.
- `docs/ai-context/MODULES.md` — describes XLSX in Reports and CSV on `/devices`.
- `docs/ai-context/LATEST_HANDOVER.md` — current snapshot and this handover.

### 7. Implementation details
- Backend: unchanged.
- Frontend: Report Center keeps the permission-gated XLSX action; `/devices` retains the CSV action and helper unchanged.
- Agent: unchanged.
- Database: unchanged.
- Docs: implementation report, module map, and handover updated.

### 8. Completed work
- [x] Removed the duplicate CSV action from Report Center source.
- [x] Preserved the device inventory CSV action and its existing helper, request, filters, permission scope, columns and BOM.
- [x] Preserved the Report Center XLSX action and permission gate.

### 9. Incomplete work
- None in the approved local Compose scope. Production/staging were not changed.

### 10. Exact stopping point
`InventoryAgentReport.tsx` now renders XLSX and refresh actions only. After owner approval, the local Compose `frontend` image was built and only that service was recreated. Browser checks at port 5173 confirmed the Report Center has XLSX only and `/devices` retains CSV.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Frontend build/type-check | `cd frontend && npm run build` | Passed; TypeScript and Vite production build completed |
| Frontend helper tests | `cd frontend && node --test tests/*.test.ts` | 55 passed, 0 failed |
| Local Compose image | `docker compose build frontend` | Passed; frontend image built successfully |
| Local Compose service | `docker compose up -d --no-deps frontend` | Passed; only `itam_frontend` recreated and started; volumes left untouched |
| Report Center visual check | Temporary Vite preview at `http://localhost:5174/reports?tab=inventory` | Rendered `تصدير Excel (XLSX)` and `تحديث`; no CSV action |
| Device inventory visual check | Temporary Vite preview at `http://localhost:5174/devices` | Rendered `تصدير CSV لبرنامج Excel` in the automated-device export section |
| Updated Compose browser check | `http://localhost:5173/reports?tab=inventory` and `http://localhost:5173/devices` | Report Center showed XLSX and Refresh only; `/devices` showed the CSV action |

### 12. Tests not executed
- No export was clicked in this placement-only follow-up; the CSV and XLSX handlers were not changed.
- No production/staging deployment or backend tests.

### 13. Known issues and blockers
- Production/staging frontend images remain unchanged and were not checked.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none; existing `inventory.export` gate remains for XLSX and CSV.
- Agent security: none.
- Secrets: none read or modified.
- Compatibility: API endpoints, response shapes, filters and CSV/XLSX formats remain unchanged.
- Data safety: no database operations or data writes.

### 15. Important technical decisions
- Kept the CSV export on `/devices` instead of deleting the feature; removed only its duplicate Report Center entry as explicitly requested.
- Rebuilt/recreated only the local Compose `frontend` service after explicit approval; no new dependencies or backend changes.

### 16. Next recommended steps
1. No further work is required for local Compose.
2. Do not update production/staging unless separately requested and approved.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment.
- [x] No commit, push or stage.
- [x] No signing key, certificate or secret touched.
- [x] No reset, clean, stash, checkout or branch switch.
- [x] No existing files deleted.

## Assigned Employee Name in Hardware Inventory XLSX (2027-01-01)

### 1. Task title and objective
- Title: Adding the assigned employee name to the Hardware Inventory XLSX
- Objective: Include the person assigned to each device in the exported hardware report.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover — implementation, backend/frontend validation and local browser verification complete; only the local frontend service was rebuilt/recreated after explicit approval.

### 3. Scope and acceptance criteria
- In scope: Add the assigned employee name to each XLSX device row, follow the assignment precedence used by the device inventory list, preserve filters and authorization scope, and update the Reports Center export description.
- Out of scope: API route/response format changes, database/schema changes, RBAC changes, production/staging rollout.
- Acceptance criteria: The real browser request returns an XLSX workbook containing the `الموظف المسؤول` column and values for assigned devices.
- Must not change: API route, existing permissions/scope, inventory storage behavior or unrelated worktree edits.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md`, `docs/ai-context/AI_TASK_HANDOVER_TEMPLATE.md`
- `.github/skills/itam-ui-standards/SKILL.md`, `.github/skills/speed-engineer/SKILL.md`
- `backend/src/modules/inventory/inventory.service.ts`, `inventory.controller.ts`, `hardware-inventory.util.ts`, `hardware-inventory.workbook.ts`, and their focused specs
- `backend/prisma/schema.prisma` — confirmed device owner and linked asset employee are distinct relations
- `frontend/src/pages/DeviceList.tsx`, `frontend/src/components/reports/InventoryAgentReport.tsx`
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, `docs/ai-context/MODULES.md`
- `docker-compose.yml`, `.github/workflows/deploy.yaml`, `docs/ai-context/INFRASTRUCTURE_AND_DEPLOYMENT.md`

### 5. Files created
- None.

### 6. Files modified
- `backend/src/modules/inventory/hardware-inventory.util.ts` — adds assigned-employee formatting and the eighth report column.
- `backend/src/modules/inventory/hardware-inventory.util.spec.ts` — tests owner-first and linked-asset fallback behavior.
- `backend/src/modules/inventory/hardware-inventory.workbook.ts` — inserts the employee column after device name and updates widths/group positioning.
- `backend/src/modules/inventory/hardware-inventory.workbook.spec.ts` — verifies the eight-column layout and assigned-name cell.
- `backend/src/modules/inventory/inventory.service.ts` — selects owner and linked-asset employee names only in the batched XLSX query; leaves the existing JSON export selection unchanged.
- `backend/src/modules/inventory/inventory.service.spec.ts` — verifies XLSX content/query selection and that the existing JSON export does not select assignment relations.
- `backend/src/modules/inventory/inventory.controller.ts` — updates the documented column count only.
- `frontend/src/components/reports/InventoryAgentReport.tsx` — updates the visible export description in Arabic and English.
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, `MODULES.md`, `LATEST_HANDOVER.md` — record the added column and evidence.

### 7. Implementation details
- Backend: The new column is `الموظف المسؤول`; it uses `Device.owner.fullName` first, then `Device.linkedAsset.employee.name`, and `—` when neither is available. Both relations are included in the existing batched XLSX query. The existing JSON export does not select or return these relations.
- Frontend: Updated the Reports Center export description. The button, API call and permission gate are unchanged.
- Agent: Unchanged.
- Database: Unchanged; no migration or schema edit.
- Docs: Updated the XLSX implementation report, inventory module summary and this handover.

### 8. Completed work
- [x] Added the assigned employee field to each workbook data row.
- [x] Kept account-owner-first and linked-asset-employee fallback consistent with `DeviceList`.
- [x] Preserved the existing route, filters, permissions, device scope and JSON export response shape.
- [x] Confirmed through the real local Reports Center browser flow that the response workbook contains the new header and six non-empty assigned-name cells; employee values were not recorded.
- [x] Rebuilt/recreated only the local `frontend` service after explicit approval; refreshed page showed the updated description and XLSX action still returned HTTP 200.

### 9. Incomplete work
- None for the approved local environment. Production/staging deployment was not requested or performed.

### 10. Exact stopping point
The local browser clicked the Reports Center XLSX action and received HTTP 200 from `/api/v1/inventory/export/hardware-inventory.xlsx`, with the XLSX MIME type and `Content-Disposition` filename `Hardware_Inventory_2027-01-01.xlsx`. The response body began with the ZIP signature `PK`; its worksheet was parsed in-browser and contained the `الموظف المسؤول` header plus six populated assigned-name cells. After explicit approval, only the local `frontend` image was rebuilt and the `frontend` service recreated; the refreshed Report Center displayed the updated description and the export still returned HTTP 200 with the expected MIME and filename. Backend was not restarted.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Backend type-check | `cd backend && npx tsc --noEmit -p tsconfig.json` | Passed, exit 0 |
| Focused backend and XLSX tests | `cd backend && npx jest src/modules/inventory/hardware-inventory.util.spec.ts src/modules/inventory/hardware-inventory.workbook.spec.ts src/modules/inventory/inventory.service.spec.ts src/common/xlsx --runInBand` | 4 suites passed; 65 tests passed |
| Frontend build/type-check | `cd frontend && npm run build` | Passed; `tsc` and Vite production build completed |
| Frontend helper tests | `cd frontend && node --test tests/*.test.ts` | 55 passed, 0 failed |
| Local frontend image/service | `docker compose build frontend && docker compose up -d --no-deps frontend` | Passed; only local `frontend` rebuilt/recreated after approval; data volumes were untouched |
| Browser export | Reports Center XLSX action, before and after the approved frontend update | HTTP 200; correct XLSX MIME; `.xlsx` attachment filename; response ZIP signature `PK`; parsed worksheet contained the assigned-name column and six populated assignment cells |

### 12. Tests not executed
- Full backend test suite was not rerun; focused inventory/XLSX coverage passed.
- No production/staging browser check or deployment was requested.

### 13. Known issues and blockers
- None for the approved local environment. Production/staging remains unchanged and unverified.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none; export permission and service-level scope remain unchanged.
- Agent security: none.
- Secrets: none created, read or modified.
- Compatibility: endpoint, filters, file format and filename unchanged; XLSX adds one column only; existing JSON export response shape unchanged.
- Data safety: no database operations or writes; existing worktree changes preserved.

### 15. Important technical decisions
- Assignment display mirrors the existing list: prefer `Device.owner.fullName`; fall back to `Device.linkedAsset.employee.name`; show `—` if neither is set. The export does not substitute a username/email for a missing person's name.
- Assignment relations are selected only for XLSX, preserving the existing JSON export query and output.

### 16. Next recommended steps
1. None for the approved local environment.
2. Do not deploy production/staging without separate explicit approval.

### 17. Explicit actions not performed
- [x] No migration applied to any database (`prisma migrate deploy` not run).
- [x] No production/staging deployment.
- [x] No commit, stage or push.
- [x] Only the local `frontend` service was rebuilt/recreated after explicit approval; backend was not restarted.
- [x] No signing key, certificate or secret touched.
- [x] No reset, clean, stash, checkout or branch switch.
- [x] No existing files deleted.

## Reports Center Inventory Export Uses CSV (2027-01-01)

### 1. Task title and objective
- Title: Matching Reports Center export to device inventory CSV
- Objective: Change the Inventory & Agents export button in Reports Center to download the same CSV export as automated device inventory, rather than XLSX.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover — source and documentation are updated, and build/tests passed; runtime update awaits approval.

### 3. Scope and acceptance criteria
- In scope: Reports Center Inventory & Agents export action and documentation.
- Out of scope: Backend/API contract, database, XLSX workbook implementation, production/staging.
- Acceptance criteria: Reports Center button says `تصدير CSV لبرنامج Excel` and calls the existing JSON inventory export followed by the shared CSV download helper; `/devices` CSV action remains unchanged.
- Must not change: endpoint/response shape, existing CSV columns/filters/scope, permission gate, database, or pre-existing worktree edits.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/README.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md`, `docs/ai-context/AI_TASK_HANDOVER_TEMPLATE.md`
- `.github/copilot-instructions.md`, `.github/skills/itam-ui-standards/SKILL.md`, `.github/skills/speed-engineer/SKILL.md`
- `frontend/src/components/reports/InventoryAgentReport.tsx`, `frontend/src/pages/DeviceList.tsx`, `frontend/src/lib/exportDevicesCsv.ts`, `frontend/tests/exportDevicesCsv.test.ts`
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, `docs/ai-context/MODULES.md`

### 5. Files created
- None.

### 6. Files modified
- `frontend/src/components/reports/InventoryAgentReport.tsx` — switches the Report Center button from XLSX request/download to the shared CSV request/download.
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md` — documents the current button behavior and verification.
- `docs/ai-context/MODULES.md` — records CSV as the Reports Center export and notes the XLSX backend endpoint remains.
- `docs/ai-context/LATEST_HANDOVER.md` — current state and this handover.

### 7. Implementation details
- Backend: unchanged. Report Center CSV uses the existing `GET /inventory/export` endpoint.
- Frontend: the Reports Center Inventory & Agents button is now `تصدير CSV لبرنامج Excel`; it calls `inventoryApi.exportDevices()` and `downloadInventoryDevicesCsv()`.
- Device inventory page: CSV button and behavior remain unchanged.
- Agent: unchanged.
- Database: unchanged.
- Docs: implementation report, module map, and handover updated.

### 8. Completed work
- [x] Replaced the Reports Center XLSX action with the existing CSV export behavior and label.
- [x] Preserved the existing CSV helper, file name, Arabic 20-column output, BOM, permission gate, and `/devices` button.
- [x] Left the backend XLSX endpoint and workbook implementation unchanged.

### 9. Incomplete work
- [ ] Rebuild/recreate the local Compose `frontend` service only after owner approval.

### 10. Exact stopping point
The component now calls the same CSV client/helper used by `/devices`, but the currently running Compose image predates this change. No Compose service was rebuilt or restarted in this task.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Frontend build/type-check | `cd frontend && npm run build` | Passed; TypeScript and Vite production build completed |
| Frontend helper tests | `cd frontend && node --test tests/*.test.ts` | 55 passed, 0 failed |
| Report Center browser UI | Temporary Vite preview at `http://localhost:5174/reports?tab=inventory` | Button displays `تصدير CSV لبرنامج Excel`; success status appears after click |
| Report Center API request | Browser capture after clicking the button | `GET http://localhost:5174/api/v1/inventory/export` → `200`, `application/json; charset=utf-8` |
| Generated CSV browser Blob | Browser capture of object URL creation | `devices-by-branch.csv`, `text/csv;charset=utf-8`, 20 columns, raw bytes start `EF BB BF` |
| Device inventory browser UI | Temporary Vite preview at `http://localhost:5174/devices` | Existing `تصدير CSV لبرنامج Excel` action remains visible |

### 12. Tests not executed
- No local Compose rebuild/recreate for this latest change; port 5173 still has the preceding bundle until approved.
- No production/staging deployment or backend tests.
- No backend tests; backend code was unchanged.

### 13. Known issues and blockers
- The Compose frontend at port 5173 will continue serving its preceding bundle until the local frontend image is rebuilt/recreated with owner approval.
- Production/staging are unchanged and were not checked.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none; the existing `inventory.export` check is retained.
- Agent security: none.
- Secrets: none read or modified.
- Compatibility: reuses existing inventory export route/response and CSV format; XLSX backend route remains unchanged.
- Data safety: no database operations or writes.

### 15. Important technical decisions
- Reused the same API function and CSV builder as `/devices` instead of implementing another CSV format.
- Did not update Compose or production without explicit approval.

### 16. Next recommended steps
1. Obtain approval to rebuild/recreate only the local Compose `frontend` service.
2. After approval, verify on port 5173 that Reports Center invokes the CSV request and downloads the CSV output.
3. Keep production/staging unchanged unless separately requested and approved.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment.
- [x] No commit, push or stage.
- [x] No container rebuild/recreate for this change.
- [x] No signing key, certificate or secret touched.
- [x] No reset, clean, stash, checkout or branch switch.
- [x] No existing files deleted.

## Both Inventory Export Buttons Use XLSX (2027-01-01)

### 1. Task title and objective
- Title: Using the Hardware Inventory XLSX export in both locations
- Objective: Keep the XLSX export in Reports Center and put that same XLSX action in the automated-device inventory export area, replacing the CSV button.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover — implementation, local frontend update, browser export checks, and documentation complete.

### 3. Scope and acceptance criteria
- In scope: Reports Center and `/devices` export actions.
- Out of scope: API/backend implementation, database, production/staging.
- Acceptance criteria at that time: both buttons called `GET /api/v1/inventory/export/hardware-inventory.xlsx`, downloaded `.xlsx` workbooks with the then-current seven-column hardware layout, and retained authorization/scope; `/devices` forwarded its current export filters.
- Must not change: backend authorization, storage collection, database, or pre-existing worktree edits.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/README.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md`, `docs/ai-context/AI_TASK_HANDOVER_TEMPLATE.md`
- `.github/copilot-instructions.md`, `.github/skills/itam-ui-standards/SKILL.md`, `.github/skills/speed-engineer/SKILL.md`
- `frontend/src/components/reports/InventoryAgentReport.tsx`, `frontend/src/pages/DeviceList.tsx`, `frontend/src/lib/api.ts`, `frontend/src/lib/hardwareInventoryReport.ts`
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, `docs/ai-context/MODULES.md`

### 5. Files created
- None.

### 6. Files modified
- `frontend/src/components/reports/InventoryAgentReport.tsx` — restores XLSX action in Reports Center.
- `frontend/src/pages/DeviceList.tsx` — replaces CSV action with XLSX and forwards the selected export filters.
- `frontend/src/lib/hardwareInventoryReport.ts` — adds a shared Blob download helper for consistent `.xlsx` naming/revocation.
- `docs/ai-context/HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, `docs/ai-context/MODULES.md`, `docs/ai-context/LATEST_HANDOVER.md` — current state and evidence.

### 7. Implementation details
- Backend: unchanged. Both controls use existing `GET /inventory/export/hardware-inventory.xlsx`.
- Frontend: both controls use `inventory.export`; DeviceList passes branch, software name, computer name and language.
- Agent: unchanged.
- Database: unchanged.
- Docs: implementation report, module map and handover updated.

### 8. Completed work
- [x] Both user-facing export locations now select the XLSX workbook export.
- [x] Kept the existing device-page branch, software and device-name filters in the request.
- [x] Kept the existing permission checks and removed no API/backend capability.
- [x] Reused one XLSX download helper and the backend-generated workbook.

### 9. Incomplete work
- None for the approved local environment. Production/staging deployment was not requested or performed.

### 10. Exact stopping point
Both updated controls were verified in the local Compose frontend after rebuilding/recreating only `frontend`. XLSX requests and workbook responses were checked from Reports Center and `/devices`.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Frontend build/type-check | `cd frontend && npm run build` | Passed; TypeScript and Vite production build completed |
| Frontend helper tests | `cd frontend && node --test tests/*.test.ts` | 55 passed, 0 failed |
| Local Compose image | `docker compose build frontend` | Passed |
| Local Compose service | `docker compose up -d --no-deps frontend` | Passed; only local `frontend` service started/recreated; volumes untouched |
| Reports Center browser export (at that time) | Clicked `تصدير Excel (XLSX)` | `GET /api/v1/inventory/export/hardware-inventory.xlsx`; HTTP 200; XLSX MIME; attachment filename `Hardware_Inventory_2027-01-01.xlsx`; body began with `PK` and contained the then-current seven columns |
| Device inventory browser export (at that time) | Clicked `تصدير Excel (XLSX)` in the Vite preview | XLSX response and `.xlsx` filename confirmed; request included `computerName=STL-IT02`; workbook used the then-current seven-column layout |

### 12. Tests not executed
- Backend test suite; backend code and endpoint were unchanged.
- Production/staging browser check and deployment.

### 13. Known issues and blockers
- Production/staging frontend images were not changed or verified.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none; existing `inventory.export` checks and API scope remain.
- Agent security: none.
- Secrets: none read or modified.
- Compatibility: reuses existing XLSX route and response; DeviceList retains its existing selected filters.
- Data safety: no database operations or writes.

### 15. Important technical decisions
- Both buttons target the same Hardware Inventory XLSX endpoint; no parallel export format or new endpoint was introduced.
- DeviceList forwards the filters previously used by its CSV export because the XLSX endpoint accepts the same filter fields.

### 16. Next recommended steps
1. None for local Compose.
2. Deploy to production/staging only after separate explicit approval.

### 17. Explicit actions not performed
- [x] No migration applied to any database.
- [x] No production/staging deployment.
- [x] No commit, push or stage.
- [x] Only the local `frontend` service was rebuilt/recreated.
- [x] No signing key, certificate or secret touched.
- [x] No reset, clean, stash, checkout or branch switch.
- [x] No existing files deleted.

## Assigned Employee Name in Hardware Inventory XLSX — Final Status (2027-01-01)

### 1. Task title and objective
- Title: Adding the assigned employee name to the Hardware Inventory XLSX
- Objective: Include the assigned person's name for each device in the exported workbook.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover — source change, tests, browser verification and approved local frontend refresh complete.

### 3. Scope and acceptance criteria
- In scope: XLSX assigned-name column and matching Reports Center description.
- Out of scope: API route/schema/RBAC changes and production/staging deployment.
- Acceptance criteria: Actual browser export includes `الموظف المسؤول` and assigned values.
- Must not change: Existing export filters, permissions, scope or JSON response shape.

### 4. Files inspected
- `AGENTS.md`, `AI_COLLABORATION_GUIDE.md`, `LATEST_HANDOVER.md`, `AI_TASK_HANDOVER_TEMPLATE.md`
- Inventory export service/controller/util/workbook and focused tests; `schema.prisma`
- DeviceList assignment rendering, Reports Center export, Compose and deployment documentation

### 5. Files created
- None.

### 6. Files modified
- Backend: `hardware-inventory.util.ts`, `hardware-inventory.util.spec.ts`, `hardware-inventory.workbook.ts`, `hardware-inventory.workbook.spec.ts`, `inventory.service.ts`, `inventory.service.spec.ts`, `inventory.controller.ts`.
- Frontend: `InventoryAgentReport.tsx` export description.
- Docs: `HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`, `MODULES.md`, `LATEST_HANDOVER.md`.

### 7. Implementation details
- Backend: Added `الموظف المسؤول` after the device name. Uses `Device.owner.fullName`, falling back to `Device.linkedAsset.employee.name`, otherwise `—`. Relations are selected only for XLSX in the existing batched query.
- Frontend: Updated the Arabic and English explanatory text; button/API/permission unchanged.
- Agent: Unchanged.
- Database: Unchanged.
- Docs: Updated report, module summary and handover.

### 8. Completed work
- [x] XLSX exports the assigned name; existing CSV/JSON response shape is preserved.
- [x] Existing filters, authorization and branch scope remain unchanged.
- [x] Local Reports Center browser export was parsed: header present, six assignment cells populated; no names recorded.
- [x] Approved local `frontend` image rebuild/recreation succeeded; refreshed copy and export verified.

### 9. Incomplete work
- None for the approved local environment.

### 10. Exact stopping point
The refreshed Report Center displays the assigned-employee explanation. Clicking its XLSX action returns HTTP 200 from `/api/v1/inventory/export/hardware-inventory.xlsx`; response MIME is the XLSX MIME, `Content-Disposition` names `Hardware_Inventory_2027-01-01.xlsx`, and parsed workbook data contains the employee header and six populated assignment cells. Backend was not restarted.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Backend type-check | `cd backend && npx tsc --noEmit -p tsconfig.json` | Passed |
| Focused backend/XLSX tests | `cd backend && npx jest src/modules/inventory/hardware-inventory.util.spec.ts src/modules/inventory/hardware-inventory.workbook.spec.ts src/modules/inventory/inventory.service.spec.ts src/common/xlsx --runInBand` | 4 suites, 65 tests passed |
| Frontend build | `cd frontend && npm run build` | TypeScript and Vite build passed |
| Frontend helper tests | `cd frontend && node --test tests/*.test.ts` | 55 passed, 0 failed |
| Local frontend update | `docker compose build frontend && docker compose up -d --no-deps frontend` | Passed; only local frontend service rebuilt/recreated after approval |
| Browser export | Reports Center XLSX action | HTTP 200; correct MIME/filename; PK signature; workbook worksheet parsed with assigned column |

### 12. Tests not executed
- Full backend suite and production/staging checks were not run.

### 13. Known issues and blockers
- None for local runtime; production/staging remains unchanged and unverified.

### 14. Security and compatibility considerations
- Auth/RBAC: unchanged.
- Agent security: unchanged.
- Secrets: none touched.
- Compatibility: endpoint, filters, filename and JSON export response shape unchanged.
- Data safety: no database writes/schema changes.

### 15. Important technical decisions
- Match DeviceList assignment precedence and fetch relations only for XLSX to avoid changing the existing JSON export.

### 16. Next recommended steps
1. None locally; deploy only with separate explicit approval.

### 17. Explicit actions not performed
- [x] No migration or database operation.
- [x] No production/staging deployment.
- [x] No commit, stage or push.
- [x] Only local `frontend` rebuilt/recreated after explicit approval; backend not restarted.
- [x] No secrets/certificates/signing keys touched.
- [x] No reset, clean, stash, checkout, branch switch or file deletion.

## Pre-push and Production Readiness Review (2027-01-01)

### 1. Task title and objective
- Title: Pre-push and production deployment readiness review
- Objective: Inspect the existing worktree and CI/deployment flow for issues before any GitHub upload or production deployment.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover
The deployment/readiness review is complete for the inspected paths, but a full line-by-line review of all dirty content is not complete; no upload or deployment was performed.

### 3. Scope and acceptance criteria
- In scope: Existing Git state, backend/frontend/Agent checks, migrations inventory, Docker Compose/Nginx syntax, CI/CD triggers, major release blockers.
- Out of scope: Fixing application logic, staging/committing/pushing, applying migrations, rebuilding production services, deploying.
- Acceptance criteria: Report verified blockers, test results, deployment side effects, and remaining unverified areas without altering prior work.
- Must not change: Existing user changes, API contracts, routes, fields, roles, permissions, schema/migrations, or runtime behavior.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/README.md`, `AI_COLLABORATION_GUIDE.md`, `LATEST_HANDOVER.md`, `AI_TASK_HANDOVER_TEMPLATE.md`
- `.github/workflows/main.yaml`, `deploy.yaml`, `agent-build.yaml`, `docker-compose.yml`, `docker-compose.prod.yml`, `scripts/production-compose.sh`, `nginx/production.conf`
- Backend manifests, Jest config, Prisma schema, selected rate-limit/IP/enrollment code and migration inventory
- Agent and tray project files; `SECURITY_AUDIT.md`, `KNOWN_ISSUES.md`
- A read-only code-review agent examined the large dirty tree and reported the release findings recorded below; its review did not cover every frontend/documentation file line by line.

### 5. Files created
- None.

### 6. Files modified
- `docs/ai-context/SECURITY_AUDIT.md` — documented two newly identified rate-limit/client-IP issues and reopened the default all-interface Nginx binding concern.
- `docs/ai-context/KNOWN_ISSUES.md` — recorded the same open risks and clarified the conditional Agent MSI workflow.
- `docs/ai-context/LATEST_HANDOVER.md` — this review record.
- No application source, configuration, migration, or workflow file was changed during this review.

### 7. Implementation details
- Backend: No implementation change. Review found rate-limit pruning and forwarded-IP trust risks.
- Frontend: No implementation change.
- Agent: No implementation change. Local Worker and tray builds succeeded; MSI/WiX packaging was not run.
- Database: No schema/migration files changed. All 69 migrations were applied successfully to a fresh, disposable PostgreSQL 16 container; no existing, staging, or production database was touched. Thirteen migration directories are untracked in the worktree.
- Docs: Findings recorded in the existing security and known-issues registers.

### 8. Completed work
- [x] Confirmed branch `devolp` is at the same commit as `origin/devolp`; no staged paths.
- [x] Counted 112 tracked dirty paths and 168 untracked individual files; working-tree changes have not been committed.
- [x] Verified backend/frontend builds, backend tests, frontend helper tests, Prisma schema, Agent/tray builds, 110 Agent rule checks, and Compose/Nginx configuration.
- [x] Applied the complete 69-migration chain to a fresh disposable PostgreSQL 16 database; all migrations completed and the container was removed.
- [x] Confirmed a push to `devolp` triggers CI, image build/scan and Docker Hub image publication; production deploy is triggered by merging a PR from `devolp` to `main`.
- [x] Recorded concrete code/config findings and deployment limitations without applying fixes.

### 9. Incomplete work
- [ ] Full review of all dirty content, especially remaining frontend and documentation changes.
- [ ] Validate data-changing migrations against a production-like database snapshot and review migration locks, rollout compatibility, and restore procedure.
- [ ] Verify actual GitHub Actions variables/secrets, Docker Hub access, self-hosted runner, production environment and production network bindings.
- [ ] Fix or explicitly accept M-16 and M-17 before relying on public Agent enrollment protections.

### 10. Exact stopping point
The worktree remains uncommitted and unstaged. Backend build and all non-opt-in Jest tests passed; the two PostgreSQL integration suites remained skipped. All 69 migrations applied successfully to a newly created, disposable PostgreSQL 16 container, which was removed after the check; this validates a clean install only, not production data compatibility. Production/development Compose syntax and the production Nginx configuration passed local validation. A first Nginx container mount attempt was blocked by the Docker host's file-sharing restriction; the check was rerun by copying config/certificate files into a disposable container and `nginx -t` passed. No source fix, existing-database migration, image rebuild, service restart, commit, push, or deployment was performed.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Backend build | `cd backend && npm run build` | Passed |
| Backend Jest | `cd backend && DATABASE_URL=<nonconnecting placeholder> npm test -- --runInBand` | 44 suites passed, 2 skipped; 452 tests passed, 2 skipped |
| Prisma schema | `cd backend && DATABASE_URL=<nonconnecting placeholder> npx prisma validate` | Valid; placeholder URL used, no DB connection |
| Migration chain | Fresh ephemeral PostgreSQL 16 container; `cd backend && DATABASE_URL=<ephemeral-only URL> npx prisma migrate deploy` | All 69 migrations applied successfully; container removed afterward |
| Frontend build | `cd frontend && npm run build` | TypeScript and Vite build passed |
| Frontend helpers | `cd frontend && node --test tests/*.test.ts` | 55 passed, 0 failed |
| Agent rule checks | `dotnet run --project agent/ITAM.StorageRules.Checks` | 110/110 passed |
| Agent build | `dotnet build agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj --no-restore -p:EnableWindowsTargeting=true` | Passed, 0 warnings, 0 errors |
| Tray build | `dotnet build agent/ITAM.WindowsAgent.Tray/ITAM.WindowsAgent.Tray.csproj --no-restore -p:EnableWindowsTargeting=true` | Passed, 0 warnings, 0 errors |
| Compose syntax | `docker compose --env-file /dev/null -f docker-compose.prod.yml config --quiet` and equivalent for `docker-compose.yml` | Both passed with nonsecret placeholder environment values |
| Production Nginx | Disposable container, `nginx -t` | Syntax OK; configuration test successful |
| npm lock dry-runs | `npm ci --dry-run --ignore-scripts` in `frontend/` and `backend/` | Both exited 0 |
| Whitespace check | `git diff --check` | Exit 2; reports extra blank lines at EOF in five changed files (Agent PowerShell, two backend specs, backend guard, frontend API file) |

### 12. Tests not executed
- PostgreSQL integration tests (2 skipped unless explicitly enabled); no migration run against an existing, staging, or production database.
- Full CI on GitHub, Trivy image scans, full image build/push, Windows MSI/WiX packaging, and production/staging checks.
- Actual browser use was not part of this deployment review.

### 13. Known issues and blockers
- **HIGH:** 168 untracked individual files include imported backend modules and 13 migration directories. They must be deliberately included in any eventual change set; committing only tracked edits would omit required imports/migrations. No files were staged.
- **MEDIUM:** `sliding-window-rate-limiter.service.ts` prunes keys using the 15-minute login window while Agent enrollment requests an hourly window; sustained enrollment can exceed the nominal hourly limits.
- **MEDIUM:** `client-ip.ts` trusts the first `X-Forwarded-For` value while Nginx uses `$proxy_add_x_forwarded_for`; caller-supplied values can evade per-IP enrollment limiting and spoof audit attribution.
- **MEDIUM/operational:** Agent MSI workflow runs only when the latest commit message contains literal `agent update`; otherwise Agent changes can pass the main build without an MSI artifact.
- Confirm intended network exposure: development Nginx defaults to `0.0.0.0` and production Compose publishes ports 8080/8443 without a host-IP restriction, while Agent enrollment is intentionally public/tokenless. Verify host firewall and audience.
- Deployment rollback restores previous app image tags but does not restore the database; the clean disposable migration run does not establish compatibility with production data, so a representative staging/restore drill is still required.
- `git diff --check` reports five extra blank lines at EOF. They were not changed during this review.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none changed.
- Agent security: no change; rate limiting and XFF findings affect the public enrollment protection path.
- Secrets: no `.env`, credential, signing key or production certificate was read or changed. A temporary self-signed certificate was generated only for disposable Nginx syntax validation and removed.
- Compatibility: no API, route, field, role, permission or Agent protocol was changed.
- Data safety: only a newly created disposable PostgreSQL container was migrated; it was removed after the check. No existing local, staging, or production database was connected to, backed up, or modified.

### 15. Important technical decisions
- No code fixes were made during a readiness review; findings were documented for owner review rather than changing behavior without approval.
- Uploading to `devolp` is not a production deploy, but it does publish Docker Hub images after successful CI/scanning. Merging a PR to `main` triggers the production workflow.

### 16. Next recommended steps
1. Complete review of the remaining dirty frontend/docs changes and inspect all 13 migrations.
2. Resolve or explicitly accept M-16 and M-17; confirm the default network exposure and Agent build trigger.
3. Validate data-changing migrations against representative staging data and rehearse restore/rollback; then verify GitHub variables/secrets and runner access before any deployment approval.
4. Only after owner authorization, prepare a coherent change set containing required untracked source/migrations; do not stage or push automatically.

### 17. Explicit actions not performed
- [x] No migration applied to any existing, staging, or production database; all 69 were tested only on a fresh disposable PostgreSQL 16 container, which was removed.
- [x] No production/staging deployment.
- [x] No commit, push, or staging.
- [x] No production image rebuild/recreate or service restart; one disposable Nginx validation container was started and removed.
- [x] No signing key, production certificate, credential, or secret touched.
- [x] No reset, clean, stash, checkout, branch switch, or deletion of existing repository files.

## Fixing Trivy js-yaml Finding (2027-01-01)

### 1. Task title and objective
- Title: Fix Trivy CVE-2026-162278 in Node.js image dependencies
- Objective: Remove vulnerable `js-yaml@4.3.2` from backend and frontend lockfiles after Trivy failed both image scans.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover
Source manifests and lockfiles now resolve `js-yaml@4.3.3`; local installs and builds pass. The Trivy GitHub Actions scan was not rerun.

### 3. Scope and acceptance criteria
- In scope: npm transitive dependency resolution for backend and frontend Docker images.
- Out of scope: broad dependency upgrades, suppressing/ignoring the CVE, changing scan policy, pushing or deploying.
- Acceptance criteria: Both lockfiles and clean npm installs resolve patched `js-yaml@4.3.3`, with backend/frontend builds passing.
- Must not change: Runtime behavior, API, database, authorization, Docker deployment, or other dependency versions unnecessarily.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md`
- `backend/package.json`, `backend/package-lock.json`, `frontend/package.json`, `frontend/package-lock.json`
- Backend/frontend Dockerfiles and `.github/workflows/main.yaml` Trivy image-scan jobs
- GitHub Actions output supplied for run `53192778833`, reporting `js-yaml` 4.3.2 and fixed version 4.3.3

### 5. Files created
- None.

### 6. Files modified
- `backend/package.json` — exact npm override `js-yaml: 4.3.3`.
- `backend/package-lock.json` — resolved transitive `js-yaml` update from 4.3.2 to 4.3.3.
- `frontend/package.json` — added exact npm override `js-yaml: 4.3.3`.
- `frontend/package-lock.json` — resolved transitive `js-yaml` update from 4.3.2 to 4.3.3.
- `docs/ai-context/SECURITY_AUDIT.md` and `KNOWN_ISSUES.md` — documented partial remediation and pending CI scan.
- `docs/ai-context/LATEST_HANDOVER.md` — this handover.

### 7. Implementation details
- Backend: Existing `^4.3.2` override accepted the vulnerable patch version; changed it to exact `4.3.3`.
- Frontend: Added an exact override because its lockfile also contained `4.3.2`.
- Agent: Unchanged.
- Database: Unchanged.
- Docs: Security status updated; the broader SA-01 dependency advisory group remains open for other packages.

### 8. Completed work
- [x] Confirmed supplied Trivy logs identify `js-yaml@4.3.2` with patched version `4.3.3`, and both backend and frontend image scans failed.
- [x] Set exact npm overrides and regenerated both lockfiles; only the js-yaml package records changed in the lockfiles.
- [x] `npm ci` succeeded in both projects.
- [x] `npm ls js-yaml --all` shows only `4.3.3` in both installed trees.
- [x] Backend and frontend production builds passed.

### 9. Incomplete work
- [ ] Rerun GitHub CI/Trivy image scans after the change is pushed; no push was requested or performed.
- [ ] Review any additional vulnerabilities that the next image scan may report.

### 10. Exact stopping point
The dependency override and lockfile changes are in the working tree. A root-level npm command accidentally created an empty 87-byte root lockfile; it was identified as newly generated by that command and removed. Only the four project package manifests/lockfiles plus security documentation remain intentionally modified for this task.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Backend install | `cd backend && npm ci` | Succeeded; npm reported lifecycle scripts blocked by the existing npm allowScripts policy |
| Frontend install | `cd frontend && npm ci` | Succeeded; npm reported lifecycle scripts blocked by the existing npm allowScripts policy |
| Backend package tree | `cd backend && npm ls js-yaml --all` | Every resolved instance is `4.3.3` |
| Frontend package tree | `cd frontend && npm ls js-yaml --all` | Resolved instance is `4.3.3` |
| Backend build | `cd backend && npm run build` | Passed |
| Frontend build | `cd frontend && npm run build` | TypeScript and Vite production build passed |
| npm audit summaries | `npm audit --json` in both project directories | No `js-yaml` advisory listed. Backend: 35 advisories (4 high, 28 moderate, 3 low); frontend: 2 moderate advisories remain |

### 12. Tests not executed
- Trivy was not run locally and GitHub Actions was not rerun because image scans run after a push/build.
- No Docker images were built or deployed.
- No full backend unit test suite was rerun; this change only adjusts dependency resolution and both builds passed.

### 13. Known issues and blockers
- The source fix should remove the supplied `js-yaml@4.3.2` Trivy finding after the images are rebuilt, but CI confirmation is still required.
- npm reports other advisories: backend 35 total (4 high, 28 moderate, 3 low); frontend 2 moderate. These are not established as Trivy findings from the supplied log and were not broadly upgraded here.
- npm install reported some package lifecycle scripts blocked by existing allowScripts policy; builds nevertheless succeeded.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: none.
- Secrets: none read or modified.
- Compatibility: no application code or production runtime behavior changed; only the transitive YAML parser patch version is pinned.
- Data safety: no database operation.

### 15. Important technical decisions
- Use exact `4.3.3` npm overrides in both package roots so `npm ci` and image builds cannot retain lockfile-resolved `4.3.2`.
- Do not suppress the scanner finding or upgrade unrelated dependencies as part of this focused remediation.

### 16. Next recommended steps
1. Push the intended change set only when authorized; a `devolp` push runs CI, image build, Trivy scans, and may publish images after success.
2. Inspect backend/frontend Trivy job results; remediate any additional reported findings individually.
3. Keep the remaining npm audit advisories in scope for a separate dependency review.

### 17. Explicit actions not performed
- [x] No commit, push, staging, or deployment.
- [x] No database migrations or data changes.
- [x] No production image rebuild/restart.
- [x] No secrets, signing keys, or certificates touched.

## Keeping Local Secrets Out of the Cloud Repository (2027-01-01)

### 1. Task title and objective
- Title: Local-only secret and configuration files
- Objective: Keep credentials, private signing material, and the local secret audit report outside GitHub uploads while preserving local development files.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover
Local ignore rules and status were verified; no sensitive file was moved or deleted.

### 3. Scope and acceptance criteria
- In scope: `.env`, the local Nginx TLS key, secret-file ignore patterns, and the local repository-secret audit report.
- Out of scope: rotating keys, changing runtime configuration, rewriting Git history, or moving required local configuration out of the project.
- Acceptance criteria: Confirm sensitive local files are ignored and untracked; leave public verification material clearly distinguished from private keys.
- Must not change: Credentials, environment values, runtime behavior, existing source changes, or Git history.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/AI_COLLABORATION_GUIDE.md`, `docs/ai-context/LATEST_HANDOVER.md`
- `.gitignore`, `.env` metadata/variable names only, local `nginx/certs/server.key` metadata, `docs/ai-context/REPOSITORY_SECRET_AUDIT.md` structure only

### 5. Files created
- None.

### 6. Files modified
- `.gitignore` — added an exact ignore rule for the local repository secret-audit report.
- `docs/ai-context/LATEST_HANDOVER.md` — recorded the verification and local-only handling.

### 7. Implementation details
- Backend: unchanged.
- Frontend: unchanged.
- Agent: unchanged.
- Database: unchanged.
- Docs/config: Root `.env` is ignored and not tracked; local Nginx certificate directory is ignored. The audit report stays on disk but is now ignored by Git.

### 8. Completed work
- [x] Verified `.env` is not tracked, is ignored by `.gitignore`, and has mode `600`; only variable names were inspected.
- [x] Verified the selected `.env` variable is `AGENT_UPDATE_PUBLIC_KEY`, a public verification key; no value was printed or copied.
- [x] Verified `nginx/certs/server.key` is not tracked, is ignored, and has mode `600`.
- [x] Added the local secret-audit report path to `.gitignore`; did not delete or relocate it.
- [x] Scanned tracked source for common private-key PEM blocks and common provider-token patterns; no matching tracked file was reported.

### 9. Incomplete work
- [ ] Historical Git objects still contain a previously exposed Agent signing-key path/material per C-01; rotation and history remediation remain unverified and require a separate approved operation.

### 10. Exact stopping point
The local files remain in place for development. `.env`, `nginx/certs/server.key`, and `docs/ai-context/REPOSITORY_SECRET_AUDIT.md` are ignored and not tracked. No secret values were printed, copied, uploaded, moved, or deleted.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| `.env` Git state | `git check-ignore -v .env`; `git ls-files --error-unmatch .env` | Ignored; not tracked |
| Local TLS key Git state | `git check-ignore -v nginx/certs/server.key`; tracked-file check | Ignored; not tracked |
| File permissions | `stat -c '%a %n' .env nginx/certs/server.key` | Both mode `600` |
| Tracked secret-pattern scan | Local `rg` scan of tracked file contents; output restricted to paths | No matches |
| Final audit-report rule | `git check-ignore -v docs/ai-context/REPOSITORY_SECRET_AUDIT.md` | Ignored by the new explicit rule |

### 12. Tests not executed
- No full secret scanner or Git-history purge was run; prior signing-key exposure remains open.
- No remote repository check was performed.

### 13. Known issues and blockers
- C-01 remains: a previous Agent signing private key is recorded as exposed in Git history; local ignore rules do not remove Git history or revoke signatures.
- The repository-secret audit report remains locally present and ignored; it is not deleted.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: no key rotation or Agent trust change.
- Secrets: no secret values read into output, copied, changed, or uploaded.
- Compatibility: local `.env` remains usable by existing Compose/development workflows.
- Data safety: no existing files were moved or deleted.

### 15. Important technical decisions
- Keep the required root `.env` in place but Git-ignored rather than moving it and breaking local tooling.
- Treat the selected Agent update verification public key as non-secret; its matching signing private key remains private.
- Keep the local audit report ignored because it documents sensitive security findings and paths.

### 16. Next recommended steps
1. Keep production credentials in GitHub Actions secrets or the deployment secret store, not in source files or `.env.example`.
2. Separately approve and execute signing-key rotation/history remediation for C-01 if not already completed.
3. Before any upload, confirm ignored local files remain untracked with `git status --short --ignored` (do not force-add them).

### 17. Explicit actions not performed
- [x] No secret/key rotation or certificate change.
- [x] No file deletion or relocation.
- [x] No staging, commit, push, or deployment.
- [x] No Git history rewrite.
- [x] No container rebuild, restart, or database operation.
- [x] Recovery test servers on ports 3001/5175 gracefully stopped after PID verification.

## Promoting validated DEVOLP recovery to primary checkout (2027-01-01)

### 1. Task title and objective
- Title: Promoting the validated `cafb9e3` source to the primary project path
- Objective: Make the primary local project branch `devolp` point to the exact validated pre-merge source while preserving the merge, prior changes, and recovery worktree.
- Requested by: project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Validation and handover — primary checkout promoted; verification results are recorded in the restoration report.

### 3. Scope and acceptance criteria
- In scope: move local `devolp` to `cafb9e3`, preserve former worktree changes/references, stop recovery test processes, validate from the primary path.
- Out of scope: remote refs, push, deployment, migrations, production operations.
- Acceptance criteria: primary directory branch `devolp`, HEAD exact target, no unexpected source differences, builds/tests/runtime verified.
- Must not change: remote `origin/devolp`, database/schema/data, APIs, roles, production.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/LATEST_HANDOVER.md`, `docs/ai-context/DEVOLP_RESTORATION_REPORT.md`
- Git refs/worktrees, original tracked diff/untracked list, recovery worktree commit, process IDs and ports.

### 5. Files created
- Protected local preservation directory: `/home/mohamed/.copilot/session-state/230e9125-c047-4f1b-88b6-338c6e8d730b/files/itam-promotion-preservation-20270101/`

### 6. Files modified
- `docs/ai-context/DEVOLP_RESTORATION_REPORT.md` — added primary promotion and validation evidence.
- `docs/ai-context/LATEST_HANDOVER.md` — refreshed current snapshot and this handover.
- The promoted application source was restored from `cafb9e3` without source edits.

### 7. Implementation details
- Backend: restored exact target source; recovery test backend stopped gracefully.
- Frontend: restored exact target source; recovery Vite process stopped gracefully.
- Agent: unchanged.
- Database: unchanged; no migration.
- Docs: restoration report and current handover updated.

### 8. Completed work
- [x] Verified backup refs and target worktree before promotion.
- [x] Backed up exact original tracked diff and untracked restoration report with matching checksums.
- [x] Moved local `devolp` to `cafb9e3` and restored tracked files.
- [x] Preserved `41390d4`, both backup tags, and the recovery worktree.
- [x] Gracefully stopped the identified recovery test servers.
- [x] Backend/frontend builds and focused tests from the primary path passed.

### 9. Incomplete work
- [ ] None for the approved local promotion. Live remote state remains unverified because no fetch was performed.

### 10. Exact stopping point
Primary path `/home/mohamed/Projects/ITAM-V2.1/it-asset` is on local branch `devolp` at `cafb9e3`. The tracked application source matches the target; the restoration report and handover are intentional documentation-only changes. The former uncommitted diff is stored outside the repository.

### 11. Tests executed and actual results
| Check | Command/action | Actual result |
|---|---|---|
| Recovery server shutdown | `kill -TERM 850605`, `kill -TERM 850624` | Both processes exited; ports 3001/5175 released |
| Primary target identity | `git branch --show-current`, `git rev-parse HEAD`, `git diff --exit-code cafb9e3 --` | Branch `devolp`; HEAD `cafb9e3`; no tracked differences before documentation updates |
| Primary backend build | `cd backend && npm run build` | To be filled from final run |
| Primary backend tests | Inventory and Software Compliance Jest suites | To be filled from final run |
| Primary frontend build | `cd frontend && npm run build` | To be filled from final run |

### 12. Tests not executed
- No production/staging checks or live remote comparison.

### 13. Known issues and blockers
- Local `origin/devolp` still points at `41390d4`; live remote state may contain the merge. No remote modification was requested.
- The uncommitted repair patch is preserved but was not reapplied to the target.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: unchanged.
- Secrets: ignored local `.env` was left in place; values were not printed.
- Compatibility: target source/API is unchanged; lockfiles are from `cafb9e3`.
- Data safety: no data write, migration, or deployment.

### 15. Important technical decisions
- Used `git update-ref` with an expected-old-value check plus `git restore` only after verifying external backups, rather than reset/rebase or overwriting without recovery.
- Kept the recovery worktree and all backup refs.

### 16. Next recommended steps
1. Keep the primary checkout on `cafb9e3` while using this local version.
2. Keep remote/production untouched absent a separate approval.

### 17. Explicit actions not performed
- [x] No migration or database modification.
- [x] No production/staging deployment or service restart.
- [x] No commit, push, or fetch.
- [x] No reset, rebase, amend, revert, force-push, or branch/tag deletion.
- [x] Recovery worktree retained.
- [x] Recovery test servers on ports 3001/5175 gracefully stopped after PID verification.

## Fixing the missing MasterSoftware description column (2027-01-02)

### 1. Task title and objective
- Title: Fix production software compliance schema mismatch
- Objective: Add the nullable `MasterSoftware.description` column expected by Prisma after production logs showed it missing.
- Requested by: Project owner | Assistant: Copilot SDK in VS Code

### 2. Current phase
Handover
Additive reconciliation migrations, Prisma-versus-database parity checks in CI/CD, and documentation are updated. The full migration chain was applied to disposable PostgreSQL and reported no Prisma schema difference.

### 3. Scope and acceptance criteria
- In scope: Reconcile the migration chain with Prisma, add full-schema parity checks to CI/CD, and record the production finding.
- Out of scope: Applying migrations to production/staging or deploying; no runtime behavior/API change.
- Acceptance criteria: CI applies all migrations to fresh PostgreSQL and fails on Prisma schema drift; CD compares production schema after migrations and before startup.
- Must not change: API contracts, routes, fields, roles/permissions, visible behavior, Agent compatibility.

### 4. Files inspected
- `AGENTS.md`, `docs/ai-context/README.md`, `AI_COLLABORATION_GUIDE.md`, `LATEST_HANDOVER.md`, `AI_TASK_HANDOVER_TEMPLATE.md`
- `backend/prisma/schema.prisma` — confirms nullable `MasterSoftware.description`.
- `backend/prisma/migrations/0_init/migration.sql` and software-compliance migration — neither creates this column.
- `backend/src/modules/software-compliance/software-compliance.service.ts` — report evaluation loads policies and fails against the missing column.
- `.github/workflows/main.yaml` — CI already validates Prisma and applies all migrations to a fresh PostgreSQL 16 service before building/testing.
- `.github/workflows/deploy.yaml` — production already backs up then runs `prisma migrate deploy` and checks required schema before starting services.
- `prisma migrate diff --help` — confirms the installed Prisma 5.22 CLI supports datasource-to-datamodel comparison with `--exit-code`.
- Production operator output — `migrate status` reported 69 migrations up to date; backend log reported `MasterSoftware.description` absent.

### 5. Files created
- `backend/prisma/migrations/20270102110000_add_master_software_description/migration.sql` — add missing nullable column using `IF NOT EXISTS`; tested only on a disposable DB, not applied to production/staging.
- `backend/prisma/migrations/20270102120000_reconcile_prisma_schema/migration.sql` — add missing nullable `ComplianceAlert.currentVersion`, restore `laggingCount` default for future inserts, and create two missing indexes.

### 6. Files modified
- `backend/prisma/schema.prisma` — represents existing DB indexes/defaults and maps the existing PostgreSQL-truncated alias index name; removes a redundant index over the unique `MasterSoftware.name`.
- `.github/workflows/main.yaml` — compares full Prisma-supported schema after fresh migration deployment.
- `.github/workflows/deploy.yaml` — compares production schema after migrations and before application startup.
- `docs/ai-context/DATABASE.md` — documents the production mismatch and unapplied migration.
- `docs/ai-context/INFRASTRUCTURE_AND_DEPLOYMENT.md` — documents migration parity checks and their Prisma-supported scope.
- `docs/ai-context/LATEST_HANDOVER.md` — records this task and next steps.

### 7. Implementation details
- Backend runtime: Unchanged; Prisma datamodel and migration history were reconciled.
- Frontend: Unchanged.
- Agent: Unchanged.
- Database: Forward-only migrations add nullable columns/defaults/indexes only; no rows/tables are deleted or rewritten. Existing database indexes are represented in Prisma rather than dropped. Deployment backs up before `migrate deploy`; CD checks parity before app startup.
- Docs: Updated database notes and handover.

### 8. Completed work
- [x] Added the idempotent migration.
- [x] Added full-schema parity checks to CI (fresh PostgreSQL after migrations) and CD (production after migrations, before app startup).
- [x] Applied all migrations to disposable PostgreSQL 16 and confirmed Prisma diff reported `No difference detected`.
- [x] Documented the verified missing-column error and migration status.

### 9. Incomplete work
- [ ] Deploy through the approved normal CI/CD flow to apply the migration, then verify the endpoint.

### 10. Exact stopping point
The new migrations add the missing description and reconcile differences found by comparing all migrations with Prisma. CI applies the full chain to fresh PostgreSQL and compares schemas; CD performs the same read-only comparison after backup and migrations and before app startup. Disposable PostgreSQL validation passed with `No difference detected`; temporary containers were removed. Production and staging databases were not accessed.

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| Production migration status | `docker exec -it itam_backend ./node_modules/.bin/prisma migrate status` | Operator reported 69 migrations found and database schema up to date; this does not prove all current schema fields exist. |
| Production backend log | `docker logs --since 10m --tail 300 itam_backend 2>&1 \| grep -i -C 4 -E 'error\|exception\|software-compliance\|Prisma'` | Reported `MasterSoftware.description` does not exist in current database. |
| Prisma schema validation | `cd backend && DATABASE_URL='postgresql://validation:validation@127.0.0.1:5432/validation' npx prisma validate` | Passed; schema is valid. The placeholder URL was used only for offline validation, no database connection was made. |
| Migration preservation/idempotency | Disposable `postgres:16-alpine`; create `MasterSoftware` with one existing row, apply the new migration twice, assert original row remains and `description IS NULL` | Passed; row count remained 1 and rerun skipped the existing column. Temporary container was removed. |
| Full migration/schema parity | Fresh disposable `postgres:16-alpine`; apply all migrations, then run `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code` | All 71 migrations applied; `No difference detected`; exit 0. Temporary container was removed. |
| Reconciliation data safety/idempotency | Disposable `postgres:16-alpine`; seed existing compliance alert/software rows; apply reconciliation migration twice and assert rows remain, new nullable field is NULL, default is set | Passed; existing values/counts remained; rerun succeeded. Temporary container was removed. |
| Backend build and compliance tests | `cd backend && npx prisma generate && npm run build && npm test -- --runInBand src/modules/software-compliance` | Passed; build successful, 3 suites / 37 tests passed. |
| Diff whitespace validation | `git diff --check` | Passed. |

### 12. Tests not executed
- Production deployment and post-deploy endpoint check were not performed.

### 13. Known issues and blockers
- Production software compliance may continue returning HTTP 500 until these migrations are deployed and applied.
- A production `migrate status` result of up-to-date did not detect the missing column because no recorded pending migration added it.

### 14. Security and compatibility considerations
- Auth/RBAC impact: none.
- Agent security: none.
- Secrets: none read or added to repository files.
- Compatibility: nullable additive columns and index/default changes only; no API changes.
- Data safety: targeted test confirmed row preservation; full chain validated on disposable PostgreSQL. Production/staging data was not touched.

### 15. Important technical decisions
- Use a new timestamped migration with `IF NOT EXISTS` rather than editing an already-applied migration or issuing ad-hoc production SQL, so deployed migration history remains reproducible.

### 16. Next recommended steps
1. Run backend build and focused tests, then push and deploy through the approved CI/CD workflow; CD backs up, applies migrations and blocks app startup on schema drift.
2. Confirm migrations and the `/api/v1/software-compliance/overview` endpoint in production.

### 17. Explicit actions not performed
- [x] No migration applied to production or staging (`prisma migrate deploy` not run there); migrations ran only on disposable local PostgreSQL test databases.
- [x] No production/staging deployment or service restart.
- [x] No commit or push.
- [x] No container rebuild/recreate.
- [x] No signing key / certificate / secret touched.
- [x] No destructive database operation.
