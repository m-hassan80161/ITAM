# Device Identity & Manual Reassociation — Security and Production Readiness Audit

- **Audit date:** 2026-12-31
- **Scope:** working-tree implementation of Hardware-Based Device Identity & Manual Reassociation (Windows Agent, NestJS backend, Prisma migration, React frontend, documentation/tests)
- **Method:** strict static code inspection with file/function evidence. No application code, Prisma schema, migrations, or database data were modified during this audit. No commit/push/deploy was performed.
- **Runtime verification:** none performed in this audit. Existing automated unit/build results were reviewed only as supporting evidence and are **not** treated as proof of production readiness.

> **Historical snapshot:** this 2026-12-31 audit records an intermediate one-time-token enrollment design. That design was subsequently replaced by tokenless public HTTPS enrollment. A fresh-install anti-takeover defect found during 2027-01-01 source review was fixed and targeted-tested; current DB state, deployment controls, TLS trust and Windows behavior remain **Not Verified**. See [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) and [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md).

## Executive verdict

**NOT PRODUCTION-READY** (as audited; the S-01/B-01 enrollment path was remediated in code on 2026-12-31 — see the *Remediation* notes below — while the remaining blockers are unchanged).

The core identity model and manual reassociation transaction are structurally sound in several areas (BIOS/MAC normalization, conflict routing to pending, transactional reassociation, audit rows, preserving Device/TrackedAsset IDs). However, a **critical interaction between pre-existing C-02 (unauthenticated public Agent enrollment) and the new hardware-based automatic matching** created a direct Device-impersonation/hijack path. In addition, there are fundamental gaps in duplicate-hardware detection, active-Agent/reassignment controls, proof-of-possession semantics, migration/data verification, and Agent versioning. These are deployment blockers, not cosmetic issues.

### Severity summary

| ID | Severity | Area | Finding |
|---|---|---|---|
| S-01 / B-01 | **Critical (Blocker)** — *Remediated in code 2026-12-31* | Security / C-02 | Unauthenticated `POST /windows-agent/enroll` could claim an existing Device merely by submitting its BIOS serial and/or a registered MAC and receive a valid Agent secret. **Fix:** enrollment now requires an administrator-issued one-time token (`EnrollmentTokenService`, permission `agents.enrollment.manage`), validated and reserved inside the enrollment transaction; tokens are hashed, expiring, revocable and optionally device-bound. Hardware identifiers remain identity signals, never authorization. Live Windows/MSI enrollment **not verified**; Nginx `/enroll` rate limit still absent. |
| S-02 / B-03 | **High (Blocker)** | Security | Automatic enrollment does not check whether the matched Device already has an enabled/online active Agent; it creates a second ACTIVE Agent bound to the same Device and allows inventory/name/identity interference. |
| DB-01 / B-02 | **High (Blocker)** | Identity matching / DB | Duplicate BIOS/MAC detection is effectively impossible under the active-identifier partial unique index; cloned/duplicated hardware will auto-link to the first Device instead of requiring review. |
| S-06 / B-04 | **High (Blocker)** — *largely addressed* | Proof of possession | `identityProofAt` still only proves possession of the enrollment credential, not hardware ownership; since 2026-12-31 that credential can only be obtained with an administrator-issued token, so the "credential issued by the same unauthenticated enrollment" objection no longer applies. Still not hardware attestation. |
| DB-02 / B-05 | **High (Blocker)** | Migration | Migration was never applied/tested against PostgreSQL; MAC identities are not backfilled, so legacy Devices without valid BIOS can become duplicates or pending unexpectedly; backfill SQL behavior must be dry-run on a production clone. |
| VER-01 / B-06 | **High (Blocker)** | Agent versioning | Agent version source is inconsistent (CI `1.1.<run>`, local script default `3.0.5`, project defaults `1.0.2`); publishing the wrong version can break future Agent updates. |
| C-01 | **Critical (pre-existing, Blocker for Agent rollout)** | Agent signing | Exposed release-signing key path remains open; publishing a new Agent release must wait for rotation/trust migration. |
| S-05 | **Medium** | Security | Pending-identity Agents are only partially restricted; `WindowsAgentGuard` lets them call update-status and release/package endpoints in addition to heartbeat. |
| S-08 | **Medium** | Concurrency | `resolvePendingIdentity` reads the pending Agent before acquiring advisory locks; concurrent heartbeat can change identifiers used for resolution/confirmation. |
| S-09 | **Medium** | Concurrency | Advisory-lock key sets can differ between `enroll` and `InventoryService.ingest` (snapshot `computerName` vs DTO `computerName`), creating deadlock risk. |
| S-03 | **Medium** | Info leak / abuse | Enrollment responses still leak whether identifiers match/conflict, and Nginx has no `limit_req` for `/enroll`; abuse now additionally requires a valid administrator-issued token (2026-12-31). |
| S-04 | **High/Medium** | Abuse / storage | Enrollment still creates pending rows/snapshots (up to 2 MB each), but each requires a valid token (default single-use, expiring) since 2026-12-31; no retention/cap on pending rows. |
| S-07 | **Medium** | Audit | Automatic matched/reused-device enrollment and enrollment-time pending creation write no `ApplicationLog` audit event. |
| MR-01 | **Medium** | Manual reassociation | Newly resolved Agent does not update `lastSeenAt`; an older pending Agent resolved as ACTIVE may not block a second reassociation to the same Device (online-window check). |
| MR-02 | **Medium** | Manual reassociation | Old Agent rows remain enabled/ACTIVE after reassociation; their credentials can still authenticate and submit inventory for the same Device. |
| ID-01 | **Medium** | Identity matching | Valid-but-unregistered BIOS serial still falls through to MAC matching, contradicting the stated rule that MAC fallback is only for unavailable/invalid BIOS and widening spoofing impact. |
| DB-03 | **Medium** | DB tooling | Raw partial unique index is not representable in Prisma schema; future `prisma migrate dev/diff` workflows may show drift unless managed explicitly. |
| DB-04 | **Low/Medium** | Migration | Migration assumes `"Permission"` table exists and PostgreSQL `gen_random_uuid()` / `\s` regex support; verifies only on compatible PG16 environments. |
| WA-01 | **Medium** | Windows runtime | `CollectIdentity` now executes a WMI `Win32_BIOS` query on every heartbeat; no WMI timeout (M-09), increasing heartbeat latency/stall risk. |
| WA-02 | **Low/Medium** | Windows runtime | Virtual adapter filtering is heuristic substring matching (`VirtualAdapterMarkers`); can miss virtual/VPN adapters or falsely exclude adapters with matching substrings. |
| TEST-01 | **High (process)** | Coverage | No real PostgreSQL migration/concurrency/rollback tests, no Windows runtime/MSI-upgrade tests, and no browser/E2E resolution tests. |

---

## 1. Security Audit

### 1.1 C-02 unauthenticated Agent enrollment — **Critical (S-01 / B-01)** — *Remediation implemented in code 2026-12-31, deployment verification pending*

