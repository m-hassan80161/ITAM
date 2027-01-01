# Automatic Agent Enrollment — Design

> Status: **implemented in the working tree** (uncommitted, not deployed).
> Current migration state is **Not Verified**. The 2027-01-01 read-only status check could not connect because `DATABASE_URL` was unavailable; prior migration notes are historical evidence.
> Windows runtime behaviour is **Not verified** (no Windows host was available).
> Supersedes the token-based enrollment described in `SECURITY_AUDIT.md` C-02.

## 1. Why the token model was removed

The 2026-12-31 C-02 fix required an administrator to issue a one-time enrollment
token per device and to provision it through the MSI (`ENROLLMENT_TOKEN`), GPO
(`-EnrollmentToken`) or a registry write. That closed the "anyone can enroll"
hole, but made the platform operationally unusable at fleet scale:

- the same MSI could not be used for every device (per-device secret),
- deployment needed a human step per computer,
- a lost/expired/consumed token blocked a device until an administrator acted,
- the token had to be readable by the installer and was therefore a local secret
  on the endpoint (audit finding **SA-04**),
- it duplicated the credential that already exists per device.

The redesign keeps *one* per-device secret — the credential the server issues —
and removes the enrollment secret entirely.

## 2. Previous architecture (removed)

```text
Admin ──POST /agent-management/enrollment-tokens──► EnrollmentTokenService
                                                    WindowsAgentEnrollment(tokenHash, expiry, maxUses, deviceId)
MSI/GPO ──ENROLLMENT_TOKEN──► HKLM\...\WindowsAgent\EnrollmentToken
AgentWorker.EnrollAsync ──POST /windows-agent/enroll {enrollmentToken,...}──►
   WindowsAgentService.enroll: consume(token) inside $transaction (CAS) → bindAgent → create WindowsAgent(TOKEN)
```

Components removed with this model: `EnrollmentTokenService`,
`EnrollWithTokenDto`/`CreateEnrollmentTokenDto`/`EnrollmentTokenQueryDto`,
`GET|POST /agent-management/enrollment-tokens`, `POST .../:id/revoke`,
`/agents/enrollment-tokens` page + route + nav + API client, the MSI
`ENROLLMENT_TOKEN` property and registry value, the GPO `-EnrollmentToken`
parameter, the Agent registry reader/deleter and the `TOKEN`-only code paths.

## 3. New architecture

```text
Windows Agent MSI (single, identical for all devices)
  ServiceInstall LocalSystem, Start=auto  ──► service starts immediately
  HKLM\SOFTWARE\ITAM\WindowsAgent\ServerUrl  (one approved HTTPS origin, SERVER_URL default)
  LocalMachine\Root  ── bundled public server certificate (exact cert trust + matching SAN required)

AgentWorker (LocalSystem)
  no credential on disk ──► EnrollAsync
        │  POST /api/v1/windows-agent/enroll   (HTTPS, TLS chain+hostname validated, no redirects)
        ▼
  Nginx: limit_req agent_enroll_ip_limit (30r/m, burst 10), client_max_body_size 2m
        ▼
  WindowsAgentController.enroll(dto, { ipAddress })      @Public (by design)
        ▼
  WindowsAgentService.enroll
    1. assertAutomaticEnrollmentAllowed(ip)
         a. policy kill switch  (WindowsAgentEnrollmentPolicy "global")
         b. per-IP hourly limit  (default 60, AGENT_ENROLL_IP_HOURLY_LIMIT)
         c. global hourly limit  (default 1200, AGENT_ENROLL_GLOBAL_HOURLY_LIMIT)
    2. $transaction
         a. pg_advisory_xact_lock on install / computerName / bios / mac keys
         b. existing installId? valid credential → 409; revoked credential → in-place recovery
         c. resolveHardwareIdentity(): BIOS_SERIAL primary, physical MAC fallback,
            ambiguity/duplicates/missing → PENDING_IDENTITY_RESOLUTION
         d. anti-takeover: a brand-new installId that matches a Device already
            associated with any Agent row → PENDING_IDENTITY_RESOLUTION
            (DEVICE_ALREADY_HAS_ACTIVE_AGENT), never a silent takeover
         e. create WindowsAgent { secretHash, enrollmentMethod: AUTOMATIC }
            (or update the revoked row in place, keeping its Device association rules)
         f. ACTIVE only: InventoryService.ingest(targetDeviceId, hardwareIdentity)
    3. ApplicationLog audit (category AGENT_ENROLLMENT, clientIpAddress, no secret)

  Response (once): { agentId, secret, identityStatus, identityConflictReason? }
        ▼
  AgentConfiguration.SaveSecret(secret)  ── DPAPI(CurrentUser)=SYSTEM profile,
                                            %ProgramData%\ITAM\WindowsAgent\credential.bin,
                                            atomic write, hidden, ACL SYSTEM+Administrators
        ▼
  normal authenticated traffic: Authorization: Bearer <credential>
```

