ALTER TABLE "Ticket" ADD COLUMN "originBranch" TEXT;

UPDATE "Ticket" SET "originBranch" = "branch";

ALTER TABLE "Ticket" ALTER COLUMN "originBranch" SET NOT NULL;

CREATE INDEX "Ticket_status_assignedAdminId_branch_ticketNumber_idx"
ON "Ticket"("status", "assignedAdminId", "branch", "ticketNumber");

CREATE TABLE "TicketProgressUpdate" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorUsername" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TicketProgressUpdate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TicketProgressUpdate_ticketId_createdAt_id_idx"
ON "TicketProgressUpdate"("ticketId", "createdAt", "id");

CREATE INDEX "TicketProgressUpdate_authorId_idx"
ON "TicketProgressUpdate"("authorId");

ALTER TABLE "TicketProgressUpdate"
ADD CONSTRAINT "TicketProgressUpdate_ticketId_fkey"
FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TicketProgressUpdate"
ADD CONSTRAINT "TicketProgressUpdate_authorId_fkey"
FOREIGN KEY ("authorId") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
