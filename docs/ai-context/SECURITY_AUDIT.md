# Security Audit Findings

Source: Technical Audit & Stabilization (static review + limited read-only runtime checks), followed by an approved **Phase 1 Hardening** implementation. “Fixed” means implemented and verified by tests/config checks during hardening — not a production re-audit. Findings are risks unless explicitly confirmed exploitable.

---

## Critical

### C-01 — Agent release-signing private key previously committed to Git history
- **Severity:** Critical · **Status:** Rotation/containment **Not Verified**; treat the historical key as compromised until evidence closes the finding.
- **Evidence:** Historical audit evidence records `agent/agent-release-private.pem` in Git history. The file is absent from the current working tree in the current repository snapshot. This task did not read private-key contents or compare fingerprints. `.gitignore` does not remove historical Git objects.
- **Impact:** Anyone with that history can sign malicious MSIs trusted by Agents/server (given a publish path).
- **Remediation:** New key pair; staged trust migration via MSI; update embedded public key + `AGENT_UPDATE_PUBLIC_KEY`; coordinated history purge; private key offline/secret-store only.
- **Affected:** signing key location, `agent/build-agent.ps1`, server env, Agent fleet.
- **Tests:** old-key signatures rejected; new-key accepted; pilot updates; history scan clean.
- **Hardening done historically:** local permissions were tightened at the time. This does not revoke signatures or prove rotation. No key operation or rotation verification was performed in the current task.

### C-02 — Historical public-enrollment finding (approved design; not a current Critical finding solely because public)
- **Historical severity:** Critical · **Current status:** Public HTTPS automatic enrollment is an approved product design, not by itself a vulnerability. It has no shared/per-device enrollment token; live Windows enrollment and deployed controls are **Not Verified**.
- **History:** the original finding (anonymous `POST /windows-agent/enroll` returning a secret) was first fixed with administrator-issued one-time tokens. That fix was operationally untenable (one secret per device, manual provisioning, token readable on the endpoint — SA-04) and has been **replaced**.
- **Fix (current source design):** `POST /api/v1/windows-agent/enroll` takes no secret. The server applies per-IP/global rate limiting and identity resolution under advisory locks; a fresh installation matching a Device already associated with any Agent row is routed to administrator identity resolution; and each Agent receives a unique credential whose SHA-256 hash is stored. The legacy conflict code `DEVICE_ALREADY_HAS_ACTIVE_AGENT` remains for API compatibility. Nginx source config defines `limit_req` + a 2 MB body cap. The kill-switch policy read can fail open when the policy table is unavailable; its migration and deployment state must be verified separately.
- **Agent side:** no token anywhere — `AgentConfiguration` deletes any legacy `EnrollmentToken` value; `AgentWorker.EnrollAsync` enrolls automatically and handles `429`/`403 AGENT_ENROLLMENT_DISABLED`/`400`/`401`/`409` with a 15-minute backoff; a **revoked** credential is never self-recovered (revocation must not be bypassable). Server enrollment also rejects an existing Install ID with `409`, including a revoked row, without issuing a new credential.
- **Accepted residual risk:** any reachable caller can attempt fake registration or consume backend/database resources; client IP, `installId`, BIOS serial, MAC addresses, and enrollment inventory are not proof of device ownership. Rate limits, payload limits, validation, audit, and per-device credentials are source controls, not proof that abuse is impossible. Per-Agent credential isolation is enforced by `WindowsAgentGuard`; authorization of device-specific operations also depends on the corresponding service code.
- **Residual / not verified:** no Windows TLS or live enrollment test was performed in this task. A self-signed certificate can be trusted when the exact public certificate is installed and SAN matches, but the currently deployed certificate/MSI match and Windows trust behavior are not verified. Current policy-table/database state is not verified.
- **Affected:** `windows-agent.service.ts` / `.controller.ts` / `.module.ts` / `windows-agent-management.controller.ts`, `dto/enroll-agent.dto.ts`, `dto/agent-enrollment-policy.dto.ts`, `permission-catalog.ts`, `AgentWorker.cs`, `AgentConfiguration.cs`, `Package.wxs`, `Install-ITAMAgent-Gpo.ps1`, `nginx/default.conf`, `nginx/production.conf`, `pages/WindowsAgents.tsx`, `lib/api.ts`.
- **Tests:** `windows-agent.service.spec.ts` (no-token enrollment, distinct credentials per device, hash-only storage, duplicate conflict, kill switch, per-IP rate limit, secret-free audit), `agent-credential-lifecycle.service.spec.ts` (revoked enrollment rejection, anti-takeover, ambiguous identity), `enroll-payload-validation.spec.ts`. Older live dev-stack probes are historical and do not establish current deployment behavior.

