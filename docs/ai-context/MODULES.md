# Modules

Backend root: `backend/src/modules/`. Frontend pages: `frontend/src/pages/`, shared API clients in `frontend/src/lib/`.

## 1. Auth — `backend/src/modules/auth/`

- **Purpose:** local login, sessions, email-code registration/password reset, user/branch administration, historical cPanel registry.
- **Key files:** `auth.controller.ts`, `auth.service.ts`, `auth.guard.ts`, `roles.guard.ts`, `roles.decorator.ts`, `public.decorator.ts`, `auth.constants.ts`, `email-verification.service.ts`, `cpanel-archive.service.ts`, `cpanel-csv.ts`.
- **APIs (verified prefixes):** `POST /auth/login`, `GET /auth/registration/branches|departments`, `POST /auth/registration/code|complete`, `POST /auth/password-reset/request|complete`, `GET /auth/me|settings`, `PUT /auth/settings`, `POST /auth/logout`, `POST /auth/employees` (staff ticket-intake employee account creation; requires `tickets.create` + `tickets.progress` + `users.view`), user admin (`/auth/users`, `/auth/admins`, `/auth/admins/:id/branch`), cPanel registry (`/auth/cpanel/accounts`, `assignment-emails`, `import`, `import-csv`, `DELETE :username`).
- **Dependencies:** Prisma, LogsService (audit), EmailVerificationService (SMTP), SecurityModule limiter (login throttling added in hardening).
- **Status:** Active. Passwords `scrypt`; codes HMAC-stored (10-min TTL, 60s resend delay, 3 sends/hour/email, 5 attempts). Self-registration always creates `EMPLOYEE`. cPanel registry is internal data only — no live cPanel sync.
- **Employee account creation (ticket intake):** `POST /auth/employees` creates one active `AdminAccount` row (`role = EMPLOYEE`, `authProvider = LOCAL`, `managedBranches = []`, `isActive = true`, `deleteAfter = null`). `username` is a required valid email, normalized to lowercase, and is the login identity; `verifiedEmail` is intentionally **not** populated (no email verification/activation flow). Password is required (≥6 chars) and scrypt-hashed before storage; plaintext/hash are never returned or logged. `department` must match an active `LookupOption(DEPARTMENT)` and is stored as its canonical name; `branch` must be active and within actor scope (SUPER_ADMIN any active branch, ADMIN own branch, MANAGER own/managed branches). Case-insensitive duplicate usernames and DB `P2002` conflicts return 409. Account creation and audit log write run in one transaction. Existing `/auth/users` and password-reset behavior are unchanged.

## 2. Inventory — `backend/src/modules/inventory/`

