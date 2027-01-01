# Known Issues and Technical Debt

Severity IDs cross-reference [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md). “Open” means not implemented/verified at documentation time.

## Critical / High (open)

| ID | Issue | Status |
|---|---|---|
| C-01 | Agent signing private key previously in Git history | Rotation/containment **Not Verified**; treat as compromised until owner-approved evidence closes it |
| C-02 | Historical public-enrollment finding | Public HTTPS automatic enrollment is an approved design, not by itself a current Critical vulnerability. Abuse/resource-exhaustion risk remains; controls are source-level and Windows/deployment behavior is **Not Verified**. See M-14 and H-07 for enrollment anti-takeover fixes. |
| H-03 | Local DB backups still inside project tree (600 now; relocation pending) | Partial |
| H-04 | No route×role RBAC test matrix; authorization partly service-level | Open |
| H-05 | Agent fleet list unbounded + writes inside GET | Open |
| H-06 | Rollback never restores DB automatically | Open (by design; needs drills) |
| H-07 | Public enrollment could restore a revoked Agent credential | **Fixed in source 2027-01-01:** existing non-deleted Install IDs now return `409` without changing the Agent or issuing a replacement secret. Focused tests and backend type-check passed; live/Windows verification is **Not Verified**. |

## Medium (open unless noted)

| ID | Issue | Notes |
|---|---|---|
| M-04 | CSRF protection = SameSite only | Add Origin/Referer validation |
| M-06 | Compose Nginx ports bind all interfaces by default | **Reopened 2027-01-01:** development defaults to `NGINX_BIND_IP=0.0.0.0`; production publishes 8080/8443 without a host-IP restriction. Confirm intended exposure/firewall or bind to a narrower address. |
| M-07 | `TicketAttachment.ticketId` index missing | EXPLAIN first |
| M-08 | Base64 attachments in PostgreSQL | Growth/backup cost |
| M-09 | Agent whole-MSI memory load; WMI without timeouts | Stream + bound |
| M-10 | Agent DPAPI scope/pipe ACLs/file ACLs | **Partial (2026-12-31):** directory + registry ACLs and atomic secret writes implemented in code; DPAPI `CurrentUser` kept intentionally; pipe ACLs still open; runtime unverified. **2027-01-01:** the service DACL now grants SYSTEM the full mask so the SYSTEM-run self-update cannot be blocked by the hardening itself (DECISIONS D-22); still unverified on Windows |
| M-13 | Agent credential lifecycle (rotation/revocation/401 handling/backoff/interrupted updates) | **Fixed in code 2026-12-31**; migration status **Not Verified**; Windows runtime **Not Verified** |
| M-14 | Fresh Agent enrollment could take over a Device with only inactive Agent rows | **Fixed in source 2027-01-01:** a new install ID now requires administrator identity resolution whenever any Agent row is associated with the matched Device. Same-install revoked-credential recovery is separately fixed under H-07; live/Windows verification **Not Verified**. |
| M-11 | Vite Preview in prod image; unpinned dev/pgAdmin bases | Static serving + pinning (separate changes) |
| M-12 | CI has no PR checks; Agent MSI build needs a magic commit phrase | **Open:** `.github/workflows/agent-build.yaml` only builds when the latest commit message contains literal `agent update`; ordinary Agent changes can skip the MSI workflow. |
| M-16 | Agent enrollment hourly rate-limit window is pruned after 15 minutes | **Open:** shared limiter cleanup uses the login window rather than each key's configured window; hourly enrollment bounds can be exceeded. See `SECURITY_AUDIT.md` M-16. |
| M-17 | Client IP trusts the leftmost `X-Forwarded-For` entry | **Open:** Nginx appends to caller-provided XFF and the backend selects the first address, enabling per-IP limit evasion and spoofed audit attribution. See `SECURITY_AUDIT.md` M-17. |

### Added by the 2026-12-31 comprehensive audit (`SA-*`)

