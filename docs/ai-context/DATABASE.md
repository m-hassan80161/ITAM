# Database

## Technology

- PostgreSQL 16 via Prisma 5 (`backend/prisma/schema.prisma`).
- Datasource uses `DATABASE_URL`; extensions: `pg_trgm` (preview feature `postgresqlExtensions`).
- Volatile model, enum, index, relation and migration-directory counts are intentionally omitted here. Dated source-tree counts and reproducible measurement commands are in [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md). Source declarations do not establish database state.
- **Environment-state caveat (2027-01-01):** the current shell did not have `DATABASE_URL`; `prisma migrate status` could not connect. Migration application statements below that cite past local-dev runs are historical evidence only. Current local/staging/production migration state is **Not Verified**; do not infer it from files in `prisma/migrations/`.

## Main model groups

| Group | Models (verified names) |
|---|---|
| Inventory | `Device`, `DeviceIdentity`, `DeviceIdentityResolution`, `CpuInfo`, `MotherboardInfo`, `RamModule`, `DiskDrive`, `StorageVolume`, `InstalledSoftware`, `MasterSoftware`, `DeviceComponent`, `DeviceComponentHistory`, `DeviceMovement`, `ComplianceAlert`, `GitConfig` |
| Windows Agent | `WindowsAgent`, `WindowsAgentConfigurationPassword`, `WindowsAgentEnrollment` (**deprecated**), `WindowsAgentEnrollmentPolicy` (2026-12-31), `WindowsAgentRelease`, `WindowsAgentReleaseTarget` |
| Organization | `Branch`, `BranchPattern` |
| Accounts | `AdminAccount`, `AdminSession`, `EmailVerificationChallenge`, `PasswordResetChallenge` |
| cPanel (historical registry) | `CpanelAccount` |
| Assets | `TrackedAsset`, `AssetTypeOption`, `AssetCodeCounter`, `AssetEmployee`, `AssetLocationHistory`, `AssetMaintenance`, `MaintenanceCatalogItem`, `AssetMaintenanceItem`, `AssetMaintenanceInvoice`, `AssetPhoto` |
| Tickets | `Ticket`, `TicketTransferRequest`, `TicketAttachment`, `TicketComment`, `TicketProgressUpdate`, `TicketStatusHistory`, `SlaPolicy`, `SlaPolicyTarget` |
| Knowledge | `KnowledgeArticle`, `KnowledgeAttachment` |
| Lookups/Logs | `LookupOption`, `ApplicationLog` |
| Dynamic permissions (2026-12-15) | `Permission`, `RolePermission`, `UserPermissionOverride` |
| Legacy inactive | `AdOrganizationalUnit`, `AdGroup`, `AdUser`, `AdUserGroup`, `AdSyncExclusionRule`, `DepartmentFolder`, `OnboardingRequest`, `OnboardingLog` |

## Relationships (key examples, verified in schema)

- `Device.ownerId → AdminAccount` (SetNull), `Device.linkedAssetId → TrackedAsset` (unique, SetNull).
- `WindowsAgentReleaseTarget` composite PK `(releaseId, agentId)` → cascades from both release and agent.
- Ticket attachments/comments/progress cascade from `Ticket`; comments keep denormalized author snapshots (`authorUsername`, `authorName`) for history stability.
- Ticket intake audit columns: `Ticket.affectedEmployeeId` (indexed, validated active EMPLOYEE account id), `Ticket.reportedBy` (indexed, validated active account id; defaults to the affected employee on staff intake), `Ticket.reportedVia` (`Phone` | `Walk-in` | `Other`). Added by additive migration `20261218100000_add_ticket_affected_reported_fields` (verified in schema; production apply **not verified**).
- SLA: `SlaPolicy` 1—n `SlaPolicyTarget` by priority.
- Asset maintenance: `AssetMaintenance` → items (`AssetMaintenanceItem`) and invoices (`AssetMaintenanceInvoice`), cascade deletes.
- Dynamic permissions: `RolePermission.permissionId → Permission` (cascade), `RolePermission.assignedById → AdminAccount` (SetNull); composite PK `(role, permissionId)`; indexes on `Permission(module, sortOrder)`, `RolePermission(permissionId)`, `RolePermission(role)`. Granular overrides: `UserPermissionOverride` composite PK `(userId, permissionId)`, FKs cascade from `AdminAccount`/`Permission`, `assignedById` SetNull, indexes on `(permissionId, effect)` and `(userId, effect)`. SUPER_ADMIN intentionally has **no rows** in either table (synthetic full catalog in code; override writes for SUPER_ADMIN targets are rejected).

