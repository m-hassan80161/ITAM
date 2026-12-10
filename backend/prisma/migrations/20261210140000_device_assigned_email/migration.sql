ALTER TABLE "Device" ADD COLUMN "assignedEmail" TEXT;

UPDATE "Device" AS device
SET "assignedEmail" = LOWER(BTRIM(account."username"))
FROM "AdminAccount" AS account
WHERE device."ownerId" = account."id"
  AND BTRIM(account."username") ~ '^[^[:space:]@]+@[^[:space:]@]+$';

CREATE INDEX "Device_assignedEmail_idx" ON "Device"("assignedEmail");
