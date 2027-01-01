# Physical Storage Integrity & Branch Scope Remediation

**Date:** 2027-01-01  
**Scope:** Findings 1–5 implemented and tested where noted. Finding 6 is intentionally blocked pending business approval.  
**Source review:** The repository had no separate Copilot verification report for this implementation; the relevant implementation and previous verification evidence were in the Physical Storage sections of `LATEST_HANDOVER.md` and the module documentation.

**Follow-up:** The later duplicate-storage and automatic-update scheduling changes are documented separately in [`PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md`](./PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md). Its exact `MSFT_StorageObject.UniqueId` rule supersedes the earlier "never correlate" wording below; all no-heuristic, capacity provenance, and COMPLETE/PARTIAL protections remain in force.

## Executive status

| Finding | Severity | Status | Evidence boundary |
|---|---|---|---|
| 1. Branch list scope over-inclusion | Medium | **Fixed in source; regression-tested** | Backend tests; no live multi-account RBAC verification |
| 2. Physical/OS heuristic correlation | High | **Fixed in source; rule-tested and Agent-built** | No real Windows hardware validation |
| 3. COMPLETE despite missing disk identifiers / storage exceptions | Medium | **Fixed in source; rule-tested and Agent-built** | Collector not exercised on Windows hardware |
| 4. Invalid nested volume associations accepted | Medium | **Fixed in source; DTO and persistence-tested** | No live HTTP/database integration |
| 5. Capacity promoted without explicit provenance | Medium | **Fixed in source; backend/frontend regression-tested** | Agent claims are not cryptographically attested per-field |
| 6. ADMIN scope and nullable `freeSpaceGb` business decisions | Business sign-off required | **BLOCKED — no behavior changed** | Requires product-owner decision; external consumer inventory unavailable |

## Finding-by-finding

### 1. Branch list scope over-inclusion — Fixed in source

**Root cause:** `deviceBranchFilters` produced pattern-based OR predicates. Overlapping branch patterns could return a candidate whose authoritative winning branch belonged to another branch.

**Implementation:** `resolveBranch` remains the single authoritative resolver: a non-blank trimmed domain selects DOMAIN rules; otherwise COMPUTER_NAME rules apply. Matching is case-insensitive substring matching, with the longest pattern winning and the lexically lowest rule ID breaking equal-length ties. SQL pattern predicates now identify candidates only. `listDevices` applies `resolveBranch` to every candidate before counting/paging and fetches full device data, including disks, only for the authorized page IDs. Candidate matching is intentionally broad enough to include whitespace-only-domain computer-name fallback candidates; the exact resolver still makes the access decision. Detail, barcode, and movements use the shared access assertion; export resolves branches and rechecks access.

**Leakage regression:** the test asserts that overlapping-pattern and losing-tie candidates are excluded and that full disk-bearing records are fetched only for exact in-scope IDs. Thus unauthorized disk/storage details are not loaded through the list response path.

### 2. Remove Physical/OS heuristic correlation — Fixed; exact UniqueId correlation added in follow-up

**Root cause:** disk number, capacity, bus type, and RAID/virtual relationships are not documented proof that an `MSFT_PhysicalDisk` observation identifies an `MSFT_Disk` OS disk. Heuristic correlation could attach incorrect physical identity/capacity.

**Implementation:** the follow-up permits a merge only when non-empty `MSFT_StorageObject.UniqueId` values match exactly and uniquely on both sides, as documented by Microsoft for identifying the same logical object across provider views. No correlation is attempted by number, capacity, model, bus compatibility, RAID, or virtualization. Missing, duplicated, or unmatched IDs keep separate OS and physical rows; the Win32 fallback does not treat OS-disk fields as proven physical identity. Volumes associate only through documented disk-to-partition-to-volume associations.

**Regression coverage:** the Agent rule harness checks exact one-to-one identity matching, two physical disks, equal capacity with different IDs, RAID/virtual/USB mismatches, missing IDs, duplicate IDs, and preservation of OS-linked volumes and physical provenance. Real provider behavior remains unverified on hardware.

### 3. Agent completion and failure isolation — Fixed in source

**Root cause:** an OS disk with a missing or invalid required `Number`/`Index` could be skipped for association work without making the storage snapshot incomplete.

**Implementation:** missing and invalid disk identifiers add explicit issues and make the result `PARTIAL`. Failed required partition/volume associations also make it `PARTIAL`; the OS-disk row remains represented with no invented disk number. Unexpected storage collection exceptions are logged and converted to `FAILED` by the storage-only isolation helper so unrelated inventory collection can continue. Backend replacement policy remains unchanged: only `COMPLETE` replaces stored storage; `PARTIAL`/`FAILED` retain prior complete rows.