## Device Identity (2026-12-31, additive migration — local apply not performed)

- `DeviceIdentity`: `deviceId`, `identifierType` (`BIOS_SERIAL` | `MAC`), `normalizedValue`, `isPrimary`, `firstSeenAt`, `lastSeenAt`, `status` (`ACTIVE` | `REPLACED`), timestamps. Active identifiers are unique across Devices via raw partial unique index `DeviceIdentity_active_identifier_key` (`WHERE status = 'ACTIVE'`); replaced identifiers stay as history. One Device may hold multiple active MAC rows. FKs cascade from `Device` (existing hard-delete behavior unchanged).
- `DeviceIdentityResolution`: immutable manual resolution audit (`adminId`, `pendingAgentId`, `selectedDeviceId`, `trackedAssetId`, `previousAgentIds[]`, `hardwareIdentifiers` JSON, `reason`, `resolutionResult`, `resolvedAt`). Stores scalar ids without cascading FKs so audit survives later Device/Agent removal; no secrets are stored.
- `WindowsAgent` additions: `deviceId` (FK → `Device`, `ON DELETE SET NULL`), `biosSerial`, `identityStatus` (`ACTIVE` default | `PENDING_IDENTITY_RESOLUTION`), `identityConflictReason`, `identityProofAt` (set on first authenticated heartbeat while pending). Indexes on `deviceId`, `identityStatus`.
- Migration `20261231000000_device_identity`: creates enums/tables/columns/indexes; backfills `BIOS_SERIAL` identities only from `Device.computerSerialNumber` where normalized value is valid/generic-filtered and unique across Devices (duplicates skipped, no merging, no Device/Asset mutation); inserts the `agents.identity.resolve` `Permission` row idempotently (no role grant rows; access derives from `agents.manage`). Current environment application state: **Not Verified**.
- Matching rules (implemented in `common/identity/device-identity.util.ts`): unique BIOS wins; else unique physical MAC; BIOS+MAC pointing at different Devices, duplicate BIOS, duplicate/ambiguous MAC, or no identifiers → `PENDING_IDENTITY_RESOLUTION`; valid unmatched identifiers create a Device only when no computerName collision. Never falls back to computerName for a new Agent; only an already-enrolled legacy Agent without `deviceId` adopts its own existing Device by recorded computerName after hardware checks find no conflict.

## Automatic Agent enrollment (2026-12-31, additive migration `20261231140000_automatic_agent_enrollment` — current DB state **Not Verified**)

- `AgentEnrollmentMethod` gains `AUTOMATIC` (existing `LEGACY`/`TOKEN` rows keep their value; enum values are never removed).
- New singleton model `WindowsAgentEnrollmentPolicy` (`id = "global"`, `automaticEnrollmentEnabled` default `true`, `updatedById`, `createdAt`, `updatedAt`) — the fleet-wide enrollment kill switch. The migration inserts the `global` row (`ON CONFLICT DO NOTHING`).
- The migration relabels the existing `agents.enrollment.manage` `Permission` (Arabic/English only). The key is **reused** for the new enrollment-policy API, so no role assignment or RBAC history is touched.
- Only additive statements: no table/column/enum value/row is dropped and no Agent/Device/enrollment record is modified.
- **Deprecated, retained on purpose:** `WindowsAgentEnrollment` (historical token issuance/consumption rows) and `WindowsAgent.enrollmentTokenId` (which token enrolled a pre-existing device). Nothing reads or writes them; dropping them would destroy history and cannot be undone. A future approved cleanup may archive then drop them.
- The credential itself is unchanged: 32 random bytes (base64url, 43 chars), SHA-256 hash stored in `WindowsAgent.secretHash` (unique), plaintext returned only once to the enrolling device.