## 4. Trust model and boundaries

| Boundary | Trusted for | Never trusted for |
|---|---|---|
| Client IP | rate limiting, audit | identity, authorisation |
| `installId` | "same installation" continuity | device identity (attacker-chosen UUID) |
| BIOS serial / MAC | *hints* used to match an existing `Device` | proof of identity, uniqueness, secret |
| Inventory snapshot at enrollment | initial inventory | anything security-relevant |
| Server-generated credential | authentication on every later call | — |

**Explicit statement (required by the audit):** automatic enrollment is open.
Anyone who can reach `POST /api/v1/windows-agent/enroll` can attempt to register
a device and will receive a valid Agent credential for the `WindowsAgent` row
that is created. The endpoint is protected by rate limiting, request-size limits,
DTO validation, transactional identity resolution, an administrator kill switch,
auditing and per-device credential issuance — **not** by a shared secret. That is
the deliberate trade-off of "install anywhere, enroll automatically".

## 5. Device identity rules (preserved from the 2026-12-31 identity work)

- Primary: normalized BIOS serial (`Win32_BIOS.SerialNumber`, placeholder values
  rejected). Secondary: physical (non-virtual/VPN/loopback/Bluetooth) MACs.
- A unique BIOS match wins over MAC; MAC is used only when BIOS is unavailable.
- Two Devices sharing an identifier, or two identifiers pointing at different
  Devices, or no usable identifier → `PENDING_IDENTITY_RESOLUTION`; no inventory
  is written and the credential is not bound to another device.
- `COMPUTER_NAME_CONFLICT` keeps the existing "computer name already owned by a
  different Device" protection.
- Re-enrollment of a revoked row never moves the Agent to another Device without
  an administrator (`HARDWARE_MISMATCH_AFTER_REENROLLMENT`, `HARDWARE_CHANGED_AFTER_REENROLLMENT`).
- **Current source:** `DEVICE_ALREADY_HAS_ACTIVE_AGENT` — a fresh installation
  claiming a Device associated with any Agent row (enabled, disabled, deleted, or
  revoked) is routed to the manual resolution page. The established reason code is
  retained for API compatibility. Re-enrollment with an Install ID already on a
  non-deleted Agent row, including a revoked row, returns `409` without changing
  the row or issuing a replacement credential. Live/database/Windows behavior is
  **Not Verified**.

## 6. Credential lifecycle

| Phase | Behaviour |
|---|---|
| Issue | 32 random bytes → base64url (43 chars), generated server-side per enrollment; only `SHA-256(secret)` is stored (`WindowsAgent.secretHash`). The plaintext is returned once, to the enrolling device. |
| Local storage | DPAPI `CurrentUser` under `LocalSystem` (a `LocalMachine` blob would be decryptable by any interactive user), atomic temp-file write, hidden file, directory ACL SYSTEM + Administrators. Survives restart and reboot. |
| Use | `Authorization: Bearer …`; `WindowsAgentGuard` hashes and looks it up, then rejects deleted/disabled/revoked. |
| Rotation | Two-phase: an administrator opens a 24 h window, the Agent generates the new secret locally, keeps the old one until the server swaps, then commits the staged blob. |
| Revocation | `credentialRevokedAt` set by an administrator (maintenance password + `agents.manage`); the guard rejects further use immediately. A revoked credential is **not** self-recoverable — the Agent backs off and keeps the (now useless) credential so revocation cannot be bypassed by automatic enrollment. Recovery is an administrator action: re-enable, or delete the row and reinstall. |
| Reinstall | `install-id` and `credential.bin` are not MSI components, so a repair/upgrade never re-enrolls. A reimaged machine (install-id lost) with a hardware match to a Device associated with any Agent row is routed to identity resolution; it never reuses or revives the old revoked row automatically. |
| Cross-device use | The credential maps to exactly one `WindowsAgent` row; no other Agent or device can present it, and no API returns any credential or hash. |

## 7. Abuse protection (open enrollment)