**Remediation (2026-12-31)**
- `POST /api/v1/windows-agent/enroll` now requires `enrollmentToken` (`EnrollWithTokenDto`); a missing/unknown/expired/revoked/used token is rejected with `401` before any Agent row is created.
- Tokens are issued only by administrators (`POST /api/v1/agent-management/enrollment-tokens`, permission `agents.enrollment.manage`), stored as SHA-256 hashes, and carry `expiresAt`, `maxUses` (1–100), optional device binding and revocation metadata.
- `EnrollmentTokenService.consume` runs **inside** the enrollment transaction and reserves the token with a Prisma compare-and-swap (`updateMany` on `(id, useCount, consumedAt IS NULL, revokedAt IS NULL)`); a failed enrollment rolls the reservation back, and concurrent enrollments cannot both spend a single-use token. Device-bound tokens pointing at a different matched Device are rejected (`403`).
- The Agent provisioning path (`ENROLLMENT_TOKEN` MSI property / `Install-ITAMAgent-Gpo.ps1 -EnrollmentToken` / registry value) is documented in [`WINDOWS_AGENT.md`](./WINDOWS_AGENT.md); the value is deleted after successful enrollment.
- **Not verified:** live Windows MSI/GPO enrollment, and Nginx `limit_req` for `/enroll` (still absent).

**Evidence (as audited — before remediation)**
- `backend/src/modules/windows-agent/windows-agent.controller.ts:34-38`: `@Public() @Post("enroll") enroll(...)` has no authentication, token, approval, or rate limit.
- `nginx/default.conf` / `nginx/production.conf`: rate-limit zones exist only for login (`auth_ip_limit`), `authorize-exit`, and `authorize`; there is no `limit_req` for `/api/v1/windows-agent/enroll`.
- `backend/src/modules/windows-agent/windows-agent.service.ts:101-215` (`enroll`):
  - Extracts hardware identity from request-controlled DTO/snapshot (`109-116`, `extractHardwareIdentity`).
  - Resolves it against existing `DeviceIdentity` rows (`132`, `resolveHardwareIdentity` at `223-249`).
  - On `MATCHED`, creates a new `WindowsAgent` row with `identityStatus: "ACTIVE"` (`147-170`), calls `inventory.ingest(... targetDeviceId ...)` (`187-190`), and updates the agent with `deviceId` (`195-198`).
  - Returns the new secret to the caller (`208-214`).

**Finding**
A newly enrolled Agent **can claim an existing Device merely by submitting its BIOS Serial or registered MAC**. There is no verification that the requester physically owns that hardware, no enrollment token, no admin approval, and no proof of prior credential possession. Hardware identifiers are self-reported request fields, not secrets or attestation.

**Concrete attack path**
1. Attacker obtains a victim's BIOS serial or registered physical MAC (asset stickers, BIOS/UEFI screens, inventory exports, ARP tables, logs, previous disclosures).
2. Attacker sends unauthenticated `POST /api/v1/windows-agent/enroll` with the victim's `biosSerial` (or `physicalMacAddresses` / `macAddresses`) and an arbitrary new `installId`.
3. `enroll` resolves `MATCHED` to the victim `Device`, creates an `ACTIVE` `WindowsAgent` with a valid secret, and returns `{ agentId, secret, identityStatus: "ACTIVE" }`.
4. Because `inventory.ingest` is called with `targetDeviceId` and default `assetMode`, attacker-supplied snapshot data can:
   - overwrite inventory fields (`loggedInUser`, OS, domain, CPU, motherboard, RAM, disks, software) — `inventory.service.ts:52-245`;
   - rename the victim Device if the supplied name is free (`inventory.service.ts:89-135`; collision silently preserves old name);
   - replace active MAC identities and BIOS identity with attacker-chosen values: `syncDeviceIdentities` marks unreported active MACs `REPLACED` and creates attacker MACs as `ACTIVE` (`inventory.service.ts:262-377`);
   - update the linked `TrackedAsset` (`modelName`, `manufacturerSerialNumber`) or, if the Device has no linked asset, potentially auto-link/create one because `enroll` does not pass `assetMode: "preserveOnly"` (`inventory.service.ts:399-490`).
5. Attacker now holds a valid Bearer secret for an ACTIVE Agent on the victim Device and can heartbeat/submit inventory/trigger scans.

**Why this violates the identity model**
The design requires hardware identifiers to be **identity evidence**, never authentication secrets. Because `/enroll` is unauthenticated, hardware matching is effectively used as authorization to bind a new credential to an existing Device — treating spoofable identifiers as authentication/ownership proof.

**Required remediation direction (not performed in this audit)**
- Remediate C-02 first: one-time enrollment token or administrator approval/quarantine; rate limit enroll.
- Do not auto-bind newly enrolled Agents to an **existing** Device without verified authorization. A unique hardware match should at most create a pending candidate until enrollment authentication exists.
- Do not treat request-supplied BIOS/MAC as ownership proof without server-approved enrollment/attestation.

### 1.2 Existing active Agent interference — **High (S-02 / B-03)**

**Evidence**
- `windows-agent.service.ts:132-176` (`enroll`): matched path creates a new `ACTIVE` WindowsAgent; no query checks for an existing enabled/non-deleted active Agent on `targetDeviceId`.
- Contrast manual resolution which does check: `windows-agent.service.ts:1002-1017` (`findFirst` with `deviceId`, `isEnabled`, `isDeleted`, `identityStatus: "ACTIVE"`, online window).
- Existing Agents are not disabled/superseded: only the new Agent's `deviceId` is updated (`195-198`).
- `WindowsAgentGuard` accepts any enabled non-deleted Agent regardless of identityStatus (`windows-agent.guard.ts:21-27`).

**Finding**
- Unauthenticated enrollment **cannot replace the old Agent's secret** (distinct `installId`; unique conflict prevents overwrite) but **can create a parallel active Agent credential for the same Device**. It then interferes via inventory/name/asset/identity updates and shares the Device with the legitimate Agent.
- No last-writer-wins protection; concurrent inventory submissions race.
- After manual reassociation, old Agents remain `isEnabled=true` and `ACTIVE` with the same `deviceId` (`resolvePendingIdentity` updates only the new Agent, `1070-1082`). Old credentials continue working indefinitely.

### 1.3 Enrollment as identity oracle / enumeration — **Medium (S-03)**

**Evidence**
- `windows-agent.service.ts:178-214`: response differs for pending (`identityStatus: "PENDING_IDENTITY_RESOLUTION"` + `identityConflictReason`) vs active (`"ACTIVE"`).
- `windows-agent.controller.ts:34-38`: public endpoint.
- `windows-agent.service.ts:127-130`: existing `installId` returns conflict.

**Finding**
Unauthenticated callers can probe whether a BIOS serial/MAC is registered, ambiguous, or conflicting by observing status/reason. This aids targeted impersonation and asset discovery. Minimize (uniform pending response, audit/monitor, rate limit).

### 1.4 Hardware identifiers are not authentication proof — **design intent violated by enrollment**

