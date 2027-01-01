# Comprehensive Security Audit — ITAM Platform

**Date:** 2026-12-31
**Scope:** entire repository — `backend/` (NestJS), `frontend/` (React/Vite), `agent/` (.NET Windows Agent + tray + MSI), `nginx/`, Docker Compose, GitHub Actions, Git-tracked content.
**Mode:** read-only audit. No commit, push, deploy, migration, key or certificate operation was performed. Two strictly cosmetic CSS deletions were made afterwards and are recorded in `UI_UX_CLEANUP_REPORT.md`.
**Relationship to earlier documents:** this file is the full-repository audit. [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) remains the register of the earlier phase-1 hardening findings (`C-*`, `H-*`, `M-*`, `L-*`). Findings produced here use the `SA-*` prefix and do not renumber the existing register.

Evidence labels follow [`README.md`](./README.md): **Verified** (observed in source/config or by a runtime check executed in this task), **Documented**, **Not verified** (needs Windows/staging/production).

> **Historical snapshot (2026-12-31):** the token-required enrollment assertions below describe the intermediate design and were superseded by the approved tokenless public HTTPS redesign. The 2027-01-01 source review found and fixed a separate fresh-install anti-takeover defect (M-14). Current migration state, deployed TLS/rate limits, Windows behavior and signing-key rotation are **Not Verified**; use [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) and [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md) for current status.

---

## 0. Executive summary

| Area | Verdict |
|---|---|
| Backend authentication & session handling | **Solid.** DB-backed opaque session tokens (SHA-256 hashed), `HttpOnly; SameSite=Strict` cookie, server-side revocation, password `scrypt` + `timingSafeEqual`, fail-closed secrets. |
| Authorization / RBAC | **Good, defense-in-depth.** Two global guards (`AuthGuard` → `PermissionsGuard`) plus `@Roles`, plus service-level branch/ownership checks. Every non-public route carries `@Permissions` and a coverage spec enforces it. Live RBAC matrix still missing (existing H-04). |
| Transport security (server) | **Verified live** on the running Compose stack: HTTP→HTTPS 308, TLS 1.3 negotiated, TLS 1.1 refused, HSTS + `nosniff` + `X-Frame-Options` + `Referrer-Policy` + CSP-Report-Only present. **Certificate is self-signed** (SA-03). |
| Windows Agent | **Materially hardened** (DPAPI `CurrentUser`, ACLs, HTTPS-only server URL, no redirects, SHA-256 + RSA verification before `msiexec`, absolute installer path, no downgrade). Remaining gaps: named-pipe ACLs, unsigned MSI, registry-readable enrollment token, no host allowlist on server migration, no runtime proof. |
| Agent→Server channel | 12 agent endpoints, all HTTPS + `Bearer`, **no HTTP fallback and no query-string credentials anywhere in agent source**, `AllowAutoRedirect = false`. Certificate validation delegated to .NET/OS trust store (enabled, no override). Not verified against a live Windows host. |
| Frontend | No `dangerouslySetInnerHTML`/`innerHTML`/`eval`. Only non-sensitive UI preferences in `localStorage`. No console logging of tokens. No source maps emitted. |
| Infrastructure | Root containers (SA-06), `vite preview` as production web server (existing M-11), dev stack defaults `changeme` (SA-09). TLS/reverse-proxy configuration otherwise correct. |
| Secrets in repository | **No live secret found in tracked files** (pattern scan: 0 real hits). Historical incident `C-01` (Agent release-signing private key) is **still unresolved** and remains the single most serious issue. |
| Dependencies | 7 backend npm advisories (2 high, 5 moderate) and 3 frontend (1 high, 2 moderate); none critical. Two unused production dependencies (`ssh2`, `semver`) inflate attack surface. |

**Bottom line:** no *new* exploitable remote vulnerability was found in this pass; the platform is materially safer than at the previous audit, but it is **not yet production-ready** because (1) the Agent signing key is still compromised-in-history, (2) production serves the SPA through `vite preview` as root inside a container, (3) the deployed TLS certificate is self-signed so real Agents cannot validate the server, and (4) no Windows/staging validation of the Agent has ever been executed.

---

## 1. Backend (NestJS)

