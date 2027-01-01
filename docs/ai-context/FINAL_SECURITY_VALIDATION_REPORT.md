# Final Security Validation Report

Date: 2026-12-31. Branch: `devolp`. Nothing committed, pushed or deployed.
No production database was touched, no migration was applied, no key was generated
or replaced.

> **Historical snapshot:** runtime observations and migration statements below describe checks from 2026-12-31,
> not a current deployment assessment. In the 2027-01-01 documentation remediation pass, the endpoint was not
> probed and current DB state could not be retrieved (`DATABASE_URL` unavailable). Use current code and the
> dated [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md)
> for current source verification and explicit environment gaps. The approved tokenless public enrollment design
> is not a vulnerability solely because it is public; a separate source-level anti-takeover defect was fixed.

## 1. Scope of this validation

Automatic Agent enrollment (token removal), Windows service protection, and the
cleanup of the obsolete enrollment code. C-01 (Agent signing-key rotation) was
**not** worked on and remains **Open**.

## 2. Requirement → evidence matrix

| Requirement | Status | Evidence |
|---|---|---|
| One MSI for all devices, no per-device token | **Implemented** | `Package.wxs` has no `ENROLLMENT_TOKEN`; the only device-specific input is the optional `SERVER_URL` override (build-time default) |
| No shared permanent enrollment secret, no private key in the MSI | **Implemented** | MSI ships `server.cer` (public certificate) + `agent-update-public.pem` (public key) only; `build-agent.ps1` rejects any PEM containing `PRIVATE KEY` |
| No manual token/credential provisioning, silent + GPO install | **Implemented** | `Install-ITAMAgent-Gpo.ps1` (`/qn`, idempotent, no token); MSI `Launch Condition="SERVER_URL"` unchanged |
| Automatic enrollment after install | **Implemented + partly verified live** | `POST /windows-agent/enroll` without a token returned **409 "already enrolled"** for an existing installId — i.e. it accepted a payload with no token and reached the duplicate guard (nothing created) |
| Unique credential per device, hash-only storage | **Implemented + unit-tested** | `randomBytes(32).toString("base64url")`; `secretHash = sha256`; test "issues a different credential for every device and stores only its hash" |
| No credential in API responses/listings/logs | **Implemented + unit-tested** | `listAgents` select excludes `secretHash`; audit test asserts the secret is absent from the log payload |
| DPAPI + restrictive ACLs, survives restart/reboot | **Implemented, NOT verified on Windows** | `ProtectedData(CurrentUser)` under LocalSystem, atomic write, ProgramData ACL SYSTEM+Administrators |
| Ordinary user cannot read the credential | **Implemented, NOT verified on Windows** | see `AGENT_SERVICE_PROTECTION_TEST_REPORT.md` §2.2 |
| Credential rotation + revocation, revoked cannot authenticate | **Implemented + unit-tested** | two-phase rotation; `assertAgentCredentialUsable` rejects `credentialRevokedAt` |
| One device cannot use another's credential | **Implemented** | `secretHash` is unique and maps to exactly one `WindowsAgent` row |
| Enrollment abuse protection | **Implemented + partly verified live** | Nginx: 45 rapid requests → **11×409 / 34×429**; app limiter per IP + global; `nginx -t` OK; body limit 2 MB; DTO validation (`400` for a bad installId) |
| Duplicate/race protection, transactional | **Implemented + unit-tested** | advisory xact locks + unique `installId` + 409; confirmed by the live 409 |
| Admin visibility, revoke, global disable | **Implemented** | `/agents` list + disable/delete/revoke; `PUT /agent-management/enrollment-policy` (401 unauthenticated, verified live) |
| Obsolete enrollment code removed | **Verified live** | `GET /api/v1/agent-management/enrollment-tokens` → **404** |
| Service protection (users cannot stop/disable/configure/delete) | **Implemented, NOT verified on Windows** | `AgentServiceProtection` DACL + recovery + ACLs |
| Maintenance authorisation (not fake, limitations documented) | **Implemented** | server-side scrypt, per-installId rate limit, audit; limits documented in the protection design §7 |
| TLS: HTTPS only, chain + hostname validated, no downgrade | **Implemented; blocking issue remains** | `HttpClientHandler{AllowAutoRedirect=false}`; no validator override anywhere; `ServerBaseUri` rejects `http://` (except loopback); nginx `ssl_protocols TLSv1.2 TLSv1.3` — but the deployed certificate is **self-signed** (`CN=10.22.28.82`, `ssl_verify_result=18`), so a real Agent cannot complete enrollment yet (**SA-03**) |
| Update signing preserved, keys untouched | **Verified (no change)** | RSA/SHA-256 verification + SHA-256 hash check unchanged; no key material read, generated or replaced; C-01 still open |
| Database safety | **Verified** | additive migration only; no `migrate deploy`; migration history untouched; no table/column dropped; existing Agent rows (5 in dev) unchanged |

