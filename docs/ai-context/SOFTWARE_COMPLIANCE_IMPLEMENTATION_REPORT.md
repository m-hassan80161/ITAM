# Software Compliance Management — Implementation Report

**Implementation status:** implemented in source; this report records the original implementation task.
**Current repository state:** these changes are in the shared working tree (no commit/push/deploy claim is made here).
**Database status:** **Not Verified** in this task. A read-only Prisma migration-status check could not connect because
`DATABASE_URL` is unavailable. A prior handover records an application-time local development backend startup that
applied `20270101100000_software_compliance`; that is historical evidence only. Staging and production state are
unknown. Do not infer database state from the migration file.
Windows Agent runtime, live PostgreSQL integration and browser UI flows were **not executed** in this task.

## 1. Architecture

- **Backend module:** `backend/src/modules/software-compliance/`
  - `software-compliance.controller.ts` — REST endpoints under `software-compliance`.
  - `software-compliance.service.ts` — context loading, policy management, evaluation, reporting, CSV export.
  - `software-compliance-evaluation.ts` — pure evaluation rules (unit tested without a database).
  - `dto/software-policy.dto.ts`, `dto/software-compliance-query.dto.ts`.
- **Shared utilities:** `backend/src/common/software/software-matching.ts` (identification/normalization) and
  `backend/src/common/software/version-compare.ts` (vendor-tolerant version comparison).
- **Frontend:** `pages/SoftwareCompliance.tsx` (dashboard), `pages/SoftwareComplianceDetail.tsx` (policy detail),
  `pages/SoftwareComplianceReport.tsx` (device report + CSV), `components/software/SoftwarePolicyDialog.tsx`,
  `components/software/SoftwareComplianceBadge.tsx`, helpers in `lib/softwareComplianceHelpers.ts`.
- **Device details integration:** a third tab “توافق البرامج / Software Compliance” in `pages/DeviceDetail.tsx`.

### Evaluation strategy (no duplicated result table)

Compliance results are **derived on demand** from the latest inventory and the current active policy set:

1. One query for the devices in the actor’s branch scope (`Device` + non-deleted `WindowsAgent.lastInventoryAt`).
2. One query for the installed software rows whose `InstalledSoftware.normalizedName` matches an active policy
   name/alias (served by the new `InstalledSoftware_normalizedName_idx` index).
3. In-memory evaluation of devices × policies using the pure evaluator.

Consequences:

- A policy change (including an approved-version change) or a new inventory scan is reflected on the next request;
  no cached rows can become stale and no recalculation job is required.
- Request cost is bounded by `devices in scope × active policies` plus the matching inventory rows.
  This is acceptable for the current fleet; see **Known limitations** for very large deployments.

## 2. Database changes

Migration: `backend/prisma/migrations/20270101100000_software_compliance/migration.sql`
(**additive only, no drops/renames, no inventory row modification**; only a derived value is backfilled).

| Object | Change |
|---|---|
| `MasterSoftware` | Reused as the **software policy** catalog. Added `publisher`, `category`, `approvedVersion`, `comparisonMode`, `criticality`, `scopeMode`, `isActive`, index `(isActive, category)`. `minRequiredVersion` keeps its values, gains default `''` and becomes the optional **minimum acceptable version**. Existing rows are backfilled with `approvedVersion = minRequiredVersion`. |
| `InstalledSoftware` | Added `normalizedName` (+ index) for exact, indexed matching; backfilled with `lower()`/whitespace-collapse/trademark-strip SQL and written by the inventory ingest. |
| `SoftwarePolicyAlias` | New. Additional reported names (optionally publisher-scoped). Unique `(policyId, normalizedName, normalizedPublisher)`. |
| `SoftwarePolicyTarget` | New. `BRANCH` / `DEVICE` scope entries with deterministic `targetKey`, unique `(policyId, targetKey)`. |
| `SoftwarePolicyExemption` | New. Explicit approved exemption per `(policyId, deviceId)` with reason, actor and optional expiry. |
| `SoftwarePolicyHistory` | New. Immutable change log (`action`, `summary`, `changes` JSON, actor, timestamp). |
| Enums | `SoftwareVersionComparisonMode`, `SoftwareCriticality`, `SoftwareScopeMode`, `SoftwareScopeTargetType`, `SoftwarePolicyChangeAction`. |
| Permissions | Five new rows inserted idempotently and granted to `ADMIN`. |

