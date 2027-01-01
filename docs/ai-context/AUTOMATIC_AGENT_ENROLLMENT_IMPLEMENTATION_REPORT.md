# Automatic Agent Enrollment — Implementation Report

Date: 2026-12-31. Branch: `devolp`. **Nothing committed, pushed or deployed.**
**Historical implementation-task snapshot.** "No migration was applied" describes
that task only; current local/staging/production migration state is **Not
Verified** (the 2027-01-01 status check could not connect because `DATABASE_URL`
was unavailable). No key, certificate or secret was read, generated or modified
in that task.

Current source details and the 2027-01-01 anti-takeover correction are documented
in [`AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`](./AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md)
and [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md).

## 1. Summary

| Item | Before | After |
|---|---|---|
| MSI per device | one per device (unique token) | **one MSI for the whole fleet** |
| Enrollment secret | administrator-issued one-time token, SHA-256 stored | **none** (server issues only the device credential) |
| Enrollment credential | random 32-byte secret per device | unchanged (server-generated, hash-only storage) |
| Abuse protection | token possession | Nginx + application rate limits, body limit, kill switch, audit |
| Identity takeover (at report date) | possible for a new installId matching an idle Device | blocked when an enabled, non-revoked Agent existed; **superseded** by the 2027-01-01 source fix requiring identity resolution for any existing Agent association |
| Admin console | `/agents/enrollment-tokens` (issue/revoke tokens) | automatic-enrollment toggle on `/agents` |
| Enum | `LEGACY \| TOKEN` | `LEGACY \| TOKEN \| AUTOMATIC` |

## 2. Files modified

### Backend
| File | Change |
|---|---|
| `backend/prisma/schema.prisma` | `AgentEnrollmentMethod.AUTOMATIC`; new `WindowsAgentEnrollmentPolicy`; `@deprecated` markers on `WindowsAgentEnrollment` + `WindowsAgent.enrollmentTokenId` (retained) |
| `backend/prisma/migrations/20261231140000_automatic_agent_enrollment/migration.sql` | **new** additive migration (enum value, policy table + `global` row, permission relabel) |
| `backend/src/modules/windows-agent/windows-agent.service.ts` | `enroll(dto, { ipAddress })` without tokens; `assertAutomaticEnrollmentAllowed`; `isAutomaticEnrollmentEnabled`; `enrollmentPolicy`; `setEnrollmentPolicy`; anti-takeover rule; `enrollmentMethod: AUTOMATIC`; `AGENT_ENROLLMENT` audit; revocation/rotation messages no longer reference tokens; `recovery: "REINSTALL_AGENT"` |
| `backend/src/modules/windows-agent/windows-agent.controller.ts` | `enroll` takes `EnrollAgentDto` + client IP (`getClientIp`) |
| `backend/src/modules/windows-agent/windows-agent-management.controller.ts` | removed 3 token endpoints; added `GET|PUT /agent-management/enrollment-policy` |
| `backend/src/modules/windows-agent/windows-agent.module.ts` | removed `EnrollmentTokenService` provider |
| `backend/src/modules/windows-agent/dto/enroll-agent.dto.ts` | documented as the automatic-enrollment payload (no token field) |
| `backend/src/modules/windows-agent/dto/agent-enrollment-policy.dto.ts` | **new** `AgentEnrollmentPolicyDto` + `EnrollmentRequestContext` |
| `backend/src/modules/permissions/permission-catalog.ts` | `agents.enrollment.manage` relabelled (key reused, assignments unchanged) |

### Windows Agent
| File | Change |
|---|---|
| `agent/ITAM.WindowsAgent/AgentWorker.cs` | `EnrollAsync` without token; handles `429`/`403 AGENT_ENROLLMENT_DISABLED`/`400`/`401`/`409`; revocation is never self-recovered; unknown credential re-enrolls only after 3 rejections over ≥10 min; applies service protection at startup |
| `agent/ITAM.WindowsAgent/AgentConfiguration.cs` | removed `ReadEnrollmentToken`/`DeleteEnrollmentToken`; added `RemoveLegacyEnrollmentToken` (called on start and after saving a credential) |
| `agent/ITAM.WindowsAgent/AgentServiceProtection.cs` | **new** service DACL, recovery actions, install/state directory ACLs |
| `agent/ITAM.WindowsAgent.Installer/Package.wxs` | removed `ENROLLMENT_TOKEN` property + registry value; documented automatic enrollment and self-applied protection |
| `agent/Install-ITAMAgent-Gpo.ps1` | removed `-EnrollmentToken`; installed-but-unenrolled hosts are simply started; no token in logs |

