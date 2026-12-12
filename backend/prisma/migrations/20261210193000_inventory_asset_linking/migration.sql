ALTER TABLE "Device"
ADD COLUMN "computerManufacturer" TEXT,
ADD COLUMN "computerModel" TEXT,
ADD COLUMN "computerSerialNumber" TEXT,
ADD COLUMN "linkedAssetId" TEXT;

CREATE UNIQUE INDEX "Device_linkedAssetId_key" ON "Device"("linkedAssetId");
CREATE INDEX "Device_computerSerialNumber_idx" ON "Device"("computerSerialNumber");
CREATE INDEX "Device_linkedAssetId_idx" ON "Device"("linkedAssetId");

ALTER TABLE "Device"
ADD CONSTRAINT "Device_linkedAssetId_fkey"
FOREIGN KEY ("linkedAssetId") REFERENCES "TrackedAsset"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
