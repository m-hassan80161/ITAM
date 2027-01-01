# Physical Storage Duplication and Automatic Agent Update Checks

**Date:** 2027-01-01  
**Status:** Source changes and targeted tests completed; real Windows hardware behavior is **Not Verified**.

## Summary

This follow-up addresses duplicate OS/physical storage representations, duplicate volume observations, contradictory volume association labels, and the request for update discovery without pressing the tray button.

The Agent now merges an OS disk with a physical-device observation only when both report the same non-empty `MSFT_StorageObject.UniqueId` and that ID is unique in each query result. Disk number, capacity, model, bus, RAID, and virtualization are not used to invent a match. Volumes prefer this stable identity over provider-specific `ObjectId` values, so a `C:` volume reached once from the volume list and again through its disk/partition association is represented once. Uncertain or conflicting observations remain unassociated; missing stable volume identity or conflicting volume metadata makes the collection `PARTIAL`.

The Agent already performed startup and hourly update checks. The hourly checks now use a stable, per-machine phase within each hour to spread requests across a fleet without increasing their frequency. An administrator/tray request can still perform an immediate check.

## Findings and status

| Area | Status | Root cause and remediation |
|---|---|---|
| OS disk and physical device shown as two storage records | **Fixed when a unique identity match is available** | The collector previously kept all `MSFT_Disk` and `MSFT_PhysicalDisk` observations separate. It now merges only a one-to-one exact `UniqueId` match. Missing, duplicate, or different IDs remain separate with no copied physical identity. |
| `C:` and system volumes duplicated | **Fixed in Agent source; collector behavior not verified on the reported Windows device** | Volume identity preferred `ObjectId`, which Microsoft documents may differ when the same object is seen through different provider paths. The collector now prefers `UniqueId`, then a normalized drive letter for legacy/provider views, then `ObjectId` and a query-path fallback. |
| Missing/conflicting volume identity metadata | **Fixed in source and rule-tested** | A volume without a stable identity is not treated as an authoritative deduplication result. If records sharing an identity disagree on drive letter or capacity, the Agent emits the volume unassociated. Both conditions make the snapshot `PARTIAL`; it does not persist a newly guessed disk link or replace complete inventory. |
| `Not linked to a disk` alongside `Linked` | **Fixed in frontend helper and tested** | Device-level volume rows have no disk object. A stale persisted `LINKED` status is normalized to `UNASSOCIATED` for that display row, and candidate disk numbers are cleared. `AMBIGUOUS` remains ambiguous. |
| Physical disk capacity vs OS/volume capacity | **Preserved** | A merged record keeps manufacturer model/serial and `physicalCapacityBytes` only from `MSFT_PhysicalDisk`. Disk number, volume relationships, and legacy OS GiB values come from the OS-disk observation. Volume sizes remain on volume records. If physical provenance is unavailable, the OS capacity source is retained instead of promoting a byte value. |
| PARTIAL/FAILED replacement safety | **Preserved; backend regression-tested** | Ingestion behavior is unchanged: only `COMPLETE` storage snapshots replace stored storage rows. `PARTIAL` and `FAILED` keep the previous complete inventory. Missing stable volume identities and conflicting volume identities now make the snapshot `PARTIAL`. |
| Automatic update discovery | **Fixed for staggered recurring checks; automatic behavior already existed** | The service checks at startup and then hourly without user interaction. Recurring hourly checks now use a deterministic SHA-256 phase derived from the machine name, distributing requests across an hour while preserving the one-hour cadence. Tray/admin requests remain immediate. |

## Windows identity and association policy

`MSFT_StorageObject.UniqueId` is used because Microsoft's documentation says it identifies the same logical storage object across provider views; its `ObjectId` can differ for the same object reached through separate paths. The merge requires an exact, non-empty, one-to-one match between the `MSFT_Disk` and `MSFT_PhysicalDisk` query results. Duplicated IDs on either side are treated as ambiguous and do not merge.

This does not establish that the reported device actually has a matching `UniqueId`; that must be checked on the actual device. The implementation deliberately retains both records if the provider does not expose a matching identity. This can leave two rows on a machine whose WMI provider does not supply cross-view matching IDs, but avoids assigning a manufacturer model, serial, or physical capacity on a guess.

The underlying documented volume path remains `MSFT_Disk → MSFT_DiskToPartition → MSFT_PartitionToVolume → MSFT_Volume`. A volume claimed by more than one OS disk remains one device-level `AMBIGUOUS` row. No storage capacity matching or name/model matching is performed.

## Files changed

