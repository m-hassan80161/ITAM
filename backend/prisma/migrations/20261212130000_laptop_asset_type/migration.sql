INSERT INTO "AssetTypeOption" ("id", "nameAr", "nameEn", "codePrefix")
SELECT 'LAPTOP', 'لابتوب', 'Laptop', 'LAP'
WHERE NOT EXISTS (
    SELECT 1 FROM "AssetTypeOption" WHERE "id" = 'LAPTOP' OR "codePrefix" = 'LAP'
);
