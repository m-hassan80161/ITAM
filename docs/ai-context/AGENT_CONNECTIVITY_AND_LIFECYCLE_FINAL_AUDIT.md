# Windows Agent Connectivity, Authentication and Zero‑Touch Lifecycle — Final Audit

> Scope: Windows Agent installation → enrollment → permanent identity → long‑term credential → configuration sync → software updates → recovery.
> Method: full read of the current implementation (`agent/**`, `backend/src/modules/windows-agent/**`, `backend/prisma/schema.prisma`, migrations, `nginx/*.conf`, `.github/workflows/agent-build.yaml`, frontend agent pages), followed by an additive implementation pass and automated tests.
> Date: **2026‑12‑31**. Branch: `devolp`. Nothing committed, pushed or deployed. **No database migration was applied anywhere.** **No signing key was generated, replaced or read.**
> Everything below describes code that exists in the working tree. Items that were not executed are marked **Not verified**.

> **Historical snapshot:** this audit includes pre-redesign enrollment/token statements and earlier rate-limit assumptions. The approved tokenless public HTTPS design and the 2027-01-01 anti-takeover source fix supersede those enrollment details. Current migration state, deployed TLS/rate limits, signing-key rotation and Windows behavior are **Not Verified**; see [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) and [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md).

---

## 1. Existing architecture and actual implementation (as found)

| Layer | What existed before this task |
|---|---|
| Packaging | WiX v4 MSI (`Package.wxs`), `MajorUpgrade` (downgrade blocked), per‑machine/SYSTEM service `ITAM Windows Agent`, `SERVER_URL` + `ENROLLMENT_TOKEN` properties seeded by `RegistrySearch`, bundled server certificate installed into the Local Machine trusted root, HKLM Run entry for the tray. |
| GPO | `Install-ITAMAgent-Gpo.ps1` — silent `msiexec`, token format validation, "already installed → exit 0". |
| Enrollment | `POST /api/v1/windows-agent/enroll` requires an administrator‑issued single‑use token (C‑02 fix). Token reserved inside the enrollment transaction (CAS on `useCount`/`consumedAt`/`revokedAt`), device binding, revocation, audit. Agent sends `installId` + hardware identity + inventory snapshot, receives `{ agentId, secret, identityStatus }` once. |
| Identity | Hardware‑based `DeviceIdentity` (BIOS serial primary, physical MAC fallback) with advisory locks, `PENDING_IDENTITY_RESOLUTION` for conflicts/duplicates/missing identifiers, immutable `DeviceIdentityResolution` history, manual resolution UI. |
| Credential | 32‑byte base64url secret, only SHA‑256 hash stored (`WindowsAgent.secretHash`), DPAPI `CurrentUser` blob in `%ProgramData%\ITAM\WindowsAgent\credential.bin`, `Authorization: Bearer` on every non‑enroll call, `WindowsAgentGuard` rejects disabled/deleted/revoked rows. |
| Operation | 1‑minute heartbeat (identity only), on‑demand inventory scan, update status reporting, hourly release check, staggered 0–60 min rollout, targeted releases with per‑device approval, tray app + named pipes. |
| Updates | Admin uploads MSI + Base64 detached RSA/SHA‑256 signature + configuration password; server verifies against `AGENT_UPDATE_PUBLIC_KEY`, stores the file outside the repo (`AGENT_RELEASES_DIR`), persists hash/signature; agent verifies SHA‑256 **and** RSA PKCS#1/SHA‑256 with the public key embedded in the MSI before running `msiexec /i /qn /norestart`, then exits so the MSI can stop/replace the service. |
| Admin API | `/agent-management` (list, analytics, scans, configuration password, releases, targeted release start, enable/disable, delete, enrollment tokens, identity resolution). |
| Frontend | `/agents` (list/disable/remove), `/agents/enrollment-tokens`, `/agents/pending-identities`, `/agent-updates`. |

**Positive controls that already existed and were preserved:** per‑device unique credential, hash‑only storage (no plaintext at rest), HTTPS‑only server URL (no certificate-validation bypass, redirects disabled), re‑enrollment *conflict* protection for a valid credential, signature verification on both publish and install, no arbitrary script execution from server responses, outbound‑only communication.

---

## 2. Identified security and lifecycle gaps