### 1.1 Authentication and session management — Verified (code)
- `POST /api/v1/auth/login` issues a `randomBytes(32).toString("base64url")` token (`auth.service.ts:150`); only `sha256(token)` is stored (`auth.service.ts:1268`, `AdminSession.tokenHash`). Session fixation is not possible — a fresh token is minted per login.
- Cookie construction (`auth.controller.ts:283-288`): `HttpOnly; SameSite=Strict; Path=/api/v1; Max-Age=…` plus `Secure` **only when `NODE_ENV === "production"`**. `docker-compose.prod.yml` sets `NODE_ENV: production`, so production cookies are `Secure`; the dev stack intentionally is not.
- `rememberMe` extends the cookie `Max-Age` to the session's `expiresAt`, so cookie and DB session stay consistent.
- Session invalidation: `AuthGuard` deletes expired rows on use (`auth.guard.ts:64-67`) plus an hourly sweep (`auth.service.ts:1126`); logout deletes the row and clears the cookie.
- Account disable is enforced on every request (`if (!session.admin.isActive) throw UnauthorizedException`).
- Login brute force: per `username+IP` sliding window, 10 failures / 15 min → 429 (`common/security/sliding-window-rate-limiter.service.ts`), plus Nginx `auth_ip_limit` (5 r/m) on the four auth endpoints.
- Registration/password-reset codes: HMAC-SHA256 over `email\0code` with `EMAIL_VERIFICATION_SECRET` (fail-closed, `≥32` chars required), 10-minute TTL, resend delay, hourly send cap, 5-attempt cap enforced with a conditional `updateMany` (so concurrent guesses cannot exceed the limit).
- **Residual:** the in-memory limiter is per instance (unchanged, tracked in `KNOWN_ISSUES.md`).

### 1.2 CSRF — Code-verified, not reproduced (existing M-04)
No Origin/Referer validation and no CSRF token. The cookie is `SameSite=Strict` and scoped to `Path=/api/v1`, which blocks the classic cross-site form/fetch case in current browsers; the CORS allowlist means a foreign origin cannot read responses either. The remaining theoretical path is a browser that ignores `SameSite`, or a same-site subdomain attacker. **Not reproduced** (needs a browser harness); classified MEDIUM, unchanged.

### 1.3 CORS — Verified live
`main.ts:14-27` builds an allowlist from `FRONTEND_ORIGIN` (comma separated) and calls back `false` otherwise. Live probe against the running stack:

| Request | Result |
|---|---|
| `Origin: https://evil.example` → `/api/v1/health/live` | `200`, **no** `Access-Control-Allow-Origin` (browser blocks the read) |
| `Origin: https://localhost:8443` → same route | `200` + allowed |

Requests with **no** `Origin` header are allowed, which is required for the Windows Agent and same-origin navigation.

### 1.4 Public endpoints — Verified (enumerated, all justified)
`@Public()` appears on exactly three groups:
1. `POST /windows-agent/enroll`, `configuration/authorize`, `configuration/authorize-exit` — anonymous **by design**; enroll is token-gated (C-02), and the `authorize*` endpoints verify the configuration password under a 5-failure/15-minute limiter (they are the only channel the tray app has for a server change or an exit request).
2. `POST /auth/login`, `registration/*`, `password-reset/*` — the only anonymous user-facing surfaces; all rate-limited at Nginx and, except the two read-only lists, in the service.
3. `GET /health/live`, `/health/ready` — no sensitive data; `ready` runs `SELECT 1`.

Everything else — including every `windows-agent/*` runtime endpoint — is behind `AuthGuard` and, where relevant, `WindowsAgentGuard` (bearer credential). Verified: `GET /api/v1/tickets` without a cookie returns **401**.


### 1.5 Authorization / RBAC / IDOR
- `AuthGuard` (global `APP_GUARD`, `auth.module.ts`) resolves the session, loads role permissions + per-user overrides and attaches an immutable `permissions[]`; `SUPER_ADMIN` receives the full synthetic set.
- `PermissionsGuard` (global, `permissions.module.ts`) enforces `@Permissions(...)` with AND semantics and a `SUPER_ADMIN` bypass.
- `RolesGuard` is opt-in and **returns `true` when no `@Roles` metadata is present** — documented (H-04) and the reason the `@Permissions` layer was made global. No route relies on `@Roles` alone.
- Service-level scope is real, not cosmetic: `InventoryService.listDevices` computes `canViewAll = hasPermission(actor, "inventory.devices.view_all")` and narrows the Prisma `where` by branch; `TicketAccessService` centralizes ticket visibility (`visibilityWhere`, `scopePredicate`, `transferredHistoryWhere`); `setAgentServerUrl`/`setAgentEnabled` re-check `agents.manage` **and** the configuration password inside the service, so a controller-level mistake cannot escalate.
- `permission-enforcement.spec.ts` fails the suite if a catalog key is not enforced on a real endpoint or if a controller references an unknown key — the strongest structural guarantee in the codebase.
- 166 route handlers exist across 15 controllers; `@Permissions` covers all user-facing ones (24 on agent management, 27 assets, 25 tickets, 22 inventory, 6 permission admin, 3 logs).

**Not verified:** a live route × role matrix (existing H-04) and destructive IDOR probes (deliberately not executed — they would mutate data).

### 1.6 DTO validation and input sanitization — Verified
`ValidationPipe({ whitelist: true, transform: true })` is global (`main.ts:30-32`), so unknown body properties are stripped everywhere. Sampled DTOs (`LoginDto`, `EnrollWithTokenDto`, `ClientLogDto`, ticket/KB/asset DTOs) carry explicit `@MaxLength`/`@IsEnum`/`@IsUUID` bounds. `whitelist` without `forbidNonWhitelisted` silently drops extras (safe).