## Secure Agent enrollment — historical (2026-12-31, additive migration `20261231010000_secure_agent_enrollment`; prior local-dev apply is a historical report, current state **Not Verified**)

- New enum `AgentEnrollmentMethod` (`LEGACY` | `TOKEN`).
- `WindowsAgent` additions: `enrollmentMethod` (default `LEGACY`), `enrollmentTokenId` (+ index), `credentialRevokedAt`, `credentialRotatedAt`. `enrollmentTokenId` is a scalar reference (no FK) so revoking/deleting token rows never blocks Agent rows; `credentialRevokedAt` is what `WindowsAgentGuard` enforces.
- `WindowsAgentEnrollment` additions: `label`, `deviceId` (+ index), `revokedAt` (+ index), `revokedById`, `usedByAgentId`. These are now **deprecated history** (the token architecture was removed).
- The migration also inserts the `agents.enrollment.manage` `Permission` row and grants it to `ADMIN` idempotently; that permission is now used by the automatic-enrollment policy API.

## Physical storage inventory (2027-01-01, additive migration `20270101120000_physical_storage_inventory` — **not applied** to any database)

- `DiskDrive` gains nullable `physicalCapacityBytes`, `model`, `manufacturer`, `firmwareRevision`, `storageInterface`, `formFactor`, `diskNumber`. Rows may represent independently discovered physical-device observations or OS-disk observations; the Agent never heuristically joins `MSFT_PhysicalDisk` to `MSFT_Disk`/`Win32_DiskDrive`. Existing columns are unchanged: `type` (`DiskType`), `serialNumber`, `totalSpaceGb`, `freeSpaceGb`.
  - `physicalCapacityBytes` is authoritative manufacturer-rated capacity only when `capacitySource = 'PHYSICAL_DEVICE'` and comes from the independently discovered physical-device observation (`MSFT_PhysicalDisk.Size`, decimal bytes). Presence of bytes alone is not provenance. It is stored as `DOUBLE PRECISION`, which holds every integer byte count exactly up to 2^53 (≈9 PB); no rounding is applied on write.
  - `totalSpaceGb`/`freeSpaceGb` remain **binary gibibytes** (`bytes / 1024^3`). They are kept for backward compatibility and for Agents older than 2027-01-01; the Workspace no longer re-labels them as "GB".
  - `storageInterface` (`SATA` | `NVME` | `SAS` | `USB` | `SCSI` | `OTHER` | `UNKNOWN`) and `formFactor` (`M.2` | `2.5_INCH` | `3.5_INCH` | `PCIe_CARD` | `OTHER` | `UNKNOWN`) are plain `TEXT` validated in code (not enums), so a future value never needs a data migration. `NULL` means "the reporting Agent had no such field" and is rendered as "not detected"; `'UNKNOWN'` means the hardware was queried but exposed nothing.
  - `DiskType` keeps its legacy `NVME` value so old rows and old Agents stay readable. New reports never write it: the technology is `HDD`/`SSD`/`UNKNOWN` and NVMe is recorded in `storageInterface`.
- New `StorageVolume` (logical volumes/partitions): `deviceId` (FK → `Device`, cascade), `diskDriveId` (FK → `DiskDrive`, `ON DELETE SET NULL`), `driveLetter`, `volumeLabel`, `fileSystem`, `driveType`, `capacityBytes`, `freeBytes`, `createdAt`, `updatedAt`. Indexes on `deviceId` and `diskDriveId`.
  - Volumes are separate records because one OS disk can hold several volumes and a volume cannot always be mapped to exactly one OS disk. `diskDriveId` is set only when documented disk-to-partition-to-volume associations identify exactly one OS-disk row; the disk number is not used to associate physical-device rows. Otherwise it stays `NULL`, with `AMBIGUOUS`/`UNASSOCIATED` state preserved rather than guessing from size or identifiers.
  - `capacityBytes`/`freeBytes` are the formatted volume values. They are never used to compute `DiskDrive.physicalCapacityBytes`.
