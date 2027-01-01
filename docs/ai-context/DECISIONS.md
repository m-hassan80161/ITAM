# Architectural Decision Log

Format: Decision — Reason — Alternatives — Consequences — Evidence. Dates only when verified; otherwise “before audit”.

## D-01 — Session cookies instead of JWT for user auth
- **Decision:** HttpOnly `SameSite=Strict` cookie; only SHA-256 token hash in `AdminSession` (24h / 30d remember-me).
- **Reason:** Server-side revocation (disable/password change kills all sessions); no token in JS storage.
- **Alternatives:** JWT access/refresh (not adopted; `JWT_SECRET` in env example is legacy — verify before removal).
- **Consequences:** DB lookup per request; CSRF defense rests on SameSite today (M-04).
- **Evidence:** `auth.controller.ts`, `auth.guard.ts` (verified).

## D-02 — Prisma migrations only; never `db push` on real data
- **Decision:** Ordered SQL migrations via `prisma migrate deploy`; production backs up first, verifies schema after.
- **Reason:** Data preservation (backfills, sequential numbers) and auditable deploys.
- **Alternatives:** `db push`/reset shortcuts (forbidden in `docs/SETUP.md`).
- **Consequences:** Baselining complexity for pre-history DBs (procedures in SETUP).
- **Evidence:** `docs/SETUP.md`, `deploy.yaml` (verified).

## D-03 — Retain legacy AD/onboarding/cPanel tables and history
- **Decision:** Inactive integrations removed from runtime; tables/records retained. cPanel survives only as an internal mail/display-name registry.
- **Reason:** Avoid destructive data loss; history still referenced by assignment/claim workflows.
- **Alternatives:** Drop tables/models (rejected without retention decision).
- **Consequences:** Schema/review cost (L-04); do not delete “unused” models casually.
- **Evidence:** `docs/ARCHITECTURE.md`, Prisma schema (verified).

## D-04 — Attachments as Base64 text in PostgreSQL (current)
- **Decision:** Ticket/KB attachments, asset photos/invoices stored as data URLs in text columns; Agent MSIs are files on a volume.
- **Reason:** Transactional simplicity; no extra storage service today.
- **Alternatives:** Volume/object storage + DB metadata (deferred — M-08).
- **Consequences:** DB/backup/restore growth with attachment volume; content fetched by ID on demand.
- **Evidence:** Prisma models + services (verified).

## D-05 — Agent updates require detached RSA signatures end-to-end
- **Decision:** Server verifies at publish; Agent verifies SHA-256 + RSA before `msiexec`; no unsigned path.
- **Reason:** Endpoint code execution needs stronger proof than the per-Agent Bearer secret.
- **Alternatives:** TLS+Bearer only (rejected). Authenticode additionally recommended (not verified implemented).
- **Consequences:** Signing-key custody is critical-path (C-01); releases need exact-byte signing.
- **Evidence:** `windows-agent.service.ts`, `AgentWorker.cs` (verified).

## D-06 — Defense-in-depth authorization (guards + decorators + service scope)
- **Decision:** Global session guard, selective `@Roles`, extensive service-level branch/ownership checks.
- **Reason:** Branch-scoped rules cannot be expressed by roles alone.
- **Alternatives:** Roles-only RBAC (insufficient).
- **Consequences:** New endpoints need service checks (H-04); Phase-2 test matrix required.
- **Evidence:** guards + services (verified).

## D-07 — Branch is a first-class authorization dimension
- **Decision:** Tickets/assets/logs/analytics scoped by `branch`/`managedBranches`; ticket origin branch preserved while current branch follows the handling admin.
- **Reason:** Multi-branch support with cross-branch queues/transfers.
- **Consequences:** Manager visibility is scoped, not global; many service predicates.
- **Evidence:** tickets/logs services, `docs/ARCHITECTURE.md` (verified/documented).

