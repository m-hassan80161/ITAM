# Windows Agent Security Deep Dive — C-1 (Enrollment) and C-2 (Signing Key)

> **Investigation-only report.** No application code, schema, migrations, Docker, Nginx, secrets, or services were modified. No key was rotated or invalidated. Nothing was committed or pushed. **No secret material is reproduced in this document** — key correspondence was checked with boolean comparisons only.
>
> - Investigation date: 2026-12-31
> - Branch: `devolp` (verified via `git branch --show-current`)
> - Evidence labels: **Verified** (read directly in source/config/schema or via read-only Git inspection), **Documented** (stated in repo docs, not re-tested live), **Not verified** (requires production/GitHub/live access to confirm).

> **Historical snapshot:** this investigation predates the approved tokenless public HTTPS enrollment design and describes an intermediate token-required remediation. Do not treat its enrollment-specific conclusions or the reported local/remote key observations as current operational verification. Current enrollment source status and the narrow anti-takeover fix are summarized in [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md); current environment/key status is **Not Verified** in [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md).

---

## 1. Executive Summary

Two Critical findings from `SECURITY_AUDIT.md` were investigated end-to-end:

1. **C-1 — Unauthenticated Windows Agent enrollment.** **Confirmed.** `POST /api/v1/windows-agent/enroll` is `@Public()`, carries no `@Permissions`, no agent guard, and no rate limit at Nginx or in the application. Any client that can reach the API can create a `WindowsAgent` row and receive a working Bearer credential. Because enrollment optionally accepts a full inventory snapshot that is ingested in the same transaction, an unauthenticated caller can also **create or overwrite `Device` inventory rows by `computerName`**. Existing agent secrets cannot be read or overwritten (hash-only storage; `installId` uniqueness prevents re-enrollment of an existing install), and management/release endpoints remain session + permission + configuration-password protected.
2. **C-2 — Agent release-signing private key exposure.** **Confirmed and materially worse than previously documented.** The private key was added in four commits and is **still reachable from the GitHub remote**: commit `25af50e` is contained in `origin/main`, `origin/devolp`, and `origin/added-Agent`, and the file is still present at the tip of `added-Agent` / `origin/added-Agent`. The local `agent/agent-release-private.pem` is **byte-identical** to the committed blob. In addition, the local server configuration `AGENT_UPDATE_PUBLIC_KEY` **matches the public key derived from the leaked private key** (boolean comparison verified), i.e. the current trust anchor is the compromised key. The server never holds the private key (it verifies releases with the public key only); signing is a manual/offline operation per `docs/SETUP.md`.

There is no evidence that `.env`, SQL backups, or the Nginx TLS key were ever committed (read-only Git scan across all refs). The GitHub TLS key `nginx/certs/server.key` exists locally (mode 600, untracked, ignored).

**Not verified in this task:** GitHub repository visibility/collaborators/forks, whether GitHub secret scanning flagged the commits, the value of the CI repository variable `AGENT_UPDATE_PUBLIC_KEY_PEM`, the public key embedded in currently deployed MSI packages, and live production `.env` (only the local working-tree `.env` was compared).

---

## 2. Scope and Method

- Read-only source review of: `backend/src/modules/windows-agent/*` (controller, guard, management controller, service, DTOs, spec), `backend/prisma/schema.prisma` + Agent migrations, `backend/src/modules/inventory/inventory.service.ts` (`ingest`), guards (`auth.guard.ts`, `permissions.guard.ts`), Nginx configs, `agent/**` (.NET Worker/Tray/installer scripts), `agent/build-agent.ps1`, `.github/workflows/agent-build.yaml`, `.gitignore`, `.env.example`.
- Read-only Git forensics: `git log --all --follow`, `git log --all --name-only --diff-filter=A`, `git branch -a --contains`, `git cat-file -e <ref>:path`, `git show <commit>:path | cmp -` (no key material printed), `git remote -v` (credentials masked).
- Boolean trust-anchor check: derived the public key from the local private key (`openssl pkey -pubout`) and compared it against the local `.env` public key — result printed as a single YES/NO, values discarded.
- No running services were called; no destructive or state-changing commands were run.

---

## 3. C-1 — Unauthenticated Windows Agent Enrollment

### 3.1 Complete enrollment flow: Agent → Nginx → NestJS → Prisma (Verified)

**Step 1 — Agent startup.** `agent/ITAM.WindowsAgent/Program.cs:6-9` builds the named `HttpClient` `itam-agent` with `AllowAutoRedirect = false`. `AgentWorker.ExecuteAsync` (`AgentWorker.cs:30-33`) calls `configuration.RemoveLegacyEnrollmentToken()` (deletes any registry value `EnrollmentToken`) and then `SendHeartbeatAsync`.

**Step 2 — Missing credential triggers enrollment.** `SendHeartbeatAsync` (`AgentWorker.cs:140-147`) calls `configuration.ReadSecret()` (`AgentConfiguration.cs:39-45`, reads `%ProgramData%\ITAM\WindowsAgent\credential.bin`, DPAPI `CurrentUser`). If empty → `EnrollAsync` (`AgentWorker.cs:249-277`).

**Step 3 — Enrollment request built by Agent.** `EnrollAsync` collects a **full inventory snapshot** (`inventoryCollector.CollectInventory`) and `POST`s to `{ServerUrl}api/v1/windows-agent/enroll` (`AgentWorker.cs:254-270`) with JSON: `installId` (stable GUID from `%ProgramData%\ITAM\WindowsAgent\install-id` + registry mirror, `AgentConfiguration.cs:71-93`), `computerName`, `loggedInUser`, `domain`, `osName`, `osVersion`, `agentVersion`, `macAddresses`, `ipAddresses`, `snapshot`. The server URL must be HTTPS (loopback HTTP allowed), no query/fragment (`AgentConfiguration.cs:15-31`).

**Step 4 — Transport / trust.** TLS 1.2/1.3 at Nginx (`nginx/default.conf:37-39`, `production.conf:37-39`). The MSI can install the server's public certificate into the Local Computer Trusted Root (`build-agent.ps1:154`, `server.cer` copied at line 121) — the agents' HTTPS trust therefore depends on protecting `nginx/certs/server.key` (local, mode 600, untracked).

**Step 5 — Nginx routing.** There is **no dedicated `location` for `/windows-agent/enroll`** (`nginx/default.conf` / `production.conf` — the only `windows-agent` locations are `configuration/authorize` and `configuration/authorize-exit`, lines 79-111). Enrollment therefore falls through to the generic `location /api/` (lines 159-173): `client_max_body_size 5m`, **no `limit_req`**. The defined `limit_req_zone` entries are only `auth_ip_limit`, `agent_exit_ip_limit`, `agent_config_ip_limit` (lines 15-18). **Verified: enrollment is not rate-limited at Nginx.**

