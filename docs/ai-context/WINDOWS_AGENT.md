# Windows Agent

## Components (verified paths)

```text
agent/
  ITAM.WindowsAgent/               Worker Service (.NET 10, net10.0-windows)
    Program.cs                     Host + WindowsService + named HttpClient (no auto-redirect)
    AgentWorker.cs                 heartbeat / enroll / scan / update orchestration
    DeviceInventoryCollector.cs    WMI + registry inventory collection
    AgentConfiguration.cs          registry config, installId, DPAPI secret, public key load
    AgentExitRequestListener.cs    named-pipe listener: tray -> authorized exit
    AgentUpdateRequestListener.cs  named-pipe listener: tray -> update check
  ITAM.WindowsAgent.Tray/          WinForms tray (status, diagnostics, exit password)
  ITAM.WindowsAgent.Installer/
    Package.wxs                    WiX MSI; service account LocalSystem
    Change-ITAMAgentServer.ps1     elevated server-URL change helper
  build-agent.ps1                  MSI build entry point
  Install-ITAMAgent-Gpo.ps1        GPO startup-script helper
backend/src/modules/windows-agent/ server side (controllers, guard, service, DTOs)
```

## Enrollment (automatic, tokenless — 2026-12-31)

1. The service generates/reads a stable `installId` GUID
   (`%ProgramData%\ITAM\WindowsAgent\install-id`, mirrored to the registry).
2. The MSI is identical for every device: no enrollment token, no per-device
   secret, no embedded private key. The only device-specific input is the
   approved server origin (`SERVER_URL`, defaulted at build time).
3. On start, if no credential is stored, `AgentWorker.EnrollAsync` posts
   `installId` + identity + snapshot to `POST /api/v1/windows-agent/enroll`.
   There is **no token** — the design is documented in
   [`AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`](./AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md).
4. The server applies the global kill switch and per-IP/global rate limits, then
   inside one transaction: resolves hardware identity under advisory locks,
   sends a fresh install to identity resolution if any Agent row is already
   associated with the matched Device (including disabled, deleted, or revoked rows)
   (`DEVICE_ALREADY_HAS_ACTIVE_AGENT` → manual resolution), creates the
   `WindowsAgent` row (`enrollmentMethod = AUTOMATIC`), stores only the SHA-256
   hash of a fresh 32-byte credential and returns the credential **once**. An
   Install ID already present on any non-deleted Agent row, including a revoked
   row, is rejected with `409`; automatic enrollment never changes its
   administrative state or issues a replacement credential.
5. The Agent stores it DPAPI-protected (`ProtectedData`, `CurrentUser`, entropy
   `"ITAM.WindowsAgent.v1"`) in `%ProgramData%\ITAM\WindowsAgent\credential.bin`
   (atomic write, hidden, directory ACL SYSTEM + Administrators) and deletes any
   legacy `EnrollmentToken` registry value.

**Failure handling:** `429` (rate limited), `403 AGENT_ENROLLMENT_DISABLED`
(administrator switch), `400`/`401` (payload refused) and `409` (already enrolled
server-side without a local credential) are logged distinctly and retried after a
15-minute backoff. Nothing is written to disk on failure.

**Rejected credential:** deleted/disabled/revoked are *administrative decisions* —
the Agent keeps its stored credential, backs off 15 minutes and **never**
re-enrolls automatically (revocation must not be bypassable). An *unknown*
credential (e.g. after a server restore) is replaced by a new automatic enrollment
only after 3 rejections over at least 10 minutes.

**Existing agents:** rows created earlier keep `enrollmentMethod = LEGACY` or
`TOKEN` and their current credentials; no re-enrollment is required.

## Hardware-based Device Identity (2026-12-31)