## D-08 — Production deploy only from merged `devolp → main` PR with exact-SHA CI
- **Decision:** `devolp` push CI builds/scans/publishes immutable images; merged PR triggers self-hosted CD for that SHA.
- **Reason:** No untested/direct production deploys; reproducible provenance.
- **Alternatives:** Deploy on `main` push/manual dispatch (not used).
- **Consequences:** Rollback is image-only (H-06).
- **Evidence:** `main.yaml`, `deploy.yaml`, `docs/CI-CD.md` (verified).

## D-09 — In-memory sliding-window throttling (Phase 1)
- **Decision:** Per-instance limiter (login 10/15min username+IP; config password 5/15min) under Nginx limits.
- **Reason:** Immediate app-level defense without schema/dependency changes; single-backend deployment today.
- **Alternatives:** DB/Redis limiter or lockout columns (deferred).
- **Consequences:** Resets on restart; no multi-instance coordination (**verify before scaling out**).
- **Evidence:** `common/security/*` (verified).

## D-10 — CSP introduced as Report-Only first
- **Decision:** Report-Only CSP + security headers now; enforcement deferred.
- **Reason:** Avoid breaking RTL UI/inline styles before browser validation.
- **Alternatives:** Immediate enforcing CSP (breakage risk).
- **Consequences:** CSP is observability-only until Phase-1 live validation.
- **Evidence:** Nginx configs (verified).

## D-12 — Dynamic permissions Phase 1: additive catalog, parallel-run enforcement (2026-12-15)
- **Decision:** Add `Permission`/`RolePermission` + `@Permissions`/`PermissionsGuard` and a SUPER_ADMIN-only management page/API, while keeping every existing `@Roles` route and service-level branch/ownership check untouched. Roles stay the `UserRole` enum; SUPER_ADMIN gets the full catalog synthetically and never has rows.
- **Reason:** Zero-surprise rollout with identical default access (EMPLOYEE=7, ADMIN=40, MANAGER=17 keys mirrored from current behavior); permissions can be tightened later per-endpoint without a big-bang cut-over.
- **Alternatives considered:** Replacing `RolesGuard`/service checks immediately (rejected: high regression + lockout risk); per-user permission overrides (rejected: role-level only per requirements); Redis/DB session cache for permissions (unnecessary — per-request DB read makes changes effective on the next request).
- **Consequences:** Two authorization layers coexist until Phase 2 migrates endpoints gradually; management surface is hard-gated to SUPER_ADMIN in Phase 1 even though the `roles.permissions.manage` key exists for future delegation; `tickets.view_all` is catalog-only until scope semantics are wired.
- **Evidence:** migration `20261215130000_dynamic_role_permissions` (dev DB only), `backend/src/modules/permissions/`, live API verification (403 for EMPLOYEE/ADMIN on catalog, 400 on SUPER_ADMIN tamper, same-session propagation).

## D-13 — Floating UI portal dropdowns + semantic control tokens (2026-12-15)
- **Decision:** All dropdown/listbox/menu/suggestion overlays render through one shared `FloatingPanel` (`@floating-ui/react-dom` 2.1.9 as a direct dependency, React body Portal, `offset/flip/shift/size` middleware, `fixed` strategy, `autoUpdate`, internal scroll, `--z-floating: 70`). Native `<select>` stays native and shares central control tokens in `index.css` (`--control-*`, `--surface*`, `--text*`, `--dropdown-*`). Dark Mode remains OFF; a future `[data-theme="dark"]` block only remaps the semantic aliases.
- **Reason:** Measured baseline layout shift of +134px on open (e.g. `/devices` 939→1073, `/manager/dashboard` 1768→1902) plus clipping inside overflow/table/modal ancestors. Panels now live outside the document flow, so opening them never moves page content and is never clipped.
- **Alternatives considered:** Hand-written positioning engine (rejected — Floating UI already solves flip/shift/size/autoUpdate); replacing every native select with a custom select (rejected — native selects stay, only their shared styling is unified); big-bang redesign / Dark Mode now (deferred — tokens are prepared, components migrate gradually).
- **Consequences:** Component APIs, keyboard behavior, selection flows, RBAC and business logic unchanged. One dismiss owner per component (`FloatingPanel.onDismiss`); legacy `rootRef.contains(target)` listeners must be removed when a panel is portaled, and toggle buttons stop `mousedown` propagation so the toggle's `click` can open the panel. Adopters: `CentralizedSelect`, `CpanelEmployeePicker`, `TicketForm` email suggestions, `DeviceList` row-actions menu.
- **Evidence:** `frontend/src/components/ui/FloatingPanel.tsx`, `frontend/package.json` (`@floating-ui/react-dom`), `frontend/src/index.css` tokens + print hide for `.it-floating-panel`; real-mouse CDP checks on the 4173 preview (document height unchanged on open: 1125→1125 devices, 1768→1768 manager dashboard; selection and outside-close verified for all four adopters).