### 1.7 SQL injection / Prisma safety — Verified
No `$queryRawUnsafe` / `$executeRawUnsafe` anywhere. Raw SQL uses tagged `Prisma.sql` templates (parameterized) in analytics/resolution-metrics, and `tx.$executeRaw` with an interpolated parameter for `pg_advisory_xact_lock`.

### 1.8 XSS / unsafe HTML — Verified clean
The backend returns JSON only. The frontend contains no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `new Function` (grep: 0 hits).

### 1.9 SSRF / unsafe URL handling — Low residual
The only URL that is *fetched* is the Agent release package, and that path is **not** user supplied: `releasePackage` looks the release up by `version` in PostgreSQL and streams `release.storagePath` from the DB row (`windows-agent.service.ts:2333-2350`) — no path concatenation. Admin-set `serverUrl` is validated against `AGENT_SERVER_URL_PATTERN` (HTTPS origin, no path/query/fragment) before storage. The backend uses no outbound HTTP client except SMTP (nodemailer, env-configured).


### 1.10 File uploads — Verified
Multer per-route limits plus magic-byte checks:

| Route | Limit | Validation |
|---|---|---|
| `POST /tickets/:id/attachments` | 5 MB, 1 file | MIME allowlist + signature check (`%PDF-`, PNG/JPEG magic) — `tickets.service.ts:1419` |
| Knowledge-base attachments | 25 MB, 1 file | same style — `knowledge-base.service.ts:112` |
| Asset photos/invoices | 10 MB, 5 / 1 file | `assets.service.ts:1006` |
| `POST /agent-management/releases` | 200 MB, 1 file | `agents.manage` + RSA signature + SHA-256 at publish |

Nginx enforces stricter body limits per location (1 MB default, 30 MB tickets/KB, 12 MB assets, 210 MB only on the release upload). Files are stored as Base64 in PostgreSQL (existing M-08 design limitation — not a vulnerability).

### 1.11 Sensitive data in responses — Verified
`AuthService.getSettings` returns an explicit `select` list (`id, username, fullName, phone, department, role, authProvider, branch, managedBranches` + `permissions`) — **no password hash, no session token, no secret hash**. Enrollment returns the agent secret exactly once; rotation returns nothing (the agent generates the new secret); `credentialStatus` returns flags only.

### 1.12 Error handling and stack traces — Verified, minor
There is no custom exception filter, so Nest's default handler returns `{statusCode, message, error}` and internal failures become `500 Internal server error` without a stack. Stack traces **are** persisted (`ApplicationLog.stackTrace`) by `LoggingInterceptor` and `PrismaService` error events, and are readable through `/api/v1/logs`, which requires `logs.view`/`reports.*` — privileged users only (**SA-08**, Low). Validation errors echo the DTO constraint list verbatim (observed live), which discloses the accepted schema — also published through Swagger in non-production. Informational.

### 1.13 Audit logging — Verified (good coverage)
`LoggingInterceptor` records every non-`/logs` request (endpoint, duration, status, user id) and every error, **without request bodies** — passwords and attachments are never logged. Domain audit events cover login/registration/password change, user CRUD, permission changes, enrollment tokens, credential rotation/revocation, identity resolution, agent server-URL migration and update status.

### 1.14 Secrets / environment handling — Verified
`registrationSecret()` and the bootstrap-admin path **fail closed** (`503` / startup error) when `EMAIL_VERIFICATION_SECRET` (<32 chars) or `ADMIN_PASSWORD` are missing — no default secret is ever derived. `.env.example` contains placeholders only; `.env` is git-ignored (mode `600`). `.env.example` still documents an unused `JWT_SECRET` (no JWT exists in the codebase) — **SA-10** (Informational, misleading).

### 1.15 Dependency vulnerabilities — Verified (`npm audit`)

Backend (`npm audit --omit=dev`): **0 critical, 2 high, 5 moderate**

| Package | Sev | Advisory | Reachability assessment |
|---|---|---|---|
| `js-yaml` (via `@nestjs/swagger`) | High (7.5) | GHSA-2xrw-5p2q-h55j — uncontrolled resource consumption | Swagger is off in production (`/api/docs` → **404**, verified live) → **not reachable there** |
| `@nestjs/swagger` | High | transitive of the above + `@nestjs/core` | as above |
| `@nestjs/core` | Moderate (6.1) | GHSA-36xv-jgw5-4q75 (improper neutralization of special elements) | Fix is `@nestjs/*` 12.x = semver **major**; needs an approved upgrade task |
| `qs` | Moderate | 4 advisories (DoS / array-limit bypass) | Reachable through query parsing; impact is availability |
| `file-type` (via `@nestjs/common`) | Moderate | ASF/ZIP decompression DoS | Not called directly; uploads are magic-byte checked in-service |

Frontend (`npm audit`): **0 critical, 1 high, 2 moderate** — `js-yaml` (high) and `minimatch`/`@isaacs/nonrecursive-glob-match` (moderate) are **build/dev tooling only** (vite/eslint chain), not runtime browser code. Non-major fixes are available for the frontend set.

