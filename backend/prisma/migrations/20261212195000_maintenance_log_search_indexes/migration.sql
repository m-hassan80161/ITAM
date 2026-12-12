CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX "TrackedAsset_assetCode_trgm_idx"
  ON "TrackedAsset" USING GIN ("assetCode" gin_trgm_ops);
CREATE INDEX "TrackedAsset_modelName_trgm_idx"
  ON "TrackedAsset" USING GIN ("modelName" gin_trgm_ops);
CREATE INDEX "TrackedAsset_serialNumber_trgm_idx"
  ON "TrackedAsset" USING GIN ("serialNumber" gin_trgm_ops);
CREATE INDEX "TrackedAsset_manufacturerSerialNumber_trgm_idx"
  ON "TrackedAsset" USING GIN ("manufacturerSerialNumber" gin_trgm_ops);
CREATE INDEX "AssetMaintenance_maintenanceDate_id_idx"
  ON "AssetMaintenance"("maintenanceDate", "id");
CREATE INDEX "AssetMaintenanceItem_itemName_trgm_idx"
  ON "AssetMaintenanceItem" USING GIN ("itemName" gin_trgm_ops);