Nothing was deleted: the legacy `InstalledSoftware.complianceStatus`, `MasterSoftware.minRequiredVersion` values and
all `InstalledSoftware` rows remain intact. Disabling a policy never touches inventory rows.

## 3. API endpoints

All endpoints are under the global prefix `/api/v1` and require an authenticated session.

| Method | Path | Permission |
|---|---|---|
| GET | `/software-compliance/overview` | `software.compliance.view` |
| GET | `/software-compliance/policies` | `software.compliance.view` |
| POST | `/software-compliance/policies` | `software.policies.create` |
| PATCH | `/software-compliance/policies/:id` | `software.policies.update` |
| POST | `/software-compliance/policies/:id/status` | `software.policies.disable` |
| GET | `/software-compliance/policies/:id` | `software.compliance.view` |
| GET | `/software-compliance/policies/:id/devices` | `software.compliance.view` |
| GET | `/software-compliance/policies/:id/history` | `software.compliance.view` |
| GET | `/software-compliance/policies/:id/exemptions` | `software.compliance.view` |
| POST | `/software-compliance/policies/:id/exemptions` | `software.policies.update` |
| DELETE | `/software-compliance/policies/:id/exemptions/:exemptionId` | `software.policies.update` |
| GET | `/software-compliance/devices/:deviceId` | `software.compliance.view` |
| GET | `/software-compliance/report` | `software.compliance.view` |
| GET | `/software-compliance/report/export.csv` | `software.compliance.view` + `software.compliance.export` |

No existing route, field name or API contract was changed. `PATCH /policies/:id` also accepts `isActive`, but a
status change additionally requires `software.policies.disable` at service level.

Device-level results follow the inventory branch scope: `SUPER_ADMIN` (or any role holding
`inventory.devices.view_all`) sees all devices; a branch `ADMIN` sees only its own branch and receives
`400` when no branch is assigned. Out-of-scope devices are `404` on device-specific endpoints.

## 4. Compliance calculation rules

Evaluation order (part of the contract, unit tested):

1. Device outside a `SELECTED` scope → **EXEMPT** (`OUT_OF_SCOPE`).
2. Active approved exemption (not expired) → **EXEMPT** (`EXEMPT`).
3. Inventory never collected (`WindowsAgent.lastInventoryAt` and all inventory-row timestamps absent) → **UNKNOWN**.
4. Inventory older than the staleness threshold → **UNKNOWN** (`STALE_INVENTORY`).
5. Mandatory policy, no matching installation → **CRITICAL** (`MISSING`).
6. Optional policy, no matching installation → **EXEMPT** (`NOT_REQUIRED`, not counted as non-compliant).
7. Matching installation(s), none with a readable version while the policy requires a version → **UNKNOWN**.
8. Otherwise: version satisfies the policy → **COMPLIANT**, else **ERROR** (`OUTDATED`).

Additional rules:

- Disabled policies are excluded from evaluation entirely (listed, but all counts show as not evaluated).
- `EXACT_VERSION` requires equality after normalization (`131.0` equals `131.0.0`).
- `MINIMUM_VERSION` requires installed ≥ approved.
- A configured minimum acceptable version is enforced in addition to the approved version.
- Multiple installations of the same product: any installation satisfying the policy makes the result COMPLIANT;
  the satisfying installation’s version is displayed, otherwise the highest readable one.
- Compliance percentage = `compliant / (compliant + critical + error)`; **UNKNOWN and EXEMPT are excluded**,
  and `null` (“not evaluable”) is returned when nothing is evaluable.
- Staleness threshold: `SOFTWARE_COMPLIANCE_STALE_HOURS` environment variable, default **168 hours**.
- A policy with no readable approved/minimum version (legacy data) yields UNKNOWN for devices that have the
  software, rather than a false COMPLIANT.

## 5. Version comparison behaviour

`backend/src/common/software/version-compare.ts` compares token by token, never lexicographically:

- numeric components compare numerically (`1.2.10` > `1.2.9`, `131.0.6723.92` > `131.0.6723.91`);
- missing components equal zero (`131.0` = `131.0.0`);
- leading vendor prefixes are ignored (`ad 7.0.16` = `7.0.16`, `v131.0…`, `version 2.0`, `R 1.2`);
- trailing text suffixes rank below the release (`1.2.10b` < `1.2.10`), alphabetic segments compare
  case-insensitively (`24H2` > `24H1`);
