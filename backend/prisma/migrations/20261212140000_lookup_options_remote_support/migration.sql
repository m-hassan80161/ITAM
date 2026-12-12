ALTER TYPE "RemoteSupportType" ADD VALUE IF NOT EXISTS 'ON_LOCATION';

CREATE TYPE "LookupKind" AS ENUM ('DEPARTMENT', 'RECURRING_ISSUE', 'MAINTENANCE_ACTION');

CREATE TABLE "LookupOption" (
    "id" TEXT NOT NULL,
    "kind" "LookupKind" NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LookupOption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LookupOption_kind_name_key" ON "LookupOption"("kind", "name");

ALTER TABLE "Ticket"
  ADD COLUMN "remoteSupportMethods" "RemoteSupportType"[] DEFAULT ARRAY[]::"RemoteSupportType"[],
  ADD COLUMN "vncId" TEXT,
  ADD COLUMN "anydeskId" TEXT;