---

## High

### H-01 — No application-level login throttling/lockout
- **Severity:** High · **Status:** Fixed (hardening; unit-tested)
- **Evidence (before):** `AuthService.login` verified password directly; only Nginx IP limiting existed.
- **Fix:** Sliding-window limiter, 10 failures/15 min per username+IP → 429 (`common/security/sliding-window-rate-limiter.service.ts`; client IP via controller). Reset on success. Backend suite passed during hardening.
- **Tests:** limiter spec. Live brute-force **not verified**. Residual: per-instance memory limiter (see KNOWN_ISSUES).

### H-02 — Agent configuration password brute-force surface
- **Severity:** High · **Status:** Fixed (hardening; unit-tested)
- **Evidence (before):** `configuration/authorize[-exit]` public; `verifyConfigurationPassword` had no counter.
- **Fix:** 5 failures/15 min → 429 (per-`installId` for Agent calls; global key for admin calls) + Nginx `agent_config_ip_limit` on `/configuration/authorize`.
- **Tests:** limiter spec; suite passed. Live Windows exit/update flows **not verified**.

### H-03 — Local full-database backups with wide permissions
- **Severity:** High · **Status:** Partially mitigated
- **Evidence:** repo-root `backup-before-*.sql` / `itam-platform-before-*.sql` at mode 664 (git-ignored via `*.sql`).
- **Hardening:** mode 600. **Open:** relocate to encrypted, access-controlled storage outside the repo with retention policy.
- **Tests:** permission audit; restore on disposable DB; confirm absent from Git/Remote.

### H-04 — RBAC relies partly on service checks; no full RBAC test matrix
- **Severity:** High · **Status:** Open
- **Evidence:** `RolesGuard` allows requests without role metadata; tickets/KB/logs enforce rules in services; no dedicated guard specs; no live route×role matrix executed.
- **Impact:** No bypass confirmed, but a new endpoint without service checks could silently widen access.
- **Remediation:** Guard specs + route×role integration tests (401/403/200, branch scope, IDOR); explicit `@Roles` where service checks are unnecessary.
- **Tests:** matrix in [`AUTHORIZATION_AND_RBAC.md`](./AUTHORIZATION_AND_RBAC.md).

### H-05 — Agent list endpoint returns the unbounded fleet
- **Severity:** High · **Status:** Open
- **Evidence:** `listAgents` uses `findMany` without `take` and performs stale-install updates inside a GET; frontend paginates client-side.
- **Remediation:** Backward-compatible server pagination; move stale transitions to a scheduled job.
- **Tests:** result/total parity; stable ordering; no state changes on GET.

### H-06 — Deployment rollback restores images only, never the database
- **Severity:** High · **Status:** Open (documented behavior)
- **Evidence:** `deploy.yaml` backs up before migrations; rollback resets `IMAGE_TAG` only. DB restore is manual by design.
- **Remediation:** Expand/contract migrations, staging restore drills, rehearsed runbook.
- **Tests:** staging deploy → forced failure → rollback verify; full restore drill.

### H-07 — Public enrollment could restore a revoked Agent credential
- **Severity:** High · **Status:** Fixed in source; focused service spec passed (25 tests); backend type-check passed.
- **Evidence:** The public tokenless enrollment path previously allowed an existing revoked Install ID to clear `credentialRevokedAt`, replace the secret hash, and receive a new plaintext credential, without the prior credential or administrator approval. When that Agent row had no Device link, the same path also skipped the occupied-Device check.
- **Impact:** A caller who knows an Install ID and can submit matching hardware identifiers could undo an administrator's credential revocation.
- **Fix:** Enrollment now rejects every existing non-deleted Install ID with `409`; it no longer updates or revives an existing Agent row. Fresh Install IDs remain subject to the existing Device identity-resolution rule. No route, payload, schema, or migration change.
- **Recovery:** An administrator may re-enable the Agent, restoring its existing credential, or delete the Agent and deliberately reset local state for a fresh enrollment.
- **Tests:** `agent-credential-lifecycle.service.spec.ts` asserts rejection/no writes for revoked rows both with and without a Device link, including a revoked unlinked row whose claimed hardware would match an occupied Device. Tests use Prisma mocks; real database/concurrency behavior and Windows runtime are **Not Verified**.