- Manual resolution checks a credential-derived proof (`secretHash` presence and `identityProofAt`), so manual reassociation itself does not accept raw hardware identifiers as proof (`windows-agent.service.ts:987-994`).
- However, the **automatic enrollment path** uses request-supplied hardware identifiers as authorization to bind an active credential to an existing Device (`enroll` lines 132-198). This contradicts the required principle. Identifiers are client-controlled: `enroll` reads `dto.biosSerial`, `dto.physicalMacAddresses`, `dto.macAddresses`, and `snapshot.computerSerialNumber` directly (`109-116`). There is no hardware attestation/signature; a malicious HTTP client can submit any values.
- Inconsistency: matching uses `dto.biosSerial` first (`extractHardwareIdentity`), while inventory writes use `snapshot.computerSerialNumber` (`toInventoryPayload`, `inventory.service.ts` serial handling). An attacker can match with one BIOS value and write a different `Device.computerSerialNumber`/linked-asset serial in the same request.

### 1.5 Pending enrollment and manual reassociation proof of possession — **High (S-06 / B-04)**

**Evidence**
- Pending proof is set in `heartbeat`: `windows-agent.service.ts:315`, `332` (`...(isPendingIdentity && !installedAgent?.identityProofAt ? { identityProofAt: now } : {})`).
- Heartbeat auth is `WindowsAgentGuard` Bearer secret lookup (`windows-agent.guard.ts:14-30`); the secret was issued by the public `enroll` call (`windows-agent.service.ts:102-103`, `147-170`, response `208-214`).
- Manual resolution requires `agent.secretHash` and `agent.identityProofAt` (`windows-agent.service.ts:987-994`), plus exact `installId` equality (`984-986`).
- Frontend disables resolve until check-in (`frontend/src/pages/PendingDeviceIdentities.tsx:422-437`) and requires explicit checkbox + reason (`~780-822`).

**Finding**
- The backend does verify **possession of the pending Agent's credential**: only a caller with the returned secret can heartbeat and set `identityProofAt`.
- But **it does not verify physical ownership/authenticity of that pending Agent**, because the credential was issued by unauthenticated enrollment. An attacker who enrolls with victim hardware identifiers (or random identifiers) and calls heartbeat satisfies the same proof check. `installId` is not a secret and is displayed in the pending list; matching it adds negligible protection.
- Manual resolution security ultimately rests on administrator judgment and the mismatch warning; the system must not describe `identityProofAt` as hardware proof. Recommend authenticated enrollment/approval and step-up admin authentication for reassociation.

### 1.6 Pending Agent endpoint surface — **Medium (S-05)**

**Evidence**
- `windows-agent.guard.ts:21-27` selects only `id`, `isEnabled`, `isDeleted`; it does not reject `identityStatus: "PENDING_IDENTITY_RESOLUTION"`.
- `windows-agent.controller.ts:52-115`: all guarded routes use this guard: heartbeat (needed for proof), `inventory-scan` (service rejects pending at `windows-agent.service.ts:435-438`), `inventory-scan/failure`, `update-status` (unconditionally updates agent fields and may write `agentUpdateEvent`), `releases/latest`, `releases/:version/package`.
- Heartbeat suppresses scan/update *requests* for pending (`370-395`), which is good, but does not restrict the Agent from calling initiator endpoints itself.

**Recommendation**
Explicitly allowlist pending Agents to heartbeat (and optionally a dedicated proof status endpoint); reject other Agent routes for pending identities. Also consider blocking pending Agents from `authorizeServerChange`.

### 1.7 Stale-read / lock ordering and concurrency races — **Medium (S-08, S-09)**

**S-08: stale Agent read before locks**
- `resolvePendingIdentity` reads the pending Agent at `windows-agent.service.ts:954-962`, computes `hardware` from it (`966-973`), and only then acquires advisory locks (`974-979`). Subsequent validations and audit identifiers use the pre-lock `agent`/`hardware` values (`981-1100`).
- Heartbeat updates `biosSerial`/`macAddresses`/`computerName` concurrently without acquiring the same locks (`295-345`). An administrator may confirm identifiers from the UI while resolution uses an earlier identifier set; audit rows may record stale identifiers.
- Repeated resolution concurrency is still guarded by conditional `updateMany` (`1070-1085`), and different pending agents to the same Device are serialized by `device:` lock and `activeOther` check (`1002-1017`); however `activeOther` uses stale `now` and only online Agents (see MR-01).

**S-09: advisory lock ordering**
- `enroll` locks keys built from DTO `computerName` (`120-126`): `computer:${computerName}`, `install:...`, `bios:...`, `mac:...`.
- It then calls `inventory.ingest(payload, transaction, ...)`, which builds its own lock set from **payload/snapshot** `computerName` plus `device:`/identity keys (`inventory.service.ts:57-67`).
- Because DTO `computerName` and snapshot `computerName` can differ, transactions can acquire overlapping advisory locks in different sorted orders (e.g., T1 acquires `bios` then later `computer:B`; T2 acquires `computer:B` then `bios`), producing PostgreSQL deadlock errors and aborted enrollments. No retry exists.

**Recommendation**
Build one canonical sorted lock set before reads/operations covering all computer names and identifiers; re-read Agent/Device after locks; update `lastSeenAt` on resolution (MR-01).

### 1.8 Audit logging gaps — **Medium (S-07)**

- Manual resolution writes both `DeviceIdentityResolution` (`windows-agent.service.ts:1102-1114`) and `ApplicationLog` (`1115-1135+`), with no secret fields. Good.
- Inventory-scan conflict path writes `ApplicationLog` (`462-476`). Good.
- **Automatic enrollment** (`enroll`, `101-215`) writes no `ApplicationLog` for creating a pending record, reusing an existing Device via hardware match (high-risk reattachment event), or new Device/Agent creation.
- No audit of pending identifier changes on heartbeat.
- Recommendation: write safe audit events for automatic match/reuse, pending creation, conflict reasons and identity replacement; never log secrets/hashes.

### 1.9 Unthrottled abuse / storage exhaustion — **High/Medium (S-04)**

- `/windows-agent/enroll` has no rate limit in Nginx (`default.conf`/`production.conf` zones only auth/config/exit).
- Express body limit is 2 MB (`backend/src/main.ts:12`); enrollment stores the full sanitized snapshot in `WindowsAgent.snapshot` (`windows-agent.service.ts:147-170`), including software/user/IP inventory.
- Pending Agents are never pruned; there is no retention/cap/job for `PENDING_IDENTITY_RESOLUTION`.
- Unauthenticated callers can create unlimited pending rows and, with unique fabricated identifiers, new Devices/TrackedAssets (pre-existing C-02 behavior, amplified by snapshot retention and pending queue).
- Recommendation: enrollment authentication + rate limiting + snapshot size/schema limits + pending retention/cleanup + monitoring.

### 1.10 Positive security controls verified

- Manual resolution endpoint is guarded by `@Permissions("agents.identity.resolve")` (`windows-agent-management.controller.ts:137-146`) and service-level `hasPermission` (`windows-agent.service.ts:943-945`).
- Requires explicit `confirmed === true` (`946-948`) and trimmed reason length ≥ 3 (`949-950`).
- Verifies pending status, `installId`, credential presence and authenticated check-in before mutation (`981-994`).
- Blocks selected Device with another online active Agent (`1002-1017`).
- Blocks identifiers active on another Device (`1019-1036`).
- Uses conditional `updateMany` to reject repeated/concurrent resolution (`1070-1085`).
- All writes, inventory update, resolution audit and ApplicationLog are inside one Prisma `$transaction` (`953`); exceptions roll back (verified by ordering; real DB rollback not runtime-tested).
- No secret/token material is placed in resolution/audit details (`1091-1135`); pending APIs expose `installId` (non-secret), not `secretHash`/secret.
- Audit history is immutable by convention and stores scalar IDs without cascading FKs (`DeviceIdentityResolution` schema).

