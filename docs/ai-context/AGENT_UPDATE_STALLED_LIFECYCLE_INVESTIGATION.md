# Windows Agent Update Stalled at Device Check-in — Investigation

**Date:** 2027-01-01  
**Mode:** Investigation only. No update, target, job, key, configuration, or production data was changed.  
**Reported device:** `STL-IT02`  
**Reported versions:** installed Agent `5.3.0`, published release `5.5.0`, Agent Update Status target `3.1.0`.

## Executive conclusion

The two screens do not show the same version field:

- **Agent Update Status** reads `WindowsAgent.updateTargetVersion`, `updateStatus`, `updateMessage`, and `updateStatusAt` — the last update state persisted for that Agent.
- **Device Installation Status** loads the latest published release and compares it with `WindowsAgent.agentVersion` and the stored update target. It returns **“Waiting for device check-in”** specifically when the device is targeted, still runs an older version, and `updateTargetVersion !== latestRelease.version`.

Therefore, the `3.1.0` versus `5.5.0` discrepancy is source-backed as a **difference between a stored per-Agent status and the current release record**, not by itself proof of a cache defect or of 5.5.0 delivery. A one-minute heartbeat updates `lastSeenAt`; update discovery runs at startup, hourly, or after an administrator-requested check. The UI's ten-second refresh only reloads backend data and does **not** make the Agent poll for a release.

The source and the reported UI state do **not** establish the last update-lifecycle stage reached by `STL-IT02`. The only recent device activity shown is a last-seen/heartbeat timestamp. There is no durable update-job row: release targets and Agent status are stored separately. Production records, Agent logs, MSI install logs, the active release's target/approval fields, and server logs are needed to distinguish “not polled/not started” from a later delivery or reporting failure.

## Root-cause assessment (ranked)

1. **Confirmed explanation for the version mismatch:** the screens use different data sources as described above. A stored target can remain `3.1.0` after a newer release exists.
2. **Most likely lifecycle explanations, not distinguishable from the supplied status alone:**
   - If 5.5.0 is a **target-all** release, the Agent may not yet have reached its next hourly release check. Heartbeats and frontend refreshes do not count as release checks.
   - If it is a **targeted** release and the target has not been approved, the UI says “Waiting for manual update approval”; after approval but before `startTargetedUpdate()`, it can say “Waiting for device check-in.” Until started, the Agent release endpoint returns `WAITING`; the Agent deliberately does not report that response as a new update status.
3. **Possible later failure:** the 5.3.0 Agent may not trust the public key used to sign 5.5.0. If it downloads the package and reports failure, the normal source path reports `FAILED`; the current “waiting” label does not prove that signature verification was attempted.
4. **Possible record-selection edge case:** the Agent/latest-release service orders only by `publishedAt`, whereas release listing uses `publishedAt` then `id`. Equal publication timestamps can make list ordering less deterministic. This is not established as the cause of the reported values; the two screens in question obtain their “latest release” through the same `latestRelease()` method.
5. **Activity gap is independently confirmed in source:** important lifecycle stages do not create audit events, while other stages create only coarse status-change events. Missing report rows therefore cannot be treated as evidence that an action did not occur.

## Screen data and status semantics

| Surface | Source and behavior | Consequence |
|---|---|---|
| Agent Update Status in `SystemLogs.tsx` | `logsApi.agentUpdates()` returns `agentVersion`, `updateTargetVersion`, `updateStatus`, `updateMessage`, and `updateStatusAt` from `WindowsAgent`. The overview reloads every 10 seconds. | “Target 3.1.0 / Already running 5.3.0” is a persisted Agent status report, not a live comparison to the currently published release. |
| Device Installation Status in `WindowsAgentUpdates.tsx` | Separately fetches `latestRelease()` and the Agent list every 10 seconds; `deploymentStatus()` compares the installed version, release target/approval, and persisted `updateTargetVersion`. | The “Waiting for device check-in” label is a frontend-derived state, not evidence that a package/job was delivered. |
| `latestRelease()` | Both the Agent route and management route call `WindowsAgentService.latestRelease()`, which selects the latest release by `publishedAt desc`. | A fresh admin page response and a fresh Agent response refer to the same selection logic, subject to the tie-order caveat above and release target rules. |
| “Installed and running” | The frontend considers an Agent successful when `agentVersion >= release.version` using version comparison. | This is based on the reported running Agent version, not an upload or job-creation acknowledgement. |
| `WAITING` | Returned by `latestRelease(agentId)` for an unapproved targeted release or a targeted release not yet started. It is not a persisted `WindowsAgent.updateStatus` value. | The Agent check path returns without overwriting its prior status, so an older target/message can remain on the other screen. |
| `COMPLETED` / `PENDING` | Not part of the persisted Agent status DTO's status list. UI labels such as “Installed and running” and “Waiting for device check-in” are derived states. | Do not interpret these UI labels as durable job-state transitions. |