- **Purpose:** device registry ingested from the Agent, components/history, employee ownership/mine view, barcode lookup, exports, branch patterns.
- **APIs:** `/inventory` list/detail, `/inventory/mine`, `/inventory/barcode/:code`, `/inventory/:id/movements`, `/inventory/owners`, `/inventory/export`, `/inventory/export/hardware-inventory.xlsx`, `/inventory/branch-patterns`, `/inventory/branches` (prefixes verified; see controller).
- **Dependencies:** WindowsAgentModule (ingestion entry), Prisma, Logs.
- **Status:** Active. Employees may view their own equipment (`/inventory/mine`) but not installed-software inventory.
- **Hardware Inventory Report (2027-01-01):** `GET /inventory/export/hardware-inventory.xlsx` returns a real OOXML workbook (`Hardware_Inventory_YYYY-MM-DD.xlsx`) with the seven columns اسم الجهاز / الشاشة / SSD / HDD / RAM / Motherboard / Processor. Its content rules, physical-storage-only capacities, device/branch scope and permissions are unchanged; see `HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md` for the detailed contract. Both the Inventory & Agents tab in Reports Center and the export area in `/devices` now expose `Export Excel (XLSX)` using that endpoint and the shared download helper. The DeviceList export also forwards the currently selected branch, software search, device-name search, and interface language. Both entry points use the existing `inventory.export` UI permission gate. The earlier CSV-placement iterations are documented historically in report §§9–10; current browser/runtime evidence is in §11.
- **Physical storage (2027-01-01, review-remediated):** `DiskDrive` records preserve the Agent's independently discovered physical-device rows and OS-disk rows separately; `MSFT_PhysicalDisk` is never heuristically joined to `MSFT_Disk` or `Win32_DiskDrive`. Physical-device attributes and manufacturer-rated capacity are recorded only from the physical-device observation, with explicit capacity source (`PHYSICAL_DEVICE` | `OS_DISK` | `UNKNOWN`); OS rows retain OS capacity and never borrow physical model/manufacturer/serial data. Logical volumes are stored separately (`StorageVolume`: drive letter, label, filesystem, capacity, free space, `LINKED`/`UNASSOCIATED`/`AMBIGUOUS` association) and linked only through documented disk-to-partition-to-volume associations. Each snapshot carries a storage completeness status (`COMPLETE` | `PARTIAL` | `FAILED`); missing/invalid required identifiers, unavailable associations, or failed required queries prevent `COMPLETE`, and only `COMPLETE` snapshots replace stored disks/volumes. `backend/src/modules/inventory/storage-classification.util.ts` normalizes/validates every report and requires explicit `PHYSICAL_DEVICE` provenance before persisting physical capacity. Device detail/list/barcode/movements/export use the shared branch resolver and `deviceReadScope`; `inventory.devices.view_all` is the only scope bypass.

## 3. Assets — `backend/src/modules/assets/`

- **Purpose:** tracked-asset registry, dynamic types, maintenance catalog/records/items/invoices/photos, costs, retirement, analytics/reporting.
- **Sub-areas:** `analytics/` (asset + maintenance analytics), `asset-maintenance-log.service.ts`, DTOs under `dto/`.
- **APIs:** `/assets`, `/assets/types`, `/assets/options`, `/assets/branches`, `/assets/maintenance*`, `/assets/maintenance-log*`, `/assets/:id/maintenance-costs`, `/assets/report`, `/assets/analytics/*`.
- **Dependencies:** Lookups (employees/options), Prisma, Logs (via module wiring **not verified** — check `assets.module.ts` before assuming).
- **Status:** Active. Controller is class-level `ADMIN/SUPER_ADMIN`. Photos/invoices stored as Base64 `fileData` text.

## 4. Tickets — `backend/src/modules/tickets/`

- **Purpose:** branch-aware ticketing core. Largest backend module.
- **Sub-areas:** `tickets.controller/service`, `analytics/` (ticket + resolution metrics), `sla/` (policies/targets/utils), `knowledge-base.controller/service`.
- **APIs:** `/tickets` CRUD + `admin/branch/:branch`, `branches`, `employees` (staff-only scoped employee lookup for ticket intake, requires `tickets.create` + `tickets.progress`), `open-queue`, `manager/dashboard`, `manager/tickets`, `admin/dashboard`, transfers (`admin/transfer-targets`, `admin/transfers/inbox`, `:id/transfer-requests`, approve/reject), `:id/progress`, `:id/comment`, `:id/attachments`, `:id/close`; `/tickets/analytics`, `/tickets/sla/policies`; `/knowledge-base` CRUD + attachments.
- **Authorization style:** mostly service-level (requester/assignee/branch/manager rules).
- **Status:** Active. Ticket display number is sequential and separate from UUID PK. Progress updates are internal/staff-only. `/admin/tickets/new` uses `components/AdminTicketIntakeForm.tsx` (four-section ITSM intake; derives employee identity/branch/department server-side from `affectedEmployeeId`). When `EmployeePicker` returns no match and the actor has `tickets.create` + `tickets.progress` + `users.view`, it offers a “Create New Employee” action that opens the body-portaled `EmployeeCreateDialog` (full name, email username, optional phone, password, scoped active branch, active department). Successful creation closes the dialog, selects the employee, refreshes the picker, fills employee-related fields, and preserves all unrelated ticket form state without submitting the ticket. The legacy `TicketForm.callTicketMode` path remains in code for backward compatibility; `/tickets/new` employee self-service is unchanged.

