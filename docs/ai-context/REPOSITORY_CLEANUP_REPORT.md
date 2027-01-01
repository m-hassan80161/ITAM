# Repository Cleanup Report

Date: 2026-12-31. Scope: the automatic-enrollment redesign plus a controlled
cleanup of the code that the redesign made obsolete. Nothing committed or pushed.

> **Historical snapshot:** this report records the tokenless enrollment cleanup at that date. Any migration or runtime status below is not current environment verification. The current enrollment contract and environment gaps are in [`AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`](./AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md) and [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md).

## 1. Method

1. Static search over the whole repository for the obsolete concepts:
   `enrollmentToken`, `ENROLLMENT_TOKEN`, `EnrollmentToken`, `enrollment-token`,
   `agents.enrollment.manage`, `TOKEN_DEVICE_MISMATCH`, `ISSUE_ENROLLMENT_TOKEN`.
2. Manual trace of every hit through dependency injection, Nest module wiring,
   routes, frontend routing/navigation, MSI packaging, GPO scripts and Prisma
   migrations before deleting anything.
3. Runtime-only artefacts (Wix `$(var.*)`, `publish/**`, `bin/`, `obj/`,
   `node_modules/`) were excluded from the search but checked by hand where the
   build depends on them (`Package.wxs` `Files Include="publish\**"`).

## 2. Deleted (Definitely unused — safe)

| Item | Evidence |
|---|---|
| `backend/src/modules/windows-agent/enrollment-token.service.ts` | only consumer was `WindowsAgentService`/`WindowsAgentManagementController`; both were rewritten |
| `backend/src/modules/windows-agent/enrollment-token.service.spec.ts` | tests the deleted service |
| `backend/src/modules/windows-agent/dto/enrollment-token.dto.ts` | `CreateEnrollmentTokenDto`, `EnrollmentTokenQueryDto`, `EnrollWithTokenDto`; replaced by `EnrollAgentDto` + `AgentEnrollmentPolicyDto` |
| `backend/src/modules/windows-agent/dto/enrollment-token-query-validation.spec.ts` | regression test for the deleted query DTO |
| `frontend/src/pages/AgentEnrollmentTokens.tsx` | 567-line page; route, nav entry, route-permission and API client all removed |
| Endpoints `GET|POST /agent-management/enrollment-tokens`, `POST …/:id/revoke` | no consumer left (frontend, docs and GPO updated) |
| MSI `ENROLLMENT_TOKEN` property + `EnrollmentToken` registry value | no reader left; the Agent deletes any legacy value |
| GPO `-EnrollmentToken` parameter | replaced by automatic enrollment; no CI/workflow reference |
| Agent `ReadEnrollmentToken()` / `DeleteEnrollmentToken()` + token branches in `EnrollAsync`/`HandleCredentialRejectionAsync` | replaced by `RemoveLegacyEnrollmentToken()` |

## 3. Retained deliberately (Required, or not safe to delete)

| Item | Classification | Reason |
|---|---|---|
| `WindowsAgentEnrollment` table + model | Required (historical data) | holds past token issuance/consumption records; dropping destroys data and cannot be undone. Marked `@deprecated`; no code reads it |
| `WindowsAgent.enrollmentTokenId` | Required (historical data) | records which token enrolled a pre-existing device; nullable, never written now |
| `AgentEnrollmentMethod.TOKEN` enum value | Required | existing rows use it; PostgreSQL enum values cannot be removed without recreating the type |
| `Permission` row `agents.enrollment.manage` | Required (reused) | now gates the automatic-enrollment kill switch; deleting it would drop role assignments and RBAC history |
| Enrollment-token migrations (`20261231010000_…`) | Required | **applied migration history must never be modified or deleted** |
| `AgentExitRequestListener` / `AgentUpdateRequestListener` named pipes | Required | tray app maintenance/update check (design decision 6 in the protection design) |
| `WindowsAgentConfigurationPassword` (maintenance password) | Required | authorised-maintenance flow |
| `PLATFORM`-wide legacy tables noted in `DEAD_CODE_AND_CLEANUP_REPORT.md` | Unknown / requires runtime verification | unrelated to this task; untouched |

