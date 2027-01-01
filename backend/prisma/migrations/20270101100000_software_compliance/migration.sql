-- Software Compliance Management
--
-- Fully additive and non-destructive:
--   * extends the existing "MasterSoftware" catalog into a software policy
--     (approved version, comparison mode, criticality, scope, status)
--   * adds "InstalledSoftware"."normalizedName" for exact, indexed matching
--   * adds alias / scope-target / exemption / history tables
--   * seeds four permissions and grants them to ADMIN idempotently
--
-- It does NOT drop, rename or rewrite any existing table, column or inventory
-- row. "InstalledSoftware" rows are only given a derived lookup value.
-- "MasterSoftware"."minRequiredVersion" keeps its data and becomes the optional
-- minimum acceptable version (an empty string means "not configured").

-- ---------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------

CREATE TYPE "SoftwareVersionComparisonMode" AS ENUM ('EXACT_VERSION', 'MINIMUM_VERSION');
CREATE TYPE "SoftwareCriticality" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE "SoftwareScopeMode" AS ENUM ('ALL_DEVICES', 'SELECTED');
CREATE TYPE "SoftwareScopeTargetType" AS ENUM ('BRANCH', 'DEVICE');
CREATE TYPE "SoftwarePolicyChangeAction" AS ENUM (
  'CREATED', 'UPDATED', 'VERSION_CHANGED', 'ENABLED', 'DISABLED',
  'SCOPE_CHANGED', 'ALIASES_CHANGED', 'EXEMPTION_ADDED', 'EXEMPTION_REMOVED'
);

-- ---------------------------------------------------------
-- 2. Policy columns on the existing catalog
-- ---------------------------------------------------------

ALTER TABLE "MasterSoftware"
  ADD COLUMN "publisher" TEXT,
  ADD COLUMN "category" TEXT,
  ADD COLUMN "approvedVersion" TEXT,
  ADD COLUMN "comparisonMode" "SoftwareVersionComparisonMode" NOT NULL DEFAULT 'MINIMUM_VERSION',
  ADD COLUMN "criticality" "SoftwareCriticality" NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN "scopeMode" "SoftwareScopeMode" NOT NULL DEFAULT 'ALL_DEVICES',
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "MasterSoftware" ALTER COLUMN "minRequiredVersion" SET DEFAULT '';

-- Preserve the meaning of previously configured rows: they were expressed as a
-- minimum required version, so it becomes the approved version under the
-- MINIMUM_VERSION comparison mode.
UPDATE "MasterSoftware"
SET "approvedVersion" = "minRequiredVersion"
WHERE "approvedVersion" IS NULL
  AND btrim("minRequiredVersion") <> '';

CREATE INDEX "MasterSoftware_isActive_category_idx" ON "MasterSoftware" ("isActive", "category");

-- ---------------------------------------------------------
-- 3. Normalized installed-software name (exact indexed matching)
-- ---------------------------------------------------------
-- The application normalization (backend/src/common/software/software-matching.ts)
-- lowercases, collapses whitespace and removes trademark symbols. The SQL below
-- reproduces the same rules so historical rows match new inventory rows.

ALTER TABLE "InstalledSoftware" ADD COLUMN "normalizedName" TEXT NOT NULL DEFAULT '';

UPDATE "InstalledSoftware"
SET "normalizedName" = btrim(lower(regexp_replace(regexp_replace("name", '[™®©]', '', 'g'), '\s+', ' ', 'g')))
WHERE "normalizedName" = '';

CREATE INDEX "InstalledSoftware_normalizedName_idx" ON "InstalledSoftware" ("normalizedName");

-- ---------------------------------------------------------
-- 4. Policy matching aliases
-- ---------------------------------------------------------