## D-14 — Manual resize removed platform-wide (2026-12-15)
- **Decision:** Remove every user-draggable resize affordance: the per-frame corner handles injected by `useResizableFrames` (deleted, along with its `App.tsx` wiring) and the per-column handles/persistence in `ResizableTable` (kept as a plain fixed-width table wrapper; `initialWidths` still honored, saved widths ignored). Textareas get a central `resize: none`. No `ResizeObserver` existed; none may be reintroduced for manual sizing.
- **Reason:** Consistent, predictable layout owned by CSS (Grid/Flex, `min-w-*` + `overflow-x-auto` table containers, responsive breakpoints) instead of per-user dragged pixel sizes persisted in `localStorage`.
- **Alternatives considered:** Keeping keyboard-only resizing (rejected — still manual resize); renaming `ResizableTable` everywhere (deferred — the name is retained solely to avoid touching 13 call sites; it no longer resizes anything); `resize: vertical` on textareas (rejected — all manual resizing is off).
- **Consequences:** Tables/cards/panels/sidebar/textareas cannot be resized by mouse, touch, or keyboard. Horizontal scroll containers and breakpoint layouts still provide access to wide content; print styles unchanged. No API, RBAC, or business-logic impact.
- **Evidence:** `frontend/src/components/ui/ResizableTable.tsx` (plain table), `frontend/src/App.tsx` (hook wiring removed), `frontend/src/index.css` (`resize: none`, handle CSS deleted); codebase search confirms no `useResizableFrames`/`ui-resize-handle`/`cursor-*-resize`/`ResizeObserver` remains.

## D-15 — Uniform dropdown max-height with internal scrolling (2026-12-15)
- **Decision:** `FloatingPanel` enforces one height policy for every floating dropdown/menu/suggestion panel: cap = `min(FLOATING_PANEL_MAX_HEIGHT = 320px, availableHeight)` computed by Floating UI's `size()` middleware (padding 8 via `flip`/`shift`), so panels flip upward near the bottom and never overflow the viewport on desktop, tablet, or mobile. Only the body region (`.it-floating-scroll`) scrolls internally with wheel/touch and `overscroll-contain`; `header` (search) and `footer` (pagination/actions) slots stay pinned. Consumers must not add nested scroll wrappers or per-component `maxHeight` overrides.
- **Reason:** Per-component caps had drifted (208/256/420px, one unbounded action menu), pagination scrolled away with long lists, and bottom-of-viewport anchors could overflow. A single owner in the shared panel guarantees identical behavior everywhere without repeated CSS.
- **Alternatives considered:** CSS-only `max-height` per call site (rejected — repeats the rule and cannot adapt to viewport space or flip); raising the cap per component (rejected — defeats uniformity); applying the cap to accordions/disclosures (rejected — they are in-flow page content, not floating panels).
- **Consequences:** Long lists scroll inside the panel only; the page behind never shifts or chains scroll. `CentralizedSelect` pagination is now pinned in the footer slot. Exempt by design: in-flow accordions (`DeviceMovementHistory`, log stack traces), the full-height sidebar nav scroll region, and the embedded (non-floating) `RolePermissions` user list, which keeps its existing page-flow `max-h-80` + shared thin scrollbar.
- **Evidence:** `FloatingPanel.tsx` (`FLOATING_PANEL_MAX_HEIGHT`, `effectiveMaxHeight`, header/footer/scrollable slots), `index.css` (`.it-floating-scroll` + `--scrollbar-*` tokens), `CentralizedSelect.tsx` (footer pagination); final build + real-mouse browser verification recorded in `LATEST_HANDOVER.md`.