- **Primary identifier:** normalized BIOS serial from `Win32_BIOS.SerialNumber` (uppercase, whitespace/NUL stripped; placeholder/generic/malformed values rejected).
- **Secondary identifier:** physical network-adapter MACs (all Up physical adapters; excludes virtual/VMware/VirtualBox/Hyper-V/vEthernet/VPN/tunnel/loopback/PPPoE/Bluetooth adapters and multicast/broadcast/zero/locally-administered/randomized MACs). Multiple adapters supported; values normalized to lower-case colon notation and deduplicated/sorted.
- **Explicitly excluded:** baseboard serial, SMBIOS UUID, `computerName` (inventory property only), `installId` (Agent installation identity only).
- **Payload:** enrollment, heartbeat and inventory-scan include optional `biosSerial` and `physicalMacAddresses` alongside the existing `macAddresses` (now the same physical list). Older Agents omitting these fields remain compatible; the backend falls back to `snapshot.computerSerialNumber` and `macAddresses`.
- **Backend outcome:** unique BIOS or unambiguous MAC match reuses the existing Device even with a new `installId`; conflicts/duplicates/missing identifiers enroll the Agent as `PENDING_IDENTITY_RESOLUTION` (credential issued, heartbeats accepted, no Device/TrackedAsset created, no scans requested). The first authenticated heartbeat records `identityProofAt`, which an administrator must have before resolving manually via `/agents/pending-identities`.
- **Upgrade preservation:** `install-id` and `credential.bin` live in `%ProgramData%\ITAM\WindowsAgent` and are not MSI components; WiX MajorUpgrade replaces program files only. This change did not add any RemoveFile/cleanup action. Reinstall/format generates a new `installId`, but the backend re-associates it using the hardware identity workflow.
- **Minimum version for hardware identity payload:** the first published MSI built from this change (`AgentVersion` default in csproj is `1.0.2`; verify the actual published version before rollout). Older installed versions keep working with legacy field fallback, but cannot benefit from physical-MAC-only identification until upgraded. **Not verified on Windows runtime in this task.**

## Authentication

- Non-enroll calls use `Authorization: Bearer <secret>` → `WindowsAgentGuard` SHA-256 lookup; disabled/deleted/revoked agents are rejected before the handler runs.
- Rejections carry a machine-readable `code` so the Agent can distinguish an administrative decision from a server/transport problem: `AGENT_CREDENTIAL_MISSING`, `AGENT_CREDENTIAL_INVALID`, `AGENT_DISABLED`, `AGENT_DELETED`, `AGENT_CREDENTIAL_REVOKED` (2026-12-31).
- Server URL must be HTTPS (HTTP only for loopback), no query/fragment; certificate validation is not disabled in code.
- The MSI can install the server’s public certificate into the Local Computer Trusted Root store.

## Credential lifecycle (rotation, revocation, recovery — 2026-12-31)

- **Storage:** `%ProgramData%\ITAM\WindowsAgent\credential.bin`, DPAPI `CurrentUser` (SYSTEM profile) with entropy `ITAM.WindowsAgent.v1`. Writes are atomic (temp file + move). `LocalMachine` scope is deliberately **not** used: any interactive user could decrypt a machine-scoped blob.
- **ACL hardening (best effort):** the state directory is restricted to SYSTEM + Administrators (inheritance removed); `HKLM\SOFTWARE\ITAM\WindowsAgent` grants SYSTEM/Administrators full control and Users read-only (the tray only reads `ServerUrl`). Applied by `AgentConfiguration.HardenStorage()` on every service start; failures are ignored.
- **Rotation (no reinstall):** an administrator opens a 24 h window (`POST /agent-management/:id/credential/rotation`, `agents.manage` + management password). The Agent generates a new 32-byte secret, stages it in `credential.bin.next`, submits it with its **current** credential to `POST /windows-agent/credential/rotate`, and promotes it only after the server confirms. The server keeps only the SHA-256 hash and swaps it with a compare-and-swap, so concurrent submissions cannot both win and the old secret stops working immediately. A staged blob left by an interrupted rotation is completed on the next start (verified through `GET /windows-agent/credential/status`).
- **Revocation:** `POST /agent-management/:id/credential/revoke` sets `credentialRevokedAt`; the Agent receives `401 AGENT_CREDENTIAL_REVOKED`, **keeps** its stored credential, stops authenticating and retries every 15 minutes. Agent row, Device link and history are preserved.
- **Recovery after revocation:** the device does **not** recover itself (automatic enrollment must never bypass a revocation). Reusing the same Install ID returns `409` without modifying the revoked row. An administrator either re-enables the Agent (`PATCH /agent-management/:id/enabled`) — the stored credential then works again immediately — or deletes the row and resets the device's local state (see the troubleshooting section) so it enrolls as a new Agent. A new Install ID matching a Device still associated with any Agent row is routed to `PENDING_IDENTITY_RESOLUTION`; it cannot automatically revive the revoked row or take over that Device.
- **Failure handling:** a `401` never deletes the credential on the first attempt. An *unknown* credential (`AGENT_CREDENTIAL_INVALID`) is replaced by a fresh automatic enrollment only after 3 rejections spanning ≥10 minutes; `AGENT_DELETED`, `AGENT_DISABLED` and `AGENT_CREDENTIAL_REVOKED` keep the credential and back off 15 minutes (an administrative state is never undone by the Agent); transport/5xx failures back off exponentially (2/4/8/15 min) and never touch the credential.

