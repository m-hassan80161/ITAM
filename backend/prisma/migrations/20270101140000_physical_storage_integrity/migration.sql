-- Physical storage inventory — audit remediation (additive)
--
-- Follow-up to 20270101120000_physical_storage_inventory. It records how a
-- capacity was established, how complete the collection was, and how volumes
-- relate to disks, so the Workspace never presents an unverified number.
--
-- Non-destructive:
--   * "DiskDrive"."freeSpaceGb" only becomes nullable (unknown free space is no
--     longer stored as 0). No row is updated or deleted.
--   * every other change adds a column/array with a NULL or empty default.
--
-- It does NOT drop, rename or rewrite existing tables, columns, enum values or
-- inventory rows.

-- ---------------------------------------------------------
-- 1. Device: completeness of the last storage collection
-- ---------------------------------------------------------

ALTER TABLE "Device"
  ADD COLUMN "storageCollectionStatus" TEXT,
  ADD COLUMN "storageCollectionAt" TIMESTAMP(3),
  ADD COLUMN "storageCollectionIssues" TEXT[] DEFAULT ARRAY[]::TEXT[];

UPDATE "Device" SET "storageCollectionIssues" = ARRAY[]::TEXT[]
WHERE "storageCollectionIssues" IS NULL;

ALTER TABLE "Device" ALTER COLUMN "storageCollectionIssues" SET NOT NULL;

-- ---------------------------------------------------------
-- 2. Physical disk: capacity provenance + disk/OS association
-- ---------------------------------------------------------

ALTER TABLE "DiskDrive"
  ADD COLUMN "capacitySource" TEXT,
  ADD COLUMN "associationStatus" TEXT;

-- Unknown free space must stay unknown instead of 0.
ALTER TABLE "DiskDrive" ALTER COLUMN "freeSpaceGb" DROP NOT NULL;

-- ---------------------------------------------------------
-- 3. Logical volume: association status for unassociated/ambiguous volumes
-- ---------------------------------------------------------

ALTER TABLE "StorageVolume"
  ADD COLUMN "associationStatus" TEXT,
  ADD COLUMN "associatedDiskNumbers" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

UPDATE "StorageVolume" SET "associatedDiskNumbers" = ARRAY[]::INTEGER[]
WHERE "associatedDiskNumbers" IS NULL;

ALTER TABLE "StorageVolume" ALTER COLUMN "associatedDiskNumbers" SET NOT NULL;