---

## 2. Identity Matching Audit

### 2.1 Rules verified against code

`backend/src/common/identity/device-identity.util.ts` implements `decideHardwareIdentityMatch`:
- **BIOS priority:** non-empty `biosSerial` is checked first (`156-204`).
- **Conflict:** BIOS maps to one Device and any MAC maps to a different Device → `PENDING / IDENTIFIER_CONFLICT` (`178-202`).
- **Duplicate/MAC ambiguity:** duplicate BIOS → `PENDING / BIOS_SERIAL_DUPLICATE`; duplicate MAC or multiple MAC Devices → `PENDING` (`170-175`, `181-194`, `206-227`).
- **Missing identifiers:** no BIOS and no valid MAC → `PENDING / NO_HARDWARE_IDENTIFIER` (`164-166`).
- **New Device:** valid identifiers with no matches → `NEW_DEVICE` (`228`).
- **New Agent computerName fallback:** `enroll` never looks up a Device by `computerName` for association; it only checks collision when deciding whether to create a new Device (`windows-agent.service.ts:139-144`).
- **Legacy exception:** `submitInventoryScan` adopts an existing Device by `computerName` when an already-enrolled legacy Agent has no `deviceId` and matching found no conflict (`windows-agent.service.ts:492-505`). Intentional backward compatibility, but it is a computerName fallback for an authenticated legacy Agent.

### 2.2 **High — Duplicate identifiers cannot be detected as designed (DB-01 / B-02)**

**Evidence**
- Migration partial unique index makes duplicate ACTIVE rows impossible: `backend/prisma/migrations/20261231000000_device_identity/migration.sql:51-53`.
- Matching detects duplicate BIOS by checking whether *two DeviceIdentity rows exist for the same value* (`device-identity.util.ts:168-176`); duplicate MAC similarly (`181-194`, `206-215`).
- Because the unique index forbids such rows, `biosMatches[value].length > 1` / duplicate MAC entries cannot occur in a correctly migrated database. The duplicate branches and unit tests exercise an impossible state.
- Migration backfill skips duplicate serials (`migration.sql:78-126`), so pre-existing duplicate BIOS serials across two Devices create **zero** identities for both.

**Impact / scenario**
1. Two physical machines share a BIOS serial (cloned images/VMs, low-cost OEM batches) or duplicated MAC.
2. Machine A enrolls first (valid unique identifier, no match): new Device + ACTIVE identity created.
3. Machine B enrolls with same BIOS serial: `resolveHardwareIdentity` sees exactly one ACTIVE match → `MATCHED` → **auto-links Machine B to Machine A's Device** (and `syncDeviceIdentities` may replace A's MACs, rename, overwrite inventory). Violates PART 3 rules 5 and 6.
4. If two Devices pre-existed with the same serial, both were skipped by backfill; a later agent gets `NEW_DEVICE`/pending instead of duplicate review; concurrent enrollment of two such machines lets the second auto-link to the first.

**Recommendation**
Add a separate claim/conflict model (per-Agent reported hardware claims or a non-unique observation table) to detect multiple distinct installations/Devices claiming the same identifier, and route the second claim to `PENDING_IDENTITY_RESOLUTION`. Do not rely on multiple ACTIVE `DeviceIdentity` rows (forbidden by the unique constraint).

### 2.3 **Medium — MAC fallback runs even when BIOS is valid but unregistered (ID-01)**

**Evidence**
- `decideHardwareIdentityMatch`: when `biosSerial` is present but `biosMatches[biosSerial]` is empty, execution falls through to MAC matching (`device-identity.util.ts:168-228`). It does not stop at "BIOS valid but unknown".
- Requirement PART 2 states MAC is used only when BIOS Serial is unavailable or invalid.

**Impact**
Useful for first sight of a Device with registered MAC, but deviates from the explicit rule and widens spoofing: attacker can claim a Device by submitting *any* unregistered valid BIOS plus victim's registered MAC (or simply the MAC if BIOS omitted/invalid). Combined with S-01, MAC alone is sufficient. Recommend an explicit product decision; if strict compliance is required, only fall back to MAC when `biosSerial === null`. If retained, require stronger authorization for existing-Device matches.

### 2.4 **Verified — Conflict path preserves Device/TrackedAsset state**

- `enroll` when `decision.status === "PENDING"` creates only a `WindowsAgent` record and returns early before `inventory.ingest` (`windows-agent.service.ts:145-184`). No Device/TrackedAsset is created or modified.
- `submitInventoryScan` when hardware conflict/duplicate occurs calls `markPending` (updates Agent/snapshot + ApplicationLog only; sets `deviceId: null`) and returns without ingest (`windows-agent.service.ts:459-506`).
- Manual reassociation calls `inventory.ingest(..., assetMode: "preserveOnly")` (`1058-1062`); `syncTrackedAssetForDevice` returns before link/create when no linked asset exists (`inventory.service.ts:399-447`).
- **Caveat:** automatic `MATCHED` enrollment is not a "conflict" state but mutates Device/TrackedAsset without admin review — covered by S-01/S-02.

### 2.5 Other matching observations

- `normalizeBiosSerial` rejects generic/placeholder and malformed values; `normalizeMacAddress` rejects multicast/zero/locally-administered values (`device-identity.util.ts:64-140`).
- `normalizeBiosSerial` strips whitespace internally; C# `NormalizeBiosSerial` does the same (verified by inspection). Both are client-controlled (S-01/S-06).
- `syncDeviceIdentities` marks unreported active MAC identities `REPLACED` when a non-empty MAC list is reported (`inventory.service.ts:337-345`). Correct for legitimate adapter replacement; dangerous under attacker-controlled input (S-01) because it allows identity replacement.
- Auto-enroll matching is inside an advisory-locked transaction (`windows-agent.service.ts:120-137`), and the partial unique index is a second race guard. Concurrency protection for new-Device creation is mostly sound except lock-order deadlock risk (S-09).

---

## 3. Manual Reassociation Audit

### 3.1 Flow trace