## 4. Kept but noted (probably unused, needs runtime confirmation)

| Item | Note |
|---|---|
| `AGENT_SERVER_URL_PATTERN` export in `agent-credential-lifecycle.dto.ts` | still referenced by the DTO decorator; kept |
| `transactionClient` variable in `windows-agent.service.spec.ts` | kept (harmless fixture; used by other cases) |
| `docs/ai-context/AGENT_*` historical reports | retained as history; superseded sections are cross-referenced, not deleted |

## 5. Configuration / environment

- No `ENROLLMENT_TOKEN`-style environment variable ever existed (checked
  `.env.example`, `docker-compose*.yml`, `docker-compose.prod.yml`).
- New optional variables documented but **not** added to `.env.example` (defaults
  are safe): `AGENT_ENROLL_IP_HOURLY_LIMIT` (60), `AGENT_ENROLL_GLOBAL_HOURLY_LIMIT` (1200).
- `nginx/default.conf` and `nginx/production.conf` both gained the enrollment
  location; no obsolete rule was removed.

## 6. Checks performed after cleanup

| Check | Result |
|---|---|
| `grep -rn "enrollmentToken\|ENROLLMENT_TOKEN\|EnrollmentToken"` over source | only documentation of the removal, the legacy-cleanup method and admin-UI copy remain |
| Backend `tsc --noEmit` | exit 0 |
| Backend `jest --runInBand` | 35 suites passed, 2 skipped; 304 tests passed, 2 skipped |
| Backend `npm run build` | exit 0 |
| Frontend `tsc --noEmit --noUnusedLocals` | exit 0 |
| Agent `dotnet build` | succeeded |
| Deleted files still referenced anywhere? | no (route table, nav, API client, module wiring, tests all updated) |

## 7. Not cleaned (explicitly out of scope or unsafe)

- Production database: no table/column is dropped; no migration history rewritten.
- `C-01` key material in Git history: history rewrite is explicitly out of scope
  without authorisation.
- General dead-code findings from `DEAD_CODE_AND_CLEANUP_REPORT.md` (unused
  dependencies, leftover local SQL dumps) were not touched in this task.

## 8. Re-verification 2027-01-01

| Check re-run | Result |
|---|---|
| Search for `enrollmentToken` / `ENROLLMENT_TOKEN` / `EnrollmentToken` in `backend/src`, `agent/`, `frontend/src`, `nginx/`, `docker-compose*.yml`, `.env.example` | Only `AgentConfiguration.RemoveLegacyEnrollmentToken()`, `dto/enroll-payload-validation.spec.ts` (asserts the field is stripped) and documentation/UI copy — **no functional reference** |
| `windowsAgentEnrollment` repository call sites | **none** (model retained for historical rows only) |
| `enrollmentTokenId` read/write sites | **none** (column retained, nullable, never written) |
| Deleted page/route/service still referenced? | no — `App.tsx`, `Navigation.tsx`, `route-permissions.ts`, `lib/api.ts`, `windows-agent.module.ts` carry no reference |
| Removed endpoints present? | no — `windows-agent-management.controller.ts` exposes `enrollment-policy` instead |
| `frontend/src/pages` | `WindowsAgents.tsx` + `WindowsAgentUpdates.tsx` only (no token page) |
| Backend `tsc` / `jest` | exit 0 / **35 suites, 304 tests passed (2 skipped)** |
| Frontend `tsc` / `node --test` | exit 0 / 8 passed |
| Agent `dotnet build` | succeeded, 0 warnings / 0 errors |

Nothing else was deleted in this pass: the two Agent corrections made in the same
session (`AgentServiceProtection.cs`) were defect fixes, not cleanup, and are
recorded in `DECISIONS.md` D-22.