---

## Medium

### M-01 — CORS defaulted to reflective origin
- **Severity:** Medium · **Status:** Fixed (hardening)
- **Before:** `origin: FRONTEND_ORIGIN || true` with credentials. **Fix:** explicit allowlist from `FRONTEND_ORIGIN`; unknown origins get no CORS grant. Post-fix live CORS test **not verified**.

### M-02 — Swagger exposed unauthenticated; Express fingerprint
- **Severity:** Medium · **Status:** Fixed (hardening)
- **Before:** `/api/docs` 200 without session; `X-Powered-By: Express`. **Fix:** Swagger only non-production or `SWAGGER_ENABLED=true`; `x-powered-by` disabled. Live production check **not verified**.

### M-03 — Missing security headers on Nginx
- **Severity:** Medium · **Status:** Fixed (config; `nginx -t` verified)
- **Fix:** HSTS, nosniff, `X-Frame-Options: SAMEORIGIN`, Referrer-Policy, CSP **Report-Only**. Live headers after restart **not verified**.

### M-04 — CSRF relies on SameSite=Strict alone
- **Severity:** Medium · **Status:** Open (residual risk)
- **Evidence:** cookie `SameSite=Strict`; no Origin/Referer check or CSRF token. **Remediation:** Origin/Referer validation for cookie-authenticated mutations. **Tests:** cross-site mutations rejected; SPA flows pass.

### M-05 — Global 210MB Nginx body limit
- **Severity:** Medium · **Status:** Fixed (config; `nginx -t` verified)
- **Fix:** default 1MB; per-location 30MB/12MB/5MB; 210MB only for MSI releases. Live oversized tests **not verified**.

### M-06 — Compose Nginx ports bind all interfaces by default
- **Severity:** Medium · **Status:** Reopened 2027-01-01; intended exposure and host firewall are **Not Verified**.
- **Evidence:** Development `docker-compose.yml` defaults `NGINX_BIND_IP` to `0.0.0.0`; production `docker-compose.prod.yml` publishes Nginx as `8080:80` and `8443:443` without a host-IP restriction. The Postgres/backend bindings remain loopback-only.
- **Impact:** Any network that can reach those host ports can reach the application and its intentionally public Agent enrollment route. This is not automatically a vulnerability if network exposure is intended and perimeter controls are effective.
- **Remediation:** Confirm the intended audience and firewall/security-group restrictions; set `NGINX_BIND_IP` to `127.0.0.1` or a specific interface when wider reach is not required. Verify the actual host binding.

### M-07 — `TicketAttachment` missing `ticketId` index
- **Severity:** Medium · **Status:** Open
- **Evidence:** model has no `@@index([ticketId])` while attachments load with tickets. **Remediation:** `EXPLAIN` on representative data first, then one additive migration. **Tests:** plans before/after; ticket-list timing.

### M-08 — Attachments stored as Base64 in PostgreSQL
- **Severity:** Medium · **Status:** Open (design limitation)
- **Evidence:** `fileData/fileUrl` text fields (tickets, KB, photos, invoices). **Impact:** DB/backup growth, restore time, memory pressure. **Remediation:** monitor now; separate storage project later. **Tests:** DB size + backup/restore timings at max sizes.

### M-09 — Agent memory/timeout risks
- **Severity:** Medium · **Status:** Open
- **Evidence:** MSI loaded fully in memory before write; WMI collector without explicit timeouts. **Remediation:** stream-to-file incremental verification; bounded collection. **Tests:** low-memory VM update; slow-WMI simulation; corrupt package rejection.

