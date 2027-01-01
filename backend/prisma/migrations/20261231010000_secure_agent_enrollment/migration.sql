-- Secure Windows Agent enrollment tokens and credential lifecycle (additive)
-- Existing WindowsAgent rows keep their valid credentials and are marked LEGACY.

CREATE TYPE "AgentEnrollmentMethod" AS ENUM ('LEGACY', 'TOKEN');

ALTER TABLE "WindowsAgent"
  ADD COLUMN "enrollmentMethod" "AgentEnrollmentMethod" NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "enrollmentTokenId" TEXT,
  ADD COLUMN "credentialRevokedAt" TIMESTAMP(3),
  ADD COLUMN "credentialRotatedAt" TIMESTAMP(3);

CREATE INDEX "WindowsAgent_enrollmentTokenId_idx" ON "WindowsAgent"("enrollmentTokenId");

ALTER TABLE "WindowsAgentEnrollment"
  ADD COLUMN "label" TEXT,
  ADD COLUMN "deviceId" TEXT,
  ADD COLUMN "revokedAt" TIMESTAMP(3),
  ADD COLUMN "revokedById" TEXT,
  ADD COLUMN "usedByAgentId" TEXT;

CREATE INDEX "WindowsAgentEnrollment_deviceId_idx" ON "WindowsAgentEnrollment"("deviceId");
CREATE INDEX "WindowsAgentEnrollment_revokedAt_idx" ON "WindowsAgentEnrollment"("revokedAt");

INSERT INTO "Permission" (
  "id", "key", "module", "action", "labelAr", "labelEn", "isSensitive", "sortOrder", "createdAt", "updatedAt"
)
VALUES (
  gen_random_uuid()::text,
  'agents.enrollment.manage',
  'agents',
  'enrollment_manage',
  'إدارة رموز تسجيل الوكلاء',
  'Manage agent enrollment tokens',
  true,
  70,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;

-- Grant the new permission to ADMIN so administrators who could already manage
-- agents keep the ability to enroll devices. Idempotent and additive only.
INSERT INTO "RolePermission" ("role", "permissionId")
SELECT 'ADMIN'::"UserRole", p."id"
FROM "Permission" p
WHERE p."key" = 'agents.enrollment.manage'
ON CONFLICT ("role", "permissionId") DO NOTHING;