| ID | Gap | Severity | Status after this task |
|---|---|---|---|
| A‑01 | **No credential rotation path.** `credentialRevokedAt`/`credentialRotatedAt` existed but nothing wrote them; no API, no agent flow. Rotation implied manual reinstall or DB edit. | High | **Fixed in code** |
| A‑02 | **No credential revocation control.** A compromised credential could only be stopped by disabling or deleting the Agent row (losing the Device association and history). | High | **Fixed in code** |
| A‑03 | **Transient 401 destroyed the credential.** `AgentWorker` deleted `credential.bin` on *any* 401 and attempted enrollment; without a token the device was then permanently unable to enroll. A revoked or disabled Agent hit the same destructive path. | Critical | **Fixed in code** |
| A‑04 | **401 was indistinguishable from a network failure** and there was no backoff: a fixed 1‑minute retry loop hammered the server during outages, and `401`/`5xx` were handled identically. | High | **Fixed in code** |
| A‑05 | **A revoked credential could not be recovered** without manual DB work — the `installId` unique constraint rejected re‑enrollment forever. | High | **Fixed in code** (controlled recovery) |
| A‑06 | **Configuration changes required a reinstall or manual registry edit.** Only `Change‑ITAMAgentServer.ps1` (elevated, interactive) or an MSI property could change the server address. | Medium | **Fixed in code** (server‑directed migration + automatic revert) |
| A‑07 | **No interruption/rollback reporting for updates.** The Agent exited after starting `msiexec`; if the upgrade rolled back there was no local evidence and no failure report — only a 15‑minute server‑side timeout. | High | **Fixed in code** |
| A‑08 | **No downgrade guard at publish time** (only the Agent's “is it newer” check). An older MSI could be published. | Medium | **Fixed in code** |
| A‑09 | **No per‑device rollout control** (no pause, no forced check). Pausing required disabling the Agent, which also stopped inventory. | Medium | **Fixed in code** |
| A‑10 | **Plaintext enrollment token readable by any local user** (HKLM key kept default ACLs); the credential file relied on ProgramData default ACLs. | Medium (M‑10) | **Partially fixed** — ACL hardening implemented, runtime verification pending |
| A‑11 | The GPO script could not provision a token for an installed‑but‑unenrolled host (it exited early), so recovery required manual registry work. | Medium | **Fixed in script** (not executed on Windows) |
| A‑12 | `listAgents` hid enrollment method, identity status, credential revocation and rollout state from administrators. | Low | **Fixed in code** |
| C‑01 | Agent release‑signing private key previously in Git history. | Critical | **Open** (unchanged; no key material was touched) |

---

## 3. Changes implemented

### 3.1 Backend (`backend/src/modules/windows-agent/`)

- `windows-agent.guard.ts` — machine‑readable rejection reasons (`AGENT_CREDENTIAL_MISSING`, `AGENT_CREDENTIAL_INVALID`, `AGENT_DISABLED`, `AGENT_DELETED`, `AGENT_CREDENTIAL_REVOKED`) returned as `{ statusCode, message, code }`. Messages for existing reasons are unchanged; only the `code` field is new. Shared helpers (`hashAgentSecret`, `extractAgentSecret`, `assertAgentCredentialUsable`) keep the SHA‑256 lookup in one place. Deleted/disabled/revoked rows are rejected before any handler runs.
- `windows-agent.service.ts`
  - `requestCredentialRotation(actor, agentId, password, reason)` — opens a **24‑hour rotation window** (`credentialRotationRequestedAt`/`credentialRotationExpiresAt`). Refuses revoked credentials (re‑enroll instead) and disabled Agents (they cannot adopt a credential). Returns metadata only — **never a secret**.
  - `rotateAgentCredential(agentId, newSecret)` — agent‑authenticated swap. Validates a 43–128 char base64url secret, rejects the current value, requires an open window, and swaps with a **compare‑and‑swap** on the current `secretHash` so two concurrent submitters cannot both win. Clears the window, sets `credentialRotatedAt`, audits `AGENT_CREDENTIAL_ROTATE`.
  - `revokeAgentCredential(actor, agentId, password, reason)` — sets `credentialRevokedAt`, clears rotation/rollout directives, keeps the Agent row, Device association and history. Audits `AGENT_CREDENTIAL_REVOKE`.
  - `credentialStatus(agentId)` — authenticated probe used by the Agent to confirm which credential is live; returns no credential material.
  - `setUpdatePaused`, `requestUpdateCheck`, `setAgentServerUrl` — per‑device rollout pause, immediate check request, and server‑address migration (bare HTTPS origin only, trailing slashes normalised). All audited.
  - `heartbeat` → new response directives `credentialRotation`, `updateCheckRequested`, `pendingServerUrl`; accepts `serverUrl`/`rejectedServerUrl` from the Agent; clears a migration once acknowledged or after the Agent reports it reverted (audited `AGENT_SERVER_URL_MIGRATION_APPLIED|REVERTED`). The update‑check directive is claimed exactly once (CAS).
  - `latestRelease` → returns `{ version: null, updateStatus: "PAUSED" }` for a paused Agent.
  - `publishRelease` → rejects any version that is not strictly newer than the latest published release (`compareReleaseVersions`), so the fleet cannot be downgraded through the normal publish path.
  - `enroll` → **revoked‑credential recovery**: a row whose credential was revoked may be re‑enrolled in place (same Agent row, same `installId`) with a new token; a row with a valid credential still returns `409`. Recovery never silently re‑binds the Agent to a *different* Device: hardware must still resolve to the same Device, otherwise the Agent becomes `PENDING_IDENTITY_RESOLUTION` with `HARDWARE_MISMATCH_AFTER_REENROLLMENT` / `HARDWARE_CHANGED_AFTER_REENROLLMENT`. Recovery is logged as `AGENT_REENROLLMENT`.
  - `listAgents` → additionally returns `enrollmentMethod`, `identityStatus`, `identityConflictReason`, `deviceId`, `credentialRevokedAt`, `credentialRotatedAt`, `credentialRotationRequestedAt/ExpiresAt`, `updatePaused`, `pendingServerUrl`.
- `windows-agent.controller.ts` → `POST /credential/rotate`, `GET /credential/status` (both Agent‑authenticated).
- `windows-agent-management.controller.ts` → `POST /:id/credential/rotation`, `POST /:id/credential/revoke`, `POST /:id/update-check`, `POST /:id/update-paused`, `POST /:id/server-url` (all `@Permissions("agents.manage")`, all also require the Agent management password).
- `dto/agent-credential-lifecycle.dto.ts` — validated bodies (`AgentCredentialActionDto`, `AgentUpdatePauseDto`, `AgentServerUrlDto` with `AGENT_SERVER_URL_PATTERN`); `dto/agent-heartbeat.dto.ts` gained optional `serverUrl`/`rejectedServerUrl` (≤200 chars).

### 3.2 Windows Agent

- `AgentConfiguration.cs`
  - Atomic, DPAPI‑protected secret writes (temp file + `File.Move`), never a partial blob.
  - **Staged rotation credential** (`credential.bin.next`): written before submission, promoted only after the server confirms; an undecryptable staged blob is discarded instead of blocking the Agent.
  - Registry server‑address migration: `ServerUrlPrevious`, `ServerUrlRejected` and revert support.
  - `update-state.json` (in‑progress marker) and `update-failure.json` (last failed version) bookkeeping.
  - `HardenStorage()`: ProgramData state directory ACL → SYSTEM + Administrators only (inheritance removed); HKLM `SOFTWARE\ITAM\WindowsAgent` → SYSTEM/Administrators full control, **Users read‑only** (the tray only reads). Best effort with a narrow exception filter; never stops inventory.
  - DPAPI scope intentionally stays `CurrentUser` under LocalSystem (see §7).
- `AgentWorker.cs`
  - Outcome classification: success / `401` authorization / transient transport (`HttpRequestException`, timeouts, `IOException`). Transient failures back off exponentially (2/4/8/15 min, capped) and never touch the credential.
  - `401` handling uses the server `code`: revoked/deleted/disabled keep the stored credential and back off 15 min (a revoked Agent enrolls only when an enrollment token has been provisioned); an *unknown* credential is only replaced after **3 rejections over ≥10 minutes and only if an enrollment token exists**, so a transient server problem cannot destroy a working credential.
  - Credential rotation: generate → stage → submit over the authenticated channel → commit. A staged blob found at startup is completed (including the “response was lost” case, verified through `/credential/status`).
  - Configuration sync: applies a pushed server address (HTTPS origin validation) and **reverts automatically after 5 consecutive transport failures**, reporting the rejected address so the server stops re‑delivering it.
  - Updates: strict “must be newer” guard, signed/hash verification unchanged, in‑progress marker written before `msiexec`, failure recorded for 24 h to prevent an hourly retry loop, `PAUSED` honoured, `updateCheckRequested` triggers an immediate check, `409`/`401` on enrollment handled without loops.
  - `RecoverInterruptedUpdateAsync` reports the real outcome of an interrupted/rolled‑back upgrade on the next start.
- `Package.wxs`, `Install-ITAMAgent-Gpo.ps1` — see §8.

### 3.3 Frontend

- `lib/api.ts`: `requestCredentialRotation`, `revokeCredential`, `requestUpdateCheck`, `setUpdatePaused`, `setServerUrl`; `WindowsAgent` type extended with the new read‑only fields (all optional, so older payloads still type‑check).
- `/agents` (`WindowsAgents.tsx`): new row actions with password‑confirmed dialogs — Rotate credential, Revoke credential, Check for updates, Pause/Resume updates, Server address (with an HTTPS input) — plus status badges for revoked credential, paused rollout and pending device identity. Arabic RTL and English, existing visual/`t()` conventions, no new dependencies.

### 3.4 Tests added

- `windows-agent.guard.spec.ts` (4 tests) — missing/invalid/disabled/deleted/revoked codes; hashes before lookup; no secret in the query.
- `agent-credential-lifecycle.service.spec.ts` (21 tests) — rotation window (permission, no secret returned, revoked/disabled refusal), atomic swap (expired window, same-value rejection, CAS loss), revocation, rollout pause, forced check, server‑URL validation, paused release withholding, publish downgrade block, heartbeat directives (rotation, one‑shot update check, server‑address delivery/ack/revert), and revoked‑credential re‑enrollment (row reuse, valid‑credential conflict, hardware mismatch → pending).

---

## 4. Authentication lifecycle

```
enroll (token, once) ──► secret (shown once) ──► DPAPI credential.bin ──► Bearer on every call
                                                       │
        ┌──────────────────────────────────────────────┼───────────────────────────────┐
        │                                              │                               │
   rotate (24 h window)                        revoke (admin)                  disable (admin)
   agent generates + stages new secret         credentialRevokedAt            isEnabled=false
   POST /credential/rotate (old Bearer)        → 401 AGENT_CREDENTIAL_REVOKED → 401 AGENT_DISABLED
   CAS swap on secretHash → commit             agent keeps credential,        agent keeps credential,
                                               backs off 15 min              resumes automatically
                                                       │
                                        new enrollment token ──► in‑place re‑enrollment
```

- One unique credential per Agent; the server stores only SHA‑256. No universal/shared credential exists.
- Replay resistance: the credential is a 256‑bit random value used as a bearer token over TLS; a rotated or revoked value stops working immediately (hash lookup, `credentialRevokedAt` check). Cross‑device reuse is prevented because each secret is bound to one Agent row and hardware identity is validated at enrollment and on inventory sync.
- No unauthenticated fallback exists: every non‑enroll Agent route is `@UseGuards(WindowsAgentGuard)`; the two `@Public()` configuration routes require the Agent management password (unchanged).
- Credentials and enrollment tokens are never logged, never returned by list/inventory APIs, and never included in audit details (verified by tests that assert the returned/audited JSON does not contain the secret).

---

## 5. Initial enrollment lifecycle (one‑time operation)

1. Administrator issues a single‑use token in `/agents/enrollment-tokens` (label, expiry, optional device binding, `maxUses`). The raw token is displayed once; only its SHA‑256 hash is stored.
2. The token reaches the host via MSI `ENROLLMENT_TOKEN` → `HKLM\SOFTWARE\ITAM\WindowsAgent\EnrollmentToken`, `Install-ITAMAgent-Gpo.ps1 -EnrollmentToken`, or a manual registry write.
3. MSI installs the service (SYSTEM, auto start). `AgentConfiguration.HardenStorage()` restricts the state directory and the registry key on first start.
4. The Agent has no credential → `EnrollAsync` posts `enrollmentToken` + `installId` + hardware identity + snapshot.
5. Server (single transaction, advisory locks): reserves the token (CAS), resolves hardware identity, creates (or, for a revoked credential, reuses) the Agent row, hashes the new secret, links the token to the Agent, ingests the first snapshot. Failure rolls the whole transaction back — **the token is not burned**.
6. The Agent stores the secret DPAPI‑protected, deletes the registry token and switches to heartbeat mode. A token is *never* required again for that installation.
7. If device identity is ambiguous the Agent is enrolled as `PENDING_IDENTITY_RESOLUTION`, receives a valid credential, keeps heartbeating, and an administrator resolves it in `/agents/pending-identities`. No Device/TrackedAsset is created automatically.

Failure handling: missing token → error + 15‑minute backoff (no enrollment attempt); rejected token (`401`/`400`) → error + 15‑minute backoff, token left in place for inspection; `409` (already enrolled, no local credential) → error + 15‑minute backoff with an explicit "revoke + issue a new token" instruction.

---

## 6. Update lifecycle (zero‑touch)

1. **Build** — CI (`agent-build.yaml`) builds the MSI on `windows-latest` with the update‑verification **public** key and server certificate injected from repository variables; it never signs and never handles the private key.
2. **Sign** — the detached RSA/SHA‑256 signature is produced outside the repository with the offline private key (manual, unchanged; C‑01 rotation still pending).
3. **Publish** — administrator uploads MSI + signature + management password to `POST /agent-management/releases`. The server verifies the signature against `AGENT_UPDATE_PUBLIC_KEY`, rejects a version that is not newer than the latest published release, stores the file under `AGENT_RELEASES_DIR` and records hash/signature/metadata + targeting (`targetAll` or selected Agents).
4. **Check** — Agent hourly, at startup, on tray request, or immediately when an administrator requests a check (heartbeat directive). `GET /windows-agent/releases/latest` returns metadata for that Agent only; a paused Agent receives `PAUSED`; an unapproved targeted release returns `WAITING`.
5. **Stage** — the Agent schedules the install within a random 0–60 minute window (load spreading) and reports `AVAILABLE`.
6. **Download** — `GET /windows-agent/releases/:version/package` (Bearer) with `X-Agent-SHA256` + `X-Agent-Signature`.
7. **Verify** — SHA‑256 (fixed‑time comparison) **and** RSA PKCS#1/SHA‑256 with the PEM embedded in the MSI. Nothing is executed before both pass. Downgrades and same‑version installs are refused before download.
8. **Install** — `msiexec /i <verified msi> /qn /norestart /l*v`, preceded by an in‑progress marker; the Agent then exits so Windows Installer can stop and replace the service. Windows Installer rollback restores the previous build and service.
9. **Report** — `DOWNLOADING → VERIFYING → INSTALLING → CURRENT|FAILED` via `POST /windows-agent/update-status`; success is also confirmed by the next heartbeat reporting the new version. An interrupted or rolled‑back install is detected from the marker on the next start and reported as `FAILED` (with the installer log path) exactly once; the failed version is not retried for 24 h to avoid an hourly failure loop.
10. **Record** — `WindowsAgent.agentVersion`, `updateStatus`, `updateTargetVersion`, `updateMessage`, `updateStatusAt` and `ApplicationLog` entries (`AGENT_UPDATE`).

**Recovery/rollback strategy:** signed package or nothing; MSI rollback for a failed upgrade; marker‑based detection and reporting; automatic revert of a bad server address; and, for a genuinely bad release, publishing a *higher* version containing the previous code (downgrade publishing is intentionally blocked). Routine updates never require MSI reinstallation by an operator and never require GPO.

---

## 7. Credential storage and rotation

| Aspect | Implementation |
|---|---|
| Location | `%ProgramData%\ITAM\WindowsAgent\credential.bin` (hidden file) |
| Protection | DPAPI `CurrentUser` with fixed entropy `ITAM.WindowsAgent.v1`; the service runs as LocalSystem, so only the SYSTEM profile can decrypt. **`LocalMachine` DPAPI was deliberately rejected** — any interactive user could decrypt a machine‑scoped blob, which would be *weaker* than SYSTEM‑scoped `CurrentUser`. |
| ACL | Directory → SYSTEM + Administrators full control, inheritance removed. Registry key → SYSTEM/Administrators full control, Users read‑only (tray display only). Implemented in code (`HardenStorage`), best effort; **runtime verification pending**. |
| Writes | Atomic (temp file + move) so a crash cannot truncate the credential. |
| Rotation | Agent‑generated secret, staged in `credential.bin.next`, submitted over the authenticated channel, promoted only after the server confirms. Old credential valid until the swap; new credential invalid until the swap. Window 24 h, opened by an administrator. |
| Revocation | `credentialRevokedAt` → guard returns `401 AGENT_CREDENTIAL_REVOKED`; the Agent keeps the blob, stops authenticating and retries slowly. |
| Recovery from revocation | Administrator issues a new enrollment token → Agent re‑enrolls in place (same row/Device) → new secret stored. No MSI reinstall. |
| API exposure | Rotation/revocation/status responses contain no secret; `credentialStatus` returns only metadata; `listAgents` never selects `secretHash`. |

---

## 8. MSI/GPO upgrade behaviour

| Requirement | Result |
|---|---|
| Upgrade does not remove the credential | ✔ `credential.bin` and `install-id` live in `%ProgramData%\ITAM\WindowsAgent` and are **not MSI components**; the MSI has no `RemoveFile`/`RemoveRegistryKey` for them (deliberately not added, because a major upgrade also runs old‑product uninstall actions). |
| Upgrade without `ENROLLMENT_TOKEN` does not clear an unused token | ✔ `ENROLLMENT_TOKEN` is seeded by `RegistrySearch` from the existing value, so a major upgrade preserves a provisioned token; an empty value simply means "no token" and the Agent never enrolls without one. Documented in `Package.wxs`. |
| Enrolled Agents are not re‑enrolled | ✔ No credential is a prerequisite for enrollment; with a readable credential the Agent never calls `/enroll`, and the server returns `409` for a valid‑credential `installId`. |
| Service survives upgrades | ✔ `ServiceInstall` + `ServiceControl Start="install" Stop="both" Remove="uninstall" Wait="yes"`; the Agent exits before `msiexec` runs so the service can be stopped. |
| Configuration survives upgrades | ✔ `ServerUrl` is the component KeyPath and is seeded by `RegistrySearch`. |
| Recovery from an interrupted install | ✔ Update marker + `RecoverInterruptedUpdateAsync`; MSI rollback restores the previous build. |
| Deterministic upgrade/rollback | ✔ WiX `MajorUpgrade` (downgrade blocked, migration of features), plus the server‑side publish downgrade guard. |
| GPO idempotency | ✔ Installed + enrolled → no action; installed + unenrolled + token → writes the token and restarts the service (recovery without reinstalling); not installed → silent install. The token is never written to the GPO log. |
| Updates independent of GPO | ✔ Updates flow only through the backend release pipeline. |

**Not verified:** the MSI was not rebuilt (WiX v4 + Windows toolchain unavailable here) and the GPO script was not executed on Windows.

---

## 9. Device identity integration

- Identity model unchanged: BIOS serial primary, physical MAC fallback, `DeviceIdentity` history, `PENDING_IDENTITY_RESOLUTION` for ambiguity — no weakening, no new auto‑linking rules.
- Enrollment: identity resolution still runs inside the enrollment transaction with advisory locks; a unique BIOS/MAC match reuses the Device even with a new `installId`.
- **New constraint (stricter):** an Agent that already has a `deviceId` is never re‑bound to a different Device automatically. Revoked‑credential recovery with changed hardware becomes `PENDING_IDENTITY_RESOLUTION` (`HARDWARE_CHANGED_AFTER_REENROLLMENT`) or `HARDWARE_MISMATCH_AFTER_REENROLLMENT` and requires administrator resolution.
- Cloned machines remain safe: duplicate BIOS/MAC → `PENDING` (`BIOS_SERIAL_DUPLICATE` / `MAC_ADDRESS_AMBIGUOUS`) and no Device is created; two Agents cannot silently share one Device.
- Audit history preserved: `DeviceIdentityResolution` rows are untouched, and `AGENT_REENROLLMENT` is written to `ApplicationLog` (no secrets).
- Reassociation still needs no Agent reinstall (credential and hardware identity are independent of the Device‑link decision).

---

## 10. API and database changes

### New/changed API surface (all additive)

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/api/v1/windows-agent/credential/rotate` | Agent Bearer | Adopt a new agent‑generated credential inside an open rotation window |
| GET | `/api/v1/windows-agent/credential/status` | Agent Bearer | Authenticated credential probe (metadata only) |
| POST | `/api/v1/agent-management/:id/credential/rotation` | Session + `agents.manage` + management password | Open a 24 h rotation window |
| POST | `/api/v1/agent-management/:id/credential/revoke` | Same | Revoke the credential (Agent/Device/history preserved) |
| POST | `/api/v1/agent-management/:id/update-check` | Same | Force an immediate update check |
| POST | `/api/v1/agent-management/:id/update-paused` | Same | Pause/resume rollout for one device |
| POST | `/api/v1/agent-management/:id/server-url` | Same | Queue a server‑address migration |

Changed (backward compatible): `POST /windows-agent/heartbeat` response gains `credentialRotation`, `updateCheckRequested`, `pendingServerUrl` and its body accepts optional `serverUrl`/`rejectedServerUrl`; `GET /windows-agent/releases/latest` may return `updateStatus: "PAUSED"`; `GET /agent-management` returns additional read‑only fields; `GET /windows-agent/enroll` responses are unchanged; 401 bodies gain a `code` field.

### Database

Migration `backend/prisma/migrations/20261231120000_agent_credential_lifecycle/migration.sql` — **purely additive**, no data updates:

```sql
ALTER TABLE "WindowsAgent"
  ADD COLUMN "credentialRotationRequestedAt" TIMESTAMP(3),
  ADD COLUMN "credentialRotationExpiresAt"   TIMESTAMP(3),
  ADD COLUMN "updateCheckRequestedAt"        TIMESTAMP(3),
  ADD COLUMN "updatePaused"                  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pendingServerUrl"              TEXT,
  ADD COLUMN "pendingServerUrlSetAt"         TIMESTAMP(3);
```

- No column is dropped, renamed or retyped; no index, enum or constraint is removed; no row is modified. `updatePaused` has `DEFAULT false`, so the fleet is treated as "rollout enabled" after deployment, exactly like today.
- Rollback: the application still works against the pre‑migration schema **only** for code paths that do not read the new columns; therefore roll back the image first and the schema second (or leave the columns in place — they are inert without the new image).
- **Not applied to any database** in this task.

---

## 11. RBAC changes

- **No new permission keys, no role assignment changes, no implicit grants.** All five administrative endpoints reuse the existing `agents.manage` (service‑level `hasPermission` check **and** the controller `@Permissions` decorator), and all keep the existing Agent management password gate (`WindowsAgentConfigurationPassword`, with the existing throttling).
- `GET /agent-management` (list) keeps `agents.view`.
- Agent‑authenticated endpoints remain outside the session guard (`@Public()` + `WindowsAgentGuard`), unchanged.
- Every administrative action is written to `ApplicationLog` with a category and no secret material: `AGENT_CREDENTIAL_ROTATE_REQUEST`, `AGENT_CREDENTIAL_REVOKE`, `AGENT_UPDATE_CHECK_REQUEST`, `AGENT_ROLLOUT_PAUSE`, `AGENT_ROLLOUT_RESUME`, `AGENT_SERVER_URL_MIGRATION_REQUEST` (+ `..._APPLIED`, `..._REVERTED`), `AGENT_CREDENTIAL_ROTATE`, `AGENT_REENROLLMENT`.

---

## 12. Automated test results (executed)

| Check | Command | Result |
|---|---|---|
| Backend type‑check | `npx tsc --noEmit -p tsconfig.json` | **Passed** (exit 0) |
| Backend unit/integration suite | `npx jest --runInBand` | **36 suites passed, 2 skipped; 323 tests passed, 2 skipped** (was 288 before this task; +35 new) |
| New lifecycle suite | `npx jest src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts` | 24 passed |
| New guard suite | `npx jest src/modules/windows-agent/windows-agent.guard.spec.ts` | 4 passed |
| New enrollment payload suite | `npx jest src/modules/windows-agent/dto/enroll-payload-validation.spec.ts` | 7 passed |
| All Agent suites | `npx jest src/modules/windows-agent --runInBand` | 6 suites / 98 tests passed (no regression) |
| Prisma validation | `npx prisma validate` (dummy `DATABASE_URL`) | **Passed** |
| Prisma client generation | `npx prisma generate` | **Succeeded** |
| Backend production build | `npm run build` (`nest build`) | **Passed** |
| Frontend type‑check | `npx tsc --noEmit` | **Passed** |
| Frontend helper tests | `node --test tests/*.test.ts` | 8 passed |
| Frontend production build | `npm run build` | **Passed** (exit 0, built in 5.37 s) |
| Windows Agent compile | `dotnet build agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj -p:EnableWindowsTargeting=true -t:Rebuild` | **Succeeded, 0 warnings / 0 errors** (cross‑target compile only) |

The 2 skipped suites are pre‑existing and unrelated (unchanged from previous handovers).

### 12.1 Required scenario → automated coverage

| Required scenario | Automated coverage | Where |
|---|---|---|
| Enrollment — valid token | ✔ | `enrollment-token.service.spec.ts` (reserve/consume/bind), `windows-agent.service.spec.ts` (enroll returns per‑agent secret, token reserved in transaction) |
| Enrollment — missing token | ✔ (DTO boundary) | `dto/enroll-payload-validation.spec.ts` |
| Enrollment — invalid token | ✔ | `enrollment-token.service.spec.ts` (“rejects an unknown token”), `windows-agent.service.spec.ts` (“does not create an Agent when the enrollment token is rejected”) |
| Enrollment — expired token | ✔ | `enrollment-token.service.spec.ts` |
| Enrollment — revoked token | ✔ | `enrollment-token.service.spec.ts` |
| Enrollment — reused single‑use token | ✔ | `enrollment-token.service.spec.ts` (“already consumed”, single‑use CAS) |
| Enrollment — concurrent attempts | ✔ (logic level) | `enrollment-token.service.spec.ts` (“fails when a concurrent enrollment already spent the token”, CAS on read `useCount`). Real PostgreSQL concurrency **not** executed |
| Enrollment — transaction rollback | ✔ (logic level) | `windows-agent.service.spec.ts` (no Agent created/bound when the token is rejected). Real DB rollback **not** executed |
| Enrollment — device‑bound mismatch | ✔ | `agent-credential-lifecycle.service.spec.ts` (Forbidden when hardware resolves to another Device; `PENDING_IDENTITY_RESOLUTION`/`TOKEN_DEVICE_MISMATCH` when unverifiable) |
| Authentication — valid credential | ✔ | `windows-agent.guard.spec.ts`, `windows-agent.service.spec.ts` |
| Authentication — invalid credential | ✔ | `windows-agent.guard.spec.ts` (`AGENT_CREDENTIAL_INVALID`) |
| Authentication — revoked credential | ✔ | `windows-agent.guard.spec.ts`, `agent-credential-lifecycle.service.spec.ts` |
| Authentication — disabled Agent | ✔ | `windows-agent.guard.spec.ts` (`AGENT_DISABLED`) |
| Authentication — credential rotation | ✔ (logic level) | `agent-credential-lifecycle.service.spec.ts` (window open/expired, same‑value rejection, CAS loss, no secret leakage) |
| Authentication — persistence across restart / reboot | ✘ | Windows only (§13) |
| Updates — valid signed update | ✔ (publish path) | `windows-agent.service.spec.ts` (RSA/SHA‑256 verification on publish) |
| Updates — invalid signature | ✔ (publish path) | `windows-agent.service.spec.ts` (invalid signature rejected before storing) |
| Updates — modified package | ✔ (publish path) | Same signature verification; Agent‑side hash/signature check is compile‑verified only |
| Updates — interrupted download / installation, service restart, failure recovery | ✘ (automated) | Agent logic only (§13); server‑side 15‑minute `INSTALLING` timeout is covered by existing tests |
| Updates — downgrade prevention | ✔ | `agent-credential-lifecycle.service.spec.ts` (publish blocks non‑increasing version) + Agent runtime guard |
| Updates — update without MSI reinstall / enrolled Agent updates without a token | ✘ (automated) | Windows only (§13); no code path requires the token after enrollment (covered by the enrollment tests + guard) |
| Compatibility — existing credentials/Device links/configuration preserved, GPO idempotent | ✘ (automated) | Windows/installer only (§13); API/DB compatibility is argued in §16 |

---

## 13. Tests that require real Windows hardware (not executed)

| Test | Why it needs Windows |
|---|---|
| MSI build (`build-agent.ps1` / WiX v4) and MSI validation | Windows toolchain + WiX; cannot be produced here. |
| Fresh GPO install with `-EnrollmentToken`, and token provisioning to an installed‑but‑unenrolled host | Requires GPO processing, `msiexec`, SCM. |
| Live enrollment against the real backend | Needs a Windows host, a valid token and TLS trust. |
| DPAPI write/read across service restart **and** Windows reboot | DPAPI master key + SYSTEM profile. |
| ACL hardening result (`icacls`, registry ACLs) and tray read access after hardening | Windows ACL semantics. |
| Credential rotation end‑to‑end (window → heartbeat directive → swap → commit) | LocalSystem service, registry writes, real HTTP. |
| Credential persistence across upgrade/reinstall, and no re‑enrollment on upgrade | Windows Installer behaviour. |
| Credential revocation → Agent stops → re‑enable resumes | Real 401 handling in the running service. |
| Server address migration and automatic revert | Registry + connectivity to an unreachable origin. |
| Signed update download/install, downgrade refusal, `msiexec` rollback, interrupted‑update marker | Windows Installer. |
| Tray `ServerUrl` display after key hardening; tray update/exit pipes | WinForms + named pipes. |
| Nginx/CORS/rate‑limit behaviour against a real Agent fleet | Deployment environment. |

---

## 14. Remaining production risks

1. **C‑01 (Critical, Open)** — the release‑signing private key was in Git history. Until rotation + trust migration completes, anyone with that history could sign an MSI that Agents would accept. **No key was touched here.** Rotation needs: new key pair → new public key in `AGENT_UPDATE_PUBLIC_KEY` + MSI → roll out to the fleet → then stop using the old key.
2. **Nothing verified on real Windows.** All Agent‑side changes are compile‑verified only. Treat the first pilot device as a functional test.
3. **ACL hardening is best effort.** If it fails on a device the Agent keeps working with the previous ACLs (by design), but the ACL state is then not guaranteed. If any third‑party tool relied on access to `%ProgramData%\ITAM\WindowsAgent`, it will lose it. Verify on the pilot.
4. **Registry hardening narrows writes to SYSTEM/Administrators.** Any non‑elevated script that writes `ServerUrl`/`EnrollmentToken` will fail; the MSI, GPO and `Change-ITAMAgentServer.ps1` already run elevated/SYSTEM.
5. **Server‑address migration is an operator‑visible risk.** A wrong address is auto‑reverted after 5 transport failures, but a *reachable* wrong address (another environment) would be adopted. Validate the URL before queueing; the audit log records who queued it.
6. **Migrations not applied.** `/agent-management` and every new endpoint fail until `20261231120000_agent_credential_lifecycle` is deployed (after `20261231000000_device_identity` and `20261231010000_secure_agent_enrollment`).
7. **No `/enroll` rate limit at Nginx.** Deliberate: an IP‑based limit would break bulk/re‑enrollment behind NAT; the endpoint is gated by 256‑bit single‑use tokens and performs only a cheap hash lookup. Residual: unbounded request volume.
8. **Device‑identity prerequisites** still apply: old Agents that cannot report BIOS/physical MAC stay pending until upgraded.
9. **MSI version monotonicity** — CI generates `1.1.<run_number>`; because publishing now rejects non‑increasing versions, a manual rebuild must always bump the version.
10. **Single backend instance** assumption for the in‑memory configuration‑password limiter still holds.
11. **Downgrade by design requires a wrapper release** (a higher version containing the previous code). Do not expect "re‑upload the old MSI" to work.

---

## 15. Deployment and migration sequence (recommended, not executed)

1. **Backup** the database (verified dump) and note the current image tag.
2. **Apply the additive migrations** through the normal CD flow (`20261231000000_device_identity`, `20261231010000_secure_agent_enrollment`, `20261231120000_agent_credential_lifecycle`) — requires explicit approval; nothing was applied here.
3. **Deploy the backend + frontend image** (additive API; old Agents keep working because every new field is optional on both sides).
4. **Build a new MSI on Windows** from this tree (`build-agent.ps1 -Version <higher>`), sign it offline, and publish it through `/agent-updates` (targeted first).
5. **Pilot 1–3 devices:** enrollment with a token, heartbeat, DPAPI survival across a service restart and a reboot, ACL result, one credential rotation, one signed update, tray display.
6. **Verify old Agents** (pre‑update builds) keep heartbeating and inventorying; they ignore the new directives.
7. **Roll out** to the fleet in rings (per‑device pause/resume is now available).
8. **C‑01 separately:** key rotation plan + fleet trust migration before any new signing workflow.
9. Post‑deployment checks: `/health/ready`, `/agent-management` list, the `ApplicationLog` categories above, plus one rotation and one revocation drill on a test device.

---

## 16. Backward compatibility assessment

| Area | Assessment |
|---|---|
| Existing enrolled Agents | **Compatible.** They keep `enrollmentMethod = LEGACY`, their `secretHash` and Device link. `updatePaused` defaults to `false`; all new responses are additive; unknown JSON fields are ignored by older Agents. |
| Older Agents vs new backend | Compatible: heartbeat without `serverUrl` skips migration logic; no `credentialRotation` handling means rotation waits until the Agent is updated; 401 `code` is ignored. |
| New Agents vs older backend | Compatible: absent directives are `null`; `PAUSED`/`code` are simply missing; retry behaviour is unchanged. |
| API contracts | No route, field name, role meaning or user‑visible string was removed or renamed. New routes/fields only; 401 bodies only gain `code`. |
| Database | Additive only; no backfill required; `updatePaused` has a default. |
| RBAC | Unchanged keys and assignments; no implicit widening. |
| MSI/GPO | No change to install properties or file layout; upgrades keep credential/`installId`/token; existing GPO invocations keep working. |
| Frontend | New `WindowsAgent` fields are optional; the page degrades gracefully against an older backend. |
| Rollback | Image rollback is safe (the new columns are inert); schema rollback is not required and is not automatic. |

---

## Final result classification

### A. Implemented and verified in code (type‑check + production build)

- Machine‑readable Agent auth rejection codes and a hardened guard.
- Agent‑initiated, administrator‑approved credential rotation (window, CAS swap, staged adoption, audit, no plaintext server storage).
- Credential revocation that preserves Agent/Device/history, with in‑place re‑enrollment recovery.
- Non‑destructive 401 handling, exponential backoff, auth‑vs‑network distinction.
- Server‑directed configuration (server address) migration with automatic revert.
- Per‑device rollout pause, forced update check, `PAUSED` propagation.
- Publish‑time downgrade prevention; install‑time downgrade refusal.
- Update in‑progress marker, interrupted/rolled‑back install detection and reporting, 24 h failed‑version backoff.
- Atomic DPAPI credential writes, staged rotation blob, ACL hardening code, update/failure bookkeeping files.
- GPO idempotency + installed‑but‑unenrolled recovery; MSI preservation semantics documented.
- Admin API + frontend controls for rotation, revocation, update check, pause and server address, with audit logging and the existing RBAC/password gates.

### B. Verified through automated tests

- **35 new backend tests**: `windows-agent.guard.spec.ts` (4 — missing/invalid/disabled/deleted/revoked codes, hashing before lookup, no secret leakage), `dto/enroll-payload-validation.spec.ts` (7 — valid payload, missing token, malformed/over-long token, non‑UUID install id, missing/invalid MAC), `agent-credential-lifecycle.service.spec.ts` (24 — rotation window/permission/expiry/CAS/same-value/no-secret-leak, revocation, rollout pause, forced check, server‑URL validation, paused release, publish downgrade block, heartbeat directives incl. one‑shot check and server‑address ack/revert, revoked‑credential re‑enrollment incl. hardware mismatch → pending, device‑bound token mismatch → Forbidden/`TOKEN_DEVICE_MISMATCH`, blank computer name rejected before the transaction).
- Full backend suite **36/36 suites (323 tests)**; 6 Agent suites / 98 tests; frontend helper tests 8/8 — no regressions.
- Scenario‑by‑scenario coverage (including the scenarios that remain Windows‑only) is tabulated in §12.1.

### C. Verified on real Windows machines

- **None.** No Windows host was available.

### D. Requires staging or production validation

- MSI build + signed publish; fresh GPO install; live enrollment; DPAPI across restart/reboot; ACL verification; rotation and revocation drills; signed update install and rollback; interrupted update; server‑address migration + revert; tray behaviour; fleet upgrade with existing Agents; migration deploy.

### E. Remaining blockers

1. **C‑01** signing‑key rotation and fleet trust migration (Critical, open).
2. Migration `20261231120000_agent_credential_lifecycle` (plus the two 2026‑12‑31 migrations) not applied — new endpoints fail until deployed.
3. No Windows/hardware validation, no MSI build, no GPO execution.
4. `SECURITY_AUDIT.md` M‑10 remains **partially** remediated (ACL code exists; runtime proof pending).

**This system is *not* declared production ready.** Builds and unit tests pass; Windows behaviour, migration deployment and the signing‑key rotation remain open.
