-- Accurate physical storage inventory
--
-- Fully additive and non-destructive:
--   * adds nullable manufacturer / capacity / interface / form-factor columns to
--     the existing "DiskDrive" table (physical disks)
--   * adds the "StorageVolume" table (logical volumes / partitions), kept
--     separate from physical disks
--
-- It does NOT drop, rename or rewrite any existing table, column or inventory
-- row. Existing rows keep NULL for the new columns, which the Workspace renders
-- as "not detected" instead of inventing a value. "DiskType" keeps its legacy
-- 'NVME' value so old rows and old Agents stay readable; new Agents send
-- HDD/SSD/UNKNOWN and report NVMe as an interface instead.

-- ---------------------------------------------------------
-- 1. Physical disk attributes
-- ---------------------------------------------------------

ALTER TABLE "DiskDrive"
  ADD COLUMN "physicalCapacityBytes" DOUBLE PRECISION,
  ADD COLUMN "model" TEXT,
  ADD COLUMN "manufacturer" TEXT,
  ADD COLUMN "firmwareRevision" TEXT,
  ADD COLUMN "storageInterface" TEXT,
  ADD COLUMN "formFactor" TEXT,
  ADD COLUMN "diskNumber" INTEGER;

-- ---------------------------------------------------------
-- 2. Logical volumes / partitions
-- ---------------------------------------------------------

CREATE TABLE "StorageVolume" (
  "id" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "diskDriveId" TEXT,
  "driveLetter" TEXT,
  "volumeLabel" TEXT,
  "fileSystem" TEXT,
  "driveType" TEXT,
  "capacityBytes" DOUBLE PRECISION,
  "freeBytes" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StorageVolume_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StorageVolume_deviceId_idx" ON "StorageVolume"("deviceId");
CREATE INDEX "StorageVolume_diskDriveId_idx" ON "StorageVolume"("diskDriveId");

ALTER TABLE "StorageVolume"
  ADD CONSTRAINT "StorageVolume_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StorageVolume"
  ADD CONSTRAINT "StorageVolume_diskDriveId_fkey"
  FOREIGN KEY ("diskDriveId") REFERENCES "DiskDrive"("id") ON DELETE SET NULL ON UPDATE CASCADE;
