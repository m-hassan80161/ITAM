-- Device Identity & Manual Reassociation (additive, non-destructive)
-- Preserves all existing Device, TrackedAsset, WindowsAgent and historical data.

-- 1. Enums
CREATE TYPE "AgentIdentityStatus" AS ENUM ('ACTIVE', 'PENDING_IDENTITY_RESOLUTION');
CREATE TYPE "DeviceIdentityType" AS ENUM ('BIOS_SERIAL', 'MAC');
CREATE TYPE "DeviceIdentityStatus" AS ENUM ('ACTIVE', 'REPLACED');

-- 2. WindowsAgent identity association fields (nullable / defaulted for backward compatibility)
ALTER TABLE "WindowsAgent"
  ADD COLUMN "biosSerial" TEXT,
  ADD COLUMN "deviceId" TEXT,
  ADD COLUMN "identityStatus" "AgentIdentityStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "identityConflictReason" TEXT,
  ADD COLUMN "identityProofAt" TIMESTAMP(3);

CREATE INDEX "WindowsAgent_deviceId_idx" ON "WindowsAgent"("deviceId");
CREATE INDEX "WindowsAgent_identityStatus_idx" ON "WindowsAgent"("identityStatus");

ALTER TABLE "WindowsAgent"
  ADD CONSTRAINT "WindowsAgent_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. DeviceIdentity table
CREATE TABLE "DeviceIdentity" (
  "id" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "identifierType" "DeviceIdentityType" NOT NULL,
  "normalizedValue" TEXT NOT NULL,
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" "DeviceIdentityStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeviceIdentity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeviceIdentity_deviceId_identifierType_idx" ON "DeviceIdentity"("deviceId", "identifierType");
CREATE INDEX "DeviceIdentity_identifierType_normalizedValue_status_idx" ON "DeviceIdentity"("identifierType", "normalizedValue", "status");
CREATE INDEX "DeviceIdentity_normalizedValue_idx" ON "DeviceIdentity"("normalizedValue");

ALTER TABLE "DeviceIdentity"
  ADD CONSTRAINT "DeviceIdentity_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Active identifiers must never belong to more than one Device.
-- Historical (REPLACED) identifiers are preserved and are exempt from this constraint.
CREATE UNIQUE INDEX "DeviceIdentity_active_identifier_key"
  ON "DeviceIdentity"("identifierType", "normalizedValue")
  WHERE "status" = 'ACTIVE';

-- 4. Immutable manual resolution audit history (scalar ids, no cascading deletes)
CREATE TABLE "DeviceIdentityResolution" (
  "id" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "pendingAgentId" TEXT NOT NULL,
  "selectedDeviceId" TEXT NOT NULL,
  "trackedAssetId" TEXT,
  "previousAgentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "hardwareIdentifiers" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "resolutionResult" TEXT NOT NULL DEFAULT 'LINKED',
  "resolvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeviceIdentityResolution_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeviceIdentityResolution_pendingAgentId_idx" ON "DeviceIdentityResolution"("pendingAgentId");
CREATE INDEX "DeviceIdentityResolution_selectedDeviceId_idx" ON "DeviceIdentityResolution"("selectedDeviceId");
CREATE INDEX "DeviceIdentityResolution_adminId_idx" ON "DeviceIdentityResolution"("adminId");
CREATE INDEX "DeviceIdentityResolution_resolvedAt_idx" ON "DeviceIdentityResolution"("resolvedAt");

-- 5. Backfill BIOS serial identities from existing Device records.
-- Only unique, valid, non-generic serials are seeded; ambiguous/duplicate serials are left
-- untouched (no automatic device merging and no data mutation of existing Device rows).
WITH normalized AS (
  SELECT
    "id",
    upper(regexp_replace(btrim("computerSerialNumber"), '\s+', '', 'g')) AS norm,
    "createdAt",
    "updatedAt"
  FROM "Device"
  WHERE "computerSerialNumber" IS NOT NULL
    AND btrim("computerSerialNumber") <> ''
),
valid AS (
  SELECT *
  FROM normalized
  WHERE length(norm) BETWEEN 4 AND 100
    AND norm ~ '^[A-Z0-9][A-Z0-9._/-]*$'
    AND norm NOT IN (
      'DEFAULTSTRING', 'NOTAPPLICABLE', 'NOTSPECIFIED', 'NONE', 'SYSTEMSERIALNUMBER',
      'TOBEFILLEDBYOEM', 'TOBEFILLEDBYO.E.M.', 'TOBEFILLEDBYOEM.', 'UNKNOWN', 'N/A', 'NA',
      'OEM', '123456789', '0123456789', 'SERIALNUMBER', 'CHASSISSERIALNUMBER', '00000000',
      'SYSTEM', 'NOTAVAILABLE', 'INVALID', '12345678'
    )
    AND norm !~ '^(.)\1+$'
    AND norm !~ '(TOBEFILLED|DEFAULTSTRING|NOTAPPLICABLE|NOTSPECIFIED|SYSTEMSERIAL|CHASSISSERIAL|SERIALNUMBER|UNKNOWN)'
),
unique_norm AS (
  SELECT norm
  FROM valid
  GROUP BY norm
  HAVING count(*) = 1
)
INSERT INTO "DeviceIdentity" (
  "id", "deviceId", "identifierType", "normalizedValue", "isPrimary",
  "firstSeenAt", "lastSeenAt", "status", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid()::text,
  v."id",
  'BIOS_SERIAL'::"DeviceIdentityType",
  v.norm,
  true,
  v."createdAt",
  v."updatedAt",
  'ACTIVE'::"DeviceIdentityStatus",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM valid v
INNER JOIN unique_norm u ON u.norm = v.norm
ON CONFLICT DO NOTHING;

-- 6. Add the new permission key to the catalog table when dynamic permissions are installed.
-- Access is also derived from agents.manage in code, so no role assignment row is created here.
INSERT INTO "Permission" (
  "id", "key", "module", "action", "labelAr", "labelEn", "isSensitive", "sortOrder", "createdAt", "updatedAt"
)
VALUES (
  gen_random_uuid()::text,
  'agents.identity.resolve',
  'agents',
  'identity_resolve',
  'حل هوية الوكلاء المعلقة',
  'Resolve pending agent device identity',
  true,
  60,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;
