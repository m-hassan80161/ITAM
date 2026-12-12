ALTER TABLE "TicketStatusHistory"
  ADD COLUMN "isBackfill" BOOLEAN NOT NULL DEFAULT false;

UPDATE "TicketStatusHistory"
SET "isBackfill" = true
WHERE "changedByName" = 'system-backfill';

CREATE INDEX "Ticket_status_resolvedAt_idx"
  ON "Ticket"("status", "resolvedAt");