### 1.16 Phase-1 hardening controls re-verified
Swagger gating, `x-powered-by` disabled (**header absent, verified live**), `/health/live|ready`, CORS allowlist, login + configuration-password throttling, per-location body limits, hourly session purge and the Nginx security headers are all still present (§5.1).


---

## 2. Windows Agent (.NET)

### 2.1 Enrollment authentication and identity
- `POST /windows-agent/enroll` now requires `enrollmentToken` (32–128 chars). **Verified live**: a request without a token returns `400` (`enrollmentToken must be a string …`) and creates nothing.
- Tokens are stored as SHA-256 only; expiry, `maxUses`, optional device binding and revocation are checked **inside** the enrollment transaction with a compare-and-swap on `useCount/consumedAt/revokedAt`, so a failed enrollment does not burn a token and a single-use token cannot be double-spent (unit-tested).
- Identity is BIOS serial first, then physical MAC; ambiguity routes the device to `PENDING_IDENTITY_RESOLUTION` instead of silently rebinding. `installId` is a GUID persisted in `%ProgramData%\ITAM\WindowsAgent\install-id`.
- Credential lifecycle: agent-generated rotation with a staged blob and CAS swap on `secretHash`; revocation plus in-place re-enrollment; `WindowsAgentGuard` rejects `credentialRevokedAt`. Verified in code and unit tests, **not** on Windows.

### 2.2 Credential storage and handling
- `ProtectedData.Protect(..., DataProtectionScope.CurrentUser)` — correct for a LocalSystem service; `LocalMachine` was **deliberately rejected** because any interactive user could then decrypt it (decision D-18). The secret is never written in clear text; the rotation blob is staged (`credential.bin.next`) and promoted only after the server confirms.
- Writes are atomic (`*.tmp` + `File.Move(overwrite:true)` + `Hidden`), so a crash cannot leave a truncated credential.
- In-memory handling: the secret lives in a managed `string` for the process lifetime (unavoidable in .NET); the exit-password buffer is zeroed with `CryptographicOperations.ZeroMemory` and the PowerShell installer frees the BSTR.
- Credential logging: **no** call site logs the secret. Verified by grepping every `Log*` call in `AgentWorker.cs`, `AgentExitRequestListener.cs`, `AgentUpdateRequestListener.cs`, `AgentConfiguration.cs` — messages reference `ComputerName`, versions and statuses only.

### 2.3 Local storage permissions
- `AgentConfiguration.HardenStorage()` restricts `%ProgramData%\ITAM\WindowsAgent` to SYSTEM + Administrators (inheritance removed) and `HKLM\SOFTWARE\ITAM\WindowsAgent` to SYSTEM/Administrators full control with **Users read-only** (the tray displays `ServerUrl`). Best effort — failures never stop collection. Verified in code, **not runtime-verified** (`icacls` proof needs Windows).
- **SA-04 (Medium):** the read-only *Users* grant covers the whole key, including the `EnrollmentToken` value while a token is provisioned but not yet consumed. Any local interactive user can read a pending token. It is single-use (and device-bound when issued that way), but an unprivileged local user could enroll a rogue host before the legitimate MSI finishes. Remediation: store the token in a SYSTEM-only subkey/file.
- `install-id` and `credential.bin` are not MSI components, so upgrades do not delete them (documented in `Package.wxs`).

### 2.4 Windows service, IPC and named pipes
- Service runs as LocalSystem (`AddWindowsService`). Two named pipes — `ITAM.WindowsAgent.Exit` and `ITAM.WindowsAgent.UpdateCheck` — both with SDDL `D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;AU)`, i.e. **Authenticated Users can connect and read/write**.
  - *Exit pipe*: requires the configuration password (validated server-side), a local 5-second minimum interval and a 1 KB request cap → cannot terminate the service without the password.
  - *Update pipe*: accepts only the literal `CHECK_UPDATE`, rate-limited to one request per 30 s, and only releases a semaphore that makes the Agent ask the server whether an update exists. **It cannot install anything** — installation still requires a newer version plus a valid SHA-256 plus a valid RSA signature. No arbitrary code execution path found.
  - **SA-06 (Medium):** pipe ACLs remain `Authenticated Users` (existing M-10 residue). Narrowing them would break the tray for standard users, so it needs a product decision. Current design is "password-gated, not identity-gated".
- Race conditions / temp files: the update package is written to a fixed SYSTEM-only directory with the version in the name; the credential and update markers use atomic temp+move; no world-writable temp path is used.