## Troubleshooting — "the Agent is installed and running but nothing appears in ITAM"

Verified diagnosis path (2027-01-01: this exact symptom was caused by a stale local
credential for a **deleted** Agent row).

1. **Did the server see the device at all?**
   - `docker logs itam_proxy | grep windows-agent`: `POST /enroll` → `200/201` means it enrolled; `POST /heartbeat` → `401` means it holds an unusable credential; **no** agent requests means a network/TLS/`ServerUrl` problem (the Agent never disables certificate validation, so an untrusted certificate stops it before any request is sent).
   - SQL: `select "computerName","identityStatus","isDeleted","credentialRevokedAt","lastSeenAt" from "WindowsAgent" order by "createdAt" desc limit 5;`
2. **Interpret the `401` code** (returned in the JSON `code` field): `AGENT_CREDENTIAL_INVALID` = the server does not know this credential (self-heals after 3 rejections over ≥10 min); `AGENT_DELETED` / `AGENT_DISABLED` / `AGENT_CREDENTIAL_REVOKED` = administrative state, the Agent keeps the credential and **never** re-enrols by itself.
3. **Reset the device's local state** (as an administrator). The MSI does **not** own `credential.bin` / `install-id`, so uninstall, repair and reinstall never clear them:
   ```powershell
   Stop-Service "ITAM Windows Agent" -Force
   Remove-Item "$env:ProgramData\ITAM\WindowsAgent\credential.bin" `
               "$env:ProgramData\ITAM\WindowsAgent\credential.bin.next" `
               "$env:ProgramData\ITAM\WindowsAgent\install-id" -Force -ErrorAction SilentlyContinue
   Start-Service "ITAM Windows Agent"
   ```
4. Within about a minute the Agent posts `POST /api/v1/windows-agent/enroll` and a new row appears in `/agents`. If the hardware identity is ambiguous or already claimed it lands in `/agents/pending-identities` (`PENDING_IDENTITY_RESOLUTION`, permission `agents.identity.resolve`) instead.
5. **Alternative without touching the device:** have an administrator restore the deleted/disabled row (there is currently no "restore agent" UI; it is a database action, so it needs explicit approval and a backup).

## Central configuration (no reinstall — 2026-12-31)

- `POST /agent-management/:id/server-url` queues a server-address migration for one Agent (bare HTTPS origin only). The heartbeat returns `pendingServerUrl`; the Agent stores `ServerUrlPrevious` + the new `ServerUrl` and continues against the new origin.
- If the new origin is unreachable 5 times in a row the Agent **reverts** to the previous origin, records `ServerUrlRejected`, and reports it; the server clears the queued migration and audits `AGENT_SERVER_URL_MIGRATION_REVERTED` (an acknowledged migration is audited as `..._APPLIED`).
- Other settings (heartbeat interval, update window) are **not** remotely configurable — a known limitation.

## Heartbeat and scans

- Heartbeat every **1 minute**: identity only (computer, logged-in user, domain, OS, MACs, IPs). Online = last heartbeat within 5 minutes.
- Heartbeat response may include an approved update and/or `scanRequest: true` → Agent posts the full snapshot to `POST /windows-agent/inventory-scan`.
- Full inventory is sent at enrollment and on-demand only. Failure reports go to `POST /windows-agent/inventory-scan/failure`; update progress to `POST /windows-agent/update-status`.

## Inventory collection (`DeviceInventoryCollector.cs`)

- Identity: `Win32_ComputerSystem`, active non-loopback/non-tunnel adapters (MAC/IP), OS registry keys.
- Full snapshot: manufacturer/model, BIOS serial, CPU, motherboard, RAM, physical disks with their logical volumes, form factor, machine-wide installed software from registry uninstall keys (64/32-bit views). Invalid placeholder serials are filtered.
- **Limits (verified):** many WMI queries per full scan, no explicit per-query timeout; snapshot built in memory. See M-09.