1. **Pending creation:** enrollment conflict/duplicate/missing identifiers → `WindowsAgent.identityStatus = PENDING_IDENTITY_RESOLUTION`, `deviceId = null`, snapshot stored (`windows-agent.service.ts:145-184`); or inventory scan conflict moves an existing Agent to pending and clears `deviceId` (`459-506`).
2. **Pending list API:** `GET /agent-management/identity-resolution/pending` → `listPendingIdentities` (`652-741`) returns pending fields + associated existing Devices; guarded by `@Permissions("agents.identity.resolve")` (`windows-agent-management.controller.ts:119-123`).
3. **Check-in proof:** Agent heartbeats with issued Bearer secret; `WindowsAgentGuard` resolves `secretHash` (`windows-agent.guard.ts:20-28`); heartbeat sets `identityProofAt` (`windows-agent.service.ts:315`, `332`).
4. **Frontend:** `PendingDeviceIdentities.tsx` lists pending; `awaitingAgentCheckIn` disables resolve (`422-437`); candidate search calls `searchIdentityCandidates` (`745-862`); confirmation shows NEW AGENT vs EXISTING DEVICE, mismatch warning, mandatory reason and exact checkbox text (`~730-822`); submit sends `{deviceId, installId, reason, confirmed: true}` (`~208-236`).
5. **Backend resolution:** `resolvePendingIdentity` (`windows-agent.service.ts:938-1140+`):
   - permission + confirmed + reason checks (`943-950`);
   - transaction read pending Agent (`954-962`), derive hardware (`969-973`), advisory locks (`974-979`);
   - pending/installId/credential/proof checks (`981-994`); selected Device lookup (`996-1000`);
   - active-other-Agent check (`1002-1017`); cross-device identifier conflict check (`1019-1036`);
   - capture previous Agents + active identities (`1038-1046`);
   - ingest snapshot with `targetDeviceId`, `hardwareIdentity`, `assetMode: "preserveOnly"` (`1049-1062`) or sync identities if no snapshot (`1063-1068`);
   - conditional `updateMany` to ACTIVE + deviceId (`1070-1085`);
   - re-read Device `linkedAssetId` (`1087-1090`);
   - create immutable `DeviceIdentityResolution` (`1102-1114`) and `ApplicationLog` (`1115-1135+`).

### 3.2 Verified controls

- **Authorization:** `@Permissions("agents.identity.resolve")` plus service `hasPermission`; no EMPLOYEE default access (ADMIN gets it via `agents.manage` derivation/default list; SUPER_ADMIN synthetic).
- **Validation:** explicit confirmation, trimmed reason ≥ 3, installId match, pending status, credential hash present, `identityProofAt` present, selected Device exists, cross-device identifier conflict blocked.
- **Audit:** immutable `DeviceIdentityResolution` row with admin/pending agent/device/asset/previousAgentIds/hardware identifiers/reason/result/timestamp; `ApplicationLog` event with category; no secret material (`1091-1135`).
- **Transactionality:** all writes occur inside one `$transaction` (`953`); if ingest/update/audit throws, Prisma rolls back. `updateMany` conditional prevents repeated success.
- **Preservation:** `targetDeviceId` preserves Device ID; `assetMode: "preserveOnly"` preserves linked TrackedAsset ID/relationship; old Agent rows are not deleted.

### 3.3 Findings

**MR-01 — Medium: active-other check can be evaded by stale `lastSeenAt`**
- Evidence: `activeOther` requires `lastSeenAt >= now - ONLINE_WINDOW_MS` (`windows-agent.service.ts:1002-1017`; `ONLINE_WINDOW_MS = 5min` line 55). Resolution updates the new Agent to `ACTIVE` but **does not update `lastSeenAt`** (`1070-1082`).
- Impact: if Pending Agent A's last heartbeat was >5 minutes ago (proof exists from an old heartbeat), resolving it makes it ACTIVE with stale `lastSeenAt`. Immediately resolving Pending Agent B to the same Device passes `activeOther` because A is ACTIVE but not online by lastSeenAt → two ACTIVE Agents linked to one Device. Also an active Agent that is merely offline (laptop powered off) is treated as non-blocking, allowing reassignment while its real Agent is temporarily offline.
- Recommendation: update `lastSeenAt = now` on resolution and/or consider any enabled, non-deleted, ACTIVE Agent on the Device as blocking (requiring explicit takeover flag for formatted/reinstalled machines), not just the 5-minute online window.

**MR-02 — Medium: old Agent remains enabled/ACTIVE after reassociation**
- Evidence: `resolvePendingIdentity` records `previousAgentIds` (`1038-1042`) but only updates the new Agent (`1070-1082`); old rows keep `deviceId`, `isEnabled`, `identityStatus: ACTIVE`.
- Impact: old installation credentials can still authenticate, heartbeat, and submit inventory to the same Device after reassociation (dual writers/lingering credential). Requirement says preserve history; it does not require keeping old installations active.
- Recommendation: supersede old Agent installations for the Device (disable/flag superseded while preserving the row and history; reject their heartbeat/inventory) and audit the transition.

**MR-03 — Medium: stale read before lock**
- Evidence: `windows-agent.service.ts:954-979`; see S-08. Admin confirmation may display one identifier set while resolution uses another if heartbeat races.
- Recommendation: acquire locks first, then re-fetch Agent/Device and use locked values for validation, ingest and audit; optionally include a fingerprint/hash of displayed identities in the confirmation request to reject stale confirmations.

**MR-04 — Low/Medium: no branch scoping or step-up reauthentication**
- Evidence: `resolvePendingIdentity` checks only `hasPermission(actor, "agents.identity.resolve")` (`943-945`); ADMIN default/derivation gives this key to all ADMINs (`permission-catalog.ts`), and no branch scope check against selected Device is performed.
- Impact: an ADMIN in one branch can reassociate another branch's Device (agent management is global today, but this action changes asset/device linkage). Sensitive action relies on normal session only; no password re-entry/MFA.
- Recommendation: scope resolution by branch or restrict roles; require step-up authentication; audit.

**MR-05 — Low: resolution audit device name can be stale**
- Evidence: `hardwareIdentifiers.deviceComputerName` and audit `deviceComputerName` use `device.computerName` read before ingest (`996-1000`, `1099-1100`, `1129-1130`); ingest may rename the Device if reported name is free (`inventory.service.ts:89-135`). Re-read Device after ingest for final names/asset link.

**MR-06 — Positive: failed transaction leaves records unchanged (static reasoning)**
- All mutations are inside the single Prisma transaction; throw paths (`BadRequest`, `Conflict`, `NotFound`, ingest/sync conflict) occur before commit. Exception ordering verified in tests (`windows-agent-identity.service.spec.ts` rollback test asserts later writes not called). Actual PostgreSQL rollback behavior was not integration-tested.

---

## 4. Windows Agent Audit

### 4.1 BIOS serial collection
- `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs:75-100` (`CollectIdentity`) queries `Win32_BIOS.SerialNumber` (`78`) and normalizes via `NormalizeBiosSerial` (`79`, `134-148`).
- `CollectInventory` (`152-154`) calls `CollectIdentity` and then queries `Win32_BIOS` **again** to build the snapshot (`154`, `419`). Duplicate WMI query on full scans.
- Serial rules (generic/placeholder list, regex, repeated-char rejection) are reasonable and consistent with backend normalization. Some vendors reuse identical serials across devices/batches — see DB-01 duplicate finding.

**WA-01 — Medium: WMI on every heartbeat**
- `AgentWorker.SendHeartbeatAsync` calls `inventoryCollector.CollectIdentity(AgentVersion)` every heartbeat (`AgentWorker.cs:149`), which now performs a synchronous WMI `Win32_BIOS` query (`DeviceInventoryCollector.cs:78`). Heartbeats run every minute; WMI has no explicit query timeout (existing M-09) and provider stalls/errors (`Query` catches exceptions and logs, `~350-400`) could delay heartbeat cycles and pending/update visibility. Recommend caching BIOS/MAC identity at startup or long-lived cache with periodic refresh, and bounding WMI query options.