- Both tables are replaced on every inventory scan for that Device (existing "current snapshot" model); this deletes only the scanned Device's own rows.
- Backward compatibility: every new column is nullable and the new table is empty for existing devices, so an older backend image can run against the migrated schema (expand-only) and an older Agent payload omitting all new fields ingests unchanged (`normalizePhysicalDisk` returns `null`s and `[]` volumes).

## Physical storage integrity (2027-01-01, additive migration `20270101140000_physical_storage_integrity` — **not applied** to any database)

Follow-up to the physical storage inventory migration after the independent review. It records capacity provenance, collection completeness and volume/disk association truthfulness.

- `DiskDrive` additions: `capacitySource` (`PHYSICAL_DEVICE` | `OS_DISK` | `UNKNOWN`) and `associationStatus` (`ASSOCIATED` | `UNASSOCIATED`; NULL for legacy rows). `freeSpaceGb` becomes **nullable** — the only non-additive change, and it only relaxes a constraint (`DROP NOT NULL`) so unknown free space is no longer stored as `0`. No row is updated, deleted or rewritten.
- `DiskDrive.physicalCapacityBytes` is meaningful **only** when an incoming capacity source is explicitly `PHYSICAL_DEVICE`; missing, null, invalid, `OS_DISK`, or `UNKNOWN` provenance never promotes a byte value. OS/RAID/virtual capacity remains OS capacity and cannot be presented as a manufacturer's physical drive capacity.
- `StorageVolume` additions: `associationStatus` (`LINKED` | `UNASSOCIATED` | `AMBIGUOUS`; NULL for legacy rows) and `associatedDiskNumbers INTEGER[] DEFAULT ARRAY[]::INTEGER[]` (the disks that claim a shared volume). A volume is stored once even when two disks claim it; `diskDriveId` stays NULL unless exactly one disk claims it.
- `Device` additions: `storageCollectionStatus` (`COMPLETE` | `PARTIAL` | `FAILED`; NULL = never reported), `storageCollectionAt`, `storageCollectionIssues TEXT[] DEFAULT ARRAY[]::TEXT[]` (machine-readable reasons). They describe the **last reported** collection, not the source of the stored rows: after a `PARTIAL`/`FAILED` scan the previously stored disks/volumes are kept and the status explains why.
- Replacement rule enforced in `inventory.service.ts` inside the inventory transaction: `COMPLETE` replaces, `PARTIAL`/`FAILED` never delete existing rows (`FAILED` never writes storage at all), and a snapshot without a status (Agent older than the completeness field) may only seed a device that has no storage rows yet. Missing/invalid required disk identifiers and failed required associations mark collection incomplete. Unexpected storage exceptions are isolated from other inventory sections. The whole delete/recreate runs in one transaction, so a failure cannot leave partially replaced storage.
- Recommended minimum model change for volumes spanning several disks (documented, **not implemented**): a `StorageVolumeDisk` join table (`volumeId`, `diskNumber`, `role`) replacing `diskDriveId`, or keeping `diskDriveId` as a nullable "primary" plus the join table for the rest.



**Migration status:** the migration directory exists in source. A later browser-verification note in `LATEST_HANDOVER.md` records that local backend startup applied it to the local development database. A current read-only status check could not run because `DATABASE_URL` is unavailable in this shell. Therefore local status is **Not Verified in this task**; staging and production are **Not Verified**. Do not interpret migration presence or this note as proof of current database state.

