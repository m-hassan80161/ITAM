ALTER TABLE "Device"
ADD COLUMN "ownerId" TEXT;

CREATE INDEX "Device_ownerId_idx" ON "Device"("ownerId");

ALTER TABLE "Device"
ADD CONSTRAINT "Device_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "AdminAccount"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "AdminAccount_role_isActive_fullName_idx"
ON "AdminAccount"("role", "isActive", "fullName");

CREATE INDEX "AdminAccount_role_branch_isActive_fullName_idx"
ON "AdminAccount"("role", "branch", "isActive", "fullName");
