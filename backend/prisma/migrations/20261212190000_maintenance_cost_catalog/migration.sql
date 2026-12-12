ALTER TABLE "AssetMaintenance"
  ADD COLUMN "laborCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "totalCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "costRecorded" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "MaintenanceCatalogItem" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "unitPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MaintenanceCatalogItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetMaintenanceItem" (
  "id" TEXT NOT NULL,
  "maintenanceId" TEXT NOT NULL,
  "catalogItemId" TEXT,
  "itemName" TEXT NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unitPrice" DECIMAL(12,2) NOT NULL,
  "totalPrice" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetMaintenanceItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MaintenanceCatalogItem_normalizedName_key"
  ON "MaintenanceCatalogItem"("normalizedName");
CREATE INDEX "MaintenanceCatalogItem_isActive_name_id_idx"
  ON "MaintenanceCatalogItem"("isActive", "name", "id");
CREATE INDEX "AssetMaintenanceItem_maintenanceId_id_idx"
  ON "AssetMaintenanceItem"("maintenanceId", "id");
CREATE INDEX "AssetMaintenanceItem_catalogItemId_idx"
  ON "AssetMaintenanceItem"("catalogItemId");
CREATE INDEX "AssetMaintenance_assetId_maintenanceDate_id_idx"
  ON "AssetMaintenance"("assetId", "maintenanceDate", "id");
CREATE INDEX "AssetMaintenance_maintenanceDate_assetId_idx"
  ON "AssetMaintenance"("maintenanceDate", "assetId");

ALTER TABLE "AssetMaintenanceItem"
  ADD CONSTRAINT "AssetMaintenanceItem_maintenanceId_fkey"
  FOREIGN KEY ("maintenanceId") REFERENCES "AssetMaintenance"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssetMaintenanceItem"
  ADD CONSTRAINT "AssetMaintenanceItem_catalogItemId_fkey"
  FOREIGN KEY ("catalogItemId") REFERENCES "MaintenanceCatalogItem"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

WITH legacy AS (
  SELECT
    "id",
    btrim(regexp_replace("name", '[[:space:]]+', ' ', 'g')) AS "name",
    lower(btrim(regexp_replace("name", '[[:space:]]+', ' ', 'g'))) AS "normalizedName",
    "createdAt",
    row_number() OVER (
      PARTITION BY lower(btrim(regexp_replace("name", '[[:space:]]+', ' ', 'g')))
      ORDER BY "createdAt", "id"
    ) AS "itemRank"
  FROM "LookupOption"
  WHERE "kind" = 'MAINTENANCE_ACTION'
)
INSERT INTO "MaintenanceCatalogItem" (
  "id", "name", "normalizedName", "unitPrice", "isActive", "createdAt", "updatedAt"
)
SELECT "id", "name", "normalizedName", 0, true, "createdAt", "createdAt"
FROM legacy
WHERE "itemRank" = 1 AND "name" <> ''
ON CONFLICT ("normalizedName") DO NOTHING;