### Frontend
| File | Change |
|---|---|
| `frontend/src/App.tsx` | removed the lazy `AgentEnrollmentTokens` import and `/agents/enrollment-tokens` route |
| `frontend/src/components/Navigation.tsx` | removed the nav link and route from the assets group |
| `frontend/src/lib/route-permissions.ts` | removed the route→permission mapping |
| `frontend/src/lib/api.ts` | removed token API + types; added `enrollmentPolicy` / `setEnrollmentPolicy` and `WindowsAgentEnrollmentPolicy` |
| `frontend/src/pages/WindowsAgents.tsx` | replaced the token page link with an automatic-enrollment card (status + toggle, Arabic RTL); updated the revoke dialog text |

### Infrastructure
| File | Change |
|---|---|
| `nginx/default.conf`, `nginx/production.conf` | `limit_req_zone agent_enroll_ip_limit rate=30r/m`; exact-match `/api/v1/windows-agent/enroll` location (`client_max_body_size 2m`, burst 10, `no-store`) |

### Tests
| File | Change |
|---|---|
| `backend/src/modules/windows-agent/windows-agent.service.spec.ts` | constructor/mocks updated; token tests removed; new tests: no-token enrollment, distinct credentials per device + hash-only storage, kill switch 403, per-IP rate limit 429 + other IP unaffected, audit entry without the secret |
| `backend/src/modules/windows-agent/agent-credential-lifecycle.service.spec.ts` | harness without the token service; revoked-recovery assertions (`AUTOMATIC`, new audit message, `REINSTALL_AGENT`); new anti-takeover + ambiguous-identity + blank-name tests |
| `backend/src/modules/windows-agent/windows-agent-identity.service.spec.ts` | harness/`enrollmentDto` without tokens; policy mock; logger mock |
| `backend/src/modules/windows-agent/dto/enroll-payload-validation.spec.ts` | rewritten for `EnrollAgentDto` (token not accepted/stripped, UUID install id, MAC rules, length bounds) |

## 3. Files removed

- `backend/src/modules/windows-agent/enrollment-token.service.ts`
- `backend/src/modules/windows-agent/enrollment-token.service.spec.ts`
- `backend/src/modules/windows-agent/dto/enrollment-token.dto.ts`
- `backend/src/modules/windows-agent/dto/enrollment-token-query-validation.spec.ts`
- `frontend/src/pages/AgentEnrollmentTokens.tsx`

Removed endpoints: `POST/GET /api/v1/agent-management/enrollment-tokens`,
`POST /api/v1/agent-management/enrollment-tokens/:id/revoke`.

## 4. Database changes and migration status

| Object | Change |
|---|---|
| `AgentEnrollmentMethod` | `+ AUTOMATIC` |
| `WindowsAgentEnrollmentPolicy` | new singleton table (`id = "global"`, `automaticEnrollmentEnabled` default true, `updatedById`, timestamps) |
| `Permission` row `agents.enrollment.manage` | label only (Arabic/English) |
| `WindowsAgentEnrollment`, `WindowsAgent.enrollmentTokenId` | **retained**, deprecated, unused |

- Migration: `backend/prisma/migrations/20261231140000_automatic_agent_enrollment/migration.sql`
- **Status: NOT applied** to development or production in this task (`prisma migrate deploy` intentionally not run). The dev compose service runs migrations on container start, so a restart of the dev backend **will** apply it.
- Safe downgrade: additive only — dropping the new table and re-running the previous image leaves all existing data readable.
- `npx prisma generate` **was** run (client regenerated for the new enum value and model).

## 5. Verification actually executed

