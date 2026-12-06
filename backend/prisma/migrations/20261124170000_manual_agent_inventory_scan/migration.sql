ALTER TABLE "WindowsAgent"
ADD COLUMN "scanStatus" TEXT NOT NULL DEFAULT 'IDLE',
ADD COLUMN "scanMessage" TEXT,
ADD COLUMN "scanStatusAt" TIMESTAMP(3),
ADD COLUMN "scanRequestedAt" TIMESTAMP(3);

CREATE INDEX "WindowsAgent_scanStatus_scanRequestedAt_idx"
ON "WindowsAgent"("scanStatus", "scanRequestedAt");
