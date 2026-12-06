ALTER TABLE "WindowsAgent"
ADD COLUMN "updateStatus" TEXT NOT NULL DEFAULT 'IDLE',
ADD COLUMN "updateTargetVersion" TEXT,
ADD COLUMN "updateMessage" TEXT,
ADD COLUMN "updateStatusAt" TIMESTAMP(3);

CREATE INDEX "WindowsAgent_updateStatus_updateStatusAt_idx"
ON "WindowsAgent"("updateStatus", "updateStatusAt");