## D-16 — Hardware-based Device Identity + explicit manual reassociation (2026-12-31)

- Physical Device identity uses only BIOS serial (primary) and physical MAC addresses (secondary), stored in `DeviceIdentity` with active-uniqueness enforced by a partial unique index and historical (`REPLACED`) rows preserved. computerName, installId, baseboard serial and SMBIOS UUID are never identity values.
- Ambiguous/duplicate/conflicting/missing identifiers create `PENDING_IDENTITY_RESOLUTION` Agent records instead of Devices or TrackedAssets; administrators resolve them through a permission-gated, explicitly confirmed and reasoned reassociation API that records an immutable audit row and preserves Device ID, TrackedAsset ID/relationship and previous Agent records.
- Manual reassociation uses `assetMode: "preserveOnly"` so existing TrackedAsset links are updated/preserved but never newly created or transferred during resolution.

## D-11 — Code truth over stale SETUP wording (enrollment)
- **Decision:** Record enrollment as open/unauthenticated (C-02) per current code, not “one-time-token” per older SETUP text.
- **Reason:** Implemented system is the source of truth; stale docs must not imply false assurance.
- **Consequences:** Correct `docs/SETUP.md` only in a separate approved docs task; until then trust this log + code.
- **Evidence:** `windows-agent.controller.ts/service` vs `docs/SETUP.md` (verified conflict).

## D-17 — Agent-generated credential rotation (2026-12-31)

- **Decision:** Credential rotation is a two-phase, **agent-generated** flow: an administrator opens a 24 h window (`credentialRotationRequestedAt/ExpiresAt`); the heartbeat tells the Agent a rotation is due; the Agent generates a 32-byte secret, stages it in `credential.bin.next`, submits it to `POST /windows-agent/credential/rotate` **authenticated with its current credential**, and promotes it only after the server confirms. The server keeps only the SHA-256 hash and swaps it with a compare-and-swap on the previous hash.
- **Reason:** Server-issued secrets would require storing plaintext (or a second encrypted secret) until delivery; the agent-issued variant never stores a secret server-side, fits the existing bearer contract, recovers from a lost response (the staged credential is verified through `GET /windows-agent/credential/status`), and cannot lock a device out — the old credential stays valid until the swap.
- **Alternatives rejected:** server-generated secret stored encrypted at rest (new key-management surface); rotation via re-enrollment (reinstall/token everywhere); a separate “pending secret” hash column with its own guard (more state, no security gain over CAS on the live hash).
- **Consequences:** rotation needs the Agent online within the 24 h window and an updated Agent build; older Agents ignore the directive until upgraded. A revoked credential cannot be rotated — it must re-enroll.
- **Evidence:** `windows-agent.service.ts` (`requestCredentialRotation`, `rotateAgentCredential`), `windows-agent.controller.ts`, `AgentWorker.cs` (`ProcessCredentialRotationAsync`, `CompleteRotationAsync`), `agent-credential-lifecycle.service.spec.ts`.

## D-18 — DPAPI `CurrentUser` kept; directory/registry ACLs added (2026-12-31)