### M-10 — Agent local privilege surface
- **Severity:** Medium · **Status:** Partially remediated (2026-12-31) — runtime verification pending
- **Evidence:** DPAPI `CurrentUser` under `LocalSystem` service; pipes grant Authenticated Users read/write; no explicit credential-file ACL in code. **Remediation:** `LocalMachine` DPAPI/explicit ACLs; narrow pipes. **Tests:** standard user cannot read secret/abuse pipes; tray flows still work.
- **Done (2026-12-31):** `AgentConfiguration.HardenStorage()` restricts `%ProgramData%\ITAM\WindowsAgent` to SYSTEM + Administrators (inheritance removed) and `HKLM\SOFTWARE\ITAM\WindowsAgent` to SYSTEM/Administrators full control with Users read-only (the tray only reads `ServerUrl`); secret writes are atomic (temp file + move). Best effort: failures never stop the Agent.
- **Deliberately not changed:** DPAPI scope stays `CurrentUser` (SYSTEM profile) — `LocalMachine` scope would let *any* interactive user on the device decrypt the credential, which is weaker, not stronger.
- **Still open:** named-pipe ACLs (exit/update listeners) and Authenticode MSI signing.
- **Verification:** compile-only. Runtime ACL verification (`icacls`, tray access, standard-user access denied) **not performed**.

### M-13 — Agent credential lifecycle and recovery gaps
- **Severity:** Critical (before fix) · **Status:** Fixed in code (2026-12-31) — Windows verification pending
- **Evidence (before):** no credential rotation or revocation API; `AgentWorker` deleted the stored credential on *any* `401` — including a revoked or disabled decision by an administrator — and then re-enrolled without a token, permanently breaking the device; a revoked credential could never be re-enrolled because `installId` is unique; no backoff, so a fixed 1-minute retry hammered the server during outages; interrupted/rolled-back updates were never reported.
- **Fix:** machine-readable 401 `code`; 401 handling keeps the credential and requires 3 rejections over ≥10 minutes (and a provisioned token) before replacing it; revoked/disabled/deleted Agents keep their credential and back off 15 minutes; revocation endpoint + in-place revoked-credential re-enrollment (Device re-binding requires identity resolution); agent-generated, staged, CAS-swapped credential rotation; exponential transport backoff; update in-progress marker + interrupted-update reporting + 24 h failed-version backoff; publish-time downgrade block; per-device rollout pause and forced update check.
- **Affected:** `windows-agent.guard.ts`, `windows-agent.service.ts`, `windows-agent.controller.ts`, `windows-agent-management.controller.ts`, `agent-credential-lifecycle.dto.ts`, `AgentWorker.cs`, `AgentConfiguration.cs`, `Install-ITAMAgent-Gpo.ps1`, `Package.wxs`, `WindowsAgents.tsx`, `lib/api.ts`, migration `20261231120000_agent_credential_lifecycle` (current environment state **Not Verified**).
- **Tests:** `windows-agent.guard.spec.ts` (4 tests) and `agent-credential-lifecycle.service.spec.ts` (21 tests) pass; full backend suite 35 suites / 313 tests. Windows runtime **not verified**.
- **Full analysis:** [`AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md`](./AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md).

### M-11 — Frontend via Vite Preview; some base images unpinned
- **Severity:** Medium · **Status:** Open
- **Evidence:** frontend image copies `node_modules` + `vite preview`; dev backend `FROM node` unpinned; pgAdmin `latest`. Trivy gates published images.
- **Remediation:** static `dist` via Nginx (separate change); pin digests. **Tests:** build/scan; login/print/reports via Nginx.

### M-12 — Fragile CI triggers
- **Severity:** Medium · **Status:** Open
- **Evidence:** CI only on `devolp` pushes (no PR checks); Agent build needs literal `agent update` in message. **Remediation:** PR checks; path-based Agent trigger. **Tests:** trial PR; Agent-only change.

### M-14 — Fresh enrollment can bypass an inactive Agent association
- **Severity:** Medium · **Status:** Fixed in source; focused test and backend type-check passed. Runtime/Windows behavior **Not Verified**.
- **Evidence:** Before the fix, new-install anti-takeover lookup filtered to enabled, non-deleted, non-revoked Agent rows. Since hardware identifiers are client claims, a different install ID could match a Device whose prior Agent was disabled, deleted, or revoked and receive an active association. The global Agent guard rejects the old credential but does not prevent this new enrollment path.
- **Fix:** For a new install ID, any existing Agent row associated with the matched Device causes pending identity resolution; same-install revoked Install IDs are now rejected with `409` (see H-07). The existing conflict reason is retained for compatibility. No enrollment secret/token, API shape, schema, or migration was added.
- **Tests:** `cd backend && ./node_modules/.bin/jest src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts --runInBand` — 1 suite / 25 tests passed for the current source.