- a numeric component ranks above a text component (`1.2.3` > `1.2.beta`);
- inputs with no numeric component (`"Unknown"`, `""`, `null`) are **invalid** → comparison returns `null`,
  which the evaluator reports as UNKNOWN (never COMPLIANT);
- the parser caps at 32 tokens and rejects unsafe integers (DoS/overflow guard).

Policy writes reject versions that cannot be parsed and reject a minimum version greater than the approved one.

## 6. Software identification

- `normalizeSoftwareName`: NFC, trademark symbols (™ ® ©) removed, whitespace collapsed, trimmed, lowercased.
- Matching is **exact** on the normalized name — `Chrome Remote Desktop` never matches `Google Chrome`.
- Policy publisher (optional) narrows the match with a tolerant comparison (`Google LLC` ≈ `Google`,
  but unrelated publishers never match).
- Aliases allow administrators to add the exact names the Windows Agent reports; an alias may carry its own
  optional publisher constraint.
- The match key is stored on `InstalledSoftware.normalizedName` at ingest, so matching uses an index instead of
  scanning and does not depend on per-request normalization of the entire inventory.

## 7. RBAC changes

New catalog keys (module `software`):

| Key | Sensitive | ADMIN default | EMPLOYEE / MANAGER |
|---|---|---|---|
| `software.compliance.view` | no | yes | no |
| `software.compliance.export` | no | yes | no |
| `software.policies.create` | yes | yes | no |
| `software.policies.update` | yes | yes | no |
| `software.policies.disable` | yes | yes | no |

- `SUPER_ADMIN` keeps synthetic full access; no employee capability was added.
- Permissions are enforced by the global `PermissionsGuard` (controller decorators) **and** by service-level checks
  (status changes require `software.policies.disable`; device access is branch-scoped).
- Every policy mutation writes an `ApplicationLog` row (who/what) and a `SoftwarePolicyHistory` row
  (previous value → new value). Exemption add/remove is audited the same way.
- No existing role assignment was modified beyond the idempotent ADMIN grants in the migration.

## 8. Agent compatibility

**The Windows Agent was not modified.** No change to enrollment, authentication, TLS, device identity, credentials
or the inventory payload. Compliance is evaluated server-side from the software list the Agent already reports
(`name`, `version`, `publisher`, `installDate`). No second scanner, no installation/update capability was added.

The only ingest change is that `InventoryService.ingest` stores the derived `InstalledSoftware.normalizedName`
alongside the reported name.

## 9. Tests executed (actual results)

