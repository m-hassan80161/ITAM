ALTER TABLE "CpanelAccount"
ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "CpanelAccount"
ADD CONSTRAINT "CpanelAccount_username_normalized_check"
CHECK ("username" = LOWER(BTRIM("username"))) NOT VALID;