**Regression coverage:** the rule harness checks missing and invalid identifiers, failed partition and volume associations, partial/complete status decisions, unexpected exception logging/status, and continuation after the storage helper returns. The backend persistence tests verify non-complete snapshots do not replace prior stored disks/volumes.

### 4. Backend volume association invariants — Fixed in source

**Root cause:** nested payload volume status and its parent disk could be inconsistent, while client-supplied nested identifiers could be mistaken for trusted persisted relationships.

**Implementation:** DTO validation constrains association/capacity status values and associated disk numbers. The nested DTO does not accept a client-selected `diskDriveId`; whitelist validation strips it. At ingestion, a nested `AMBIGUOUS` or `UNASSOCIATED` volume always persists with `diskDriveId = NULL`. A `LINKED` nested volume is linked only when its explicit disk-number claim matches exactly one valid parent disk number; contradictions are safely normalized to `UNASSOCIATED` with no link. Device-level volumes remain unassociated or ambiguous and cannot point to a specific disk.

**Regression coverage:** DTO tests validate legal/illegal statuses and forged nested IDs. Inventory service tests exercise valid linked and device-level ambiguous/unassociated persistence, plus contradictory nested link claims.

### 5. Explicit capacity provenance — Fixed in source

**Root cause:** a byte-valued `physicalCapacityBytes` field could be interpreted as physical capacity even when `capacitySource` was absent or invalid.

**Implementation:** the backend persists/display-classifies a capacity as `PHYSICAL_DEVICE` only when the incoming source explicitly normalizes to that enum. Missing, null, invalid, `OS_DISK`, or `UNKNOWN` sources never promote bytes. Where a legacy `totalSpaceGb` value exists, normalization preserves it only as OS-disk capacity; otherwise the source is `UNKNOWN`. The frontend applies the same provenance rule, including for device-list CSV labels. The existing UTF-8 BOM and all-row export behavior are unchanged.

**Regression coverage:** backend normalization covers missing, null, invalid, legacy OS-only, explicit physical, and explicit unknown sources; frontend helper tests cover missing/null/invalid/unknown source and physical display only with explicit source.

### 6. Business sign-off — Blocked

No behavior was changed for either requested decision.

#### A. ADMIN scope

- **Current behavior:** `inventory.devices.view_all` is the only fleet-wide bypass. Without it, an ADMIN is scoped to the ADMIN account's own branch. List returns no devices when that branch is absent; detail/barcode/movements and export reject an ADMIN with no assigned branch. A requested branch can narrow scope but cannot widen it. EMPLOYEE and MANAGER scopes are likewise enforced by the shared scope model.
- **Permission catalog/defaults:** `inventory.devices.view` derives from legacy `inventory.view`; `inventory.devices.view_all` has no legacy derivation and is explicitly documented as sensitive/all-devices. The source default seed grants ADMIN `inventory.view`, but does not seed `inventory.devices.view_all`; effective grants in any live database may also include administrator overrides and are **Not Verified** here.
- **Effect of requiring `view_all`:** access beyond the ADMIN's own branch requires an explicit `inventory.devices.view_all` grant. Granting it widens list/detail/barcode/movements/export to fleet-wide access. Whether every ADMIN should receive that grant is a business decision, not inferred from the role name.
- **Consistency:** exact branch resolution and deny decisions are consistent across the listed surfaces. No-branch response shape differs (empty list versus rejected single-item/export operations), but each denies access absent `view_all`.

#### B. Nullable `freeSpaceGb`

- **Database:** Prisma schema declares `DiskDrive.freeSpaceGb Float?`; migration `20270101140000_physical_storage_integrity` relaxes the existing NOT NULL constraint. Migration source was reviewed but not applied.
- **API/serialization:** inventory payload DTO accepts an optional numeric field; null is treated as absent/unknown by validation/normalization. Prisma JSON serialization preserves a database null as JSON `null`. Frontend `DiskDrive` DTO type is `number | null`.
- **Frontend and CSV:** device detail presents unknown free space rather than zero. Device-list CSV exports volume free space as “unknown” when unavailable, and omits the aggregate free-space segment when the nullable legacy aggregate is absent. Existing export format/BOM was not changed.
- **Compatibility:** external API consumers are not inventoried, so clients that assume a non-null number may need adjustment. Keep the nullable contract unless the product owner explicitly approves a change and downstream consumers are assessed.

## Files changed for this remediation

Implementation and tests:

- `backend/src/modules/inventory/inventory.service.ts`
- `backend/src/modules/inventory/inventory.service.spec.ts`
- `backend/src/modules/inventory/storage-classification.util.ts`
- `backend/src/modules/inventory/storage-classification.util.spec.ts`
- `backend/src/modules/inventory/dto/inventory-payload.dto.ts`
- `backend/src/modules/inventory/dto/inventory-payload.dto.spec.ts` (created)
- `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs`
- `agent/ITAM.WindowsAgent/StorageCollectionRules.cs` (created)
- `agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj` and `Program.cs` (created)
- `frontend/src/lib/storageLabels.ts`
- `frontend/tests/storageLabels.test.ts`

Documentation:

- `docs/ai-context/README.md`
- `docs/ai-context/DATABASE.md`
- `docs/ai-context/DECISIONS.md`
- `docs/ai-context/KNOWN_ISSUES.md`
- `docs/ai-context/LATEST_HANDOVER.md`
- `docs/ai-context/MODULES.md`
- `docs/ai-context/SECURITY_AUDIT.md`
- `docs/ai-context/WINDOWS_AGENT.md`
- `docs/ai-context/PHYSICAL_STORAGE_REMEDIATION_REPORT.md` (created)

This list identifies files touched for this remediation; it is not a complete list of pre-existing worktree changes.

## Actual verification results

| Verification type | Command | Actual result |
|---|---|---|
| Targeted backend unit tests | `cd backend && ./node_modules/.bin/jest src/modules/inventory/inventory.service.spec.ts src/modules/inventory/storage-classification.util.spec.ts src/modules/inventory/dto/inventory-payload.dto.spec.ts --runInBand` | 3 suites passed; 66 tests passed |
| Backend type-check | `cd backend && ./node_modules/.bin/tsc --noEmit` | Passed |
| Full backend test suite | `cd backend && npm test -- --runInBand` | 41 suites passed, 2 skipped; 416 tests passed, 2 skipped |
| Backend build | `cd backend && npm run build` | Passed |
| Agent storage rules | `dotnet run --project agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj` | 73/73 checks passed |
| Windows Agent project build | `dotnet build agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj --no-restore` | Passed; 0 warnings, 0 errors. This is not an MSI build/package/sign/release. |
| Frontend storage helper tests | `cd frontend && node --experimental-strip-types --test tests/storageLabels.test.ts` | 14 passed; 0 failed |
| Frontend type-check and production build | `cd frontend && npm run build` | Passed (`tsc` and Vite production build) |
| Diff whitespace check | `git diff --check` | Reports four pre-existing trailing blank lines in unrelated files: `agent/Install-ITAMAgent-Gpo.ps1`, `backend/src/modules/tickets/tickets.service.spec.ts`, `backend/src/modules/windows-agent/windows-agent.guard.ts`, `frontend/src/lib/api.ts`. They were not changed as unrelated work. Untracked new documentation is not checked by Git's diff check. |

## Migration and data impact

- Reviewed source for `backend/prisma/migrations/20270101120000_physical_storage_inventory` and `backend/prisma/migrations/20270101140000_physical_storage_integrity`; neither was rewritten or applied.
- The first migration adds nullable disk metadata/capacity columns and the `StorageVolume` table with device/disk indexes. The second adds capacity/association provenance, device collection status/issues, volume association metadata, and relaxes `DiskDrive.freeSpaceGb` from NOT NULL to nullable. That nullability change is intentional in the existing design but remains a business sign-off topic; this remediation did not modify either migration or add DDL.
- No schema change was required by these fixes, so no migration was added.
- No database command or live migration-status query was run. Local/staging/production migration state remains **Not Verified**.
- No data rewrite or backfill is part of this remediation.

## Remaining risks and explicitly NOT VERIFIED

- Real Windows hardware testing for known HDD, SATA SSD, NVMe, RAID/Storage Spaces, virtual, and USB layouts.
- WMI provider behavior on supported Windows versions and the Win32 fallback on older hosts.
- Live integration of Agent snapshots into a database and retention of prior complete inventory after actual partial/failed scans.
- Live multi-account RBAC tests for ADMIN/MANAGER/EMPLOYEE, including deployed role/account overrides.
- Browser visual verification and a downloaded CSV opened in Excel; source/helper/build checks only were performed.
- Current migration state in any database.
- External API consumers of nullable `freeSpaceGb`.
- Per-field provenance authenticity beyond the existing authenticated Agent payload trust boundary.

No secrets/signing configuration, deployment configuration, API routes, payload field names, role permissions, migrations, or production data were changed. No MSI was built/signed/released; no migration was applied; no deployment, staging, commit, push, reset, clean, stash, or branch switch was performed.