- **Decision:** The Agent credential stays DPAPI-protected with `DataProtectionScope.CurrentUser` under the LocalSystem service profile; instead of switching to `LocalMachine`, the Agent now ACL-restricts `%ProgramData%\ITAM\WindowsAgent` (SYSTEM + Administrators) and `HKLM\SOFTWARE\ITAM\WindowsAgent` (SYSTEM/Administrators full, Users read-only) and writes secrets atomically.
- **Reason:** `LocalMachine` DPAPI is decryptable by **any** interactive user on the device, which is weaker than a SYSTEM-profile `CurrentUser` blob. The original M-10 suggestion would have reduced security for a fleet-wide secret.
- **Alternatives rejected:** `LocalMachine` scope (weaker); moving the secret to the registry (no DPAPI); a separate credential service (unnecessary complexity).
- **Consequences:** the tray app cannot read the secret (it never needed to) and keeps read-only access to `ServerUrl`. Non-elevated writes to `ServerUrl`/`EnrollmentToken` are no longer possible — acceptable because MSI/GPO/`Change-ITAMAgentServer.ps1` run elevated/SYSTEM. Hardening is best effort and unverified at runtime.
- **Evidence:** `AgentConfiguration.cs` (`HardenStorage`, `HardenDirectory`, `HardenRegistryKey`, `WriteAtomic`); `SECURITY_AUDIT.md` M-10.

## D-19 — Update recovery via local marker; why the Agent still exits before `msiexec` (2026-12-31)

- **Decision:** The Agent keeps exiting immediately after starting `msiexec` (required: Windows Installer must be able to stop the service), but now writes `update-state.json` before starting it, records `update-failure.json` for a failed version (24 h suppression), and reports the real outcome on the next start (`CURRENT` when the marker matches the running build, `FAILED` with the installer-log path after a rollback).
- **Reason:** Waiting for `msiexec` inside the Agent would deadlock against the MSI's “stop service” step; spawning an external watchdog would add an executable/script the service must trust. The marker turns an otherwise silent rollback into a reported, non-repeating failure while keeping the previous build running.
- **Alternatives rejected:** synchronous wait (deadlock risk); detached PowerShell watchdog (arbitrary-script surface); silent hourly retry of a failing package (fleet-wide failure loop).
- **Consequences:** an interrupted install is reported on the next service start (boot or SCM recovery) rather than instantly; a rollback always leaves the Agent operational on the previous version.
- **Evidence:** `AgentWorker.cs` (`InstallUpdateAsync`, `RecoverInterruptedUpdateAsync`), `AgentConfiguration.cs` (`WriteUpdateMarker`, `RecordUpdateFailure`).

## D-20 — Automatic (tokenless) Agent enrollment with server-issued per-device credentials (2026-12-31)

- **Decision:** Remove the per-device enrollment token entirely. A freshly installed Agent enrolls itself over TLS with `installId` + hardware identity, and the server issues a unique 32-byte credential (hash-only storage). Abuse resistance moves to the infrastructure and identity layers: Nginx `limit_req` + 2 MB body cap on the exact enrollment location, per-IP and global application rate limits, a persistent kill switch (`WindowsAgentEnrollmentPolicy`), transactional identity resolution with advisory locks, an anti-takeover rule, and audit logging.
- **Reason:** the token model required one secret per device, manual MSI/GPO provisioning and left a locally readable secret on the endpoint (SA-04). It blocked the explicit business requirement of one universal MSI + automatic enrollment while adding no per-device security beyond the credential that already exists.
- **Alternatives rejected:** keeping tokens (operational cost, per-device MSI); a shared fleet enrollment secret (worse than tokens — one leak enrols the fleet and it must be embedded somewhere); mTLS device certificates (needs PKI/device identity issuance that the project does not have); IP allow-listing only (breaks remote branches, no per-device control).
- **Consequences:** enrollment is **open to anyone who can reach the endpoint** (documented residual risk). A new installation can no longer silently take over a Device that an active Agent still reports for (`DEVICE_ALREADY_HAS_ACTIVE_AGENT` → manual identity resolution). A revoked credential is never self-recovered, otherwise revocation would be meaningless without tokens. Large NAT'd rollouts may need a higher per-IP limit.
- **Evidence:** `windows-agent.service.ts` (`enroll`, `assertAutomaticEnrollmentAllowed`, `setEnrollmentPolicy`), `dto/agent-enrollment-policy.dto.ts`, `nginx/{default,production}.conf`, `AgentWorker.cs` (`EnrollAsync`, `HandleCredentialRejectionAsync`), `Package.wxs`, `Install-ITAMAgent-Gpo.ps1`, `pages/WindowsAgents.tsx`; design in `AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`.