- **Reused, not duplicated:** `MasterSoftware` becomes the software-policy catalog (added `publisher`, `category`, `approvedVersion`, `comparisonMode`, `criticality`, `scopeMode`, `isActive`, index `(isActive, category)`); the pre-existing `minRequiredVersion` keeps its data, gains default `''` and is the optional minimum acceptable version. Existing rows are backfilled with `approvedVersion = minRequiredVersion`. `InstalledSoftware` gains `normalizedName` (+ index) written by inventory ingest and backfilled by SQL.
- Production verification on 2027-01-02 found that `MasterSoftware.description` was absent even though it is nullable in `schema.prisma`. Migration `20270102110000_add_master_software_description` adds the missing nullable `TEXT` column with `IF NOT EXISTS`; it preserves existing rows and is safe when the column already exists. It was exercised twice against a disposable PostgreSQL test database; it has **not** been applied to production or staging.
- A full fresh-database schema comparison exposed additional historical differences. Migration `20270102120000_reconcile_prisma_schema` adds nullable `ComplianceAlert.currentVersion`, restores the `laggingCount` default for future inserts, and adds missing indexes. Existing database indexes that were not represented in Prisma are now declared in the Prisma models rather than dropped. The redundant `MasterSoftware.name` index declaration was removed because its unique index already covers lookups; the existing long PostgreSQL index name for `SoftwarePolicyAlias` is mapped explicitly. No table or row is deleted or rewritten by these changes.
- `SoftwarePolicyAlias`: alternate reported names per policy with optional publisher; unique `(policyId, normalizedName, normalizedPublisher)`, index on `normalizedName`.
- `SoftwarePolicyTarget`: `BRANCH`/`DEVICE` scope entries with deterministic `targetKey`; unique `(policyId, targetKey)`; indexes on `policyId`, `deviceId`, `branchName`; `deviceId` FK cascades from `Device`.
- `SoftwarePolicyExemption`: explicit approved exemption per `(policyId, deviceId)` with `reason`, `createdById`, optional `expiresAt`.
- `SoftwarePolicyHistory`: immutable change log (`action` enum, `summary`, `changes` JSON, `actorId`, `createdAt`), index `(policyId, createdAt)`.
- New enums: `SoftwareVersionComparisonMode`, `SoftwareCriticality`, `SoftwareScopeMode`, `SoftwareScopeTargetType`, `SoftwarePolicyChangeAction`.
- Migration is additive only (no drops/renames, no inventory row modification) and seeds five `software.*` permissions plus idempotent ADMIN grants.
- Compliance results are **not persisted**: they are derived per request from the latest inventory and active policies (see the implementation report for the evaluation strategy and scale limits).

## Important indexes

The schema includes composite indexes for tickets (`[status, assignedAdminId, branch, ticketNumber]`), assets, maintenance dates, logs, and sessions. Trigram GIN indexes exist on `TrackedAsset.assetCode/modelName/serialNumber/manufacturerSerialNumber` and `AssetMaintenanceItem.itemName` for substring search. Index totals are deliberately omitted because they are volatile source counts.

**Known gap (verified):** `TicketAttachment` has **no** `@@index([ticketId])` although attachments are fetched with tickets. Proposed fix requires representative `EXPLAIN` first (finding M-07).

## Migration strategy (mandatory)