## 5. Knowledge Base (inside tickets module)

- Staff-only articles with search; edit/delete restricted to administrators in service (`knowledge-base.service.ts` `assertAdministrator`), general access to support staff (non-employees).
- Attachments: PDF/PNG/JPEG/MP4/WebM, max 25MB, magic-byte validated, stored Base64 in `KnowledgeAttachment.fileUrl`.

## 6. Windows Agent — `backend/src/modules/windows-agent/`

- **Purpose:** Agent enrollment, heartbeat, inventory submission, update-status reporting, signed release publication/downloads, Agent management, hardware-based device identity resolution and manual reassociation.
- **Controllers:** `windows-agent.controller.ts` (`/windows-agent/*`, Agent-facing) and `windows-agent-management.controller.ts` (`/agent-management/*`, admin UI).
- **Guard:** `WindowsAgentGuard` (Bearer secret → SHA-256 `secretHash` lookup; enabled & not deleted). Pending-identity Agents may heartbeat (to prove credential possession) but cannot submit inventory or receive scan/update requests.
- **Hardware identity (2026-12-31):** `backend/src/common/identity/device-identity.util.ts` (BIOS serial primary, physical MAC fallback, invalid/generic filtering, resolution decision). `WindowsAgentService.enroll` / `submitInventoryScan` resolve identity transactionally using `DeviceIdentity` rows, advisory locks, and duplicate/conflict detection. Unmatched/conflicting Agents enter `PENDING_IDENTITY_RESOLUTION` (no Device/TrackedAsset created). `InventoryService.ingest` accepts a verified `targetDeviceId` and synchronizes `DeviceIdentity` (active + `REPLACED` history). `syncTrackedAssetForDevice` supports `assetMode: "preserveOnly"` for manual reassociation.
- **Manual resolution APIs (session auth + `agents.identity.resolve`):** `GET /agent-management/identity-resolution/pending`, `GET .../candidates`, `GET .../history`, `POST .../:agentId/resolve`. Requires explicit confirmation, reason, matching `installId`, and an authenticated check-in (`identityProofAt`). Creates immutable `DeviceIdentityResolution` audit row + `ApplicationLog` event; preserves Device ID, TrackedAsset ID/relationship and previous Agent records.
- **Dependencies:** InventoryService (ingest + identity sync), LogsService (Agent update events), Prisma, filesystem volume `AGENT_RELEASES_DIR`.
- **Enrollment (automatic, 2026-12-31):** `POST /windows-agent/enroll` is `@Public()` by design and accepts **no secret** — there is no enrollment token. Source defines per-IP/global application limits and Nginx `limit_req` + 2 MB body cap; the global policy lookup defaults to enabled with a warning if its table is unavailable (not fail-closed). A fresh install matching a Device already associated with any Agent row is routed to identity resolution (`DEVICE_ALREADY_HAS_ACTIVE_AGENT`, retained for API compatibility); same-install revoked-credential recovery remains unchanged. The server generates a unique 32-byte credential per Agent and stores only its SHA-256 hash. Deployed limits, policy/migration state and live enrollment are **Not Verified**. Admin surface: `GET|PUT /agent-management/enrollment-policy` and `/agents`. `WindowsAgentEnrollment` + `WindowsAgent.enrollmentTokenId` remain as deprecated historical schema.
- **Credential lifecycle & rollout control (2026-12-31):** `POST/GET /windows-agent/credential/rotate|status` (Agent-authenticated; agent-generated rotation secret, CAS swap on `secretHash`, 24 h administrator-opened window) and `/agent-management/:id/credential/rotation|revoke`, `:id/update-check`, `:id/update-paused`, `:id/server-url` (session + `agents.manage` + management password; audited, no secret material). Heartbeat responses may carry `credentialRotation`, `updateCheckRequested`, `pendingServerUrl`; heartbeat bodies may carry `serverUrl`/`rejectedServerUrl`. `latestRelease` returns `PAUSED` for a paused Agent and `publishRelease` refuses a non-increasing version. Guard rejections now include a machine-readable `code`. Revoked-credential re-enrollment reuses the Agent row (no duplicate, Device re-binding requires identity resolution) and logs `AGENT_REENROLLMENT`. Full analysis: [`AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md`](./AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md).
- **Status:** Active. See [`WINDOWS_AGENT.md`](./WINDOWS_AGENT.md). Public tokenless enrollment is an approved design; live MSI/GPO behavior is **Not Verified**. The separate M-14 anti-takeover defect is fixed in source and focused-test/type-check validated.

