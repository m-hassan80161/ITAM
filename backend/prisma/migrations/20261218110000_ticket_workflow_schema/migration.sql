-- Ticket workflow redesign (additive schema changes only).
-- Legacy TicketStatus enum values are intentionally retained for rollback safety;
-- the API/UI exposes only OPEN, IN_PROGRESS and CLOSED (data migration normalizes rows).

-- 1. Creator / assigner identity on tickets
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "createdById" TEXT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "assignedById" TEXT;

CREATE INDEX IF NOT EXISTS "Ticket_createdById_idx" ON "Ticket" ("createdById");
CREATE INDEX IF NOT EXISTS "Ticket_assignedById_idx" ON "Ticket" ("assignedById");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Ticket_createdById_fkey') THEN
    ALTER TABLE "Ticket"
    ADD CONSTRAINT "Ticket_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Ticket_assignedById_fkey') THEN
    ALTER TABLE "Ticket"
    ADD CONSTRAINT "Ticket_assignedById_fkey"
    FOREIGN KEY ("assignedById") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 2. Transfer request lifecycle gains explicit acceptance and cancellation states
ALTER TYPE "TicketTransferRequestStatus" ADD VALUE IF NOT EXISTS 'ACCEPTED';
ALTER TYPE "TicketTransferRequestStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- 3. Assignment/status audit history
CREATE TYPE "TicketAssignmentAction" AS ENUM (
  'CLAIMED',
  'ASSIGNED',
  'TRANSFER_REQUESTED',
  'TRANSFER_ACCEPTED',
  'TRANSFER_REJECTED',
  'TRANSFER_CANCELLED',
  'REASSIGNED',
  'TAKEOVER',
  'STATUS_CHANGED',
  'CLOSED',
  'REOPENED'
);

CREATE TABLE IF NOT EXISTS "TicketAssignmentHistory" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "action" "TicketAssignmentAction" NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "previousOwnerId" TEXT,
    "previousOwnerName" TEXT,
    "newOwnerId" TEXT,
    "newOwnerName" TEXT,
    "previousStatus" "TicketStatus",
    "newStatus" "TicketStatus",
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TicketAssignmentHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TicketAssignmentHistory_ticketId_createdAt_idx"
ON "TicketAssignmentHistory" ("ticketId", "createdAt");
CREATE INDEX IF NOT EXISTS "TicketAssignmentHistory_actorId_idx" ON "TicketAssignmentHistory" ("actorId");
CREATE INDEX IF NOT EXISTS "TicketAssignmentHistory_previousOwnerId_idx" ON "TicketAssignmentHistory" ("previousOwnerId");
CREATE INDEX IF NOT EXISTS "TicketAssignmentHistory_newOwnerId_idx" ON "TicketAssignmentHistory" ("newOwnerId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TicketAssignmentHistory_ticketId_fkey') THEN
    ALTER TABLE "TicketAssignmentHistory"
    ADD CONSTRAINT "TicketAssignmentHistory_ticketId_fkey"
    FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Persistent in-app notifications
CREATE TYPE "NotificationType" AS ENUM (
  'TICKET_ASSIGNED',
  'TRANSFER_REQUESTED',
  'TRANSFER_ACCEPTED',
  'TRANSFER_REJECTED',
  'TRANSFER_CANCELLED',
  'TICKET_REASSIGNED',
  'TICKET_CLOSED',
  'TICKET_REOPENED',
  'TICKET_STATUS_CHANGED'
);

CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ticketId" TEXT,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_createdAt_idx"
ON "Notification" ("userId", "isRead", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_ticketId_idx" ON "Notification" ("ticketId");
CREATE INDEX IF NOT EXISTS "Notification_createdAt_idx" ON "Notification" ("createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Notification_userId_fkey') THEN
    ALTER TABLE "Notification"
    ADD CONSTRAINT "Notification_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "AdminAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Notification_ticketId_fkey') THEN
    ALTER TABLE "Notification"
    ADD CONSTRAINT "Notification_ticketId_fkey"
    FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