## 3. Live checks executed against the running dev stack

Stack: `itam_proxy` (nginx, self-signed certificate), `itam_backend` (recompiled
with the new code), `itam_postgres` (schema **without** the new migration).

| Check | Result |
|---|---|
| `POST /api/v1/windows-agent/enroll` with an existing `installId` and **no token** | **409** `This agent installation is already enrolled` — no row created, audit rows 0, `WindowsAgent` count unchanged (5) |
| `POST /api/v1/windows-agent/enroll` with `installId: "not-a-uuid"` | **400** `installId must be a UUID` |
| `GET /api/v1/agent-management/enrollment-tokens` (removed endpoint) | **404** |
| `GET /api/v1/agent-management/enrollment-policy` unauthenticated | **401** |
| 45 rapid `POST /enroll` from one address after `nginx -s reload` | **11 × 409, 34 × 429** (proxy `limit_req` enforced) |
| `nginx -t` inside the running proxy (bind-mounts `nginx/default.conf`) | `syntax is ok`, `test is successful` |
| TLS certificate presented by the proxy | self-signed `CN=10.22.28.82`, valid `2026-11-23 → 2027-11-23`, `ssl_verify_result=18` → **real Agents would reject it (SA-03)** |
| Backend log after an enrollment attempt while the policy table was absent | one warning: `Automatic enrollment policy could not be read … treating automatic enrollment as enabled. Apply migration 20261231140000_…`, then normal processing (documented fail-open) |

Everything else is unit-tested only — no Windows device participated in this task.

## 4. Automated tests