| Command | Result |
|---|---|
| `cd backend && npx prisma generate` | succeeded (Prisma 5.22.0) |
| `cd backend && DATABASE_URL='postgresql://user:pass@localhost:5432/db' npx prisma validate` | passed |
| `cd backend && rm -f tsconfig.tsbuildinfo && npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `cd backend && npx jest src/common/software src/modules/software-compliance --runInBand` | 4 suites, **39 tests passed** |
| `cd backend && npx jest --runInBand` | **39 suites passed, 2 skipped; 344 tests passed, 2 skipped** (includes `permission-enforcement.spec.ts`) |
| `cd backend && npm run build` | exit 0 |
| `cd frontend && npx tsc --noEmit` | exit 0 |
| `cd frontend && node --test tests/softwareComplianceHelpers.test.ts` | **8 tests passed** |
| `cd frontend && npm run build` | exit 0, built in 5.62 s (emits `SoftwareComplianceDetail-*.js`) |
| `prisma migrate deploy` | **not run** in the original implementation task; current DB state is **Not Verified** |

Covered by tests: version comparison matrix (multi-component, equal, older/newer, invalid, vendor formats),
identification false-positive guards, all five compliance states, disabled-policy exclusion from the active summary,
version-change history + audit logging, status change denied without `software.policies.disable`,
disabling without deleting inventory, unreadable policy versions rejected, controller permission metadata and
employee rejection, frontend labels/colours/percentage/history rendering helpers.

**Not verified:** PostgreSQL migration execution, live API calls against a database, browser rendering/RTL
walkthrough, real Windows Agent data, CSV download in a browser, concurrent policy updates.

**UI test coverage note:** the repository has no DOM/component test tooling (no jsdom/Testing Library dependency, and
adding dependencies requires approval), so dashboard filtering, pagination and RTL rendering were **not** covered by
DOM tests. What *is* covered by `node --test` are the pure helpers the UI uses (status labels in Arabic/English, colour
semantics, compliance-percentage maths that excludes UNKNOWN/EXEMPT, policy form mapping, history change rendering).
RTL layout was only verified by `tsc` + the production build, not visually.


## 10. Known limitations

- Results are computed per request (no materialized table). Fleets in the low thousands of devices with dozens of
  active policies are fine; a much larger deployment should add a materialized result table refreshed on inventory
  ingest and policy change.
- The dashboard “devices” figures are **device × policy evaluation results**, not unique devices; the KPI hints and the
  detail page state this explicitly.
- Branch scoping relies on `BranchPattern` resolution (same rules as the inventory page). Devices with no resolvable
  branch can only be targeted by device ID, and a branch `ADMIN` without a branch cannot use the feature.
- The policy detail page lists the newest 200 exemptions; the dedicated exemptions endpoint is paginated for callers
  that need more.
- Aliases are exact-name only; there is no fuzzy/pattern matching by design (to avoid false positives).
- Category is free text (with suggestions from existing categories); it is not a central lookup list.
- Existing `InstalledSoftware.complianceStatus` and `ComplianceAlert` are untouched and not used by this feature;
  the new evaluation is the single source of truth.
- CSV export uses Arabic headers (project convention), UTF-8 BOM and CRLF, and exports all filtered rows, not the
  current page.
- The backfill SQL reproduces the JavaScript normalization except Unicode NFC; an existing row containing a
  non-NFC name could therefore fail to match until its device reports inventory again.
- No policy **delete** endpoint exists: policies are disabled, never removed, so inventory and history are preserved.

## 11. Deployment steps (documentation only — not executed)

1. Take and verify a database backup outside the repository.
2. Verify migration status for the specifically authorized target environment; review and approve migration `20270101100000_software_compliance` only if that environment requires it.
3. Apply with the normal CD flow: `npx prisma migrate deploy` (additive; no data loss expected).
4. Deploy the backend image (registers `SoftwareComplianceModule` and the new permission rows).
5. Deploy the frontend image (new routes `/software/compliance`, `/software/compliance/:id`,
   `/software/compliance/report`).
6. Existing Agents keep reporting inventory unchanged; `normalizedName` is filled on the next scan for each device.
7. Grant `software.*` permissions to any additional role through `/settings/permissions` if required
   (ADMIN already receives them from the migration).
8. Rollback: the schema is additive, so an image rollback is safe; the new tables/columns can remain.

**This report does not claim Windows runtime or production readiness.** Only compilation, unit tests and the
production build were verified.

## 12. Bug fix — policy dialog unstable form (2027-01-01)

The create/edit dialog reset its fields on every render because its initialisation `useEffect` depended on
`policy`, `initialBranches`, `initialDeviceIds` and `initialDeviceNames`, whose identities changed on every render
(array/object defaults plus freshly created arrays at the call sites). Typing therefore lost characters, selects
reverted and the dialog re-rendered continuously.

Fix: initialisation is driven by a primitive session key (`policyFormResetKey(open, policyId)`) with a ref guard
(`shouldInitializePolicyForm`), initial scope/alias targets are read from a ref instead of the dependency list, and the
parents memoise the dialog props. Form initialisation, validation and payload construction now live in the pure
`frontend/src/components/software/softwarePolicyForm.ts` covered by `frontend/tests/softwarePolicyForm.test.ts`
(typing, selects, aliases, create/edit modes, validation, payload, cancel purity, and a source-level guard that fails
if identity-based effect dependencies or implicit submits are reintroduced). Editing now also pre-fills existing
aliases so saving an edit no longer clears them.

Verification: frontend `npx tsc --noEmit` exit 0, `node --test tests/*.test.ts` 29 passed, `npm run build` exit 0.
No schema, backend API, RBAC or Agent change.

## 13. Reports Center integration — Software Compliance section (2027-01-01)

Software Compliance is now a **section of the existing centralized Reports Center**, not a separate dashboard.

### Frontend

- `frontend/src/pages/ReportsCenter.tsx`
  - new tab `software` (`/reports?tab=software`, lazy-loaded section, gated by the existing `software.compliance.view` permission; the route itself still requires `reports.view`);
  - Overview tab gains a "Software compliance" section with four cards fed by `GET /software-compliance/overview` (`summary.compliancePercent`, `criticalDevices`, `updateRequiredDevices`, `unknownDevices`). Clicking a card opens the section with a `state` filter. No metric is calculated in the browser.
- `frontend/src/components/reports/SoftwareComplianceReportSection.tsx` (new)
  - summary metrics (overall rate, critical, update required, compliant, unknown, exempt) from the report `summary`;
  - server-side per-software breakdown from the new `software` response array;
  - device-level table (device, serial, branch, department, assigned user where authorized, required software, installed/approved version, status + reason, last inventory + freshness) with links to `/devices/:id`;
  - filters: software, compliance status, criticality, inventory freshness, branch, department, device (name or serial); free-text filters are debounced;
  - shared server-side pagination (`usePagination` + `Pagination`), breakdown pagination, loading/empty/error states, Arabic RTL, LTR for versions/serials/dates;
  - CSV export reuses `GET /software-compliance/report/export.csv` with the same filters (all filtered rows, not the current page) and is hidden without `software.compliance.export`.
- `frontend/src/lib/api.ts` — `SoftwareComplianceReportRow` gains `serialNumber`, `department`, `assignedUser`, `freshness`; new `SoftwareComplianceBreakdownRow`, `SoftwareComplianceReportResponse`, `SoftwareComplianceReportParams`, `SoftwareComplianceFreshness`.
- `frontend/src/lib/softwareComplianceHelpers.ts` — pure `freshnessLabel` and `softwareComplianceReportParams` (table and export build identical filters); covered by `frontend/tests/softwareComplianceReportFilters.test.ts`.

### Backend (additive only)

- `SoftwareComplianceReportQueryDto` gains **optional** `department`, `device`, `criticality`, `freshness`. Existing parameters and defaults are unchanged, so current callers keep their behaviour.
- `GET /software-compliance/report` response gains `software: Array<{ policyId, name, approvedVersion, requiredVersion, criticality, isMandatory, compliant, outdated, missing, unknown, exempt, total }>` and each row gains `serialNumber`, `department`, `assignedUser`, `freshness`.
- Classification is unchanged: `CRITICAL` still means mandatory software missing, `ERROR` means installed but outdated, and `UNKNOWN` is never counted as compliant. `freshness` is derived from the device's recorded `lastInventoryAt` and the existing staleness threshold (`resolveInventoryFreshness` in `software-compliance-evaluation.ts`): no timestamp→`NEVER`, older than the threshold→`STALE`, within the threshold→`FRESH`. It is deliberately **independent** of the compliance state/reason (see §14 — the reason used to leak `FRESH` for exempt devices).
- `assignedUser` is returned only when the actor holds `inventory.view` **and** `inventory.devices.view` (the device inventory list authorization); otherwise it is `null`.
- The CSV export format (columns, UTF-8 BOM, CRLF) is unchanged; the new filters apply to it because it shares the same query DTO and row builder.
- No new endpoint, no Prisma schema/migration change, no Agent change, no new permission key.

### Known limitations of this section

- No compliance trend: no historical/compliance-snapshot data exists at the time of implementation, so no trend chart is shown.
- Counts are evaluation results (software × device) for the filtered scope; the card/section copy states this and that UNKNOWN/EXEMPT are excluded from the rate.
- Inventory freshness only distinguishes never-collected and stale (threshold `SOFTWARE_COMPLIANCE_STALE_HOURS`, default 168 h); there is no continuous freshness metric.
- The Overview cards call `GET /software-compliance/overview` and the section calls `GET /software-compliance/report`; both use the existing per-request evaluation (no cached/materialized results were added), so opening both sections performs two evaluations. This matches the current module design and is documented as a scaling limitation in §10.
- **Full-fleet evaluation before pagination (known performance limitation, not addressed):** the report evaluates every
  software policy × device pair in the actor's scope, filters/sorts the whole result set in memory, and only then slices the
  requested page. `summary` and the `software` breakdown are therefore computed from the **full filtered result**, not from the
  current page. A future optimization may push filtering/pagination into the database, but it **must** keep the summary metrics
  and the software breakdown aggregated over the complete filtered result set (independently of the current page) and must keep
  the CSV export covering all filtered rows. See `KNOWN_ISSUES.md`.

### Verification (executed)

| Command | Result |
|---|---|
| `cd backend && npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `cd backend && npx jest src/modules/software-compliance --runInBand` | 3 suites, 30 tests passed |
| `cd frontend && npx tsc --noEmit` | exit 0 |
| `cd frontend && node --test tests/*.test.ts` | 33 tests passed (4 new) |

**Not verified:** live database/browser walkthrough (no running stack or credentials in this task), RTL visual review, real CSV download, and production/staging behaviour.

## 14. Bug fix — report inventory freshness for exempt devices (2027-01-01)

**Defect (confirmed by the independent Copilot review).** `SoftwareComplianceService.reportFreshness(reason)` derived the
report's `freshness` field from the compliance evaluation **reason**: `NO_INVENTORY`→`NEVER`, `STALE_INVENTORY`→`STALE`,
everything else→`FRESH`. Inside `evaluatePolicyForDevice` an approved exemption is checked **before** the inventory checks, so
an exempt device reports reason `EXEMPT` regardless of how old its inventory is. An exempt device with an old
`lastInventoryAt` was therefore reported as `FRESH`, i.e. the freshness column described the classification instead of the
inventory.

**Fix.** Freshness is now derived independently from the compliance result, from the device's recorded `lastInventoryAt` and
the existing staleness threshold only:

- new pure helper `resolveInventoryFreshness(lastInventoryAt, { now, staleAfterMs })` in
  `backend/src/modules/software-compliance/software-compliance-evaluation.ts` —
  `null`/missing/invalid timestamp → `NEVER`, age `>` threshold → `STALE`, otherwise `FRESH`;
- `buildReportRows` in `software-compliance.service.ts` calls the helper with `this.staleAfterMs`
  (`resolveStaleAfterMs(process.env.SOFTWARE_COMPLIANCE_STALE_HOURS)`, default 168 h), so **no second threshold was
  introduced** and the comparison (`>`, UTC epoch milliseconds) is identical to the evaluator's staleness rule;
- the obsolete private `reportFreshness(reason)` method was removed; the DTO comment was corrected (no contract change).

`EXEMPT`, `COMPLIANT`, `CRITICAL`, `ERROR` and `UNKNOWN` no longer affect freshness in any way. The compliance evaluator,
the classifications/reasons, the filters, the summary, the software breakdown, the pagination and the CSV columns are
unchanged; the fix applies to both `GET /software-compliance/report` and its CSV export because they share
`buildReportRows`.

**Tests added** (`npx jest src/modules/software-compliance --runInBand` → 3 suites, **37 tests passed**, previously 30):

| Case | Test |
|---|---|
| Exempt device with no inventory timestamp → `NEVER` | `software-compliance.service.spec.ts` › keeps inventory freshness independent from an approved exemption / filters exempt devices by their own inventory freshness |
| Exempt device with stale inventory timestamp → `STALE` | same two tests |
| Exempt device with fresh inventory timestamp → `FRESH` | same two tests |
| Filtering `STALE` / `FRESH` / `NEVER` returns only the matching exempt rows | filters exempt devices by their own inventory freshness |
| `COMPLIANT` + stale timestamp → `STALE` (timestamp-only derivation; the evaluator can never classify stale inventory as `COMPLIANT`) | `software-compliance-evaluation.spec.ts` › inventory freshness › derives freshness from the timestamp alone, whatever the classification |
| `NEVER` for `null`/`undefined`/invalid timestamps, `STALE` beyond the threshold, `FRESH` at/inside the threshold | inventory freshness › reports NEVER… / reports STALE… / reports FRESH… |
| Non-exempt behaviour unchanged (`COMPLIANT`+fresh→`FRESH`, `UNKNOWN`+stale→`STALE`, filters) | keeps non-exempt freshness and classification unchanged |

**Regression proof.** With the previous reason-based mapping temporarily restored, the two exemption tests failed
(`Expected "NEVER", Received "FRESH"`), so the new tests do catch the defect; the file was restored byte-identically
(sha256 verified).

**Verification (executed):** `cd backend && npx jest src/modules/software-compliance --runInBand` → 3 suites / 37 tests
passed; `cd backend && npx tsc --noEmit -p tsconfig.json` → exit 0. The full backend suite and the frontend build were not
run (no frontend or cross-module code changed).

**Not verified:** live API/browser walkthrough of the report with real exemptions, and production/staging behaviour.




