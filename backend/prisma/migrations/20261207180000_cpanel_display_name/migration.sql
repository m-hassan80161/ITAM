ALTER TABLE "CpanelAccount"
ADD COLUMN "displayName" TEXT;

UPDATE "CpanelAccount" AS cpanel
SET "displayName" = account."fullName"
FROM "AdminAccount" AS account
WHERE cpanel."itamAccountId" = account."id";