### 2.5 Server URL and TLS
- `AgentConfiguration.ServerBaseUri` accepts only `https://…` (loopback `http://` allowed for local development) and rejects query/fragment; anything else throws, so the Agent refuses to do network work.
- `AllowAutoRedirect = false` on the primary handler (`Program.cs:6-9`) — **no redirect/downgrade vector**. Credentials are never placed in a URL.
- No `ServerCertificateCustomValidationCallback` and no `DangerousAcceptAnyServerCertificateHandler` anywhere → .NET default validation (chain, hostname, expiry) applies. **Correct, secure default; code-verified.**
- **SA-03 (Medium):** the deployed stack presents a **self-signed** certificate (`subject=CN=10.22.28.82`, `issuer=CN=10.22.28.82`, verified with `openssl s_client`). With validation enabled, real Agents **cannot** complete enrollment against this server. The safe fix is a CA-issued certificate in `TLS_CERT_DIR`, **not** disabling validation.
- **SA-05 (Medium):** an administrator (or a fully compromised server) can push any `https://origin` through the heartbeat `pendingServerUrl`. The Agent validates the *shape*, not the *identity*, of the new host, then sends its bearer credential there on the next heartbeat. Bounded by `agents.manage` + the configuration password and auto-reverted on transport failure — but not when the new host answers successfully. Remediation: optional origin allowlist or an explicit confirmation step.