### 4.2 Physical MAC collection/filtering
- `CollectPhysicalMacAddresses` (`DeviceInventoryCollector.cs:102-116`): requires `OperationalStatus == Up`, excludes `Loopback`, `Tunnel`, `Ppp`, and adapters matching `VirtualAdapterMarkers` (`49-66`) by lowercase Name+Description substring (`118-122`).
- `NormalizeMacBytes` (`124-132`) requires 6 bytes, rejects multicast (`0x01`) / locally administered (`0x02`), all-zero and broadcast; formats lower-case colon; results distinct/sorted.
- **WA-02 — Low/Medium:** virtual/VPN filtering is heuristic substring matching (`VirtualAdapterMarkers`: `"virtual"`, `"vmware"`, `"vbox"`, `"hyper-v"`, `"vethernet"`, `"tunnel"`, `"vpn"`, `"tap-"`, `"tun"`, `"wan miniport"`, `"npcap"`, `"bluetooth"`). It can miss virtual/VPN adapters with generic descriptions (e.g., TAP drivers not matching `"tap-"`, custom VPN drivers), and short substrings like `"tun"`/`"vpn"` can falsely exclude legitimate descriptions containing those sequences. False positives reduce identifiers (potentially causing pending); false negatives register virtual adapters as "physical" identity. Consider adapter-type allowlist + known virtual driver/PnP IDs and/or WMI `Win32_NetworkAdapter.PhysicalAdapter`.
- `OperationalStatus == Up` excludes disabled and disconnected adapters as required; a laptop with disconnected Ethernet reports active Wi-Fi only; multiple Up adapters supported.
- Legacy compatibility caveat: older agents' `macAddresses` are accepted when `physicalMacAddresses` is absent (`extractHardwareIdentity`), so legacy payloads can contain virtual adapters (backend cannot detect virtual status, only locally-administered/multicast filtering).

### 4.3 Agent payload and backward compatibility
- `AgentWorker.cs:161-163`, `228-230`, `269-271`: enrollment/heartbeat/inventory-scan include `biosSerial` and `physicalMacAddresses`; snapshot and legacy fields retained. Good.
- Backend `EnrollAgentDto`/`AgentHeartbeatDto` make new fields optional; old agents continue. `ValidationPipe` whitelist strips unknown fields if a new agent talks to an old backend (backward-compatible rolling order).
- Pending enrollment handling: `AgentWorker.EnrollAsync` saves the secret then logs a warning when response `identityStatus == "PENDING_IDENTITY_RESOLUTION"` (`~282-292`); heartbeats continue; backend does not request scans. Good.

### 4.4 MSI upgrade and credential/install-id preservation
- `AgentConfiguration.cs`: `install-id` in `%ProgramData%\ITAM\WindowsAgent\install-id` (`71-93`); `credential.bin` in same directory DPAPI-ProtectedData (`39-63`). Files are created at runtime outside the MSI component tree.
- `Package.wxs`: `MajorUpgrade` (`9`), service component/ServiceControl (`47-59`), `ServerUrl` registry search + component (`12-13`, `61-64`), tray startup (`81-88`). No `RemoveFile`/cleanup action targets `ProgramData`; grep found only `AgentConfiguration.cs` referencing these paths.
- By inspection, ordinary MSI upgrades do **not** delete `install-id` or `credential.bin`; service account stays `LocalSystem` so DPAPI `CurrentUser` scope remains decryptable (existing M-10 ACL/DPAPI scope debt remains).
- **Not runtime-verified:** no Windows MSI upgrade test was performed. Must verify on a real Windows VM: install old MSI → enroll → upgrade new MSI → confirm same install-id, credential decrypts, no re-enrollment, heartbeat continues, and `ServerUrl`/service version preserved.

### 4.5 **VER-01 — High (Blocker): Agent version inconsistency**
- `agent/build-agent.ps1:5`: default `$Version = "3.0.5"`.
- `.github/workflows/agent-build.yaml:62`: `AGENT_VERSION: 1.1.${{ github.run_number }}`.
- `agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj:6`: default `AgentVersion = 1.0.2`; `<Version>$(AgentVersion)</Version>` (`7`).
- `agent/ITAM.WindowsAgent.Installer/ITAM.WindowsAgent.Installer.wixproj:6`: default `1.0.2`.
- `build-agent.ps1` passes `-p:AgentVersion=$Version` to both Agent publish (`106`) and installer build (`137`), so within one scripted build MSI version and Agent assembly version match (`AgentWorker.AgentVersion` uses assembly version `ToString(3)`). However:
  - A local manual run with default `3.0.5` produces a release **higher than CI-generated `1.1.x`**; future CI updates (1.1.N) will not be adopted by Agents on 3.0.5 (`IsNewerVersion` numeric compare), breaking the update channel.
  - If production is on 3.x, CI 1.1.x releases won't roll out.
  - csproj/wixproj defaults (1.0.2) differ from both build pipelines if built directly.
- **Recommendation:** standardize one version source/scheme, inspect actual latest `WindowsAgentRelease.version` in production DB, and ensure the new hardware-identity release version is strictly greater than currently deployed/published version. Never ship the local default unless intended. Docs currently say csproj default 1.0.2 while CI uses 1.1.x.

---

## 5. Database Audit

### 5.1 Migration SQL reviewed
`backend/prisma/migrations/20261231000000_device_identity/migration.sql`:
- Creates enums `AgentIdentityStatus`, `DeviceIdentityType`, `DeviceIdentityStatus` (`5-7`).
- Adds `WindowsAgent` columns (`biosSerial`, `deviceId`, `identityStatus` default ACTIVE, `identityConflictReason`, `identityProofAt`), indexes and nullable FK `ON DELETE SET NULL` (`10-23`).
- Creates `DeviceIdentity` table (`26-49`), indexes, FK `ON DELETE CASCADE` (`39-49`), and raw partial unique index (`51-53`).
- Creates `DeviceIdentityResolution` table (`56-73`) with scalar ids, `previousAgentIds TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]` (matches project migration style), JSONB, indexes, no FKs (intentional audit retention).
- Backfill (`78-126`) normalizes existing `Device.computerSerialNumber`, applies validity/generic filters, restricts to unique normalized values (`HAVING count(*) = 1`), and inserts `BIOS_SERIAL` ACTIVE identities with `gen_random_uuid()`, `ON CONFLICT DO NOTHING`.
- Inserts `agents.identity.resolve` `Permission` row (`129-141`) with `ON CONFLICT ("key") DO NOTHING`; no role grant rows.

### 5.2 Partial unique index validation
- `CREATE UNIQUE INDEX "DeviceIdentity_active_identifier_key" ON "DeviceIdentity"("identifierType", "normalizedValue") WHERE "status" = 'ACTIVE';` is valid PostgreSQL partial unique syntax and enforces "active identifier cannot belong to multiple Devices".
- **However, this index is the root of DB-01:** it *prevents recording duplicate active claims*, making the application's duplicate-detection branches unreachable and forcing cloned hardware to auto-link to the first registered Device. The duplicate-detection requirement conflicts with this constraint model; a separate claim/observation model is needed.
- Historical `REPLACED` rows are exempt; historical preservation works as intended (except `DeviceIdentity.device` FK cascades on hard `Device` delete; existing `InventoryService.deleteDevice` hard-deletes Devices, so historical identifiers for deleted Devices are not preserved — low/medium retention note).

