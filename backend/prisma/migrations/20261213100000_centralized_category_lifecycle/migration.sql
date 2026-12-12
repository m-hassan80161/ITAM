DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "LookupOption"
    GROUP BY "kind", lower(regexp_replace(btrim("name"), '[[:space:]]+', ' ', 'g'))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'LookupOption contains names that collide after normalization; reconcile them before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "AssetTypeOption"
    GROUP BY lower(regexp_replace(btrim("nameAr"), '[[:space:]]+', ' ', 'g'))
    HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM "AssetTypeOption"
    GROUP BY lower(regexp_replace(btrim("nameEn"), '[[:space:]]+', ' ', 'g'))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'AssetTypeOption contains names that collide after normalization; reconcile them before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Branch"
    GROUP BY lower(regexp_replace(btrim("name"), '[[:space:]]+', ' ', 'g'))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Branch contains names that collide after normalization; reconcile them before applying this migration';
  END IF;
END $$;

ALTER TABLE "LookupOption"
  ADD COLUMN "normalizedName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "LookupOption"
SET "normalizedName" = lower(regexp_replace(btrim("name"), '[[:space:]]+', ' ', 'g'));

ALTER TABLE "LookupOption" ALTER COLUMN "normalizedName" DROP DEFAULT;
CREATE UNIQUE INDEX "LookupOption_kind_normalizedName_key" ON "LookupOption"("kind", "normalizedName");
CREATE INDEX "LookupOption_kind_isActive_name_idx" ON "LookupOption"("kind", "isActive", "name");

WITH department_names AS (
  SELECT "department" AS name FROM "AdminAccount"
  UNION ALL SELECT "department" FROM "TrackedAsset"
  UNION ALL SELECT "departmentId" FROM "Ticket"
  UNION ALL SELECT "fromDepartment" FROM "AssetLocationHistory"
  UNION ALL SELECT "toDepartment" FROM "AssetLocationHistory"
), normalized AS (
  SELECT DISTINCT ON (lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')))
    btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g')) AS name,
    lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')) AS "normalizedName"
  FROM department_names
  WHERE name IS NOT NULL AND btrim(name) <> ''
  ORDER BY lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')), name
)
INSERT INTO "LookupOption" ("id", "kind", "name", "normalizedName", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'DEPARTMENT', name, "normalizedName", true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM normalized
ON CONFLICT ("kind", "normalizedName") DO NOTHING;

ALTER TABLE "AssetTypeOption"
  ADD COLUMN "normalizedNameAr" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "normalizedNameEn" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

UPDATE "AssetTypeOption"
SET
  "normalizedNameAr" = lower(regexp_replace(btrim("nameAr"), '[[:space:]]+', ' ', 'g')),
  "normalizedNameEn" = lower(regexp_replace(btrim("nameEn"), '[[:space:]]+', ' ', 'g'));

ALTER TABLE "AssetTypeOption"
  ALTER COLUMN "normalizedNameAr" DROP DEFAULT,
  ALTER COLUMN "normalizedNameEn" DROP DEFAULT;

CREATE UNIQUE INDEX "AssetTypeOption_normalizedNameAr_key" ON "AssetTypeOption"("normalizedNameAr");
CREATE UNIQUE INDEX "AssetTypeOption_normalizedNameEn_key" ON "AssetTypeOption"("normalizedNameEn");
CREATE INDEX "AssetTypeOption_isActive_nameAr_id_idx" ON "AssetTypeOption"("isActive", "nameAr", "id");

ALTER TABLE "Branch"
  ADD COLUMN "normalizedName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

UPDATE "Branch"
SET "normalizedName" = lower(regexp_replace(btrim("name"), '[[:space:]]+', ' ', 'g'));

ALTER TABLE "Branch" ALTER COLUMN "normalizedName" DROP DEFAULT;
CREATE UNIQUE INDEX "Branch_normalizedName_key" ON "Branch"("normalizedName");
CREATE INDEX "Branch_isActive_name_idx" ON "Branch"("isActive", "name");

WITH branch_names AS (
  SELECT "branch" AS name FROM "AdminAccount"
  UNION ALL SELECT unnest("managedBranches") FROM "AdminAccount"
  UNION ALL SELECT "branch" FROM "TrackedAsset"
  UNION ALL SELECT "branch" FROM "Ticket"
  UNION ALL SELECT "originBranch" FROM "Ticket"
  UNION ALL SELECT "branch" FROM "BranchPattern"
), normalized AS (
  SELECT DISTINCT ON (lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')))
    btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g')) AS name,
    lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')) AS "normalizedName"
  FROM branch_names
  WHERE name IS NOT NULL AND btrim(name) <> ''
  ORDER BY lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')), name
)
INSERT INTO "Branch" ("name", "normalizedName", "isActive", "createdAt", "updatedAt")
SELECT name, "normalizedName", false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM normalized
ON CONFLICT DO NOTHING;