### 2.6 Update pipeline — the critical control, verified
`InstallUpdateAsync` (`AgentWorker.cs:786-870`):
1. refuses to install when the target version is not newer than the running build (**no downgrade**);
2. downloads over the authenticated HTTPS channel (`ResponseHeadersRead`);
3. compares `X-Agent-SHA256` with `SHA256.HashData(bytes)` using `CryptographicOperations.FixedTimeEquals`;
4. verifies the detached RSA/SHA-256 (PKCS#1) signature with the public key **shipped inside the MSI** (`agent-update-public.pem` beside the executable);
5. writes the MSI into `%ProgramData%\ITAM\WindowsAgent\updates` (SYSTEM/Administrators only after hardening);
6. launches `%SystemRoot%\System32\msiexec.exe` — **absolute path**, `UseShellExecute=false`, `ArgumentList` (no shell, no command string, no DLL-search-order exposure);
7. writes `update-state.json` *before* launching, so an interrupted or rolled-back install is reported at next start instead of retried blindly;
8. records a failed version for 24 h and honours the per-device `PAUSED` flag.

**Conclusion: no backend response can cause the Agent to execute an unsigned or attacker-chosen executable.** The only executable path is the OS `msiexec`, and the payload must verify against a pinned public key.

### 2.7 MSI / GPO
- `Package.wxs` declares `ENROLLMENT_TOKEN` as `Hidden="yes"`, seeded via `RegistrySearch`, so upgrades never clear a provisioned token; credential and install-id are intentionally outside MSI components.
- `Install-ITAMAgent-Gpo.ps1` validates the token format, forwards it through `msiexec` properties, never logs it, and can provision a token to an already-installed host without reinstalling.
- **Open:** the MSI is **not Authenticode-signed** (M-10). Together with **C-01** this is the main remaining supply-chain risk.

### 2.8 Agent self-protection gaps (re-confirmed, all previously documented)
- The MSI is buffered fully in memory before verification (M-09) — availability risk on low-memory VMs, not a code-execution risk.
- The release-signing private key sits in Git history (C-01). Anyone with that history can sign an MSI the fleet would accept (given a publish path and a matching version bump). **Rotation remains mandatory.**

---

## 3. Agent → Server network inventory (complete)

Every outbound request in agent source (`AgentWorker.cs`, `AgentExitRequestListener.cs`, `AgentDiagnostics.cs`). Base origin = `HKLM\SOFTWARE\ITAM\WindowsAgent\ServerUrl`, validated HTTPS-only.

| # | Endpoint | Method | Auth | Data sent | TLS | Redirects | Secret in URL/log |
|---|---|---|---|---|---|---|---|
| 1 | `api/v1/windows-agent/enroll` | POST | enrollment token (body) | installId, hostname, BIOS serial, MACs, version, token | enforced | off | no |
| 2 | `api/v1/windows-agent/heartbeat` | POST | `Bearer <secret>` | hostname, identities, statuses, agent version | enforced | off | no |
| 3 | `api/v1/windows-agent/inventory-scan` | POST | `Bearer` | full hardware/software inventory | enforced | off | no |
| 4 | `api/v1/windows-agent/inventory-scan/failure` | POST | `Bearer` | failure message (free text) | enforced | off | no |
| 5 | `api/v1/windows-agent/update-status` | POST | `Bearer` | status, target version, message | enforced | off | no |
| 6 | `api/v1/windows-agent/releases/latest` | GET | `Bearer` | — | enforced | off | no |
| 7 | `api/v1/windows-agent/releases/{version}/package` | GET | `Bearer` | — (receives MSI + hash + signature) | enforced | off | no |
| 8 | `api/v1/windows-agent/credential/rotate` | POST | `Bearer` (old) | agent-generated new secret | enforced | off | no |
| 9 | `api/v1/windows-agent/credential/status` | GET | `Bearer` | — | enforced | off | no |
| 10 | `api/v1/windows-agent/configuration/authorize` | POST | configuration password (body) | installId + password | enforced | off | no |
| 11 | `api/v1/windows-agent/configuration/authorize-exit` | POST | configuration password (body) | installId + password | enforced | off | no |
| 12 | `api/v1/windows-agent/releases/latest` (tray diagnostics) | GET | none (401 tolerated as "reachable") | — | enforced | default | no |

| Required check | Result |
|---|---|
| No HTTP fallback | **Pass (code)** — `ServerBaseUri` throws for non-HTTPS; loopback HTTP only for local dev |
| No credentials in query strings | **Pass (code)** — all credentials are in bodies/headers; origin validation rejects query/fragment |
| TLS certificate validation enabled | **Pass (code)** — no custom callback or bypass; .NET default chain/hostname/expiry validation |
| Hostname validation enforced | **Pass (code)** — default `HttpClientHandler` behaviour, no override |
| Invalid or expired certificates rejected | **Pass (code)** — same reason. **Not verified against a live server** |
| Agent never silently accepts arbitrary certs | **Pass (code)** — 0 hits for `ServerCertificateCustomValidationCallback` |
| Bearer not exposed in logs or errors | **Pass (code)** — no `Log*` call includes the secret; status codes only |
| No payload to unexpected destinations | **Pass, except SA-05** (server-initiated origin change has no allowlist) |

**Explicit limitation — code-level verification only.** No Windows host was available. The only live network checks performed in this task were from Linux (`curl`, `openssl s_client`) against the running Compose stack, which validated the **server** side of the handshake — not the Agent's validation logic.


---

## 4. Frontend (React)

| Check | Result |
|---|---|
| XSS / unsafe HTML | **Clean (Verified)** — 0 hits for `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function` |
| Auth state | Session cookie only; `withCredentials: true`; no token in JS. `AppUser` refetched via `GET /auth/me` on mount |
| Sensitive data in `localStorage`/`sessionStorage` | **Clean (Verified)** — page-size preferences, language (`locale.tsx`), one log-visibility toggle. No credentials, no PII |
| Cookie handling in JS | No `document.cookie` access at all (cookie is `HttpOnly`) |
| API error handling | Axios interceptor classifies the status, never renders raw payloads, and reports failures to `/logs/client` (**SA-07**) |
| Input validation | Client validation mirrors the DTOs (lengths, email, file type/size ≤5 MB) and is backed by server validation |
| File upload flows | Type + size checked before upload; server re-validates magic bytes |
| URL handling / external links | No user-supplied `href` injection found; support links come from a small `remoteSupport.ts` map |
| Dependency vulnerabilities | 3 advisories, all dev/build tooling (§1.15) |
| Exposed env vars | Only `VITE_API_BASE_URL`; no secret is ever placed in a `VITE_*` variable (**Verified**) |
| Source maps in production build | **Not emitted** — `vite.config.ts` sets no `sourcemap`, so the Vite default (`false`) applies |
| Console logging | **Clean (Verified)** — 0 `console.log/debug/info`; two `console.error` inside an already-failing logging path |
| Hidden privileged controls | `Navigation` hides items via `canAccessRoute`/`hasPermission`, `PermissionGuard` blocks direct navigation, and the backend re-enforces. Frontend hiding is never the only control |

---

## 5. Infrastructure and deployment

### 5.1 Live verification against the running dev stack (read-only, executed in this task)

| Check | Result |
|---|---|
| `http://localhost:8080/` | `308 Permanent Redirect` → `https://localhost:8443/` |
| `https://localhost:8443/` | `200` + `Strict-Transport-Security: max-age=31536000`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Content-Security-Policy-Report-Only: …` |
| TLS protocol | `TLSv1.3`, `TLS_AES_256_GCM_SHA384`; `-tls1_1` → `no protocols available` (refused) |
| Certificate | **self-signed**, `subject=CN=10.22.28.82`, `issuer=CN=10.22.28.82` → **SA-03** |
| `GET /api/v1/tickets` unauthenticated | `401` |
| `GET /api/docs` | `404` (Swagger gated) |
| `GET /api/v1/health/ready` | `200` |
| `X-Powered-By` | absent |
| CORS foreign origin | no `Access-Control-Allow-Origin` returned |
| `POST /windows-agent/enroll` without token | `400`, nothing created |


### 5.2 Static review

| Item | Finding |
|---|---|
| Security headers / HSTS | Present in both `nginx/default.conf` and `nginx/production.conf`. HSTS has no `includeSubDomains`/`preload` (deliberate: internal deployment, unknown parent domain) |
| HTTP→HTTPS | Forced with `308` in both configs |
| Request-size limits | 1 MB default; 30 MB tickets/KB; 12 MB assets; 210 MB only on `/agent-management/releases`; 5 MB other API |
| Nginx rate limiting | `auth_ip_limit`, `agent_config_ip_limit`, `agent_exit_ip_limit` (5 r/m, burst 5). **No limiter on `/windows-agent/enroll`** (C-02 residual) |
| Container privileges | **SA-06 (Medium): no `USER` directive in `backend/Dockerfile`, `backend/Dockerfile.prod`, `frontend/Dockerfile`, `nginx/Dockerfile`** → all run as root; no `cap_drop`, `read_only`, or `security_opt: no-new-privileges` in either Compose file |
| Production web server | **M-11 (Medium, unchanged):** `frontend/Dockerfile` ends with `vite preview` and copies the whole `node_modules` (dev deps included) plus `vite.config.ts`; `nginx/production.conf` proxies `/` to `frontend:5173` |
| Exposed ports | Dev: PostgreSQL `127.0.0.1:5432`, backend `127.0.0.1:3000`, frontend `127.0.0.1:5173`, pgAdmin `127.0.0.1:5050` (profile `tools`), Nginx `0.0.0.0:8080/8443` (deliberate, controlled by `NGINX_BIND_IP`). Prod: only Nginx is published; PostgreSQL/backend/frontend are internal-only |
| Database | Not exposed in production; credentials come from the environment (no default in prod) |
| Secrets in Compose | Prod requires `DATABASE_URL` and `ADMIN_PASSWORD` (`:?` = fail fast). Dev defaults to `changeme` (**SA-09**, dev-only) |
| `docker-compose.prod.yml` | Stray trailing comment `#sdadj` (**SA-11**, cosmetic) |
| CI/CD | `deploy.yaml` runs only on a merged PR `devolp → main` on a **self-hosted** runner, requires the source SHA to match, uses repository secrets. `main.yaml` runs on `devolp` pushes with **no PR gate** (existing M-12). Actions are tag-pinned, not SHA-pinned (**SA-12**, Low) |
| Backups | `*.sql` dumps are git-ignored and mode `600`; **H-03 remains open** (not relocated to controlled storage) |
| Image scanning | Trivy gates published images (documented); not re-run here |

---

## 6. Repository and secret security

- **Method:** pattern scan (private-key blocks, AWS/GitHub/Slack/Google token formats, JWTs, `password|secret|api_key|token` assignments) across all 334 Git-tracked files; values were never printed. **Result: 0 real secrets.** Every assignment match was a placeholder (`.env.example`), a CI fixture for an ephemeral Postgres (`test_password`), PowerShell variable plumbing, or a unit-test fixture.
- **`C-01` re-confirmed (Open, Critical).** `git log --all --diff-filter=A` shows `agent/agent-release-private.pem` added in `4d5aec0`, `82dd19e`, `742ac3a`, `25af50e`, `dcf3fe4`. The file is **no longer present in the working tree** (`ls agent/` shows none) and `.gitignore` now blocks `*.pem` / `agent/*-private*.pem`, but the material is still recoverable from history. Treat the key as compromised until rotation is verified.
- Historical build artefacts include `agent/ITAM.WindowsAgent/bin/Release/…/agent-update-public.pem` — public key only, not sensitive.
- Untracked local artefacts: `test.txt` (Jira/SCRUM scratch notes), `backup-before-migrate.sql`, `backup-before-ticket-sla.sql`, `itam-platform-before-*.sql` (full DB dumps, mode `600`, git-ignored), `agent/dist`.
- Two **tracked 0-byte files**: `ITAM.WindowsAgent.msi.sig`, `ITAM.WindowsAgent.msi.sig.txt` (L-05) — repository noise.
- No `.env` value was read, printed or copied during this audit.


---

## 7. Findings register

Severity reflects **this** audit. `Ref` links to the earlier register where one already exists. **Repro** = reproduced in this task; **Review** = identified from source/config only.

### CRITICAL

| ID | Finding | Component / evidence | Repro | Real-env verification needed |
|---|---|---|---|---|
| **C-01** (existing) | Agent release-signing private key recoverable from Git history | `agent/agent-release-private.pem` in `4d5aec0`, `82dd19e`, `742ac3a`, `25af50e`, `dcf3fe4`; local file removed; `.gitignore` updated | Review | Rotation + old-key-rejection test on a real Agent |

### HIGH

| ID | Finding | Component / evidence | Repro | Notes |
|---|---|---|---|---|
| **M-11** (existing, raised) | Production SPA served by `vite preview` with full dev `node_modules`, running as root | `frontend/Dockerfile:12-22`, `nginx/production.conf:49-50` | Review | Availability + supply-chain surface; no exploit path found |
| **SA-01** | Module-level dependencies carry advisories that cannot be fixed without a **major** framework upgrade | `@nestjs/core` GHSA-36xv-jgw5-4q75 (6.1), `qs` (4), `file-type` — §1.15 | Review | Needs an approved `@nestjs/*` 11/12 plan; the high `js-yaml` path is unreachable in production (Swagger off) |

### MEDIUM

| ID | Finding | Evidence | Repro |
|---|---|---|---|
| **M-04** (existing) | No Origin/Referer check; CSRF relies on `SameSite=Strict` | `auth.controller.ts:283-288`; no middleware | Review, not reproduced |
| **SA-02** | No password strength policy beyond 6 characters (no complexity, reuse or expiry rules) | `complete-registration.dto.ts:25`, `create-employee.dto.ts:27`, `complete-password-reset.dto.ts:13` | Review |
| **SA-03** | Deployed TLS certificate is self-signed → Agent certificate validation must fail, or someone will be tempted to disable it | live `openssl s_client`: `CN=10.22.28.82` self-issued; `docker-compose.prod.yml` `TLS_CERT_DIR` | **Reproduced (server side)** |
| **SA-04** | Pending enrollment token readable by any local interactive user through the registry ACL | `AgentConfiguration.cs:316-324` + `ReadEnrollmentToken` | Review |
| **SA-05** | No host allowlist/confirmation for server-initiated server-URL migration → credential can be pointed at any HTTPS origin | `AgentWorker.cs:302-313`, `windows-agent.service.ts:1901-1916` | Review |
| **SA-06** | All containers run as root; named pipes grant Authenticated Users read/write | Dockerfiles (no `USER`); `AgentExitRequestListener.cs:181`, `AgentUpdateRequestListener.cs:61` | Review |
| **H-03 / H-04 / H-05 / H-06** (existing) | Backups not relocated; no live RBAC matrix; unbounded agent list; image-only rollback | see `SECURITY_AUDIT.md` | Not re-tested |


### LOW

| ID | Finding | Evidence |
|---|---|---|
| **SA-07** | The SPA reports **every** failed request (including expected 403/404) to `/logs/client`, producing noise that can mask a real signal | `frontend/src/lib/api.ts:24-41` |
| **SA-08** | Stack traces are persisted in `ApplicationLog.stackTrace` and readable by log viewers | `logger.interceptor.ts:52-60` |
| **SA-09** | Dev Compose defaults: `POSTGRES_PASSWORD:-changeme`, pgAdmin `changeme`, and the backend runs `prisma migrate deploy` on container start | `docker-compose.yml:8,37,76` |
| **SA-10** | `.env.example` documents an unused `JWT_SECRET` (no JWT anywhere) and `ADMIN_USERNAME=admin` | `.env.example:9,11` |
| **SA-11** | `docker-compose.prod.yml` ends with a stray `#sdadj` comment | last line |
| **SA-12** | GitHub Actions are tag-pinned (`@v4`, `@v7`, `@v3`) rather than SHA-pinned; no PR gate on `devolp` | `.github/workflows/*.yaml` |
| **L-05** (existing) | Two tracked 0-byte `.sig` artefacts | repo root |

### INFORMATIONAL
- Validation errors echo the full DTO constraint list (schema disclosure; Swagger is public in non-production by design).
- `GET /health/ready` is unauthenticated and runs `SELECT 1` (intended).
- Legacy deep links (`/logs`, `/manager/logs`, `/assets/report`, `/assets/analytics`, `/tickets/analytics`, `/monitoring`, `/devices/branch-rules`, `/settings/asset-types`) redirect into the reports centre — intentionally retained for bookmarks.

### False positives / rejected findings (recorded so they are not re-reported)
| Rejected | Why |
|---|---|
| "Agent code execution from a malicious server response" | Installation is gated by SHA-256 + RSA verification with a pinned public key and an absolute `msiexec` path; the update pipe cannot pass a package |
| "Path traversal in `GET /windows-agent/releases/:version/package`" | The path comes from the DB row (`release.storagePath`); the parameter is only a unique lookup key |
| "SQL injection in analytics" | All raw SQL uses `Prisma.sql` tagged templates with bound parameters |
| "Reflective CORS" | Fixed in phase-1; no `Access-Control-Allow-Origin` for a foreign origin (verified live) |
| "Swagger exposed in production" | `/api/docs` → 404 (verified live) |
| "Credential in a query string from the Agent" | No URL in agent source interpolates a secret; origin validation rejects query/fragment |
| "`agent-update-public.pem` is unused" | It is the pinned verification key read at update time (`AgentConfiguration.GetReleasePublicKey`) |

---

## 8. What was **not** verified (honest limitations)

1. Any Windows behaviour: MSI build/install/upgrade, GPO execution, DPAPI across restart, `icacls` results, named-pipe ACL behaviour, tray flows, rotation/revocation/update drills.
2. Agent-side TLS validation against a live endpoint (no Windows host; the deployed certificate is self-signed).
3. Live RBAC/proxy matrix and destructive IDOR probes (deliberately avoided — they mutate data).
4. Browser-based CSRF reproduction, and CSP enforcement (Report-Only by design).
5. `prisma migrate deploy` for the pending additive migrations — **not applied anywhere** by design.
6. Container/image CVE scan (Trivy) and any dependency remediation (no upgrade performed).
7. Performance/load behaviour.

---

## 9. See also
- [`SECURITY_REMEDIATION_PLAN.md`](./SECURITY_REMEDIATION_PLAN.md) — prioritized, sequenced remediation with acceptance criteria.
- [`DEAD_CODE_AND_CLEANUP_REPORT.md`](./DEAD_CODE_AND_CLEANUP_REPORT.md), [`UI_UX_CLEANUP_REPORT.md`](./UI_UX_CLEANUP_REPORT.md).
- [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md), [`AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md`](./AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md), [`REPOSITORY_SECRET_AUDIT.md`](./REPOSITORY_SECRET_AUDIT.md).