## 7. Logs — `backend/src/modules/logs/`

- **Purpose:** application/audit logs (`ApplicationLog`), client-event ingestion, analytics, agent-update overview, 90-day retention pruning in batches.
- **APIs:** `GET /logs`, `GET /logs/analytics`, `GET /logs/agent-updates`, `POST /logs/client`.
- **Access:** service-level — only `MANAGER`/`SUPER_ADMIN` per `logs.service.ts` (manager scoped to managed branches).
- **Status:** Active.

## 8. Lookups — `backend/src/modules/lookups/`

- **Purpose:** dynamic centralized lists (`LookupOption` by `LookupKind`: departments, ticket categories, remote-support types, etc.).
- **APIs:** `GET /lookups` (all roles), admin-only writes.
- **Status:** Active; small module.

## 9. Permissions — `backend/src/modules/permissions/` (added 2026-12-15)

- **Purpose:** dynamic role-permission catalog and management (Phase 1) plus granular user overrides (2026-12-15). Files: `permission-catalog.ts` (70 keys/13 modules + defaults + legacy derivation map; `agents.identity.resolve` added 2026-12-31, derived from `agents.manage`), `permissions.service.ts`, `permission-checks.ts` (central evaluation), `permissions.guard.ts`, `permissions.decorator.ts`, `permissions.controller.ts`, `dto/update-role-permissions.dto.ts`.
- **APIs:** `GET /roles/permissions/catalog`, `GET /roles/permissions?role=`, `PUT /roles/permissions`, `GET /roles/users`, `GET /roles/user-overrides?userId=`, `PUT /roles/user-overrides` — all SUPER_ADMIN-only (guard + service). Effective `user.permissions[]` is computed per request in `AuthGuard` (DENY → ALLOW → role → legacy derivation; SUPER_ADMIN synthetic full catalog) and exposed additively by `GET /auth/me|settings`.
- **Dependencies:** Prisma (`Permission`/`RolePermission`), LogsService (audit), AuthModule types. No existing guard/service was removed; classic `@Roles` + service scope checks run in parallel.
- **Status:** Active (dev-verified). See [`AUTHORIZATION_AND_RBAC.md`](./AUTHORIZATION_AND_RBAC.md).

## 10. Common / cross-cutting — `backend/src/common/`

- `prisma/`: global `PrismaService` (index middleware logs slow >1s and failed operations to `ApplicationLog`).
- `security/`: `SlidingWindowRateLimiterService` (global module, added in hardening) + `client-ip.ts`.
- `health/`: `GET /health/live`, `GET /health/ready` (added in hardening; public).

## 11. Frontend module map