### Physical storage inventory (2027-01-01, `PhysicalStorageClassifier.cs`)

- **Sources (documented only):** `MSFT_Disk` (the OS's concept of a disk), `MSFT_DiskToPartition` + `MSFT_PartitionToVolume` (documented association classes) and `MSFT_PhysicalDisk` (a subsystem drive/spindle), all from `root\Microsoft\Windows\Storage` (Windows 8 / Server 2012 or later, per Microsoft docs). `Win32_DiskDrive` / `Win32_LogicalDisk` with `Win32_DiskDriveToDiskPartition` / `Win32_LogicalDiskToPartition` are the fallback for hosts without the Storage namespace.
- **Physical/OS identity:** both classes derive from `MSFT_StorageObject`. A merge is allowed only when their non-empty `UniqueId` values match exactly and that value occurs once in each query result. Microsoft documents `UniqueId` as the identity of the same logical storage object across provider views; `ObjectId` can differ across paths. Disk number, capacity, model, bus type, RAID, or virtualization is never used as a substitute. Missing, duplicate, or unmatched IDs preserve the OS and physical observations separately; OS rows retain OS-derived capacity and no physical identity is copied. The legacy Win32 fallback does not claim a cross-class physical correlation.
- **Technology (`type`):** `MSFT_PhysicalDisk.MediaType` (`3` = HDD, `4` = SSD) → `HDD` | `SSD`. Anything else (including `Win32_DiskDrive.MediaType = "Fixed hard disk media"`, which SSDs also report, and virtual/SCM media) → `UNKNOWN`. There is **no HDD default** and the model name is never used.
- **Interface (`storageInterface`):** `MSFT_PhysicalDisk.BusType` (`17` NVMe, `11` SATA, `10` SAS, `7` USB, `1` SCSI) → `NVME` | `SATA` | `SAS` | `USB` | `SCSI`; other known bus types → `OTHER`; **BusType `0` (documented "the bus type is unknown") → `UNKNOWN`**, and only then may a reliable USB signal from `Win32_DiskDrive.InterfaceType` fill the value. A known non-USB bus is never overridden by fallback evidence.
- **Form factor (`formFactor`):** reported as `UNKNOWN`. The Windows storage APIs used here do not expose a per-disk form factor (M.2 vs 2.5"/3.5" vs add-in card), so M.2 is never inferred from NVMe, from an SSD, or from a model name. The classifier accepts a form factor only when a trustworthy hardware property supplies one (none is used today).
- **Capacity (audit finding 4):** every row records `capacitySource` = `PHYSICAL_DEVICE` | `OS_DISK` | `UNKNOWN`. `physicalCapacityBytes` is the exact `MSFT_PhysicalDisk.Size` byte count and is sent **only** for a confirmed physical device; an OS/RAID/virtual capacity stays in the legacy binary-gibibyte field and is never presented as a manufacturer capacity. No partition/volume size is ever used.
- **Volumes (audit finding 5):** volumes are discovered through the documented associations. Identity prefers `UniqueId`, then a normalized drive letter (for legacy/provider views), then `ObjectId` and a query-path fallback. This prevents a volume such as `C:` from being emitted once from `MSFT_Volume` and again when reached through a partition merely because provider paths supplied different `ObjectId` values. If views with the same identity disagree on drive letter or capacity, the volume remains unassociated and the snapshot becomes `PARTIAL`. A volume claimed by multiple OS disks becomes one **AMBIGUOUS** device-level record; an unclaimed volume is **UNASSOCIATED**. The UI also prevents a device-level row with stale `LINKED` status from appearing linked when no disk is present. The current one-to-many model (`StorageVolume.diskDriveId`) cannot represent a volume spanning several disks — see `KNOWN_ISSUES.md` for the recommended minimum model change.
- **Completeness:** the snapshot carries `storageCollectionStatus` = `COMPLETE` | `PARTIAL` | `FAILED` plus machine-readable `storageCollectionIssues`. `COMPLETE` requires every required query and association to succeed and every enumerated OS disk to have a valid identifier; an empty disk list from a successful query is legitimately complete. Missing/invalid disk numbers, missing stable volume identity, conflicting volume identity metadata, or failed physical-disk/volume/association queries make it `PARTIAL`; a failed disk enumeration makes it `FAILED`. Unexpected storage exceptions are logged and converted to a failed storage result so later inventory sections can still be collected. The server replaces stored storage rows only for `COMPLETE` snapshots.
- **Unknown free space:** a volume whose free space was not reported keeps `freeBytes = null`; the legacy per-disk aggregate is `null` unless at least one linked volume exists and every linked volume reported free space. Unknown is never converted to 0.
- **Resilience:** every WMI query is individually guarded and reports success/failure, so a missing namespace (Windows 7/Server 2008) yields `PARTIAL` with `UNKNOWN` technology instead of a failed scan or an empty authoritative inventory.
- **Reason for `SELECT *`:** the Storage classes are queried with `SELECT *` because the documented property sets differ between Windows builds; naming an absent property would fail the whole query.
- **Rule checks (no test framework):** `agent/ITAM.StorageRules.Checks` compiles the production storage and update-scheduling rules into a dependency-free console project. It checks canonical volume identity, exact one-to-one `UniqueId` correlation, ambiguous/missing identity, conflict handling, and stable hourly update-check phases, in addition to the classification rules (`dotnet run --project agent/ITAM.StorageRules.Checks`). It runs on any OS and is not wired into CI.
- **Not verified:** rule checks and source/build checks do not replace real Windows verification. Real `MSFT_Disk`/`MSFT_PhysicalDisk` values, HDD/SATA SSD/NVMe/RAID/Storage Spaces/virtual/USB behavior, older Windows fallback behavior, and preservation of prior inventory through live ingestion remain **Not verified** until exercised on Windows hardware and an integration environment.

## Configuration

- Registry `HKLM\SOFTWARE\ITAM\WindowsAgent`: `ServerUrl`, `InstallId`, `ServerUrlPrevious`/`ServerUrlRejected` during a migration. Any legacy `EnrollmentToken` value is deleted by the Agent at startup.
- Files under `%ProgramData%\ITAM\WindowsAgent\`: `install-id` (not secret), `credential.bin` (DPAPI), `updates\` (MSIs + installer logs).
- Server URL set at MSI build/install (`SERVER_URL`) or via elevated `Change-ITAMAgentServer.ps1` (validates the management password against the current server first).
- No enrollment token exists. `Install-ITAMAgent-Gpo.ps1` only needs `-ServerUrl`; the MSI only needs `SERVER_URL` (defaulted at build time).
- Release public key: `agent-update-public.pem` beside the executable; publish build fails without `AgentUpdatePublicKeyFile`.
- Server `AGENT_UPDATE_PUBLIC_KEY` accepts either an RSA public PEM or its base64-encoded representation; base64-encoded RSA SubjectPublicKeyInfo (SPKI) DER is also accepted. Private keys are rejected. The documented setup command emits base64-encoded PEM and remains the recommended configuration.

## Updates and digital signatures

1. Admin uploads MSI (≤200MB) + Base64 detached RSA/SHA-256 signature + configuration password.
2. Server parses the configured RSA public key, then verifies the signature with `AGENT_UPDATE_PUBLIC_KEY`; a malformed key reports a configuration error, while a valid key with a non-matching MSI/signature reports signature verification failure. The server **rejects any version that is not strictly newer than the latest published release** (no downgrade publishing), stores the file in `AGENT_RELEASES_DIR`, persists hash/signature/metadata and targets (all enabled or selected agents).
3. Agent checks at startup, then automatically every hour without requiring a tray-button press. The recurring check is assigned a stable per-device phase within the hour (SHA-256 of the machine name), spreading fleet requests without increasing their frequency; tray/admin requests can still trigger an immediate check. A newer release is scheduled after a random **0–60 min** download rollout delay, then downloaded from `GET .../releases/:version/package` with `X-Agent-SHA256` + `X-Agent-Signature` headers. A paused Agent (per-device rollout pause) receives `updateStatus: "PAUSED"` and does nothing.
4. Agent verifies SHA-256 (fixed-time) **and** RSA PKCS#1/SHA-256 with the embedded public key **before** executing; it also refuses any version that is not newer than the running build. Only then writes the MSI and launches `msiexec /i /qn /norestart`.
5. Statuses: `AVAILABLE → DOWNLOADING → VERIFYING → INSTALLING → CURRENT/FAILED`. Success is confirmed only when the new version heartbeats. Targeted releases need per-device admin approval (documented workflow; approval fields exist in `WindowsAgentReleaseTarget`).
6. **Interruption recovery (2026-12-31):** an `update-state.json` marker is written before `msiexec` starts. On the next service start the Agent compares the marker with the running build: equal → report `CURRENT`; different (MSI rolled back) → report `FAILED` with the installer-log path, and remember the failed version for **24 h** so it is not retried hourly.
7. **Rollout control (2026-12-31):** `POST /agent-management/:id/update-paused` pauses/resumes one device without disabling it; `POST /agent-management/:id/update-check` forces an immediate check on the next heartbeat.

**Signing-key warning (C-01, Critical, Open):** `agent/agent-release-private.pem` exists locally (mode 600 after hardening) and was previously added in multiple Git commits before deletion. Treat the key as exposed until rotation + trust migration completes. Deleting the file does not clean history. CI Agent builds use only a **public** key variable and reject private-key material. Never copy the private key into Git, CI, or docs.

## Tray app and named pipes

- Tray refreshes every 30s: service state, read-only server URL, HTTPS reachability, latest warning/error, assembly version; “Search for updates” signals the service.
- Exit: tray password → pipe → service → `POST /windows-agent/configuration/authorize-exit` → service exits only on server authorization. Listener throttles: exit min 5s interval/10s timeout; update min 30s/5s timeout.
- Pipe ACLs currently grant SYSTEM + Administrators full control and Authenticated Users read/write — finding M-10.

## Backend communication summary

| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /windows-agent/enroll` | **Public, no secret** (automatic enrollment; rate limited, kill switch, identity resolution) | Create/restore agent + first snapshot; unique credential returned once |
| `POST /windows-agent/heartbeat` | Bearer | Identity/status; returns update/scan requests, `credentialRotation`, `updateCheckRequested`, `pendingServerUrl` |
| `POST /windows-agent/credential/rotate` | Bearer | Adopt a new agent-generated credential inside an open rotation window |
| `GET /windows-agent/credential/status` | Bearer | Authenticated credential probe (metadata only) |
| `POST /windows-agent/inventory-scan` | Bearer | Full snapshot |
| `POST /windows-agent/inventory-scan/failure` | Bearer | Scan failure |
| `POST /windows-agent/update-status` | Bearer | Update progress |
| `GET /windows-agent/releases/latest` | Bearer | Applicable release metadata (`PAUSED` for paused Agents) |
| `GET /windows-agent/releases/:version/package` | Bearer | MSI stream + hash/signature headers |
| `POST /windows-agent/configuration/authorize[-exit]` | Public + config password | Server-change / exit authorization |
| `/agent-management/*` | Session ADMIN/SUPER_ADMIN (+ config password) | Admin list/analytics, enable/delete, releases, credential rotation/revocation, rollout pause, forced check, server address |

## Known issues / planned improvements

- C-02 is an approved tokenless public HTTPS design, not a Critical vulnerability solely because the endpoint is public. Abuse and resource-exhaustion risks remain. Enrollment rate limiting and body caps exist in source; their deployed effect, live TLS/SAN/trust, and MSI/GPO enrollment on real Windows hardware are **Not Verified**. Fresh installs matching a Device with any existing Agent association now require administrator identity resolution; focused service tests and backend type-check passed. C-01 signing-key rotation remains **Not Verified**.
- M-09: whole-MSI in-memory download; WMI without explicit timeouts → stream-to-file verification, bounded collection.
- M-10: DPAPI `CurrentUser` under `LocalSystem` (kept intentionally), **credential-file/registry ACLs now written by the Agent (best effort, unverified at runtime)**, broad pipe ACLs remain → pipe narrowing still open.
- Authenticode MSI signing is recommended in existing docs but **not verified** as implemented.
- MSI semantics (2026-12-31): the `ENROLLMENT_TOKEN` property was removed — one MSI works for every device. `credential.bin`/`install-id` are not MSI components, so upgrades/repairs never delete them and never re-enroll an enrolled Agent. Service protection (DACL, recovery, ACLs) is applied by the service itself on every start (see `AGENT_SERVICE_PROTECTION_DESIGN.md`).
- GPO (2026-12-31): idempotent (installed + enrolled → no action) and it can now provision a token to an installed-but-unenrolled host (writes the registry value and restarts the service) without reinstalling. Updates never depend on GPO. **Not executed on Windows.**