**Step 6 — NestJS route.** `WindowsAgentController.enroll` (`windows-agent.controller.ts:34-38`) is decorated `@Public()` + `@Post("enroll")` only: **no `@Permissions(...)` and no `@UseGuards(WindowsAgentGuard)`**. `AuthGuard` short-circuits on `IS_PUBLIC_KEY` (`auth.guard.ts:33-37`); `PermissionsGuard` does the same (`permissions.guard.ts:18-22`). **Verified: no authentication or authorization is required to reach `enroll`.**

**Step 7 — Validation.** Global `ValidationPipe` (whitelist + transform; see `PROJECT_CURRENT_STATE_ANALYSIS.md` §2.3) validates `EnrollAgentDto` (`dto/enroll-agent.dto.ts:4-48`): `installId` UUID, `computerName` ≤200, `agentVersion` ≤100, optional identity strings ≤200, `macAddresses` array of MAC addresses, optional `ipAddresses` array of IPs, optional `snapshot` `@IsObject()` (**no depth/size cap in the DTO** — bounded only by Nginx's 5 MB).

**Step 8 — Service creates the agent and returns the secret.** `WindowsAgentService.enroll` (`windows-agent.service.ts:84-131`):
- `secret = randomBytes(32).toString("base64url")` (line 85, 43 chars) and `secretHash = sha256(secret)` (line 86; `hash()` at 1162-1164).
- Normalizes MACs/IPs; sanitizes `snapshot` (56-70, 88-90).
- If `snapshot` present, `toInventoryPayload(snapshot, dto)` (93-95, 450-568) validates the full structure (requires `cpu`, `motherboard`, `ramModules`, `disks`, `software` arrays; throws `BadRequestException` **before** any DB write if malformed).
- `prisma.$transaction` (97-129): `transaction.windowsAgent.create({ installId, computerName, primaryMac, macAddresses, ipAddresses, …, secretHash, lastInventoryAt, snapshot, lastSeenAt })` (100-118). Unique violation (`P2002`, e.g. duplicate `installId`) → `409 Conflict` "This agent installation is already enrolled" (119-124, 1213-1215).
- If a snapshot was supplied, `this.inventory.ingest(inventoryPayload, transaction)` runs **inside the same transaction** (125-127).
- Returns `{ agentId, secret }` once (line 130). The plaintext secret is never stored or logged.

**Step 9 — Prisma schema.** `model WindowsAgent` (`schema.prisma:79-112`): `installId @unique` (81), `secretHash @unique` (100), `isEnabled @default(true)` (103), `isDeleted @default(false)` (104), `enrolledAt @default(now())` (105); indexes `lastSeenAt`, `primaryMac` (110-111). No expiry/rotation field for the credential. Related: `WindowsAgentConfigurationPassword` (114-121), `WindowsAgentRelease` (136-150), `WindowsAgentReleaseTarget` (152-161), and the **unused** `WindowsAgentEnrollment` (123-134).

**Step 10 — Inventory ingestion side effect (Verified).** `InventoryService.ingest` (`inventory.service.ts:32-191`):
- Takes a per-`computerName` advisory transaction lock (`line 34`) and `SELECT … FROM "Device" WHERE "computerName" = ${…} FOR UPDATE` (`35-41`).
- If no matching `Device`: `tx.device.create` (`45-60`); if a device with that `computerName` exists: **`tx.device.update` overwriting** manufacturer/model/serial/OS/user/domain/ipAddresses/formFactor and touching `lastSeenAt` (`61-76`).
- Replaces collection children: `ramModule.deleteMany` + `createMany` (`105-110`), `diskDrive.deleteMany` + `createMany` (`112-123`), `installedSoftware.deleteMany` + `createMany` (`156-167`); upserts CPU/motherboard (`91-101`) and calls `syncTrackedAssetForDevice` (`177`).
- **Consequence (Verified from code):** the enrollment snapshot is processed for any caller who can reach `enroll`, and its `computerName` is attacker-chosen. An unauthenticated caller can therefore create new `Device` rows **or overwrite an existing Device's inventory** (including serial, OS, RAM/disk/software lists) by submitting a well-formed snapshot with that device's `computerName`. The enrollment itself does not require the snapshot (it is optional), so both "agent row only" and "agent + device overwrite" are reachable.

**Step 11 — Credential stored by the Agent.** `EnrollAsync` reads `{ agentId, secret }` and calls `configuration.SaveSecret(secret)` (`AgentWorker.cs:272-276`). `AgentConfiguration.SaveSecret` (`AgentConfiguration.cs:53-63`) encrypts with `ProtectedData.Protect(…, Entropy, DataProtectionScope.CurrentUser)` — entropy constant `"ITAM.WindowsAgent.v1"` (line 11) — writes `%ProgramData%\ITAM\WindowsAgent\credential.bin`, sets the Hidden attribute, and again deletes any legacy registry `EnrollmentToken`. The service runs as LocalSystem (WiX MSI), so DPAPI `CurrentUser` is the machine's SYSTEM profile; `credential.bin` has no explicit ACL set in code (finding M-10). The secret is never logged (grep of `Log*` calls in the Agent source found no secret/password logging).

**Step 12 — Subsequent use.** On the next 1-minute tick the Agent sends `POST /windows-agent/heartbeat` with `Authorization: Bearer <secret>` (`AgentWorker.cs:448-454`, `CreateClient`). `AgentExitRequestListener` and `Change-ITAMAgentServer.ps1` use the same base URI for the public configuration endpoints.

**Re-enrollment loop (Verified).** If a heartbeat returns `401`, the Agent deletes its stored secret and calls `EnrollAsync` again (`AgentWorker.cs:166-173`). Since `installId` is unique and deletion is a soft delete (`deleteAgent` sets `isDeleted=true, isEnabled=false`, `windows-agent.service.ts:727-739`), the subsequent enroll for the same `installId` returns **409**, `EnsureSuccessStatusCode()` throws, and the loop logs and retries every minute. The same retry occurs for a disabled agent (guard returns 401 at `windows-agent.guard.ts:25-27`). This is relevant when adding rate limits: fleet retries must be handled gracefully.

### 3.2 Every public endpoint involved in enrollment (Verified)

| Endpoint | Decorators / guards | Rate limit | Purpose | Notes |
|---|---|---|---|---|
| `POST /api/v1/windows-agent/enroll` | `@Public()` only (`controller:34-38`) | **None** (Nginx generic `/api/`, no app limiter) | Create `WindowsAgent`, return `{agentId, secret}` once; optional snapshot → `InventoryService.ingest` | **C-1** |
| `POST /api/v1/windows-agent/configuration/authorize` | `@Public()`, no agent guard (`controller:40-44`) | Nginx `agent_config_ip_limit` 5r/m burst 5 (`nginx:96-111`); app sliding window 5 failures/15 min keyed `agent-config:<installId>` (`service:157-170`, `1177-1207`) | Used by `Change-ITAMAgentServer.ps1` (`47-53`) to authorize changing the server URL | Requires a **valid enabled `installId`** + the global Agent configuration password; returns `{authorized:true}` |
| `POST /api/v1/windows-agent/configuration/authorize-exit` | `@Public()`, no agent guard (`controller:46-50`) | Nginx `agent_exit_ip_limit` 5r/m burst 5 (`nginx:79-94`); same app limiter via `authorizeExit` → `authorizeServerChange` (`service:172-174`) | Used by `AgentExitRequestListener` (`82-135`) to authorize service exit | Same requirements as above |

**Bearer-protected agent endpoints** (also `@Public()` but `@UseGuards(WindowsAgentGuard)` — `controller:52-114`): `POST heartbeat`, `POST inventory-scan`, `POST inventory-scan/failure`, `POST update-status`, `GET releases/latest`, `GET releases/:version/package`. Their auth is the per-agent secret only (`windows-agent.guard.ts:14-30`).

**Management endpoints** (`/agent-management/*`, `windows-agent-management.controller.ts`) are **not** public: each carries `@Permissions(...)` (`agents.view`, `agents.manage`, `agents.releases.manage`, `agents.config_password.manage`, reports keys) and therefore requires a valid admin session (`35-186`).
### 3.3 What an unauthenticated client can and cannot do (Verified from code)

**Can do**

| Capability | Evidence |
|---|---|
| Create unlimited fake `WindowsAgent` rows (any random UUID `installId`, arbitrary `computerName`, MACs, version). No IP/rate/volume control. | `controller:34-38`; `service:84-131`; Nginx `default.conf:159-173` |
| Obtain a fully working per-agent Bearer credential (`{agentId, secret}`) and authenticate as that agent on every Bearer endpoint. | `service:85,130`; `guard:14-30` |
| Exercise `heartbeat`, `update-status`, `releases/latest` (returns the latest global release or `null` for targeted ones), and `releases/:version/package` for `targetAll` releases (downloads the MSI + hashes/signature headers). | `controller:52-114`; `service:176-268,411-448,783-860,1121-1138` |
| Submit an inventory snapshot at enrollment → create a new `Device` **or overwrite an existing Device's inventory by matching `computerName`** (`Device` row, CPU/motherboard, RAM/disks/software collections, linked tracked-asset sync). | `service:93-95,125-127`; `inventory.service.ts:32-191` |
| Reserve an `installId` permanently (including via soft-deleted agents) so a legitimate machine with that `installId` cannot enroll; also probe enrollment state (`201` vs `409`). | `service:119-124`; `schema:81` |
| Generate audit/log noise and storage growth (agent rows, snapshots up to the 5 MB Nginx cap, inventory rows); agent-list endpoint is unbounded (H-05). | `service:84-131`; `listAgents` 570-644 |

**Cannot do (Verified)**

- **Read any existing secret**: only SHA-256 `secretHash` is persisted (`schema:100`); plaintext is returned only once at creation (`service:130`) and never logged.
- **Overwrite an existing agent's credential or identity**: re-enrolling an existing `installId` hits the unique constraint → `409` and no mutation (`service:119-124`; covered by spec `windows-agent.service.spec.ts:555`).
- **Set server-managed fields** (`isEnabled`, `isDeleted`, `scanStatus`, etc.): DTO whitelist (`enroll-agent.dto.ts`) and explicit create payload (`service:100-118`).
- **Call management endpoints** (`/agent-management/*`): session + `@Permissions` required (`management.controller:35-186`).
- **Publish or alter releases**: requires `agents.releases.manage` + session + Agent configuration password + a valid detached RSA signature verified against `AGENT_UPDATE_PUBLIC_KEY` (`controller:134-186`; `service:1002-1070`).
- **Use `authorize` / `authorize-exit` without knowledge**: requires an existing enabled `installId` and the global configuration password (rate-limited; `service:157-174`). Note: if no configuration password has been set, these (and admin enable/delete/release actions) fail with `503 Service Unavailable` (`service:1191-1196`) — meaning **revoking a rogue agent via the API is impossible until the configuration password is set**.
- **Trigger `inventory-scan` on a fresh self-enrolled agent immediately**: that endpoint requires `scanStatus = "SCANNING"` (`service:296-302`), while enroll leaves the default `IDLE`. However, an agent reporting a different `agentVersion` than stored is moved to `SCANNING` on heartbeat (`service:243-259`), and an admin-requested scan would also let the enrolled fake agent claim/complete it.
- **Use HTTP** (the Agent requires HTTPS except loopback; `AgentConfiguration.cs:15-31`) and **follow redirects** (`Program.cs:6-9`).

### 3.4 Token/credential lifecycle (Verified)

| Aspect | Current implementation | Evidence |
|---|---|---|
| Generation | `randomBytes(32).toString("base64url")` → 43-char secret, at enrollment only | `service:85` |
| Format / validation | `WindowsAgentGuard` requires `Authorization: Bearer <40+ base64url chars>`, hashes and looks up `secretHash`; rejects missing/disabled/deleted | `guard:16-28` |
| Storage (server) | SHA-256 hex in `WindowsAgent.secretHash` (`@unique`); no plaintext | `service:86,1162-1164`; `schema:100` |
| Storage (agent) | DPAPI (`CurrentUser`, entropy `"ITAM.WindowsAgent.v1"`) in `%ProgramData%\ITAM\WindowsAgent\credential.bin`, Hidden attribute; no explicit ACL | `AgentConfiguration.cs:11,53-63` |
| Transport | HTTPS; returned in the enrollment JSON response only | `AgentWorker.cs:254-276` |
| Expiration | **None** — no expiry/TTL/rotation column or check; secret remains valid until the agent is disabled/deleted | `schema:79-112`; `guard:20-27` |
| Revocation | `PATCH /agent-management/:id/enabled {isEnabled:false}` or `POST /agent-management/:id/delete` — both require a session with `agents.manage` **and** the configuration password (`service:713-739`; `management.controller:113-132`). Soft delete keeps the row (`isDeleted=true`) so the hash stays and `installId` remains taken. | `service:727-739` |
| Rotation | **No endpoint** to reissue a secret for an existing agent. Leveraging delete + re-enroll is blocked by `installId @unique` (409). | `service:84-131,727-739`; `schema:81` |
| Disabled/deleted agent handling | Guard returns 401 → Agent deletes its secret and retries enroll every minute → 409 loop | `guard:25-27`; `AgentWorker.cs:166-173` |

**Unused enrollment-token infrastructure (Verified).** `model WindowsAgentEnrollment` (`schema.prisma:123-134`) and migrations `20261123150000_windows_agent_platform` (table + unique `tokenHash` + `expiresAt,consumedAt` index) and `20261123160000_gpo_agent_enrollment_limits` (`maxUses`, `useCount`) exist, but **no backend source references the model** (grep over `backend/src` returned none). There is also no admin/frontend UI for enrollment tokens (grep over `frontend/src` returned none). The Agent side only actively *deletes* a legacy `EnrollmentToken` registry value (`AgentConfiguration.cs:33-37,61-62`; `AgentWorker.cs:32`). This schema can be reused for a token-based fix **without a new migration** for the basic flow.
### 3.5 C-1 risk analysis

**Confirmed vulnerabilities (code path verified, no live exploitation attempted)**

1. **Unauthorized enrollment**: unauthenticated `POST /windows-agent/enroll` creates a registered agent with a valid credential.
2. **Inventory tampering via enrollment snapshot**: attacker-controlled `computerName` + well-formed snapshot updates an existing `Device` and replaces its RAM/disk/software data (`inventory.service.ts:35-76,105-123,156-167`).
3. **No rate limiting / abuse controls** on enrollment (Nginx or app), enabling mass fake agents and DB/log growth; interplay with unbounded `listAgents` (H-05).
4. **Enrollment-state oracle**: `201` vs `409 Conflict` reveals whether an `installId` is already enrolled (`service:119-124`).
5. **Credential revocation gap**: no per-agent secret rotation and no re-enroll after delete; disabling/deleting requires the global configuration password, which may be unset (503 → rogue agent cannot be revoked through the API until configured).

**Potential / theoretical risks (not confirmed exploitable as-is)**

- **Pre-enrollment squatting**: someone who knows a device's future `installId` before its first legitimate enrollment could enroll it first and then receive 401/409 when the real agent runs (practical only if `installId` leaks; it is stored in a non-secret file/registry on the host and is not treated as a secret).
- **Impersonation of a legitimate agent**: requires stealing its 256-bit secret (DPAPI-protected; not in logs; only sent over HTTPS). No weakness found in storage/transport that would make this likely in the default posture.
- **Replay**: the Bearer secret is sent on every request; there is no request signing/nonce/timestamp. Behind HTTPS this is standard bearer-token behavior; risk exists only if TLS termination or logs/proxies expose the `Authorization` header (Nginx default log format does not log headers — **not verified** for any custom logging).
- **Snapshot payload DoS**: `snapshot` has no DTO size/depth limit; Nginx caps the body at 5 MB and `toInventoryPayload` rejects malformed structures, so worst case is bounded but still costly per request (amplified by lack of rate limiting).
- **MITM**: mitigated by HTTPS + pinned server certificate; depends on protecting `nginx/certs/server.key` (local self-signed key, mode 600, untracked — verified not in Git history).

---

## 4. C-2 — Agent Release Signing Key Management

### 4.1 How releases are signed, published, and verified (Verified)

- **Key generation (documented):** `docs/SETUP.md:313-314` — `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out agent-release-private.pem` and `openssl pkey … -pubout -out agent-update-public.pem`. Signing is a manual/offline step: `docs/SETUP.md:477` `openssl dgst -sha256 -sign agent-release-private.pem …`.
- **Private key location (local):** `agent/agent-release-private.pem` — 2484 bytes, mode `600`, **ignored** (`git check-ignore` → `.gitignore:49`), not tracked at HEAD. Contents were never opened/printed in this investigation.
- **Server side uses only the public key.** `WindowsAgentService.publishRelease` (`service:1002-1119`): requires `agents.releases.manage` + session (`management.controller:134-186`), the Agent configuration password (`service:1012`), an `.msi` ≤200 MB (`1035-1040`), a base64 detached RSA signature (`1041-1046`), and `AGENT_UPDATE_PUBLIC_KEY` from env (`1047-1053`; PEM or base64-wrapped PEM). It verifies the signature over the uploaded bytes (`verifySignature("sha256", file.buffer, createPublicKey(publicKeyPem), signatureBytes)`, `1059-1070`), then stores sha256 + signature + file (`1072-1118`). The server never possesses the private key.
- **Public key distribution:** the server env var `AGENT_UPDATE_PUBLIC_KEY` (`.env.example:25`); the Agent embeds `agent-update-public.pem` beside the executable (`ITAM.WindowsAgent.csproj:19-27`, `build-agent.ps1:104-107`); CI writes it from the GitHub repository variable `AGENT_UPDATE_PUBLIC_KEY_PEM` and rejects private-key material (`.github/workflows/agent-build.yaml:33-57`); `build-agent.ps1:61-66` also rejects a private key file and refuses to proceed without a public PEM.
- **Agent verification:** `AgentWorker.InstallUpdateAsync` (`AgentWorker.cs:362-419`): reads `X-Agent-SHA256` + `X-Agent-Signature` response headers (`373-374`, set by `controller:108-111`), compares SHA-256 with `CryptographicOperations.FixedTimeEquals` (`377-383`), imports the embedded public PEM (`AgentConfiguration.GetReleasePublicKey`, `65-69`) and verifies RSA PKCS#1/SHA-256 (`385-390`) **before** writing the MSI and launching `msiexec` (`392-418`). Version ordering is checked with `IsNewerVersion` (`459-466`) and rollout is staggered up to 60 minutes (`307-320`). Release metadata is stored in `WindowsAgentRelease` (`schema:136-150`) and served to approved targets only (`releasePackage`, `service:1121-1138`).
- **Authenticode:** no Authenticode verification of the MSI is implemented in the Agent (signature check is the detached RSA file only) — **Documented as recommended, not verified as implemented** (`WINDOWS_AGENT.md:94`).

### 4.2 Git history investigation (Verified)

| Finding | Detail |
|---|---|
| Commits that **added** the private key | `4d5aec0` (2026-11-24), `82dd19e` (2026-11-25), `742ac3a` (2026-12-06), `25af50e` (2026-12-06, "new version and new style with a new agent"). Each contains a 40-line `agent/agent-release-private.pem`. |
| Deletion commit | `375652e` ("Delete agent/agent-release-private.pem") is reachable from `origin/main` (`origin/HEAD -> origin/main`). |
| **Remote exposure** | `25af50e` is contained in **`origin/main`, `origin/devolp`, `origin/added-Agent`**, so the key exists in the GitHub repository history at `https://github.com/m-hassan80161/ITAM.git` (remote verified; credentials masked). |
| **Still-present branch tips** | `agent/agent-release-private.pem` exists at the tip of **`added-Agent` and `origin/added-Agent`**. Absent at tips of `main`, `devolp`, `agent`, `origin/main`, `origin/devolp`, `origin/agent`, `origin/lastupdate`, `origin/newdevelop`, `origin/SCRUM-6-add-device-page`. |
| Local file vs committed blob | Byte-identical (`cmp`) to both `4d5aec0` and `25af50e` → the same key is still present locally. |
| **Trust anchor correspondence** | Local `.env` `AGENT_UPDATE_PUBLIC_KEY` equals the public key derived from the leaked private key — **YES** (boolean comparison only; values not printed). The current server trust anchor is the compromised key. |
| Other secret history scan | No `.env`, `*.sql`, `server.key`, `.p12/.pfx/.jks` ever added across all refs (`git log --all --diff-filter=A --name-only`). Only public PEMs and `*.dll` false-positives found. `nginx/certs/server.key` is local, mode 600, untracked, ignored (`nginx/certs/`). |
| `.gitignore` coverage | `.gitignore:38-49` ignores `*.key`, `*.pem`, `*private*.pem`, `*secret*.pem`, `*.p12`, `*.pfx`, `*.keystore`, `agent/agent-release-private.pem` — hides future additions but does **not** clean history. |

**Not verified:** GitHub repository visibility and collaborator/fork landscape; whether GitHub secret scanning alerted; value of the CI variable `AGENT_UPDATE_PUBLIC_KEY_PEM`; public key embedded in currently deployed MSIs; production `.env` (only local working-tree `.env` was compared).

### 4.3 Key rotation, revocation, and trust-update mechanisms

- **Rotation mechanisms implemented:** **none.** One public key in a server env var; one `agent-update-public.pem` file embedded per Agent build; no `kid`/key-id, no keyring, no multi-key acceptance, no expiry, no revocation list, no minimum-version policy. Changing `AGENT_UPDATE_PUBLIC_KEY` only changes what the server accepts at publish time; **existing Agents keep trusting only the key baked into their installed MSI**.
- **Revocation:** no mechanism to invalidate a released signature or a leaked key. Release deletion (`deleteRelease`, `service:918-1000`) removes a package but cannot withdraw trust.
- **Trust-bootstrap constraint:** an update is only installed if the currently running Agent verifies it with its embedded public key (`AgentWorker.cs:385-390`). Therefore, after the key changes, an Agent that only knows the old key can no longer accept any MSI signed with the new key — a staged trust migration is mandatory.
- **Release delivery controls that partially mitigate forgery:** publishing requires admin session + `agents.releases.manage` + configuration password + a signature that verifies with the configured public key (`service:1012-1070`); the Agent only installs releases served by its configured server (`AgentWorker.cs:279-321,362-419`) and only if the version is numerically newer (`459-466`); targeted releases require per-agent approval (`service:1121-1138`; `schema:152-161`). **Residual:** anyone holding the leaked private key can produce a valid detached signature; if they also obtain the publish path (admin session + `agents.releases.manage` + configuration password, or supply-chain/CI access), they can ship a malicious MSI that every Agent trusts. Direct local installation of a forged MSI would additionally require local admin rights on the host (the Agent's update path verifies signatures; the Windows Installer itself is not Authenticode-checked by this system).

### 4.4 C-2 risk analysis

**Confirmed vulnerabilities**

1. **Private signing key is in Git history on the remote GitHub repository** (`25af50e` reachable from `origin/main`, `origin/devolp`, `origin/added-Agent`), and still at the tip of `origin/added-Agent`.
2. **The exposed key is still the active trust anchor**: the local server configuration matches the leaked key's public half, and the local private key is byte-identical to the committed blob → no rotation has occurred.
3. **Local private key still present on the developer workstation** (`agent/agent-release-private.pem`, mode 600) — any local compromise/backup/copy re-exposes it.

**Potential / theoretical risks**

- **Forged update through the publish path** (requires the additional publish credentials above) — high impact (fleet-wide code execution), conditional on obtaining publish access.
- **Fork/clone/stale-cache copies** of the historical key beyond this repo (GitHub forks, CI caches, other developers' clones) — cannot be enumerated from here.
- **Downgrade / replay of old signed packages:** the Agent only installs versions newer than its current version and only serves the latest release, so replaying an older signed MSI is not directly possible through the update endpoint; a malicious **newer** version signed with the leaked key would be accepted. Theoretical if an attacker can publish or manipulate the release store on disk (`/data/agent-releases`).
- **Server TLS trust:** the MSI installs the server certificate into the Trusted Root (`build-agent.ps1:154`); compromise of `nginx/certs/server.key` would enable MITM of enrollment/heartbeat/update traffic. Key is local-only and mode 600 today (**not verified** in production deployment).
---

## 5. Current Security Controls (Verified, Positive)

**Agent credential / enrollment**
- 256-bit random secret per agent; only SHA-256 hash stored; unique constraint on `secretHash` and `installId` (`service:85-86,100`; `schema:81,100`).
- `WindowsAgentGuard` enforces a strict Bearer regex, hashes the token, and rejects disabled/deleted agents (`guard:14-30`).
- Enrollment DTO strictly typed and whitelisted; malformed snapshots rejected before any DB write (`enroll-agent.dto.ts`; `service:450-568`).
- Enrollment/inventory transaction is atomic with a per-`computerName` advisory lock (`service:97-129`; `inventory.service.ts:34-41`).
- Agent uses HTTPS-only base URL (loopback exception), no query/fragment, no auto-redirects (`AgentConfiguration.cs:15-31`; `Program.cs:6-9`).
- Secret stored DPAPI-encrypted (entropy-bound), never logged (`AgentConfiguration.cs:53-63`; grep found no secret logging).
- Re-enrollment of an existing `installId` is rejected without replacing its secret (`service:119-124`; spec `windows-agent.service.spec.ts:313,555`).
- Configuration password is scrypt-hashed with salt and compared with `timingSafeEqual` (`service:146-153,1197-1206`); public configuration endpoints are Nginx-limited and app-limited per key; `authorizeServerChange` requires an existing enabled `installId` (`service:157-170`).
- All `/agent-management/*` endpoints require a session plus `@Permissions` (`management.controller:35-186`).

**Release integrity**
- Publishing requires session + `agents.releases.manage` + configuration password + `.msi` extension + size ≤200 MB + base64 detached signature that verifies (RSA/SHA-256) against `AGENT_UPDATE_PUBLIC_KEY` (`service:1002-1070`); stored file uses exclusive create and 0o640 in a 0o750 directory (`1074-1077`); delete guards path traversal (`946-950`) and active installs (`926-944`).
- CI and local build scripts accept only a public PEM and reject private-key material (`build-agent.ps1:61-66`; `agent-build.yaml:51-57`); `.gitignore` ignores all key-like files; no other secrets were ever committed (verified).
- Agent verifies SHA-256 (fixed-time) and RSA signature before writing/executing, checks version ordering, and staggers rollout (`AgentWorker.cs:373-390,459-466,307-320`); targeted releases require per-device approval (`service:1121-1138`).
- Server never stores or needs the private signing key.

**Known gaps already tracked elsewhere:** `M-09` (whole-MSI in memory; WMI without timeouts), `M-10` (DPAPI `CurrentUser` under LocalSystem, broad pipe ACL `D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;AU)` in `AgentExitRequestListener.cs:183`, no credential-file ACL), `H-05` (unbounded agent list), `M-12` (CI triggers require "agent update" in commit message).

---

## 6. Proposed Secure Target Architecture (proposal only — not implemented)

### 6.1 Enrollment authentication (fixes C-1)

**Recommended: one-time enrollment tokens, reusing the existing `WindowsAgentEnrollment` table** (`schema:123-134`) so no new migration is required for the basic flow.

- Admin API (`agents.manage` + session, audit-logged): create token → returns plaintext token **once**, stores `tokenHash = sha256(token)`, `expiresAt` (e.g. 24 h), `maxUses` (default 1; configurable for batch deployments), `useCount=0`, `createdById`. Cleanup: delete/mark expired or consumed tokens.
- `POST /windows-agent/enroll`: require the token (header e.g. `X-Enrollment-Token` or body field). Consume it atomically in the same transaction as agent creation: `updateMany({ where: { tokenHash, consumedAt: null, expiresAt: { gt: now }, useCount: { lt: maxUses } }, data: { useCount: { increment: 1 }, … } })` and reject with `401/403` when no valid token is available. Use a generic failure message (avoid enumerating token states).
- Provision the token out-of-band without leaving it long-lived on disk: MSI property (`ENROLLMENT_TOKEN`), GPO script parameter, or a registry value the Agent reads **once at first enrollment and deletes immediately after success** (the code already removes a legacy `EnrollmentToken` value — extend `AgentConfiguration` to read+clear it). Never log the token.
- Defense in depth: exact Nginx location for `/api/v1/windows-agent/enroll` with `limit_req` and a small body limit (see §8 for the NAT-burst caveat); application-level sliding-window limiter keyed by IP/token; audit every enrollment attempt/success/failure.
- **Do not ingest the enrollment snapshot into `Device` until the agent is trusted/approved.** Interim safe option: enrollment stores the snapshot on the `WindowsAgent` row only, and `InventoryService.ingest` runs only via `inventory-scan` (already requires `scanStatus=SCANNING`) or after admin approval. This closes the inventory-overwrite path even while tokens roll out.

**Alternative / complementary: quarantine + approval mode.** Enrollment creates the agent in a pending state and returns no usable credential (or one accepted only by a limited "pending" heartbeat that cannot ingest inventory or fetch releases). An admin with `agents.manage` approves (`isEnabled=true`) or rejects (soft-delete). Requires careful Agent handling so pending does not trigger the 401→delete-secret→re-enroll loop.

**Deployment policy:** make the mode explicit (e.g. `AGENT_ENROLLMENT_MODE=token|quarantine|open`), default **token/quarantine** in production; `open` only for controlled migration windows. Existing enrolled agents are unaffected because they authenticate with their Bearer secret and never call `enroll` unless they receive 401.

### 6.2 Per-agent credential hardening

- Add a secret-rotation path: session + `agents.manage` action to reissue a secret (returns once; replaces `secretHash`; optionally a short overlap window with a secondary hash if zero-downtime rotation is needed), and/or an agent-authenticated `rotate` endpoint.
- Clarify soft-delete semantics: either allow explicit re-enrollment of a soft-deleted `installId` (new secret after admin action) or require a new `installId`; today soft-deleted rows block re-enrollment indefinitely.
- Bound `snapshot` at the DTO/schema level (JSON size/depth), and consider removing the snapshot from the enrollment payload entirely (the agent can send it on the first requested scan).

### 6.3 Signing key management and rotation (fixes C-2)

**Target key management**
- New RSA key (≥3072 bits) generated offline on a controlled machine/HSM; private key in an offline/secret store (GitHub protected Environment secret only if signing must be automated; ideally manual offline signing), never in the repo or plain repository variables.
- Server accepts a **set of public keys with key IDs** (e.g. `AGENT_UPDATE_PUBLIC_KEYS=[{kid,pem}]`; keep `AGENT_UPDATE_PUBLIC_KEY` as the active key for backward compatibility). `publishRelease` records the `kid` with `sha256`/`signature` (small additive migration if enforced).
- Agent ships a **trust keyring** (e.g. `agent-update-public.pem` + optional additional PEMs, or a directory of `*.pem` with ids) and accepts a package if **any** trusted key verifies it; release response carries the key id (or the Agent tries each key).
- Optional: Authenticode-sign the MSI in addition to the detached signature; Agent checks both.

**Staged trust migration (does not break existing deployed Agents)**

| Phase | Action | Compatibility |
|---|---|---|
| **0 — Containment** | Stop using the leaked key for any new release once Phase 1 is ready; restrict publish permissions (only admins with `agents.releases.manage` + configuration password; consider temporarily removing that permission from non-essential accounts); move the local `agent-release-private.pem` off the workstation into offline storage; audit GitHub access, forks, deploy keys, Actions secrets; enable secret scanning; plan a coordinated history purge (force-push rewritten history for all branches including `added-Agent`, coordinate clones). History rewrite does not invalidate already-copied keys, so treat the old key as permanently compromised. | Existing agents keep working. |
| **1 — Dual-trust bootstrap** | Build Agent **vN+1** that trusts **both old and new public keys**; sign this MSI with the **OLD private key** (the only key the deployed fleet trusts). Publish through the normal admin flow and roll out the whole fleet; monitor version coverage. | Every existing agent can install vN+1 because it verifies against the key it already trusts. |
| **2 — Switch signing** | Set `AGENT_UPDATE_PUBLIC_KEY` on the server to the **NEW public key**; from then on sign all new MSIs with the **NEW private key**. Agents at vN+1+ accept them; agents still on ≤vN cannot (they only trust the old key) — finish Phase 1 rollout first. | vN+1 fleet updates normally; no re-enrollment or credential changes. |
| **3 — Retire old key** | Release Agent **vN+2** embedding **only the new public key**, signed with the new key; roll out. Destroy/archive the old private key material (retain only the public key for verification records). | Fleet fully on new trust; old key worthless. |

Operational notes: the rollout is naturally staggered (0–60 min random delay); use targeted releases for pilot verification; verify via `agent-management` list `agentVersion` that no agent still runs ≤vN before Phase 3. If the fleet cannot be fully rolled out, the server can accept a *set* of public keys during Phase 2 (accept either signature at publish time) while the agent-side keyring decides what it trusts.

---

## 7. Recommended Fixes Ordered by Priority

| Priority | Fix | Finding | Rationale |
|---|---|---|---|
| **P0** | **Rotate the signing key via the dual-trust bootstrap (Phases 0–3 above)** and stop signing with the leaked key; move the private key to offline storage; audit GitHub access and purge history. | C-2 | Key is in remote Git history and is still the active trust anchor. |
| **P0** | **Authenticate `POST /windows-agent/enroll`** with one-time tokens (reusing `WindowsAgentEnrollment`) and/or quarantine+approval; default to token/quarantine in production. | C-1 | Unauthenticated caller can mint agent credentials. |
| **P0** | **Stop unauthenticated inventory overwrite:** do not call `InventoryService.ingest` from enrollment for unapproved agents; only from `inventory-scan`/after approval; do not overwrite an existing `Device` by `computerName` alone. | C-1 | Direct data-integrity impact. |
| **P1** | **Rate-limit enrollment** at Nginx (exact location, `limit_req`) and in the app (sliding window); audit-log every enrollment attempt; tune bursts for GPO first-boot NAT scenarios. | C-1 | Abuse/DoS and log noise. |
| **P1** | **Ensure the Agent configuration password is set** in every environment (else agent disable/delete/release actions return 503); document revocation runbook. | C-1 | Needed to revoke rogue agents. |
| **P1** | **Add secret rotation and re-enroll semantics** (new-secret endpoint; explicit handling of soft-deleted `installId`); make the Agent back off on 401/409 instead of retrying every minute. | C-1 (hardening) | Operability and revocation. |
| **P1** | **Constrain enrollment snapshot** (DTO size/depth; consider removing from enroll payload); optional allowlist of subnets for enroll if deployment permits. | C-1 | Reduce payload abuse. |
| **P2** | **Multi-key server config + `kid` + agent keyring + Authenticode**; key-custody runbook; CI secret scanning; policy for history rewrites; tests for token consumption/expiry/rotation/staged trust. | C-2 / C-1 | Sustainable key management. |

No fixes were implemented in this task.

---

## 8. Backward Compatibility Risks (for the proposed fixes)

1. **Token enforcement vs. fresh installs:** existing enrolled Agents are unaffected (they use their Bearer secret), but any machine installing for the first time without a provisioned token will fail to enroll. Rollout order must ensure GPO/MSI provisioning of tokens happens before/with enforcement, or run a grace mode (`open` or quarantine) during the transition window.
2. **Mass enrollment bursts:** a Nginx IP rate limit on `/enroll` can break GPO/OS-deployment scenarios where many devices enroll from one NAT/site. Prefer token-based enforcement plus generous `burst`, or key the limiter per token/site rather than strict per-IP rate.
3. **Quarantine/disabled enrollment loop:** the Agent treats any heartbeat `401` as "delete secret, re-enroll" (`AgentWorker.cs:166-173`). A quarantined/disabled agent must either receive a distinguishable state (not 401) or the Agent needs explicit handling/backoff; otherwise devices re-enroll in a loop (409) and flood the endpoint. Today disabled agents already loop and get 409 every minute.
4. **`installId` uniqueness and schema:** reusing `WindowsAgentEnrollment` needs no migration, but changing soft-delete semantics affects both re-enrollment and the 409 oracle. Any added columns (e.g. `signatureKeyId`, `boundInstallId`, `revokedAt`) require additive migrations only; do not repurpose `secretHash` uniqueness or drop `WindowsAgentEnrollment`.
5. **Trust migration ordering is strict:** pausing between Phase 1 and Phase 2 is safe; skipping Phase 1 strands old agents (they cannot verify a new-key-only MSI); running Phase 3 before full fleet coverage strands laggards. MSI version must follow `x.y.z` and be numerically greater (`IsNewerVersion`; `build-agent.ps1:46`; `VERSION_PATTERN` in `service:42`). Existing targeted-release approvals/versions are unaffected.
6. **Server env change alone does not rotate agent trust:** changing `AGENT_UPDATE_PUBLIC_KEY` immediately rejects old-key-signed uploads and accepts only new-key signatures — publishing must switch signers in lockstep, and the Phase-1 MSI must still be signed with the old key. Keeping both public keys available server-side during transition improves flexibility.
7. **Release rollout delay:** updates are staggered up to 60 minutes and require heartbeat availability (`AgentWorker.cs:307-320`); fleet-wide coverage verification should span hours before Phase 2/3.
8. **Old agents cannot send new fields:** any enrollment change must be enforced server-side with a compatibility mode for older agents that send no token (that mode is itself the C-1 window; minimize its duration and constrain it via token/quarantine policy or network allowlist).

---

## 9. Production Verification Checklist (read-only checks)

**GitHub / key custody (C-2)**
- [ ] Confirm repository visibility (public/private), collaborators, deploy keys, Actions secrets, and forks; revoke anything not required.
- [ ] Search all branches and history for the private key file (including `added-Agent` / `origin/added-Agent`); confirm whether `added-Agent` can be deleted.
- [ ] Enable GitHub secret scanning + push protection; check whether an alert already exists for the historical commits.
- [ ] After rotation: verify production `AGENT_UPDATE_PUBLIC_KEY` matches the **new** public key (compare fingerprint only) and that no private key exists in server env, repo, CI variables, or build artifacts.
- [ ] Verify the **public key embedded in published/installed MSIs** (`agent-update-public.pem` beside the exe): confirm the fleet matches the intended phase (old+new, or new-only before Phase 3).
- [ ] Confirm no old-key signatures are accepted by the server after Phase 2 (attempt a publish with an old-key-signed MSI → expect 400).
- [ ] Remove the private key from the workstation to offline storage; verify file permissions and backups.

**Enrollment (C-1)**
- [ ] After fix: `POST /api/v1/windows-agent/enroll` without a token → 401/403 (currently 201); with expired/used token → rejected; with a valid token → succeeds once; second use of a single-use token → rejected.
- [ ] Verify Nginx has an exact `/api/v1/windows-agent/enroll` location with `limit_req` and that excess requests return 429; verify the limit does not break a GPO batch test from one IP.
- [ ] Enroll with a snapshot for an existing `computerName` → confirm the existing `Device` is **not** overwritten (or that ingestion is deferred until approval).
- [ ] Confirm an audit/application log entry is written for enrollment success and failure.
- [ ] Confirm existing Agents (heartbeat with stored secret) still return 200 after deployment; no spike in enrollment attempts from the fleet (watch disabled/deleted agent retry behavior).
- [ ] Confirm the Agent **configuration password is set** (`GET /agent-management/configuration-password/status` → configured: true); test disabling a rogue agent and verify its subsequent heartbeats fail closed and it does not flood enroll.
- [ ] Verify a fresh Agent install with a provisioned token enrolls end-to-end (including inventory display), and one without a token fails cleanly without spamming.

**General**
- [ ] Confirm no secret material appears in server logs, agent logs, or Nginx access logs (Authorization header not logged).
- [ ] Confirm `nginx/certs/server.key` is production-protected (mode, backup separation) and the certificate lifecycle is documented.
- [ ] After code fixes (future task): run backend unit tests (token consumption/expiry/rotation, enrollment rejection, inventory-approval gating) and Agent build/verification tests before rollout.

---

## 10. Confirmed vs Potential Vulnerabilities Summary

| ID | Type | Vulnerability | Status | Key evidence |
|---|---|---|---|---|
| C-1a | **Confirmed** | Unauthenticated agent enrollment (`POST /windows-agent/enroll` public, no guards, no rate limit) | Verified in code | `windows-agent.controller.ts:34-38`; `auth.guard.ts:33-37`; `permissions.guard.ts:18-22`; `nginx/*.conf:159-173` |
| C-1b | **Confirmed** | Unauthenticated inventory overwrite via enrollment snapshot matching an existing `computerName` | Verified in code | `windows-agent.service.ts:93-95,125-127`; `inventory.service.ts:32-76,105-123,156-167` |
| C-1c | **Confirmed** | Enrollment-state oracle (`201` vs `409`) and permanent `installId` reservation | Verified in code | `windows-agent.service.ts:119-124`; `schema.prisma:81` |
| C-1d | **Confirmed** | No credential expiration/rotation; no revocation without configuration password | Verified in code | `schema.prisma:79-112`; `windows-agent.service.ts:713-739,1191-1196` |
| C-2a | **Confirmed** | Signing private key committed and present in GitHub remote history; still at `origin/added-Agent` tip | Verified via read-only Git | Commits `4d5aec0`, `82dd19e`, `742ac3a`, `25af50e`; `git branch -r --contains 25af50e` |
| C-2b | **Confirmed** | Active server trust anchor equals the leaked key's public key; local key identical to committed blob | Boolean comparison / `cmp` | Local `.env` vs derived public key = YES; `cmp` = identical |
| P-1 | Potential | Pre-enrollment squatting of a known `installId` | Theoretical | `install-id` stored non-secret on host (`AgentConfiguration.cs:71-93`) |
| P-2 | Potential | Bearer-secret replay if TLS/proxy/logs expose `Authorization` | Theoretical | `AgentWorker.cs:448-454`; Nginx configs don't log headers (custom logging not verified) |
| P-3 | Potential | Forgery + delivery of a malicious MSI using leaked key if publish credentials or release storage are also compromised | Conditional | `windows-agent.service.ts:1012-1070`; `AgentWorker.cs:373-390` |
| P-4 | Potential | MITM if `nginx/certs/server.key` is compromised (MSI pins server cert into Trusted Root) | Theoretical | `build-agent.ps1:154`; local key mode 600, untracked |
| P-5 | Potential | Snapshot payload CPU/memory abuse (bounded by 5 MB Nginx body cap) | Theoretically possible | `enroll-agent.dto.ts:45-48`; `nginx:159-161` |
| P-6 | Potential | Proliferation of historical key copies in forks/clones/caches | Unverified | GitHub access not checked |

---

## 11. Reference Index (file:line)

**Backend**
- `backend/src/modules/windows-agent/windows-agent.controller.ts`: `34-38` enroll; `40-50` public authorize endpoints; `52-114` Bearer endpoints; `108-111` hash/signature headers.
- `backend/src/modules/windows-agent/windows-agent.guard.ts`: `14-30` Bearer regex + SHA-256 lookup + enabled/deleted checks.
- `backend/src/modules/windows-agent/windows-agent.service.ts`: `84-131` enroll; `85-86` secret/hash; `119-124` conflict; `125-127` ingest; `133-174` config password + authorize; `176-268` heartbeat; `296-322` scan; `324-337` scan failure; `450-568` snapshot normalization; `570-644` unbounded list; `713-739` enable/delete; `741-781` targeted update start; `783-860` latest release; `918-1000` delete release; `1002-1119` publish + signature verification; `1121-1138` package stream; `1162-1164` hash; `1177-1207` config password verify; `1209-1211` release dir.
- `backend/src/modules/windows-agent/windows-agent-management.controller.ts`: `35-186` all `@Permissions` management routes (esp. `113-132` enable/delete, `134-186` publish).
- `backend/src/modules/windows-agent/dto/enroll-agent.dto.ts`: `4-48` enrollment validation.
- `backend/src/modules/inventory/inventory.service.ts`: `32-191` ingest (computerName lookup `35-41`, create/update `45-76`, RAM/disks `105-123`, software `156-167`).
- `backend/src/modules/auth/auth.guard.ts`: `33-37` `@Public` bypass.
- `backend/src/modules/permissions/permissions.guard.ts`: `18-22` `@Public` bypass; `24-28` no-`@Permissions` allow.
- `backend/prisma/schema.prisma`: `79-112` `WindowsAgent`; `114-121` config password; `123-134` `WindowsAgentEnrollment` (unused); `136-150` `WindowsAgentRelease`; `152-161` `WindowsAgentReleaseTarget`.
- `backend/prisma/migrations/20261123150000_windows_agent_platform/migration.sql`: agent/enrollment/release tables + unique indexes.
- `backend/prisma/migrations/20261123160000_gpo_agent_enrollment_limits/migration.sql`: `1-3` `maxUses`/`useCount`.

**Agent (.NET / scripts)**
- `agent/ITAM.WindowsAgent/AgentWorker.cs`: `30-33` startup/legacy token removal; `140-173` heartbeat + 401 re-enroll; `249-277` enroll; `279-321` update check; `362-419` download/verify/install; `448-457` Bearer client + endpoint.
- `agent/ITAM.WindowsAgent/AgentConfiguration.cs`: `11` DPAPI entropy; `15-31` HTTPS server URL; `33-37` legacy token removal; `39-63` DPAPI read/save/delete secret; `65-69` release public key load; `71-93` installId.
- `agent/ITAM.WindowsAgent/Program.cs`: `6-9` HttpClient no auto-redirect.
- `agent/ITAM.WindowsAgent/AgentExitRequestListener.cs`: `82-135` authorize-exit call; `181-183` named-pipe ACL.
- `agent/ITAM.WindowsAgent.Installer/Change-ITAMAgentServer.ps1`: `47-53` authorize call.
- `agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj`: `19-27` public key embedding requirement.
- `agent/build-agent.ps1`: `46` version pattern; `61-66` public-key-only guard; `104-107` publish with key; `121` server.cer; `136-142` MSI build; `154` Trusted Root install note.
- `agent/Install-ITAMAgent-Gpo.ps1`: `35-43` silent MSI install with optional `SERVER_URL`.
- `.github/workflows/agent-build.yaml`: `33-57` public key/cert vars + private-key rejection; `66-74` build.

**Infrastructure / config / docs**
- `nginx/default.conf` and `nginx/production.conf`: `15-18` limit zones; `79-111` authorize locations; `113-131` releases; `159-173` generic `/api/` (no enroll limit).
- `.gitignore`: `38-49` key ignores.
- `.env.example`: `25-26` `AGENT_UPDATE_PUBLIC_KEY`, `AGENT_RELEASES_DIR`.
- `docs/SETUP.md`: `313-314` key generation commands; `477` detached signing command.
- `docs/CI-CD.md`: `94` signing-key warning.
- `docs/ai-context/WINDOWS_AGENT.md`: `23-32` enrollment; `34-38` auth; `59-67` updates + C-01/C-02 notes; `89-94` known issues.
- `docs/ai-context/SECURITY_AUDIT.md`: `9-24` C-01/C-02.
- `docs/ai-context/PROJECT_CURRENT_STATE_ANALYSIS.md`: `194-200` agent routes; `628-629` C-1/C-2.

---

*End of report. Investigation only — no code, schema, migrations, Docker, Nginx, secrets, or services were modified; no keys or credentials were rotated, invalidated, committed, or pushed; no secret material is included in this document.*