`startTargetedUpdate()` sets `updateStatus = AVAILABLE`, `updateTargetVersion = version`, and an administrator-authorized message; it also sets `approvedAt` if needed. For target-all releases, the Agent obtains a package only after its release check finds that the version is newer. A last-seen heartbeat alone does neither action.

## Lifecycle trace and evidence boundary

| Stage | Source path / state transition | Finding for `STL-IT02` |
|---|---|---|
| MSI upload, validation, and signature check | `WindowsAgentService.publishRelease()`: validates release version, MSI type/size, RSA public-key format, and detached signature; computes SHA-256. | The displayed 5.5.0 release suggests the management UI received a release record, but this investigation did not query production or prove which artifact/key was used. |
| Release publication | `publishRelease()` writes the MSI and creates `WindowsAgentRelease`. | No dedicated publish/upload event is written to `ApplicationLog`. |
| Targeting | Release has `targetAll` or `WindowsAgentReleaseTarget` entries; targeted entries have `approvedAt`. | Actual production target mode and STL-IT02 approval are **Not Verified**. |
| Update job / assignment | No separate durable update-job entity is used in this path. Targeting is in release-target records; current per-Agent progress is in `WindowsAgent` status fields. `startTargetedUpdate()` writes `AVAILABLE` for a targeted release. | No job row or queue record was available to prove creation/delivery. |
| Agent check cadence | `AgentWorker.ExecuteAsync()` checks at startup, then every hour; an admin request sets a directive consumed on the next heartbeat. Heartbeat interval is one minute. | The reported recent heartbeat does not prove a release check. UI refresh is not an Agent command. |
| Release polling and eligibility | Agent calls `GET releases/latest`. It returns for `WAITING`/`PAUSED`; if no newer release applies, Agent reports `CURRENT`; otherwise it reports `AVAILABLE` and schedules a randomized rollout delay up to one hour. | No Agent/server request logs or status timestamp evidence were supplied for a 5.5.0 poll. |
| Artifact download | After scheduled update, Agent reports `DOWNLOADING`, then requests `releases/:version/package`; backend restricts a targeted package to approved targets. | No download event is persisted by this path; successful or attempted download is **Not Verified**. |
| Hash/signature verification | Agent reports `VERIFYING`, checks SHA-256, loads `agent-update-public.pem`, then verifies RSA/SHA-256. | No device log or verification result is available. If this path reports failure successfully, backend status is expected to become `FAILED`. |
| Installer start | Agent reports `INSTALLING`, writes an update marker, starts `msiexec /i ... /qn /norestart`, then exits so Windows Installer can replace the service. | No MSI log or local marker evidence is available. |
| New-version check-in / completion | On restart, marker recovery reports `CURRENT` on success or `FAILED` after rollback. Backend heartbeat confirms success only when prior status is `INSTALLING` and heartbeat version equals `updateTargetVersion`; it records failure after the 15-minute install timeout if the old version remains. | The supplied last-seen time is not a reported 5.5.0 heartbeat. Whether a 5.5.0 heartbeat occurred is **Not Verified**. |
| Stale/terminal status handling | `latestRelease()` and `listAgents()` can mark an `INSTALLING` state failed after timeout; `listAgents()` does this while servicing that endpoint. The Agent suppresses automatic retry after a recorded failure for its configured retry window. | No production status transition or stale-state query was performed. There is no general server timeout for every nonterminal status. |

**Last stage supportable from the report:** a recent heartbeat/last-seen value is displayed. The exact last update stage is **undetermined**. “Waiting for device check-in” means only that the persisted target does not equal the displayed latest release; it does not prove the device failed to check in, that an update job was created, or that delivery began.

## Activity & Audit Report Center

### Persisted events

`LogsService.agentUpdateEvent()` writes an `ApplicationLog` row with source `BACKEND`, endpoint `"Agent update"`, category `"AGENT_UPDATE"` in JSON details, agent ID, computer name, status, target version, and message. It is called for:

- Agent-reported status changes through `reportUpdateStatus()` (including `AVAILABLE`, `DOWNLOADING`, `VERIFYING`, `INSTALLING`, and `FAILED`, when the values change).
- Backend-detected install success/failure on heartbeat.
- Backend-detected stale `INSTALLING` failure.

`requestUpdateCheck()` writes a separate `LogsService.audit()` record with category `"AGENT_UPDATE_CHECK_REQUEST"` and actor ID. It does not use the `"Agent update"` endpoint.

### Missing event generation

The inspected source does not write dedicated events for MSI upload/publication, target assignment, update-job creation (there is no job row in this flow), heartbeat delivery of the update directive, package download, successful/failed package hash or signature verification as its own event, or installer process start. Some failures may appear later as a generic Agent `FAILED` status if its report reaches the backend.

### Report visibility

- The Activity tab renders `SystemLogs`; the `AGENT_UPDATES` filter selects `source=BACKEND` and `endpoint="Agent update"`. It does not filter JSON `details.category`.
- Therefore status events created by `agentUpdateEvent()` are queryable in that filter, subject to user scope, date filters, and pagination.
- The separately audited `AGENT_UPDATE_CHECK_REQUEST` uses a null endpoint and is not included in the `AGENT_UPDATES` filter (though it may appear in “All logs”).
- The overview on `ReportsCenter.tsx` requests only the latest six activity rows. Other activity can displace an Agent event from that small overview; the Activity tab is the appropriate full-list view.
- The Activity tab is gated in the frontend by `reports.activity.view`; the logs endpoint additionally requires `reports.view`, `reports.activity.view`, and `logs.view`, and `LogsService` checks `logs.view` (except SUPER_ADMIN). If a user's effective grants do not include all required keys, the tab can render while its request is denied. Current user grants were not queried.
- Machine status events have no `userId`; `agentId` and `computerName` are in JSON details and the message. Administrator check-request audit rows have the actor `userId` and the target IDs in details. The frontend `LogEntry` type/rendering does not expose structured details as separate columns.
- The logs API and report UI do not provide evidence that absent lifecycle events were generated and then hidden. For several lifecycle stages, the current source simply does not generate an event.

**Conclusion:** missing activity is partly a generation gap, not just a report filter issue. No production `ApplicationLog` rows were queried, so the exact reason for the reported device's missing events is **Not Verified**.

## Signing-key compatibility

- Server publication verifies the detached signature using `AGENT_UPDATE_PUBLIC_KEY`; the Agent independently reads `agent-update-public.pem` beside its executable and verifies the downloaded MSI before running it.
- The Agent 5.3.0 can install 5.5.0 only if its embedded/installed public key corresponds to the key that signed 5.5.0 and used by the server to accept it.
- The current source establishes this two-sided trust design, not the public key/fingerprint in the deployed 5.3.0 installation or the active production backend setting.
- Repository security documentation records a historical signing-key exposure as unresolved (C-01). No signing key, signature, server configuration, or device file was read or changed in this investigation. Rotation and deployed key alignment remain **Not Verified**.
- The earlier upload-side error “The configured signing key or detached signature is invalid” is a publication-time server validation failure. It is distinct from an old Agent rejecting a downloaded MSI during its own verification. A successful 5.5.0 publication alone would not prove old-Agent compatibility.

## Required production checks (read-only first)

For `STL-IT02`, collect a consistent timestamped snapshot before changing targets or requesting an update:

1. From the management API/database, record the release row for 5.5.0 (`publishedAt`, `targetAll`, target IDs and `approvedAt`) and confirm the exact current latest-release API response.
2. Record the Agent row (`agentVersion`, `lastSeenAt`, `updateStatus`, `updateTargetVersion`, `updateMessage`, `updateStatusAt`, `updatePaused`, and any `updateCheckRequestedAt`). Do not share credentials or secret/key material.
3. Read existing `ApplicationLog` rows for `STL-IT02`/agent ID, including source, endpoint, message, JSON category, and timestamp. Distinguish an absent event from a filtered event.
4. Check server access logs for authenticated Agent requests to `releases/latest`, `releases/5.5.0/package`, and `update-status`, with HTTP status and time; do not infer delivery from an admin-side release record.
5. On the device, collect Agent service logs and the existing `C:\\ProgramData\\ITAM\\WindowsAgent\\updates\\install-5.5.0.log` if present, plus installed Agent file/version and update marker/failure marker metadata. Do not delete/reset those files.
6. Compare the public-key fingerprints only through an approved, non-secret procedure between the Agent's `agent-update-public.pem` and the matching configured public key. Never expose the private key. Use existing evidence before any forced check, retry, target change, or reinstall.
7. Preserve a redacted evidence bundle and correlate timestamps/time zones. No production evidence was obtained in this source-only investigation.