- `agent/ITAM.WindowsAgent/StorageCollectionRules.cs` — canonical volume identity key, conflict tracking, exact unique-ID merge, and safe unassociated/ambiguous outcomes.
- `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs` — uses `UniqueId` evidence for disk correlation; flags missing/conflicting volume identities; prioritizes volume identity correctly.
- `agent/ITAM.WindowsAgent/AgentUpdateScheduleRules.cs` — deterministic per-device phase calculation for the existing hourly update-check interval.
- `agent/ITAM.WindowsAgent/AgentWorker.cs` — schedules recurring update checks at the per-device hourly phase.
- `agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj` — includes the production scheduler rules in the dependency-free rule harness.
- `agent/ITAM.StorageRules.Checks/Program.cs` — regressions for volume de-duplication, conflicts, exact disk identity correlation, ambiguous mappings, and update scheduling.
- `frontend/src/lib/storageLabels.ts` — prevents an actual device-level row from being labelled `LINKED` when it has no disk.
- `frontend/tests/storageLabels.test.ts` — regression for stale `LINKED` status on a diskless row.
- `docs/ai-context/WINDOWS_AGENT.md`, `DECISIONS.md`, `PHYSICAL_STORAGE_REMEDIATION_REPORT.md`, and `README.md` — current behavior, decision, and report index.
- `docs/ai-context/PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md` — this report.
- `docs/ai-context/LATEST_HANDOVER.md` — task handover.

No backend source/API contract, route, payload field name, role permission, database schema, or migration was changed.

## Regression tests and actual results

| Check | Command | Actual result |
|---|---|---|
| Agent storage/update rule checks | `dotnet run --project agent/ITAM.StorageRules.Checks/ITAM.StorageRules.Checks.csproj` | **110/110 passed** |
| Agent source build (not MSI) | `dotnet build agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj -p:EnableWindowsTargeting=true` | Passed; **0 warnings, 0 errors** |
| Storage helper regression | `cd frontend && node --test tests/storageLabels.test.ts` | **15 passed, 0 failed** |
| All frontend helper tests | `cd frontend && node --test tests/*.test.ts` | **48 passed, 0 failed** |
| Frontend type-check and production build | `cd frontend && npm run build` | Passed; TypeScript check and Vite production build completed |
| Backend inventory/storage persistence tests | `cd backend && npx jest src/modules/inventory/inventory.service.spec.ts src/modules/inventory/storage-classification.util.spec.ts --runInBand` | **2 suites passed; 64 tests passed** |

The Agent checks are a zero-dependency console harness, not a Windows WMI integration test. The Agent project build compiles the service source only; it did **not** build, sign, package, or release an MSI. The frontend build is compile/build verification, not a visual browser inspection.

## Data, migration, and compatibility impact

- No migration was created, rewritten, or applied. The existing physical-storage migrations remain untouched.
- No database backfill or direct database query was run.
- A new `COMPLETE` snapshot will replace old disk/volume rows using the existing backend behavior; this is when existing duplicate rows can disappear. A `PARTIAL` or `FAILED` scan will **not** clear them, so the duplicate rows can remain visible until a complete scan succeeds.
- API response shape and Agent payload property names are unchanged. Existing Agents continue to use their existing status fields; newly generated volume association metadata follows the same contract.
- Hourly polling frequency is unchanged. The immediate startup check remains, so a coordinated restart of a large fleet can still produce a startup request burst; only recurring hourly checks are phase-staggered.
- No business approval was needed: the existing hourly interval and Agent update protocol were preserved; no permission, schema, or API decision changed.

## Explicitly NOT VERIFIED / remaining risks

- The reported Windows device's `MSFT_Disk.UniqueId` and `MSFT_PhysicalDisk.UniqueId` values were not collected. The root cause is supported by the source behavior and identity semantics, but the exact values on that device are **Not Verified**.
- No Windows hardware matrix was run for a single SATA/NVMe drive, two physical drives, system partitions, RAID, Storage Spaces, virtual disks, USB devices, or ambiguous/missing provider IDs.
- No live Agent-to-Backend ingestion or database view was used to verify that the reported device's duplicates have disappeared.
- The Win32 fallback collector was compiled only as part of the Agent project; no older Windows host was exercised.
- No browser session or visual review of `DeviceDetail` was performed.
- Fleet request-volume distribution was verified by deterministic rule tests, not by telemetry on a large fleet.
- No update was requested from or forced on any production device; release publication, signature trust, download, installation, and successful post-update heartbeat are outside this change.

No deployment, MSI build/sign/release, migration, production configuration change, commit, push, stage, reset, clean, stash, or branch switch was performed.
