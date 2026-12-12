-- SlaPolicy
CREATE TABLE "SlaPolicy" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SlaPolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SlaPolicyTarget" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "priority" "TicketPriority" NOT NULL,
    "responseMinutes" INTEGER NOT NULL,
    "resolutionMinutes" INTEGER NOT NULL,
    CONSTRAINT "SlaPolicyTarget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SlaPolicyTarget_policyId_priority_key" ON "SlaPolicyTarget"("policyId", "priority");
ALTER TABLE "SlaPolicyTarget" ADD CONSTRAINT "SlaPolicyTarget_policyId_fkey"
  FOREIGN KEY ("policyId") REFERENCES "SlaPolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ticket columns (additive, nullable or defaulted)
ALTER TABLE "Ticket"
  ADD COLUMN "slaPolicyId" TEXT,
  ADD COLUMN "responseDueAt" TIMESTAMP(3),
  ADD COLUMN "resolutionDueAt" TIMESTAMP(3),
  ADD COLUMN "firstRespondedAt" TIMESTAMP(3),
  ADD COLUMN "reopenCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastReopenedAt" TIMESTAMP(3);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_slaPolicyId_fkey"
  FOREIGN KEY ("slaPolicyId") REFERENCES "SlaPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Ticket_createdAt_idx" ON "Ticket"("createdAt");
CREATE INDEX "Ticket_resolutionDueAt_idx" ON "Ticket"("resolutionDueAt");
CREATE INDEX "Ticket_status_resolutionDueAt_idx" ON "Ticket"("status", "resolutionDueAt");
CREATE INDEX "Ticket_firstRespondedAt_idx" ON "Ticket"("firstRespondedAt");

-- TicketStatusHistory
CREATE TABLE "TicketStatusHistory" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "fromStatus" "TicketStatus",
    "toStatus" "TicketStatus" NOT NULL,
    "changedById" TEXT,
    "changedByName" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isReopen" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "TicketStatusHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TicketStatusHistory_ticketId_changedAt_idx" ON "TicketStatusHistory"("ticketId", "changedAt");
CREATE INDEX "TicketStatusHistory_isReopen_changedAt_idx" ON "TicketStatusHistory"("isReopen", "changedAt");
ALTER TABLE "TicketStatusHistory" ADD CONSTRAINT "TicketStatusHistory_ticketId_fkey"
  FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Default policy with initial targets (editable from the backend settings API)
INSERT INTO "SlaPolicy" ("id", "name", "isDefault", "isActive", "updatedAt")
VALUES ('00000000-0000-4000-8000-000000000001', 'Default SLA', true, true, CURRENT_TIMESTAMP);
INSERT INTO "SlaPolicyTarget" ("id", "policyId", "priority", "responseMinutes", "resolutionMinutes") VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', 'URGENT', 15, 240),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001', 'HIGH', 60, 480),
  ('00000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000001', 'MEDIUM', 240, 1440),
  ('00000000-0000-4000-8000-000000000014', '00000000-0000-4000-8000-000000000001', 'LOW', 480, 4320);

-- Backfill: due dates from the default policy, first response from existing data
UPDATE "Ticket" t SET
  "slaPolicyId" = '00000000-0000-4000-8000-000000000001',
  "responseDueAt" = t."createdAt" + (g."responseMinutes" * INTERVAL '1 minute'),
  "resolutionDueAt" = t."createdAt" + (g."resolutionMinutes" * INTERVAL '1 minute')
    + (t."waitingUserDurationMs" * INTERVAL '1 millisecond')
FROM "SlaPolicyTarget" g
WHERE g."policyId" = '00000000-0000-4000-8000-000000000001' AND g."priority" = t."priority";

UPDATE "Ticket" t SET "firstRespondedAt" = LEAST(
  t."assignedAt",
  (SELECT MIN(c."createdAt") FROM "TicketComment" c JOIN "AdminAccount" a ON a."id" = c."authorId"
     WHERE c."ticketId" = t."id" AND a."role" <> 'EMPLOYEE'),
  (SELECT MIN(p."createdAt") FROM "TicketProgressUpdate" p WHERE p."ticketId" = t."id")
);

-- Backfill: one initial history row per existing ticket (historical reopen events are not recoverable)
INSERT INTO "TicketStatusHistory" ("id", "ticketId", "fromStatus", "toStatus", "changedByName", "changedAt", "isReopen")
SELECT gen_random_uuid()::text, t."id", NULL, t."status", 'system-backfill', t."createdAt", false FROM "Ticket" t;
