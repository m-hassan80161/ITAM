CREATE TABLE "AssetTypeOption" (
    "id" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "codePrefix" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AssetTypeOption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetTypeOption_codePrefix_key" ON "AssetTypeOption"("codePrefix");

INSERT INTO "AssetTypeOption" ("id", "nameAr", "nameEn", "codePrefix")
VALUES
    ('PRINTER', 'طابعة', 'Printer', 'PRN'),
    ('SCANNER', 'ماسح ضوئي', 'Scanner', 'SCN'),
    ('PC', 'كمبيوتر', 'Computer', 'PC'),
    ('MONITOR', 'شاشة', 'Monitor', 'MON'),
    ('OTHER', 'أخرى', 'Other', 'OTH');

ALTER TABLE "TrackedAsset"
ALTER COLUMN "type" TYPE TEXT USING "type"::TEXT;

ALTER TABLE "AssetCodeCounter"
ALTER COLUMN "type" TYPE TEXT USING "type"::TEXT;

ALTER TABLE "TrackedAsset"
ADD CONSTRAINT "TrackedAsset_type_fkey"
FOREIGN KEY ("type") REFERENCES "AssetTypeOption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssetCodeCounter"
ADD CONSTRAINT "AssetCodeCounter_type_fkey"
FOREIGN KEY ("type") REFERENCES "AssetTypeOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP TYPE "AssetType";