| ID | Issue | Notes |
|---|---|---|
| SA-01 | Framework-level npm advisories that need `@nestjs/*` **major** upgrade (`GHSA-36xv-jgw5-4q75`, `qs`, `file-type`) | **Partial remediation 2027-01-01:** Trivy's `CVE-2026-162278` finding for `js-yaml@4.3.2` is addressed with exact `4.3.3` overrides and lockfiles in backend/frontend; Trivy CI rerun pending. Remaining framework advisories still need review. |
| SA-02 | Password floor is 6 characters; no complexity/reuse/expiry policy | Policy decision needed |
| SA-03 | Active endpoint certificate, SAN, and MSI-installed trust state are environment-specific | Source requires normal certificate validation and MSI installs a public certificate into Local Machine Root. Windows/deployment match is **Not Verified**; a self-signed certificate is not automatically invalid if the exact certificate is trusted and the SAN matches. |
| SA-04 | Historical enrollment-token exposure | **Superseded:** tokenless public enrollment removed the token provisioning path; the Agent removes a legacy registry token. Historical finding retained. |
| SA-05 | Server-initiated server-URL migration has no host allowlist → credential could be sent to any HTTPS origin after a server compromise | Optional allowlist/confirmation |
| SA-06 | All containers run as root; agent named pipes grant Authenticated Users read/write | Non-root + narrowed ACLs |
| SA-07…SA-12 | Log noise from expected 4xx; stack traces stored in `ApplicationLog`; dev `changeme` defaults + migrate-on-start; unused `JWT_SECRET` in `.env.example`; stray `#sdadj` comment; tag-pinned Actions without PR gate | Low/informational |
| UI-01…UI-05 | Shared `Button`/`Modal`/`ConfirmDialog` under-adopted (192 raw buttons, 6 `window.confirm`); nav label/destination mismatch; expected-4xx log noise | See `UI_UX_CLEANUP_REPORT.md` |

Unused-but-kept code (`DeviceMovementHistory.tsx`, `tickets/TicketList.tsx`, `tickets/entities/ticket.entity.ts`) and the nine unused dependencies are documented in `DEAD_CODE_AND_CLEANUP_REPORT.md`; they were deliberately **not** deleted.

## Fixed in Phase-1 Hardening (verify live before relying on them)

- H-01 login throttling, H-02 config-password throttling (in-memory, per-instance).
- M-01 CORS allowlist, M-02 Swagger gating + `x-powered-by` removal.
- M-03 security headers + `server_tokens off` (CSP Report-Only), M-05 per-location body limits, M-06 loopback dev ports.
- L-01 expired-session purge, L-02 `/health/live|ready` endpoints.

**Verification limits:** backend unit suite passed at implementation time (24 suites / 142 tests, 2 skipped). Live effects after container recreation, Windows Agent flows, production behavior, and load behavior were **not verified**.

## Code/maintenance debt

- Oversized files (L-03): `tickets.service.ts` (~1440 lines), `windows-agent.service.ts` (~1196), `inventory.service.ts` (~1146), `auth.service.ts` (~1068), `assets.service.ts` (~1026), `AssetDetail.tsx` (~1259). Split incrementally behind tests; no rewrites.
- Backend `noImplicitAny: false` (frontend is `strict: true`). Explicit `any` was 0 in backend audit grep, but implicit-any remains possible.
- Legacy AD/onboarding/cPanel-sync tables retained (L-04) — intentional; removal requires data decision + rehearsed migration.
- Empty tracked signature artifacts (L-05).
- `ssh2` dependency present in backend manifest; purpose not verified in the hardening audit — investigate before removal/upgrade decisions.
- `JWT_SECRET` still present in `.env.example`; no JWT user auth in the inspected path — confirm legacy status before relying on or removing it (removal is a config change needing approval).
- Some dated security reports preserve historical intermediate enrollment designs. See their opening historical-snapshot notices and the current source-backed status in `SECURITY_AUDIT.md`; do not use old token-required conclusions as current instructions.
- Dev backend image uses unpinned `FROM node`; pgAdmin uses `latest`.
- In-memory rate limiter does not coordinate across multiple backend instances (current deployment is a single backend container — **documented assumption**, verify before scaling out).

## Limitations (by design / current architecture)

