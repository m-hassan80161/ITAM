ALTER TABLE "ComplianceAlert"
ADD COLUMN IF NOT EXISTS "currentVersion" TEXT;

ALTER TABLE "ComplianceAlert"
ALTER COLUMN "laggingCount" SET DEFAULT 0;

CREATE INDEX IF NOT EXISTS "ComplianceAlert_resolved_idx"
ON "ComplianceAlert" ("resolved");

CREATE INDEX IF NOT EXISTS "InstalledSoftware_masterSoftwareId_idx"
ON "InstalledSoftware" ("masterSoftwareId");