### M-15 — Device detail/list/export scope was not enforced for non-ADMIN users (2027-01-01)
- **Severity:** Medium (horizontal/vertical data exposure of hardware identifiers) · **Status:** Fixed in source with regression tests; live RBAC verification **Not Verified**.
- **Evidence:** `inventory.service.ts#assertActorCanAccessDevice` returned immediately for every role that was not `ADMIN` (`if (actor.role !== UserRole.ADMIN) return;`), so an EMPLOYEE or MANAGER holding `inventory.devices.view` (which derives from `inventory.view`) could read **any** device by id — including its serial numbers, disks, storage volumes and volumes labels — regardless of branch/ownership. `listDevices`/`exportDevices` only applied a branch filter for ADMIN, so the same actors could also list and export out-of-scope devices. The permission catalog already documents `inventory.devices.view` as "View devices **in scope**" and `inventory.devices.view_all` as the cross-branch bypass, so the implementation contradicted its own catalog.
- **Fix:** A single `deviceReadScope(actor)` now drives detail, barcode, movements, list and export: `inventory.devices.view_all` is the only bypass; EMPLOYEE → devices assigned to their own application account (`ownerId`); MANAGER → own branch + `managedBranches`; ADMIN → own branch (an ADMIN without a branch is rejected/empty, not fleet-wide). Out-of-scope detail reads return `404` so device existence is not disclosed. Physical disks and storage volumes are nested in the device detail response, so they are covered by the same check. No new permission key, no role/permission assignment change, no route change.
- **Tests:** `backend/src/modules/inventory/inventory.service.spec.ts` covers employee own/out-of-scope devices, `view_all`, MANAGER/ADMIN branch scope, ADMIN without a branch, and exact list resolution for overlapping patterns, longest-pattern and lexical-ID ties, whitespace-only domain fallback, and ensuring unauthorized candidate IDs are not fetched with disk includes.
- **Remediation:** `listDevices` treats database branch-pattern matches only as candidates, then applies the same `resolveBranch` function used by detail/export before pagination and before fetching full device records (including disks). Detail, barcode and movements use the same access assertion; export resolves and rechecks scope. The previous over-inclusion residual is closed in source and regression tests. Live multi-account RBAC verification remains **Not Verified**.

### M-16 — Agent enrollment rate-limit entries are pruned using the shorter login window
- **Severity:** Medium · **Status:** Open (source review 2027-01-01).
- **Evidence:** `sliding-window-rate-limiter.service.ts` prunes every key using `LOGIN_FAILURE_WINDOW_MS` (15 minutes), while Agent enrollment calls the same limiter with a 60-minute window in `windows-agent.service.ts`.
- **Impact:** Enrollment attempts older than 15 minutes are discarded before the configured one-hour window expires. The nominal per-IP and global hourly limits can therefore allow roughly four times the intended rate under sustained requests.
- **Remediation:** Retain timestamps according to each key's configured window (or the longest active window); add regression coverage for two policies with different windows.
- **Tests:** Current unit suite passes, but this cross-policy pruning case is not covered. No database or live rate-limit test was run in this review.

### M-17 — Agent enrollment trusts the caller-supplied leftmost `X-Forwarded-For` value
- **Severity:** Medium · **Status:** Open (source/config review 2027-01-01).
- **Evidence:** `common/security/client-ip.ts` selects the first `X-Forwarded-For` entry. Nginx forwards `$proxy_add_x_forwarded_for`, which appends the proxy-observed address while retaining any value supplied by the caller.
- **Impact:** A caller can vary the first forwarded value to evade the backend's per-IP enrollment limiter and can cause audit records to attribute requests to a spoofed IP. The global limiter remains a separate bound.
- **Remediation:** At the trusted edge, overwrite the inbound forwarded header with the observed client address, or parse the chain from the right using an explicit trusted-proxy configuration. Add tests for spoofed and multi-proxy chains and verify the backend is not directly reachable.

---

## Low

### L-01 — Expired sessions cleaned only on use
- **Severity:** Low · **Status:** Fixed (hardening)
- **Fix:** periodic session purge (startup + hourly). Live seeded-data check **not verified**.

