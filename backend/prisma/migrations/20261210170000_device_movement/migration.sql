CREATE TABLE "DeviceMovement" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "computerName" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "previousOwnerId" TEXT,
    "newOwnerId" TEXT,
    "previousEmail" TEXT,
    "newEmail" TEXT,
    "previousBranch" TEXT,
    "newBranch" TEXT,
    "actorId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeviceMovement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeviceMovement_deviceId_occurredAt_id_idx"
    ON "DeviceMovement"("deviceId", "occurredAt", "id");