CREATE TABLE "SoftwarePolicyAlias" (
  "id" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "publisher" TEXT,
  "normalizedPublisher" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SoftwarePolicyAlias_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SoftwarePolicyAlias_policyId_normalizedName_normalizedPublisher_key"
  ON "SoftwarePolicyAlias" ("policyId", "normalizedName", "normalizedPublisher");
CREATE INDEX "SoftwarePolicyAlias_normalizedName_idx" ON "SoftwarePolicyAlias" ("normalizedName");

ALTER TABLE "SoftwarePolicyAlias"
  ADD CONSTRAINT "SoftwarePolicyAlias_policyId_fkey"
  FOREIGN KEY ("policyId") REFERENCES "MasterSoftware"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------
-- 5. Target scope (all devices or selected devices / branches)
-- ---------------------------------------------------------

CREATE TABLE "SoftwarePolicyTarget" (
  "id" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "targetType" "SoftwareScopeTargetType" NOT NULL,
  "targetKey" TEXT NOT NULL,
  "branchName" TEXT,
  "deviceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SoftwarePolicyTarget_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SoftwarePolicyTarget_policyId_targetKey_key"
  ON "SoftwarePolicyTarget" ("policyId", "targetKey");
CREATE INDEX "SoftwarePolicyTarget_policyId_idx" ON "SoftwarePolicyTarget" ("policyId");
CREATE INDEX "SoftwarePolicyTarget_deviceId_idx" ON "SoftwarePolicyTarget" ("deviceId");
CREATE INDEX "SoftwarePolicyTarget_branchName_idx" ON "SoftwarePolicyTarget" ("branchName");

ALTER TABLE "SoftwarePolicyTarget"
  ADD CONSTRAINT "SoftwarePolicyTarget_policyId_fkey"
  FOREIGN KEY ("policyId") REFERENCES "MasterSoftware"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SoftwarePolicyTarget"
  ADD CONSTRAINT "SoftwarePolicyTarget_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------
-- 6. Explicit approved exemptions
-- ---------------------------------------------------------

CREATE TABLE "SoftwarePolicyExemption" (
  "id" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdById" TEXT,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SoftwarePolicyExemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SoftwarePolicyExemption_policyId_deviceId_key"
  ON "SoftwarePolicyExemption" ("policyId", "deviceId");
CREATE INDEX "SoftwarePolicyExemption_deviceId_idx" ON "SoftwarePolicyExemption" ("deviceId");
CREATE INDEX "SoftwarePolicyExemption_policyId_idx" ON "SoftwarePolicyExemption" ("policyId");

ALTER TABLE "SoftwarePolicyExemption"
  ADD CONSTRAINT "SoftwarePolicyExemption_policyId_fkey"
  FOREIGN KEY ("policyId") REFERENCES "MasterSoftware"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SoftwarePolicyExemption"
  ADD CONSTRAINT "SoftwarePolicyExemption_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------
-- 7. Policy change history
-- ---------------------------------------------------------

CREATE TABLE "SoftwarePolicyHistory" (
  "id" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "actorId" TEXT,
  "action" "SoftwarePolicyChangeAction" NOT NULL,
  "summary" TEXT NOT NULL,
  "changes" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SoftwarePolicyHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SoftwarePolicyHistory_policyId_createdAt_idx"
  ON "SoftwarePolicyHistory" ("policyId", "createdAt");

ALTER TABLE "SoftwarePolicyHistory"
  ADD CONSTRAINT "SoftwarePolicyHistory_policyId_fkey"
  FOREIGN KEY ("policyId") REFERENCES "MasterSoftware"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------
-- 8. Permissions (idempotent)
-- ---------------------------------------------------------

INSERT INTO "Permission" (
  "id", "key", "module", "action", "labelAr", "labelEn", "isSensitive", "sortOrder", "createdAt", "updatedAt"
)
VALUES
  (gen_random_uuid()::text, 'software.compliance.view', 'software', 'compliance_view',
   'عرض توافق البرامج', 'View software compliance', false, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'software.compliance.export', 'software', 'compliance_export',
   'تصدير تقارير توافق البرامج', 'Export software compliance reports', false, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'software.policies.create', 'software', 'policies_create',
   'إنشاء سياسات البرامج', 'Create software policies', true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'software.policies.update', 'software', 'policies_update',
   'تعديل سياسات البرامج وإصداراتها', 'Update software policies and versions', true, 40, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'software.policies.disable', 'software', 'policies_disable',
   'تعطيل سياسات البرامج', 'Disable software policies', true, 50, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("role", "permissionId")
SELECT 'ADMIN'::"UserRole", p."id"
FROM "Permission" p
WHERE p."key" IN (
  'software.compliance.view',
  'software.compliance.export',
  'software.policies.create',
  'software.policies.update',
  'software.policies.disable'
)
ON CONFLICT ("role", "permissionId") DO NOTHING;