| Suite | Result |
|---|---|
| Backend `npx jest --runInBand` | **35 suites passed, 2 skipped; 304 tests passed, 2 skipped** |
| Backend `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| Backend `npm run build` | exit 0 |
| Frontend `npx tsc --noEmit --noUnusedLocals` | exit 0 |
| Agent `dotnet build -p:EnableWindowsTargeting=true -t:Rebuild` | Build succeeded |

Enrollment coverage added: no-token enrollment, two devices get different
credentials, hash-only storage, duplicate/re-enrolment conflict, revoked-credential
recovery, kill-switch 403, per-IP 429 with a second IP still served, audit without
the secret, anti-takeover (`DEVICE_ALREADY_HAS_ACTIVE_AGENT`), ambiguous identity →
pending, DTO validation.

## 5. Remaining vulnerabilities and gaps

| ID | Issue | Severity | Status |
|---|---|---|---|
| C-01 | Agent release-signing private key was committed to Git history | Critical | **Open** — rotation not performed (explicitly out of scope) |
| SA-03 | Deployed Agent TLS certificate/trust compatibility | High (historical snapshot) | **Not Verified** currently; exact MSI trust, endpoint SAN and chain must match. A self-signed certificate is not inherently invalid when exactly trusted and SAN-valid |
| NEW-01 | Open enrollment: anyone who can reach `/enroll` can attempt to create an Agent row and inject inventory for it (by design) | Medium (accepted design risk) | Abuse/resource-exhaustion risk remains; limits and audit are source controls, deployed behavior **Not Verified** |
| M-14 | Fresh install could bypass anti-takeover if only inactive Agent rows existed | Medium | **Fixed in source 2027-01-01**; focused test and backend type-check passed, Windows/live behavior **Not Verified** |
| NEW-02 | Application-side enrollment limiter is per backend instance (in-memory) | Low | Documented; Nginx is the shared limiter |
| NEW-03 | Service protection / ACLs / recovery / DPAPI are **unverified** on Windows | Medium (unverified) | Test matrix in `AGENT_SERVICE_PROTECTION_TEST_REPORT.md` |
| NEW-04 | Maintenance password is fleet-wide, not per device; a local administrator bypasses all maintenance controls | Medium (documented) | Design + limitations documented; follow-up in `KNOWN_ISSUES.md` |
| M-10 | Named pipes still allow Authenticated Users read/write (password-gated) | Low-Medium | Unchanged by design, documented |
| M-11/SA-06 | Production SPA served by `vite preview`; containers run as root | Medium | Unchanged, previously reported |
| — | Migration `20261231140000_…` application status | Environment-specific | **Not Verified** in 2027-01-01 task; verify independently before rollout |

## 6. Answers to the questions the audit will ask

- **Historical answer (2026-12-31):** enrollment is *controlled*, not *closed*. There is no
  shared secret; the server issues a unique credential per device; public callers can
  attempt new-device registration, so abuse/resource-exhaustion risk remains.
  Current policy state and deployed rate limits are not verified; see the current
  enrollment design and remediation report.
- **"Can a user stop the Agent?"** Not through Windows service control, and not
  through the tray without the maintenance password. A local Administrator can
  always stop it — no password scheme can prevent that, and the design says so
  instead of pretending otherwise.
- **"Was anything verified on Windows?"** No. Nothing in this task ran on Windows;
  every Windows-specific claim is marked **Not verified**.
- **"Was C-01 fixed?"** No. The signing key was not touched; it remains
  compromised-in-history until rotated.

## 7. Production readiness verdict

**NOT production ready.** Reasons, in order:

1. `SA-03`: the deployment still presents a self-signed certificate, so no real
   Agent can complete the new automatic enrollment (TLS validation is correctly
   enforced and must not be disabled).
2. The additive migration has **not** been applied anywhere.
3. `C-01` remains open.
4. Every Windows-side protection claim is unverified; the runtime matrix in
   `AGENT_SERVICE_PROTECTION_TEST_REPORT.md` must be executed first.
5. `NEW-01` (open enrollment) needs a written product-owner acceptance, together
   with the chosen network restrictions (VPN/proxy ACL) if a closed model is
   required.

Once (1) a CA-issued certificate is deployed, (2) the migration is applied through
CD after a verified backup, (3) the Windows matrix passes, and (4) `NEW-01` is
accepted, this change set is a net security improvement over the token model,
because it removes a distributed secret and adds anti-takeover plus rate limiting.

## 8. Re-validation pass — 2027-01-01

Purpose: the sections above were written by the change set that produced them.
This pass re-read the implemented code instead of trusting the report, re-ran every
check, and fixed what the re-read found.

### 8.1 Re-read results (code, not documentation)

| Claim re-checked | Evidence in current source | Result |
|---|---|---|
| One MSI, no per-device secret | `Package.wxs`: no token property; only `SERVER_URL` (`RegistrySearch`-seeded, build-time default); `build-agent.ps1` refuses a PEM containing `PRIVATE KEY`; MSI ships `server.cer` + `agent-update-public.pem` only | **Confirmed** |
| Enrollment payload accepts no secret | `dto/enroll-agent.dto.ts` has no token field; `enroll-payload-validation.spec.ts` asserts an injected `enrollmentToken` is stripped | **Confirmed** |
| Token machinery really gone | `grep -rn 'enrollmentToken\|EnrollmentTokenService\|EnrollmentToken'` over `backend/src`, `agent/`, `frontend/src`, `nginx/`, compose and `.env.example`: only `RemoveLegacyEnrollmentToken()` (deletes the obsolete HKLM value), one DTO regression test and doc/UI copy remain. `windowsAgentEnrollment` has **no** repository call site | **Confirmed** |
| Uniform per-device credential | `randomBytes(32).toString("base64url")`; only `secretHash` persisted; the sole extra read of `secretHash` is inside the identity-resolution transaction for verification and is never returned | **Confirmed** |
| Guard rejects revoked/disabled/deleted | `windows-agent.guard.ts` → `assertAgentCredentialUsable` with `AGENT_CREDENTIAL_REVOKED` / `AGENT_DISABLED` / `AGENT_DELETED` / `AGENT_CREDENTIAL_INVALID` | **Confirmed** |
| Abuse protection wired at both layers | Nginx `agent_enroll_ip_limit 30r/m`, exact-match `/api/v1/windows-agent/enroll` with `client_max_body_size 2m`; app limiter per IP + global; `WindowsAgentEnrollmentPolicy` kill switch; advisory xact locks + unique `installId` + 409; `AGENT_ENROLLMENT` audit without the secret | **Confirmed** |
| Anti-takeover | `DEVICE_ALREADY_HAS_ACTIVE_AGENT`, `HARDWARE_MISMATCH_AFTER_REENROLLMENT`, `HARDWARE_CHANGED_AFTER_REENROLLMENT`, `COMPUTER_NAME_CONFLICT` paths in `enroll` | **Confirmed** |
| TLS posture | no `ServerCertificateCustomValidationCallback`, `DangerousAcceptAnyServerCertificateValidator` or `ServerCertificateValidationCallback` anywhere under `agent/`; `HttpClientHandler { AllowAutoRedirect = false }`; `ServerBaseUri` rejects `http://` (loopback excepted); nginx `ssl_protocols TLSv1.2 TLSv1.3` + HSTS on both configs | **Confirmed** |
| Update signing untouched | SHA-256 hash + RSA/SHA-256 signature verified before `msiexec`; no key/certificate file read or modified in this task | **Confirmed** |
| No hardcoded lab address in Agent sources | `grep '10\.22\.\|mohamed-lab\|192\.168\.'` over `agent/**/*.{cs,ps1,wxs,json}` → no match | **Confirmed** |