### 5.3 Backfill and existing-data preservation
- No updates/deletes of `Device`, `TrackedAsset`, or `WindowsAgent` rows; no merges; no asset number rewrites; existing Device/Asset IDs preserved.
- Only unique valid BIOS serials are backfilled; duplicate/ambiguous serials skipped. No MAC backfill.
- **DB-02 / B-05 — High:** Legacy Devices without a valid BIOS serial get no `DeviceIdentity` rows. After enabling hardware identity:
  - unchanged `computerName` + valid MAC → new Agent matching has no match → `NEW_DEVICE`; computerName collision → pending `COMPUTER_NAME_CONFLICT` (safe but requires admin);
  - formatted/renamed machine with only MAC → `NEW_DEVICE` can create a **duplicate Device** (and possibly TrackedAsset) because the legacy Device's MAC was never registered.
  - Recommend pre-rollout data inventory (counts of Devices with missing/generic/duplicate serials, existing linked assets, soft-deleted Agents) and a decision on safe MAC backfill (e.g., from uniquely mapped active WindowsAgent history) or routing these to pending.

### 5.4 Potential production migration failures / risks
- **DB-03 — Medium:** partial unique index and raw SQL normalization are not represented in `schema.prisma`; expected `prisma migrate diff` drift (consistent with existing known drift). Never run `prisma db push`/`migrate dev` against production; keep migration SQL authoritative.
- **DB-04 — Low/Medium:** migration assumes `"Permission"` table exists (requires earlier `20261215130000_dynamic_role_permissions` applied; normal ordered deploy satisfies this). Assumes PostgreSQL `gen_random_uuid()` (core in PG13+; project uses PG16) and `\s` regex shorthand support in `regexp_replace` (`migration.sql:82`). Verify on actual PostgreSQL version/clone; if `\s` is not whitespace, internal-space serials are skipped rather than normalized.
- **Lock/scan risk:** columns mostly fast defaults; FK/index creation and backfill scan Device table. Run during maintenance window; monitor locks/timeouts. No `CREATE INDEX CONCURRENTLY` (migration transaction).
- **No migration test executed:** never applied locally/staging/production; `prisma generate`/`validate` do not validate migration SQL or backfill output. Must run migration on a restored production backup clone and compare counts/samples before production approval.

### 5.5 Prisma schema vs migration consistency
- Static comparison: model/field names, enum values, nullability/defaults, indexes (except raw partial index), and FKs correspond; `prisma generate` and `tsc` pass with generated client.
- `DeviceIdentityResolution` has no relations in schema and no FKs in migration — consistent.
- Full schema/migration diff replay was not run (requires shadow DB); mark as **Not verified**.

---

## 6. Test Coverage Audit

### 6.1 Existing tests (unit/mocked)
- `backend/src/common/identity/device-identity.util.spec.ts`: normalization and pure decision rules (including duplicate branches that are unreachable under the unique index — see DB-01).
- `backend/src/modules/windows-agent/windows-agent-identity.service.spec.ts`: mocked Prisma transactions for enrollment matching/pending, manual resolution success, permission/confirmation, proof, installId, active-other conflict, identifier overwrite guard, repeated request, rollback ordering, audit no-secret, pending list mapping.
- `backend/src/modules/inventory/inventory.service.spec.ts`: mocked identifier replacement/history, cross-device conflict, computerName collision preservation, linked-asset preservation.
- `backend/src/modules/windows-agent/windows-agent.service.spec.ts`: existing service tests updated; permission-enforcement static coverage passed.
- `frontend/tests/deviceIdentityHelpers.test.ts`: pure compare/label helpers.

Reported run results (from implementation task, not re-run in this audit): backend 32 suites passed/2 skipped, 266 tests passed/2 skipped; frontend helper 8 passed; backend/frontend type-checks and builds passed. **These do not validate security behavior, real DB migration, concurrency, or Windows runtime.**

### 6.2 Missing / inadequate coverage (TEST-01)
- **No real PostgreSQL integration test** for migration apply/replay, partial unique index behavior, backfill output, identifier sync uniqueness, transaction rollback, or concurrent enroll/resolve (all mocked).
- **No security regression test** asserting that unauthenticated enroll cannot claim an existing Device / cannot create parallel ACTIVE Agent / cannot mutate assets; no test for pending endpoint restrictions.
- **No duplicate-hardware scenario test** with real DB (and it would fail design as noted in DB-01).
- **No tests for:** MR-01 stale-lastSeen double reassociation; MR-02 old Agent remaining active; S-08 stale read; S-09 lock-order deadlock; legacy computerName adoption security; BIOS-valid-but-unknown MAC fallback; offline old Agent; branch scoping; rate limiting/DoS.
- **No Windows tests/C# test project:** collector BIOS/MAC filtering against real adapters, WMI failure/timeout behavior, MSI upgrade preserving ProgramData credentials/install-id, DPAPI decrypt after upgrade, actual MSI version vs reported AgentVersion.
- **No browser/E2E test** for pending resolution flow; helper-only frontend tests.
- **No staging/production-like load test** for enrollment/pending queue/snapshot storage.
- Tests requiring real PostgreSQL or Windows hardware are explicitly **not covered** by current suite.

---

## 7. Production Readiness

### 7.1 Safe to deploy?
**Not yet.** The device-impersonation path (B-01/S-01) is closed **in code** as of 2026-12-31 — enrollment now requires an administrator-issued one-time token reserved inside the enrollment transaction — but the closure is unverified on Windows/MSI and the migration is unapplied. Duplicate-hardware behaviour (B-02) and parallel active-Agent lifecycle (B-03) still contradict the stated acceptance criteria. Passing TypeScript/Jest/build does not substitute for those.

### 7.2 Blockers (must be resolved before production)

1. **B-01 (Critical, S-01) — Unauthenticated enrollment can claim existing Devices.** — *Remediated in code (2026-12-31); deployment verification pending.*
   - Fix: `POST /windows-agent/enroll` requires `enrollmentToken` (`EnrollWithTokenDto`); `EnrollmentTokenService.consume` validates permission-issued, hashed, expiring, revocable, optionally device-bound tokens **inside** the enrollment transaction with a compare-and-swap, so a failed enrollment does not burn the token and concurrent enrollments cannot both spend it. Admin management UI/API at `/agents/enrollment-tokens` (`agents.enrollment.manage`). Agent/MSI/GPO provisioning via `ENROLLMENT_TOKEN`.
   - Still open: live MSI/GPO enrollment on Windows hardware and Nginx `limit_req` for `/enroll` are **not verified/implemented**.
2. **B-02 (High, DB-01) — Duplicate BIOS/MAC cannot be detected; cloned hardware auto-links.**
   - Evidence: partial unique index (`migration.sql:51-53`) vs duplicate branches (`device-identity.util.ts:168-227`) and backfill skip (`migration.sql:78-126`).
   - Required: redesign duplicate detection (separate claim/observation model) and prove with real DB tests that a second device claiming the same BIOS/MAC enters pending; or obtain an explicit product decision with compensating controls (current requirement says duplicate must not auto-link).
