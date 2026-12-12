CREATE TYPE "AssetRetirementReason" AS ENUM ('BROKEN', 'OBSOLETE', 'LOST_OR_STOLEN', 'OTHER');

ALTER TABLE "TrackedAsset"
  ADD COLUMN "retiredAt" TIMESTAMP(3),
  ADD COLUMN "retirementReason" "AssetRetirementReason",
  ADD COLUMN "retirementNotes" TEXT,
  ADD COLUMN "retiredById" TEXT,
  ADD COLUMN "retiredByName" TEXT;

CREATE INDEX "TrackedAsset_retiredAt_idx" ON "TrackedAsset"("retiredAt");