| Control | Implementation | Default |
|---|---|---|
| Proxy rate limit | Nginx `limit_req zone=agent_enroll_ip_limit` (both `default.conf` and `production.conf`) | 30 r/m, burst 10, 429 |
| Proxy body limit | exact-match `location = /api/v1/windows-agent/enroll` | `client_max_body_size 2m` |
| App rate limit (per IP) | `SlidingWindowRateLimiterService`, key `agent-enroll:ip:<ip>` | 60 / hour, `AGENT_ENROLL_IP_HOURLY_LIMIT` |
| App rate limit (global) | key `agent-enroll:global` | 1200 / hour, `AGENT_ENROLL_GLOBAL_HOURLY_LIMIT` |
| Kill switch | `WindowsAgentEnrollmentPolicy.automaticEnrollmentEnabled` (admin console + `PUT /agent-management/enrollment-policy`) | enabled |
| DTO validation | `EnrollAgentDto` under the global `ValidationPipe({whitelist:true})`; `enrollmentToken` is not a field and is stripped | — |
| Duplicate / race | advisory xact locks + unique `installId` + 409 on unique violation | — |
| Resource exhaustion | one bounded transaction per request, snapshot sanitised (NUL-stripped), no cross-request state except the limiter | — |
| Audit | `ApplicationLog` `AGENT_ENROLLMENT` (agentId, installId, computerName, clientIpAddress, identity status) — never a secret | — |
| Administration | `/agents` lists every enrolled device; disable, delete and revoke-credential actions exist per device; the fleet-wide kill switch is on the same page | — |

Notes:
- The application-side limiter is **per backend instance** (in-memory). With more
  than one replica the effective limit multiplies; Nginx remains the shared
  limiter. Documented in `KNOWN_ISSUES.md`.
- A GPO rollout behind one NAT address counts against that address's per-IP
  limit; raise `AGENT_ENROLL_IP_HOURLY_LIMIT` (and the Nginx rate) for large
  simultaneous rollouts instead of reverting to tokens.

## 8. Database

Additive migration `20261231140000_automatic_agent_enrollment`:

```sql
ALTER TYPE "AgentEnrollmentMethod" ADD VALUE IF NOT EXISTS 'AUTOMATIC';
CREATE TABLE "WindowsAgentEnrollmentPolicy" (...);            -- singleton "global"
INSERT … ('global', true) ON CONFLICT DO NOTHING;
UPDATE "Permission" SET label… WHERE key = 'agents.enrollment.manage';
```

Retained on purpose (not dropped): `WindowsAgentEnrollment` rows (historical
issuance audit) and `WindowsAgent.enrollmentTokenId` (which token enrolled a
pre-existing device). Dropping them would destroy history and cannot be undone;
`DATABASE.md` records them as deprecated with a follow-up cleanup path.

## 9. Residual risks

1. **Open registration** — an attacker who can reach the endpoint gets a valid
   Agent credential for a *new* Agent row (and can inject inventory for it). They
   cannot silently associate a new install with a Device already associated with
   any Agent row; the new install is routed to administrator identity resolution.
   They cannot read another Agent's credential.
2. **Hardware identifiers are not secrets** — BIOS serial/MAC are frequently
   discoverable. They are used to *match* an existing Device, never to
   authenticate, and the anti-takeover rule prevents silent replacement when a
   prior Agent association exists. They do not prevent fake registration of a
   genuinely new Device or resource-exhaustion attempts.
3. **TLS readiness is environment-specific (SA-03)** — validation is never
   disabled in the Agent. A self-signed certificate can be valid when the exact
   public certificate is trusted and the requested hostname matches a SAN. The
   active endpoint certificate, bundled-certificate match, and Windows trust path
   were not verified in this task.
4. **Policy-table fallback:** source currently treats enrollment as enabled and
   logs a warning if the global policy table is unavailable (including when its
   additive migration has not been applied). The kill switch is therefore not a
   fail-closed control during that condition. Migration/database state and
   production behavior are **Not Verified**.
5. **Per-instance limiter** (see above).
6. A device that is not domain-joined and reaches the API from an unexpected
   network is accepted by design; use the kill switch, a proxy/VPN ACL, or device
   certificates if a closed model is required.

## 10. Related documents

- Implementation report: [`AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md`](./AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md)
- Service protection design: [`AGENT_SERVICE_PROTECTION_DESIGN.md`](./AGENT_SERVICE_PROTECTION_DESIGN.md)
- Final validation: [`FINAL_SECURITY_VALIDATION_REPORT.md`](./FINAL_SECURITY_VALIDATION_REPORT.md)
