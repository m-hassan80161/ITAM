-- Automatic Windows Agent enrollment (removes the per-device enrollment token)
--
-- Fully additive and non-destructive:
--   * adds the AUTOMATIC enrollment method for new enrollments
--   * adds the global automatic-enrollment policy singleton
--   * relabels the reused `agents.enrollment.manage` permission
-- It does NOT drop or rename any table/column/enum value and does NOT modify
-- any existing Agent, Device, TrackedAsset or enrollment row. Historical
-- `WindowsAgentEnrollment` rows and `WindowsAgent.enrollmentTokenId` values are
-- retained on purpose (see docs/ai-context/DATABASE.md).

ALTER TYPE "AgentEnrollmentMethod" ADD VALUE IF NOT EXISTS 'AUTOMATIC';

CREATE TABLE IF NOT EXISTS "WindowsAgentEnrollmentPolicy" (
    "id" TEXT NOT NULL,
    "automaticEnrollmentEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WindowsAgentEnrollmentPolicy_pkey" PRIMARY KEY ("id")
);

INSERT INTO "WindowsAgentEnrollmentPolicy" ("id", "automaticEnrollmentEnabled", "createdAt", "updatedAt")
VALUES ('global', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- The key is reused (not deleted) so existing ADMIN/role assignments keep
-- working; only its human-readable label changes.
UPDATE "Permission"
SET "labelAr" = 'إدارة التسجيل التلقائي للوكلاء',
    "labelEn" = 'Manage automatic agent enrollment',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'agents.enrollment.manage';