## Exact source locations that would need a later approved change

No code change is approved or implemented by this report. If the owner approves remediation after the production evidence is collected, likely change points are:

1. `frontend/src/pages/WindowsAgentUpdates.tsx` — make derived/waiting status and last Agent update state visibly distinguishable; retain existing data and actions.
2. `backend/src/modules/windows-agent/windows-agent.service.ts` — stabilize latest-release ordering consistently; add lifecycle events at publish/start/download delivery points only with a defined event contract; preserve the existing targeting/approval gate.
3. `backend/src/modules/logs/logs.service.ts` and `backend/src/modules/logs/dto/log-query.dto.ts` — support querying/reporting relevant event categories if required; preserve existing permission scope.
4. `agent/ITAM.WindowsAgent/AgentWorker.cs` — add explicit check/package/verification/install diagnostics only after defining the server event contract; preserve the current signing verification and update protocol.
5. Add targeted tests for release/source mismatch and tie ordering, target-all vs targeted/manual approval, poll scheduling vs UI refresh, event generation and report filtering, status-to-new-heartbeat success, status-report failures, stale states, and old-Agent/public-key compatibility.

## Recommended remediation order

1. **Read-only evidence first:** establish target mode/approval, exact Agent row and timestamps, request logs, `ApplicationLog`, and existing device logs. Do not start/force/reset anything during this investigation.
2. **Classify the last proven stage:** no poll, waiting for targeted approval/start, package request rejected, hash/signature failure, installer/rollback failure, or missing status report.
3. **Confirm trust compatibility** without touching or exposing private-key material. If key mismatch is demonstrated, stop before retrying and obtain explicit owner approval for a compatible trust migration.
4. **Approve a focused implementation** for the proven issue and incomplete audit coverage; retain current permission/targeting behavior unless separately approved.
5. Run focused backend, frontend helper/component, and Agent tests; then type-check/build as applicable. Separately validate on real Windows devices. No MSI build/sign/release is part of this investigation.

## Verification and limitations

| Verification type | Result |
|---|---|
| Source-level review | Completed against the current working tree for the screen mappings, release selection/target rules, Agent polling/install flow, update status transitions, and log generation/query path. |
| Existing targeted backend test | `cd backend && ./node_modules/.bin/jest src/modules/windows-agent/windows-agent.service.spec.ts --runInBand` — **1 suite passed, 40 tests passed**. This uses test mocks; it does not query production or prove device behavior. |
| Initial test invocation | `npx jest ...` from repository root failed because there is no root Jest config; the correct backend-local invocation above then passed. No project dependency manifest was changed. |
| Additional tests / build | Not run. This was an investigation-only task and no implementation was made. |
| Database/migration verification | Not run; no production DB query and no migration command. No schema change is proposed by this report. |
| Real Windows/hardware verification | Not run. No Windows host, Agent 5.3.0 trust file, MSI, service log, or installer log was inspected. |
| Deployment verification | Not run. No deployment, container rebuild, signing, release publication, or production configuration change. |

## Remaining risks and decisions

- **Root cause at the device/job level:** **Not Verified** until read-only production/device evidence is collected. The UI message alone cannot prove delivery or identify the failure stage.
- **Release targeting and approval:** production values are **Not Verified**.
- **Agent polling time and last status report:** **Not Verified**.
- **5.3.0 vs 5.5.0 signing trust compatibility and C-01 key rotation:** **Not Verified**.
- **Activity rows/filter visibility in production:** **Not Verified**; source confirms coverage gaps and the current endpoint-based filter semantics.
- No migration is required for the source observations or report. A future dedicated update-job ledger would require a separately approved schema design/migration; it is not proposed here.
- No business behavior, route, permission, API contract, release assignment, update target, key, or production state was changed.
- **Stop point:** investigation report complete. Wait for explicit approval before implementing any fix or performing update-affecting actions.