### 8.2 Defect found and fixed in this pass

`AgentServiceProtection.cs` applied the **Windows default** mask to `SY`
(`CCLCSWRPWPDTLOCRRC`) while the design document claimed SYSTEM had full service
control. That default lacks `SERVICE_CHANGE_CONFIG` and `DELETE`, so the Agent's
own update path — `msiexec /i` launched by the LocalSystem service, which during a
major upgrade must stop, reconfigure and delete the service object — would have
been denied on every already-installed device. Fixed by granting `SY` the full
mask (see DECISIONS D-22); interactive users are unchanged. In the same file
`SERVICE_CONFIG_FAILURE_ACTIONS_FLAG` was enabled so a non-zero (non-crash) exit is
recovered too. Both changes are addressed in
`AGENT_SERVICE_PROTECTION_DESIGN.md` §3–§4. **Still not verified on Windows.**

### 8.3 Checks actually re-run (2027-01-01)

| Check | Result |
|---|---|
| Backend `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| Backend `npx jest --runInBand` | **35 suites passed, 2 skipped; 304 tests passed, 2 skipped** |
| Frontend `npx tsc --noEmit` | exit 0 |
| Frontend `node --test tests/*.test.ts` | 8 passed |
| Agent `dotnet build ITAM.WindowsAgent.csproj -p:EnableWindowsTargeting=true -t:Rebuild` | Build succeeded, **0 warnings / 0 errors** |
| Reference sweep for enrollment-token code | no functional reference left |
| `nginx -t` | Not run in this pass (configuration unchanged since the recorded successful test) |
| Windows runtime matrix | **Not run** — no Windows host available |

### 8.4 Verdict (unchanged)

**NOT production ready**, for the same five reasons as §7: `SA-03` self-signed
certificate, migration not applied, `C-01` open, Windows protection unverified, and
`NEW-01` (open enrollment) still needing product-owner acceptance. The change set
is still a net improvement over the token model, and the two corrections in §8.2
remove a self-update failure mode that the previous version of this code would have
introduced on existing devices.