3. **B-03 (High, S-02/MR-02) — Active-Agent/reassignment lifecycle unsafe.**
   - Evidence: automatic enroll creates parallel ACTIVE Agents without checking existing active Agent; old Agents remain enabled/ACTIVE after manual reassociation.
   - Required: define and enforce active-Agent policy (block/supersede old Agents; require explicit takeover/admin approval for formatted machines), update `lastSeenAt`/active definition (MR-01).
4. **B-04 (High, S-06) — Proof of possession is credential-only from unauthenticated enrollment.**
   - Required: with B-01 remediation, ensure pending Agent proof is meaningful (approved enrollment credential/attestation); add step-up admin authentication for resolution; never describe `identityProofAt` as hardware proof.
5. **B-05 (High, DB-02) — Migration/backfill not validated against real PostgreSQL/data.**
   - Required: dry-run on a restored production backup clone; inspect duplicate/generic serial landscape and legacy MAC coverage; verify backfill SQL output and partial index; obtain approval; prepare data remediation/pending expectations.
6. **B-06 (High, VER-01) — Agent version inconsistency.**
   - Required: standardize build/version scheme, inspect latest published release version, choose a version strictly greater than current production, rebuild/publish verified MSI. Resolve C-01 signing-key rotation/trust migration before publishing Agent updates.
7. **B-07 (Medium/High, S-05/S-08/S-09) — Pending Agent endpoint surface, lock ordering/stale reads.**
   - Require pending-only allowlist for Agent endpoints; canonical sorted lock keys across enroll/ingest/resolve; re-read after locks. Strongly recommended before production; at minimum S-05 restricts untrusted pending credentials.

### 7.3 Recommendations (non-blocking or follow-up)
- Add audit events for automatic matched/reused enrollment, enrollment pending creation, identifier replacement, and pending identifier changes (S-07).
- Enforce branch scope or restrict `agents.identity.resolve` to SUPER_ADMIN/selected admin roles; consider not deriving it from `agents.manage` by default or explicitly granting post-migration (MR-04).
- Rate limit `/windows-agent/enroll` and pending list; cap snapshot size/stored pending snapshots and add retention job (S-04).
- Redact/limit enrollment response differences to reduce identifier oracle (S-03).
- Re-read Device after ingest for audit names/asset link; log computerName collision retention instead of silently keeping old name (MR-05).
- Cache BIOS/MAC identity in the Agent instead of WMI on every heartbeat; eliminate duplicate `Win32_BIOS` query in `CollectInventory` (WA-01); improve virtual adapter identification (WA-02); add WMI timeout (M-09).
- Remove/phase out legacy `computerName` adoption path for old Agents once upgraded.
- Add real PostgreSQL integration tests (migration replay/backfill/partial index/concurrency/rollback) and Windows VM upgrade/runtime tests; add browser/E2E resolution test.
- Preserve `DeviceIdentity` history on Device delete (currently cascade) or confirm deletion policy.

### 7.4 Staged deployment plan (only after blockers fixed)

**Phase 0 — Pre-flight (no production changes)**
1. Take a fresh verified production PostgreSQL backup; restore to an isolated clone.
2. On clone: inspect Devices (`computerSerialNumber` null/generic/duplicate counts), TrackedAsset relationships, WindowsAgent rows, soft-deleted Agents; run migration `20261231000000_device_identity`; verify:
   - no Device/TrackedAsset rows changed/deleted;
   - backfill counts match unique valid serials; duplicates skipped as expected;
   - partial unique index exists; sample identity rows correct;
   - `prisma migrate status` clean on clone.
3. Verify latest `WindowsAgentRelease.version` and choose standardized Agent version > latest; confirm C-01 signing key rotation status.
4. Decide B-01 enrollment authorization mechanism and B-02 duplicate model; implement and test.

**Phase 1 — Staging verification**
1. Deploy backend/frontend + migration to staging with C-02 remediation.
2. Automated: full backend tests, new real-PG integration tests (migration, unauthenticated-claim regression, concurrency, rollback), frontend tests/build, Agent build/signature where possible.
3. Manual security regression: unauthenticated enroll cannot claim Device; pending requires admin; proof/confirmation; two concurrent resolutions; cloned BIOS/MAC pending; old Agent superseded; pending endpoint restrictions.
4. Windows VM: install old Agent → enroll → upgrade new MSI → verify install-id/credential preserved and version reported correctly; test adapter filtering, BIOS query, pending state and admin resolution.

**Phase 2 — Production migration and backend deploy (maintenance window/approval)**
1. Verify backup; apply additive migration via normal CD flow (`prisma migrate deploy`); verify schema objects/indexes/counts and backend health.
2. Deploy backend/frontend images. Existing Agents continue (legacy payload fallback). Do not publish new Agent yet; monitor pending/conflict tables, enroll behavior, errors.

**Phase 3 — Agent rollout**
1. Publish signed MSI with standardized version. Canary to a small set of pilot machines; verify update schedule/signature/version, credential preservation, hardware identity payload, expected pending/matched outcomes.
2. Expand rollout; monitor enroll rate, pending queue, identity conflicts, audit events, DB growth, heartbeat latency.
3. Rollback triggers: hijack indicators, unexpected pending/conflict spikes, migration failure, Agent update failures, WMI heartbeat stalls.

### 7.5 Rollback considerations
- **Database:** migration is expand-only; old backend code ignores new tables/columns (new `WindowsAgent` columns are nullable/defaulted). Application image rollback is possible while leaving additive schema. Do **not** auto-restore DB; manual restore loses post-backup writes and requires approval (H-06). Do not drop tables/columns without an approved rollback plan. Pending Agents/resolution audit remain orphaned but preserved if app rolled back.
- **Agent:** MSI uses `<MajorUpgrade DowngradeErrorMessage="A newer ITAM Windows Agent is already installed." />` (`Package.wxs:9`) — Windows Installer blocks downgrades. If a bad Agent version is published, recovery requires uninstall/reinstall or a newer fixed version; cannot simply downgrade via MSI. Therefore canary Agent rollout and verify versioning before broad release. Existing install-id/credential.bin live in ProgramData and could be preserved manually across uninstall/reinstall, but verify before relying on it.
- **Signing:** because C-01 exposed key material is open, publishing new Agent releases should be blocked until signing key rotation/trust migration is complete; otherwise update-channel integrity is questionable.

---

## Final assessment

- **Security:** Not acceptable for production until deployment verification. S-01/C-02's device-claim path is closed in code (administrator-issued one-time enrollment tokens, transactional consumption); parallel active-Agent creation (S-02) and proof-of-possession semantics (S-06, now token-gated) remain open/partial. Nginx enrolment rate limiting was not added.
- **Correctness:** Manual reassociation transaction and preservation logic are largely sound; duplicate detection is structurally impossible as implemented; MAC backfill gap can create duplicates for legacy MAC-only devices.
- **Operational readiness:** Migration/runtime/Windows/DB testing absent; Agent versioning inconsistent; C-01/C-02 remain open. Passing TypeScript, Jest and build commands is insufficient to declare production readiness.

**Audit report created at:** `docs/ai-context/DEVICE_IDENTITY_PRODUCTION_READINESS_AUDIT.md`. No application code, Prisma schema, migrations, or database data were modified.