| Check | Result |
|---|---|
| Backend `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| Backend `npx jest --runInBand` | **35 suites passed, 2 skipped; 304 tests passed, 2 skipped** |
| Backend `npm run build` | **exit 0** |
| Backend `npx prisma generate` | succeeded |
| Frontend `npx tsc --noEmit --noUnusedLocals` | **exit 0** |
| Agent `dotnet build -p:EnableWindowsTargeting=true -t:Rebuild` | **Build succeeded** (cross-target compile only) |
| Reference sweep for token code (`grep` over ts/tsx/cs/ps1/wxs/prisma/sql/md/yml) | no functional reference left; only documentation of the removal and the legacy registry cleanup |
| `nginx -t` | **Not run** (config edited; no nginx binary/container used in this task) |
| Frontend production build | **Not run in this task** (type-check passed; run `npm run build` once before shipping) |

**Not verified:** migration apply, PostgreSQL concurrency on the new path, MSI/WiX
build, GPO execution, live enrollment against a running stack, DPAPI/ACL behaviour,
service DACL, tray flows, real TLS (the lab certificate is self-signed), Windows
reboot/upgrade behaviour.

## 6. Rollout order (recommended, not executed)

1. Verify a database backup.
2. Apply `20261231140000_automatic_agent_enrollment` through the normal CD flow
   (never `prisma migrate deploy` by hand in production).
3. Deploy the backend image.
4. Build and publish the new MSI (`agent/build-agent.ps1`) and roll it out — it can
   be installed on any device with no per-device input.
5. Leftover `ENROLLMENT_TOKEN` registry values are deleted by the Agent on first
   start; retire any remaining token bookkeeping.
6. Watch `AGENT_ENROLLMENT` audit rows and rate-limit warnings during the first
   wave; raise `AGENT_ENROLL_IP_HOURLY_LIMIT` if a branch NAT trips the limit.

## 7. Remaining issues

- `C-01` signing-key rotation still open (untouched here).
- `SA-03` self-signed certificate still blocks real enrollment.
- Migration not applied anywhere; production behaviour unverified.
- The application-side enrollment limiter is per process (see `KNOWN_ISSUES.md`).
- Windows runtime matrix not executed (see `AGENT_SERVICE_PROTECTION_TEST_REPORT.md`).

## 8. Re-verification 2027-01-01

The whole change set was re-read against the source (not against this report) and
re-checked:

- **Enrollment path:** `EnrollAgentDto` still accepts no secret, `WindowsAgentService.enroll`
  still requires the kill switch + rate limits before any write, keeps advisory locks,
  anti-takeover and `enrollmentMethod: AUTOMATIC`. No `enrollmentToken` reference
  survives in `backend/src`, `agent/`, `frontend/src`, `nginx/`, compose files or
  `.env.example` (only `RemoveLegacyEnrollmentToken()` and a DTO regression test).
- **Frontend:** `/agents/enrollment-tokens` is gone; `/agents` shows the automatic
  enrollment card (Arabic RTL) gated by `agents.enrollment.manage`, and
  `route-permissions.ts` no longer maps the removed route.
- **Corrections applied to the Windows Agent** (both in
  `agent/ITAM.WindowsAgent/AgentServiceProtection.cs`):
  1. the `SY` ACE now uses the full mask `CCDCLCSWRPWPDTLOCRSDRCWDWO` — the
     previous Windows-default mask lacks `SERVICE_CHANGE_CONFIG`/`DELETE`, which
     would have made the Agent's own SYSTEM-run `msiexec` major upgrade fail on
     every already-installed device;
  2. `SERVICE_CONFIG_FAILURE_ACTIONS_FLAG` is enabled so non-zero (non-crash) exits
     are recovered too. Neither change affects the interactive-user mask.
  3. See `DECISIONS.md` D-22 and `AGENT_SERVICE_PROTECTION_DESIGN.md` §3–§4.

Verification actually re-run on 2027-01-01:

| Check | Result |
|---|---|
| Backend `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| Backend `npx jest --runInBand` | **35 suites passed, 2 skipped; 304 tests passed, 2 skipped** |
| Frontend `npx tsc --noEmit` | exit 0 |
| Frontend `node --test tests/*.test.ts` | 8 passed |
| Agent `dotnet build … -p:EnableWindowsTargeting=true -t:Rebuild` | Build succeeded, **0 warnings / 0 errors** |

**Not run:** migration apply, MSI/WiX build, GPO execution, live enrollment, DPAPI
across reboot, `sc.exe sdshow`, ACL inspection, service recovery, rotation/revocation
drills, real TLS with a CA-issued certificate, and a real self-update. Windows
runtime behaviour remains **Not verified**.
