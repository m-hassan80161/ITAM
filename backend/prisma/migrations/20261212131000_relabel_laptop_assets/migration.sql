DO $$
DECLARE
    laptop_prefix TEXT;
    asset_row RECORD;
    next_number INTEGER;
    new_code TEXT;
BEGIN
    SELECT "codePrefix" INTO laptop_prefix FROM "AssetTypeOption" WHERE "id" = 'LAPTOP';
    IF laptop_prefix IS NULL THEN
        RETURN;
    END IF;

    FOR asset_row IN
        SELECT a."id", a."assetCode", a."serialNumber"
        FROM "TrackedAsset" a
        JOIN "Device" d ON d."linkedAssetId" = a."id"
        WHERE d."formFactor"::text = 'LAPTOP' AND a."type" = 'PC'
        ORDER BY a."createdAt", a."assetCode"
    LOOP
        INSERT INTO "AssetCodeCounter" ("type", "lastNumber")
        VALUES ('LAPTOP', 1)
        ON CONFLICT ("type") DO UPDATE SET "lastNumber" = "AssetCodeCounter"."lastNumber" + 1
        RETURNING "lastNumber" INTO next_number;

        new_code := laptop_prefix || '-' || lpad(next_number::text, 6, '0');

        UPDATE "TrackedAsset"
        SET "type" = 'LAPTOP',
            "assetCode" = new_code,
            "serialNumber" = CASE
                WHEN "serialNumber" = asset_row."assetCode" THEN new_code
                ELSE "serialNumber"
            END
        WHERE "id" = asset_row."id";
    END LOOP;
END $$;
