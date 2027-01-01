-- Add columns for affected employee, reporter, and reporting method
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "affectedEmployeeId" TEXT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "reportedBy" TEXT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "reportedVia" TEXT;

-- Add indexes for lookup performance
CREATE INDEX IF NOT EXISTS "Ticket_affectedEmployeeId_idx" ON "Ticket" ("affectedEmployeeId");
CREATE INDEX IF NOT EXISTS "Ticket_reportedBy_idx" ON "Ticket" ("reportedBy");