## D-21 — Service protection implemented as self-applied DACL + recovery, not an MSI custom action (2026-12-31)

- **Decision:** The Agent service hardens itself on every start (`AgentServiceProtection.Apply`) instead of relying on WiX `ServiceConfig`/custom actions: it rewrites its own service DACL with `SetServiceObjectSecurity`, configures `SERVICE_CONFIG_FAILURE_ACTIONS`, and restricts the install/state directories.
- **Reason:** the running service is `LocalSystem` and therefore already owns `WRITE_DAC` on its own object, so no installer sequencing, custom-action plumbing or extra MSI content is required; the protection is re-applied after tampering and on every boot, and it cannot drift from the MSI version.
- **Alternatives rejected:** WiX `util:ServiceConfig`/`ServicePermissionEx` (version-specific, unverifiable here, applied once at install so a later DACL edit would persist); a `sc.exe sdset` custom action (extra elevation path, same one-shot weakness); an installer-run PowerShell hardening script (adds a script the service must trust and a sequencing risk).
- **Consequences:** protection takes effect when the service first starts (not at file-copy time); a failure is logged and skipped rather than failing the install; the DACL is verifiable on any device with `sc.exe sdshow`. Runtime behaviour is **unverified** until the Windows test matrix runs.
- **Evidence:** `agent/ITAM.WindowsAgent/AgentServiceProtection.cs`, `AgentWorker.cs` (`ExecuteAsync`), `AGENT_SERVICE_PROTECTION_DESIGN.md`.

## D-23 — Physical disks, storage technology, interface and form factor are separate records (2027-01-01)

- **Decision:** Model a physical disk (`DiskDrive`) and its logical volumes (`StorageVolume`) as separate records. Store the storage technology (`HDD`|`SSD`|`UNKNOWN`), the interface/protocol (`SATA`|`NVME`|`SAS`|`USB`|`SCSI`|`OTHER`|`UNKNOWN`) and the physical form factor (`M.2`|`2.5_INCH`|`3.5_INCH`|`PCIe_CARD`|`OTHER`|`UNKNOWN`) as three independent fields, and store the manufacturer-rated capacity in bytes (`physicalCapacityBytes`) as the authoritative value. Legacy `totalSpaceGb`/`freeSpaceGb` (binary gibibytes) and the `DiskType.NVME` enum value are retained, never rewritten.
- **Reason:** the previous single `type` field conflated technology and protocol (`NVME` was written as a third "technology"), the Agent defaulted any unrecognised model to `HDD`, and the Workspace printed the binary `totalSpaceGb` as "GB" directly under that label. The result was a `SanDisk SD8SN8U` SSD displayed as `HDD - 238.47 GB` instead of an SSD with a 256 GB physical capacity. Mixing the concepts also made volume free space look like disk capacity.
- **Alternatives rejected:** a wider enum on the existing field (still merges three concepts and needs a data rewrite); inferring M.2 from NVMe or NVMe from SSD (physically wrong: M.2 SATA exists, and form factor is not exposed by the APIs); deriving the physical capacity from partition/volume sizes (that is exactly the reported defect); a model-name table (an invented hardware property and unmaintainable per disk).
- **Consequences:** the Agent sends structured hardware evidence plus the derived values, and the server re-normalizes both (`storage-classification.util.ts`) so legacy payloads (`type = NVME`, no new fields) still classify correctly. Unknown hardware yields `UNKNOWN`/`NULL` and the UI says "not detected" instead of inventing a value. M.2/2.5"/3.5" detection remains unavailable on Windows, so **no claim of universal M.2 detection is made**. Requires the additive migration `20270101120000_physical_storage_inventory`; an older Agent and an older backend image both keep working.
- **Evidence:** `agent/ITAM.WindowsAgent/PhysicalStorageClassifier.cs`, `DeviceInventoryCollector.cs` (`CollectPhysicalDisks`, `BuildPhysicalDisk`, `CollectDiskVolumes`), `backend/src/modules/inventory/storage-classification.util.ts` + spec, `inventory.service.ts` (`ingest`, `getDeviceDetail`), `frontend/src/lib/storageLabels.ts` + `frontend/tests/storageLabels.test.ts`, `pages/DeviceDetail.tsx`.