- Frontend production serving uses Vite Preview (M-11).
- TLS readiness is environment-specific: source requires normal certificate and hostname validation, and MSI installs a public certificate into Local Machine Root. Exact deployed endpoint SAN, MSI certificate match, Windows trust, and current production TLS behavior are **Not Verified**.
- Agent updates require the exact MSI + detached signature pair and coordinated public-key embedding; no unsigned fallback exists (intentional).
- cPanel registry does not provision mailboxes; AD/LDAP are inactive. Historical data is retained, not synchronized.
- No frontend test script or component/DOM harness; four pure helper test files run with `cd frontend && node --test tests/*.test.ts`. CI does not run them. `npm run lint` currently fails because ESLint 9.39.5 cannot find a flat config; lint is not enforced in CI.
- Device identity migration `20261231000000_device_identity`: current application status is **Not Verified** for every environment. Windows Agent hardware-identity behavior (physical adapter filtering, MSI upgrade preservation, live pending→manual-resolution flow) was not verified on Windows hardware in this task.
- Enrollment-token migration `20261231010000_secure_agent_enrollment`: current DB status is **Not Verified**. It is retained as historical schema; the token architecture it introduced has been removed from the current product flow, and `WindowsAgentEnrollment`/`WindowsAgent.enrollmentTokenId` remain for history (see [`REPOSITORY_CLEANUP_REPORT.md`](./REPOSITORY_CLEANUP_REPORT.md)).
- Automatic-enrollment migration `20261231140000_automatic_agent_enrollment`: current DB status is **Not Verified**. Source policy lookup treats the switch as enabled and logs a warning if the policy table is unavailable, so the global kill switch is not fail-closed in that condition.
- Automatic enrollment is **open by design**: anyone who can reach `POST /windows-agent/enroll` can attempt to register a new Agent and submit claimed inventory. Rate/payload limits exist in source; their deployed effect, external reachability, and resistance to resource-exhaustion are **Not Verified**. Fresh installs matching a Device already associated with any Agent row are routed to administrator identity resolution. A closed enrollment model would require an explicitly approved architecture change.
- The application-side enrollment limiter is per backend process (in-memory). With more than one replica the effective limit multiplies; Nginx `limit_req` remains the shared limiter. A large GPO rollout behind one NAT address can legitimately trip the per-IP limit — raise `AGENT_ENROLL_IP_HOURLY_LIMIT` (and the Nginx rate) instead of reintroducing tokens.
- The maintenance password is **fleet-wide**, not per device, and a local Administrator can always stop/delete the service or uninstall the MSI. Per-device maintenance credentials are a documented follow-up, not an implemented feature (`AGENT_SERVICE_PROTECTION_DESIGN.md` §7).
- Windows service protection (service DACL, recovery actions, install/state directory ACLs) is **compile-verified only**; the runtime matrix in `AGENT_SERVICE_PROTECTION_TEST_REPORT.md` has never been executed.
- Credential-lifecycle migration `20261231120000_agent_credential_lifecycle` status is **Not Verified** by environment. Verify schema compatibility before deployment; it is additive (six nullable columns + one `BOOLEAN DEFAULT false`).
- Agent credential rotation, revocation, server-address migration, rollout pause, forced update check and interrupted-update recovery are **compile/unit verified only** — no Windows host was available. DPAPI persistence across reboot, ACL results, `msiexec` rollback and tray behaviour remain unverified (see `AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md` §13).
- Remote configuration is limited to the **server address**. Heartbeat interval, update-check interval, rollout window and update opt-out are compile-time/administrator-per-device only; there is no general configuration-sync channel yet.
- Manual identity resolution uses an online Agent check-in (`identityProofAt`) as proof of credential possession, not hardware attestation. Tokenless public enrollment allows fake registration of a new Device; existing Agent associations trigger administrator identity resolution. Pending records do not auto-create Devices/TrackedAssets before resolution.
- No E2E suite found. Two backend suites were skipped in the hardening run (pre-existing skips — identify before relying on coverage).
- Software Compliance (2027-01-01) migration `20270101100000_software_compliance` current application state is **Not Verified**. A prior handover records a local development backend startup that applied it; this is historical evidence only. Staging/production and current runtime compatibility are unknown.
- Software compliance results are computed per request (no materialized result table): cost grows with `devices × active policies`. Acceptable for the current fleet; a very large deployment needs a persisted result table refreshed on inventory ingest/policy change.
- **Software compliance report: full-fleet evaluation before pagination (open performance limitation).** `buildReportRows` evaluates every policy × device pair in the actor's scope and filters/sorts the whole result in memory before the requested page is sliced, so a report request costs the same as the full filtered evaluation regardless of `pageSize`, and both `summary` and the `software` breakdown are intentionally aggregated over the **full filtered result** (not the current page). A future optimization may move filtering/pagination into the database, but it must preserve full-filtered-result aggregation for the summary and the software breakdown and must keep the CSV export covering all filtered rows. No caching, materialized table or pagination redesign has been implemented, and the compliance evaluator was intentionally left unchanged.
- Software compliance dashboard “device” counters are device × policy evaluation results, not unique devices.
- Software identification is exact-normalized-name matching (plus optional publisher and configured aliases). There is no fuzzy matching; a product whose Agent-reported name differs must be added as an alias.
- Software compliance is compile/unit-verified only: no live API, browser/RTL walkthrough, CSV download or real Agent inventory was exercised in this task.
- **Physical storage classification limitations (2027-01-01, remediation report):** technology comes from `MSFT_PhysicalDisk.MediaType` (3 = HDD, 4 = SSD) and interface from `MSFT_PhysicalDisk.BusType`; unsupported values are `UNKNOWN`. Windows does not expose a reliable per-disk form factor through the APIs used, so form factor remains `UNKNOWN`. The Win32 fallback does not treat OS-disk model/manufacturer/serial as verified physical identity. Agent rule tests and builds are not hardware verification: real HDD/SATA SSD/NVMe/RAID/Storage Spaces/virtual/USB and older-Windows behavior remain **Not Verified**. Migration files `20270101120000_physical_storage_inventory` and `20270101140000_physical_storage_integrity` were not applied in this remediation; current local/staging/production migration state remains **Not Verified**.
- **Physical-device ↔ OS-disk identity is deliberately not inferred (2027-01-01):** `MSFT_PhysicalDisk` and `MSFT_Disk` remain independent records. No disk number, equal capacity, bus compatibility, RAID, or virtualization heuristic joins them. This can produce separate physical and OS rows, but prevents false model/manufacturer/serial/capacity attribution. Volumes link to OS-disk rows only through documented disk-to-partition-to-volume associations. A volume spanning several OS disks remains `AMBIGUOUS`; the recommended normalized relation for many-to-many volume mapping is a `StorageVolumeDisk` join table (not implemented).
- **Storage completeness gate changes update behaviour for older Agents (2027-01-01).** Only a `COMPLETE` snapshot replaces stored storage rows. An Agent that does not report `storageCollectionStatus` (builds before this change) may seed a device that has no storage rows yet but can no longer overwrite existing ones, so such devices keep their last stored storage until the updated MSI scans them. `PARTIAL`/`FAILED` collections preserve the previous rows and are surfaced in the device view. This is intentional data preservation, not a bug, and requires an Agent rollout to restore normal refresh.
- **Branch-list over-inclusion (remediated in source):** list candidate matching now passes each candidate through the same authoritative branch resolver used by detail/export before pagination and before loading disk fields. Barcode and movements use the same access assertion. Overlapping-pattern, lexical tie-break, whitespace-domain fallback, and no-unauthorized-disk-fetch regression coverage is in `inventory.service.spec.ts`; live multi-account RBAC verification remains **Not Verified**.
- Free space that the operating system does not report is stored as `NULL` and displayed as "unknown"; the legacy per-disk aggregate is labelled `GiB`. The database is nullable, frontend API type is `number | null`, detail and CSV consumers render null as unknown/omit aggregate text, and backend ingestion preserves null. Business approval is still required before changing this nullable contract; external consumer inventory is **Not Verified**.

## Explicitly not verified

- Any production exploitability; production logs/metrics; penetration testing.
- Agent behavior on real Windows fleets (install, tray pipes, update rollout, GPO).
- Backup restore against production-sized data; rollback with incompatible migrations.
- Browser visual verification of CSP Report-Only impact.