- Use ordered SQL migrations (`prisma migrate deploy`). Production CD backs up PostgreSQL (`pg_dump | gzip`, mode 600) **before** migrations and verifies required schema objects afterward.
- **Never** use `prisma db push`, `--accept-data-loss`, or resets against real data. Some migrations backfill (e.g., ticket display numbers) before adding constraints.
- Relative order matters; baseline procedures for pre-migration-history databases are documented in `docs/SETUP.md` (“Baseline a database previously managed with db push”). Read them before touching migrations.
- One historical destructive step exists: `20261124130000_agent_update_targets_and_retirement` drops `WindowsAgentServerChangeCredential`. Do not add new destructive migrations without backup + explicit approval + rollback plan.
- Prefer additive/expand-then-contract changes so image rollback remains viable (see [`INFRASTRUCTURE_AND_DEPLOYMENT.md`](./INFRASTRUCTURE_AND_DEPLOYMENT.md)).
- **2026-12-15 permissions migration** (`20261215130000_dynamic_role_permissions`): creates `Permission`/`RolePermission` only and seeds the 62-key catalog + defaults (EMPLOYEE=7, ADMIN=40, MANAGER=17) idempotently; applied **only to the local Docker development database** after a verified `pg_dump` backup (`/tmp/pre-permissions-migration.sql.gz` inside the postgres container). Existing account count (459) was unchanged. **Not applied to production.** Code also defensively reads catalog defaults if rows are absent (`PermissionsService.catalog` fallback), but production rollout still requires applying this migration deliberately.
- **2026-12-18 ticket workflow migrations** (`20261218110000_ticket_workflow_schema`, `20261218120000_ticket_workflow_data`): applied to the **local Docker development database** after a verified `pg_dump` custom-format backup (mode 600, `/tmp/itam-pre-ticket-workflow-data-20261218.dump`); production apply **not verified**. The data migration's creator/assigner backfills use deterministic `UPDATE ... FROM` subqueries selecting one valid `ApplicationLog` actor per ticket (existing `AdminAccount` only) instead of invalid `FROM LATERAL` references to the target row; the failed first run had rolled back completely before `migrate resolve --rolled-back` and re-deploy.
- **2026-12-31 Agent credential lifecycle migration** (`20261231120000_agent_credential_lifecycle`): **purely additive** — adds `WindowsAgent.credentialRotationRequestedAt`, `credentialRotationExpiresAt`, `updateCheckRequestedAt`, `updatePaused` (default `false`), `pendingServerUrl`, `pendingServerUrlSetAt`. No data migration, no index/enum/constraint change, no permission rows. Current environment application state is **Not Verified**; endpoint/schema compatibility must be confirmed against each target database before rollout. Rollback order: image first, schema later (the columns are inert without the new image).
- **Known schema drift (pre-existing, unverified in production):** `prisma migrate diff` between the local database and `schema.prisma` reports extra DB indexes created by earlier raw-SQL migrations (`Ticket_affectedEmployeeId_idx`, `Ticket_reportedBy_idx`, `Ticket_status_resolvedAt_idx`, `AssetTypeOption_isActive_nameAr_id_idx`, `Branch_isActive_name_idx`, `WindowsAgent_scanStatus_scanRequestedAt_idx`, `WindowsAgent_updateStatus_updateStatusAt_idx`) and a `UserPermissionOverride.updatedAt` DB default not declared in the schema. These predate the ticket workflow migrations and were intentionally left unchanged.

## Data storage decisions

- **Attachments/photos/invoices:** stored as Base64 data URLs in PostgreSQL text fields (`TicketAttachment.fileUrl`, `KnowledgeAttachment.fileUrl`, `AssetPhoto.fileData`, `AssetMaintenanceInvoice.fileData`). Simple and transactional today; known scaling/backup cost (M-08).
- **Agent MSI packages:** files on the `agent_release_data` volume (`AGENT_RELEASES_DIR`); only metadata + RSA signature in DB.
- **Sessions/codes:** only hashes stored (session token SHA-256; email/reset codes HMAC; passwords `scrypt`).
- **Employee accounts created from ticket intake (no schema change):** stored in existing `AdminAccount`; `username` holds the lowercased email and relies on the existing unique constraint for email-username uniqueness. `verifiedEmail` remains `null` (not verified, no activation flow), and `department` stores the canonical active `LookupOption(DEPARTMENT)` name. No new model, column, index, constraint, or migration was added; duplicate username checks are case-insensitive in service logic and unique-constraint errors map to 409.
- **Logs:** `ApplicationLog` pruned after 90 days in batches.

## Known limitations

- No partitioning/archival strategy documented for high-volume tables (inventory/software/logs) — growth pattern is **not verified** for production.
- Base64-in-DB inflates backups/restores as attachment volume grows.
- Missing `TicketAttachment.ticketId` index (above).
- Legacy inactive tables increase schema surface and migration review cost.
- Connection-pool sizing and resource limits are not declared in Compose (**not verified** at runtime for production).