## D-22 — SYSTEM keeps the full service mask; non-crash exits count as failures (2027-01-01)

- **Decision:** In the self-applied service DACL, `SY` is granted the full mask `CCDCLCSWRPWPDTLOCRSDRCWDWO` (not the Windows default `CCLCSWRPWPDTLOCRRC`), and `SERVICE_CONFIG_FAILURE_ACTIONS_FLAG` (`FailureActionsOnNonCrashFailures`) is enabled alongside the restart actions.
- **Reason:** the Agent installs its own updates by launching `msiexec /i` from the LocalSystem service. A major upgrade has to stop, **reconfigure** and **delete** the existing service object, which requires `SERVICE_CHANGE_CONFIG` and `DELETE` for SYSTEM. With the default mask the self-update path would fail with access denied on every already-installed device — i.e. the protection would break the update channel it is supposed to protect. The flag makes a non-zero exit (not only a hard crash) recoverable, without turning a clean `Stop-Service` or the authorized maintenance exit into a restart loop.
- **Alternatives rejected:** leaving SYSTEM at the default mask and letting MSI fail (breaks updates); granting SYSTEM `DELETE` only (still fails the reconfigure step); disabling the DACL during updates (reintroduces the window an ordinary user could exploit); relying on owner-implicit `WRITE_DAC` (Windows Installer does not re-write DACLs, so it does not help).
- **Consequences:** no change for interactive users (they keep read-only service access); LocalSystem gains nothing it could not already obtain. Still **unverified on Windows** — `sc.exe sdshow` and a real self-update must confirm it.
- **Evidence:** `AgentServiceProtection.cs` (`ServiceSddl`, `TryApplyRecoveryActions`), `AGENT_SERVICE_PROTECTION_DESIGN.md` §3–§4.

## D-24 — Storage snapshots need an attested completeness, and physical capacity needs a provenance (2027-01-01)