- Pages (35): dashboards (`Home`, `ManagerDashboard`, `AdminDashboard`), tickets (`EmployeeTickets`, `AdminTicketCreate`, `TicketAnalytics`), inventory (`DeviceList`, `DeviceDetail`, `DeviceScans`, `SoftwareInventory`, `MyEquipment`), assets (`Assets`, `AssetCreate`, `AssetDetail`, `AssetMaintenance*`, `AssetAnalytics`, `AssetTypeSettings`), users (`LocalUsers`, `CpanelUsers`, `Login`, `Register`, `ForgotPassword`, `Settings`), knowledge (`KnowledgeBase*`), agents (`WindowsAgents`, `PendingDeviceIdentities` at `/agents/pending-identities`, `WindowsAgentUpdates`), reports (`ReportsCenter` with tabs Overview / Assets / Tickets / Inventory & Agents / Software compliance / Activity & Audit), system (`SystemLogs`), plus `BranchPatternSettings`, `ListsSettings`, and permissions (`RolePermissions`, SUPER_ADMIN-only at `/settings/permissions`).
- Role redirects are defined in `App.tsx` (employee → `/my-equipment`, admin/manager → dashboards, etc.).
- Tickets UI must reuse `components/tickets/TicketList`, `TicketRow`, `TicketDetails` (repo rule).
- API layers: `lib/api.ts`, `lib/ticketsApi.ts`, `lib/logsApi.ts`; domain helpers in `lib/` (barcode, printing, labels, retirement, dates).
- Shared overlay: `components/ui/FloatingPanel.tsx` (Floating UI + body Portal) backs every dropdown/menu/suggestion panel — `CentralizedSelect`, `CpanelEmployeePicker`, `TicketForm` email suggestions, and the `DeviceList` row-actions menu. Native `<select>` elements stay native with shared control tokens from `index.css` (see D-13 in `DECISIONS.md` and section 7.5 of the UI standards skill).

## 12. Software Compliance — `backend/src/modules/software-compliance/` (added 2027-01-01)

- **Purpose:** mandatory-software policies and per-device compliance (CRITICAL missing / ERROR outdated / COMPLIANT / UNKNOWN / EXEMPT) derived from the existing Windows Agent software inventory. No second inventory system: `MasterSoftware` is reused as the policy catalog and `InstalledSoftware` remains the only software inventory.
- **Files:** `software-compliance.controller.ts`, `software-compliance.service.ts`, `software-compliance-evaluation.ts` (pure rules), `dto/software-policy.dto.ts`, `dto/software-compliance-query.dto.ts`; shared helpers `backend/src/common/software/{software-matching.ts,version-compare.ts}`.
- **APIs:** `/software-compliance/overview`, `/policies` (+ `:id`, `:id/devices`, `:id/history`, `:id/exemptions`, `POST :id/status`), `/devices/:deviceId`, `/report`, `/report/export.csv` (UTF-8 BOM, all filtered rows).
- **Dependencies:** Prisma (`MasterSoftware`, `InstalledSoftware`, `SoftwarePolicyAlias/Target/Exemption/History`), `ApplicationLog` audit, `PermissionsGuard` + service-level branch scoping (`BranchPattern`).
- **Status:** implemented in source and unit/build verified in the original implementation task; migration status **Not Verified** in the current task. A prior local-development application note is historical; live DB/browser/Windows flows were not verified here. See [`SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md`](./SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md).
- **Reports Center integration (2027-01-01):** Software Compliance is a section of the centralized Reports Center (`/reports?tab=software`). The Overview tab shows backend-derived cards (overall rate, critical, update required, unknown) that deep-link to the section with a `state` filter. The section adds summary metrics, a server-side per-software breakdown (`software` array in `GET /software-compliance/report`), and a device-level table with branch/department/device/software/criticality/status/inventory-freshness filters, shared pagination, device-detail links and the existing CSV export. No new endpoint, no new permission key (reuses `software.compliance.view` / `software.compliance.export`), no Prisma change.

## Status summary

All modules above are implemented and wired in `app.module.ts` / `App.tsx`. Inactive legacy data (AD/onboarding/cPanel sync) exists only as Prisma models/tables and historical records — no active controllers. See [`KNOWN_ISSUES.md`](./KNOWN_ISSUES.md) for debt per module.