### L-02 — No dedicated health endpoints
- **Severity:** Low · **Status:** Fixed (hardening; unit-tested)
- **Fix:** `GET /health/live` + `/ready`, public. CD not yet wired to them.

### L-03 — Oversized files; backend `noImplicitAny: false`
- **Severity:** Low · **Status:** Open
- **Evidence:** tickets ~1440, windows-agent ~1196, inventory ~1146, auth ~1068, assets ~1026 lines; `AssetDetail.tsx` ~1259. Explicit `any` count was 0 in audit grep; implicit any still allowed.
- **Remediation:** incremental splits behind tests; gradual tsconfig tightening.

### L-04 — Legacy inactive tables retained
- **Severity:** Low · **Status:** Open (intentional retention)
- **Evidence:** AD/onboarding models unreferenced in app source; `CpanelAccount` retained as registry/history. **Remediation:** none without retention decision; any removal needs rehearsed migration.

### L-05 — Empty signature artifacts; large JS chunks
- **Severity:** Low · **Status:** Open
- **Evidence:** root `ITAM.WindowsAgent.msi.sig(.txt)` are 0-byte tracked files; earlier frontend build ~2.1MB with large chart/esm chunks (**not re-measured** in this pass).
- **Remediation:** remove empty artifacts after approval; bundle analysis before optimization.

---

## Positive controls verified (no finding)

- Passwords `scrypt` + `timingSafeEqual`; secrets stored hashed only.
- No `queryRawUnsafe`/`executeRawUnsafe`; raw SQL uses Prisma parameterized templates.
- No `dangerouslySetInnerHTML`/`innerHTML` in frontend source.
- Uploads: size limits + magic-byte validation beyond MIME filters.
- Agent signatures verified at publish (server) and before install (Agent), plus SHA-256.
- Unauthenticated `GET /tickets` returned 401; foreign CORS origin not reflected (audit runtime checks).

---

## Comprehensive audit (2026-12-31)

A full-repository re-audit was performed on 2026-12-31 and recorded in [`COMPREHENSIVE_SECURITY_AUDIT.md`](./COMPREHENSIVE_SECURITY_AUDIT.md), with a sequenced fix plan in [`SECURITY_REMEDIATION_PLAN.md`](./SECURITY_REMEDIATION_PLAN.md). New findings use the `SA-*` prefix and do **not** renumber the register above.

- **Historical open finding, current state not re-verified:** C-01 (signing key exposure in Git history). Rotation and old-key rejection remain **Not Verified**.
- **Current source design:** C-02 is tokenless public HTTPS enrollment by approval; public access alone is not treated as a Critical vulnerability. Abuse/resource exhaustion remains possible. Nginx/application limits are source-defined; old dev probes are historical and do not verify current deployment. The 2027-01-01 M-14 source fix now routes a fresh install to administrator identity resolution whenever a matching Device has any existing Agent association.
- **Also removed by the C-02 redesign:** SA-04 (a pending enrollment token readable by local Users) no longer exists because there is no enrollment token; the Agent deletes any legacy registry value.
- **Verified live (server side):** HTTP→HTTPS 308, TLS 1.3 negotiated, TLS 1.1 refused, HSTS/`nosniff`/`X-Frame-Options`/`Referrer-Policy`/CSP-Report-Only present, `X-Powered-By` absent, `/api/docs` 404, unauthenticated API 401, no `Access-Control-Allow-Origin` for a foreign origin.
- **Historical new findings:** SA-01 (framework advisories needing a major upgrade), SA-02 (6-character password floor), SA-03 (TLS trust/SAN readiness), SA-04 (pending enrollment-token exposure, superseded by tokenless redesign), SA-05 (no host allowlist for server-URL migration), SA-06 (root containers + Authenticated-Users pipe ACLs), plus LOW items SA-07…SA-12. Environment status and impact must be re-verified before operational reliance.
- **Trivy CVE-2026-162278 (2027-01-01):** the reported `js-yaml@4.3.2` finding in backend/frontend image scans is remediated in source by exact npm overrides to `4.3.3` and regenerated lockfiles. Clean npm installs resolve only `4.3.3` in both dependency trees. The Trivy workflow itself was not rerun because that requires a new CI image build; other scan findings remain subject to CI.
- **Rejected as false positives:** Agent code execution from a server response, path traversal in the release download, SQL injection in analytics, reflective CORS, Swagger exposure in production, credentials in query strings.