- **Status:** The correlation rule in item (3) is superseded by D-25. Completeness gating and capacity provenance remain in force.
- **Decision:** (1) The Agent reports `storageCollectionStatus` = `COMPLETE` | `PARTIAL` | `FAILED` for every supported snapshot, and the server replaces `DiskDrive`/`StorageVolume` rows **only** for `COMPLETE`; `PARTIAL`/`FAILED` keep the previous rows, and a snapshot without a status (older Agent) may only seed a device with no storage rows yet. (2) Physical capacity is persisted only with explicit `capacitySource = PHYSICAL_DEVICE`. (3) Volumes are associated only through documented `MSFT_DiskToPartition`/`MSFT_PartitionToVolume` associations, with `AMBIGUOUS`/`UNASSOCIATED` records preserved instead of guessed.
- **Reason:** the independent review confirmed that a failed WMI query was indistinguishable from an empty machine, so a transient provider failure deleted valid disk records; that `MSFT_Disk.Size` (possibly a RAID/Storage Spaces/virtual disk) was presented as a manufacturer's physical capacity; and that `MSFT_PhysicalDisk.DeviceId == MSFT_Disk.Number` is **not** a documented association, so a numeric coincidence could attach a physical model/serial to the wrong disk.
- **Alternatives rejected:** "no disks returned means the provider failed" (invents a status from a count and freezes legitimately empty machines); keeping the old replace-every-scan behaviour (loses data); trusting the disk number alone (undocumented); dropping unassociated/ambiguous volumes (loses discoverable information) or attaching them to the first disk (invents a relationship); a `StorageVolumeDisk` join table now (a schema redesign beyond a controlled remediation — documented as the recommended next step instead).
- **Consequences:** storage information for a device can lag behind the last scan while the collection is incomplete, which the Workspace now states explicitly (`Device.storageCollectionStatus` + a banner). Devices whose last scan came from an Agent without the completeness field keep their previously stored storage (they can no longer overwrite it) until the new Agent scans them — a deliberate data-safety trade-off documented in `KNOWN_ISSUES.md`. Requires the additive migration `20270101140000_physical_storage_integrity`.
- **Evidence:** `agent/ITAM.WindowsAgent/PhysicalStorageClassifier.cs`, `DeviceInventoryCollector.cs` (`CollectPhysicalStorage`, `CollectStorageWithoutStorageApi`, `BuildVolumeClaim`), `backend/src/modules/inventory/storage-classification.util.ts` (`shouldReplaceStorageInventory`, `normalizePhysicalDisk`, `normalizeDeviceStorageVolumes`) + spec, `inventory.service.ts` (`ingest`), `frontend/src/lib/storageLabels.ts` (`diskCapacityText`, `storageCollectionNotice`, `volumeAssociationLabel`), `agent/ITAM.StorageRules.Checks`.

## D-25 — Physical identity correlation requires a unique storage-object identity (2027-01-01)

- **Decision:** Merge `MSFT_Disk` and `MSFT_PhysicalDisk` observations only when non-empty `MSFT_StorageObject.UniqueId` values match exactly and are unique on both sides. Microsoft documents this property as the identity of the same logical storage object across provider views; `ObjectId` may differ between paths. Never join using disk number, equal capacity, model, bus compatibility, RAID, or virtualization alone. If IDs are missing, duplicated, or unmatched, preserve both observations without copying physical identity to the OS row. When merged, OS disk number/volumes and legacy OS capacity remain from `MSFT_Disk`; manufacturer identity and `PHYSICAL_DEVICE` capacity remain sourced only from `MSFT_PhysicalDisk`. Missing stable volume identity or conflicting volume metadata makes storage `PARTIAL`; unexpected storage exceptions produce an isolated `FAILED` result.
- **Reason:** heuristic matching does not prove identity, particularly for RAID, virtual disks, and USB layouts. A documented, exact, unambiguous object identity can remove duplicate representations without guessing.
- **Alternatives rejected:** joining by matching disk number, capacity, model, bus, or RAID topology; copying Win32 OS-disk identity fields as proven physical identity; inferring physical capacity from byte presence without explicit provenance.
- **Consequences:** when the provider exposes a unique matching identity, one row can retain both the physical facts and OS associations. Otherwise the OS and physical rows remain separate, favoring correctness over a speculative merge. Existing duplicate rows are replaced only after a successful `COMPLETE` snapshot; no schema change is required. Real-hardware behavior remains **Not Verified**.
- **Evidence:** [`MSFT_StorageObject`](https://learn.microsoft.com/en-us/windows-hardware/drivers/storage/msft-storageobject), `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs` (`CollectPhysicalStorage`, `BuildOsDiskSnapshot`, `BuildUnassociatedPhysicalDiskSnapshot`, `BuildVolumeClaim`), `agent/ITAM.WindowsAgent/StorageCollectionRules.cs`, `agent/ITAM.WindowsAgent/AgentUpdateScheduleRules.cs`, `agent/ITAM.StorageRules.Checks/Program.cs`, `frontend/src/lib/storageLabels.ts` + tests.
