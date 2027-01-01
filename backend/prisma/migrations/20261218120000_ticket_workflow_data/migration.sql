-- Ticket workflow redesign (non-destructive data backfill & legacy status normalization).
-- Run in a separate migration after enum additions are committed.

-- 1. Restore original branch ownership for legacy tickets whose branch was overwritten on claim/transfer.
UPDATE "Ticket"
SET "branch" = "originBranch"
WHERE "branch" <> "originBranch";

-- 2. Backfill ticket creator (best effort, nullable remains for unknown legacy rows).
UPDATE "Ticket" t
SET "createdById" = t."requesterId"
WHERE t."createdById" IS NULL
  AND t."requesterId" IS NOT NULL;

-- Deterministic earliest valid "Ticket created" audit entry per ticket.
-- Only existing AdminAccount ids are used so the new FK is always satisfied.
UPDATE "Ticket" t
SET "createdById" = c."userId"
FROM (
  SELECT DISTINCT ON (l."details"->>'ticketId')
    l."details"->>'ticketId' AS "ticketId",
    l."userId" AS "userId"
  FROM "ApplicationLog" l
  JOIN "AdminAccount" a ON a."id" = l."userId"
  WHERE l."message" = 'Ticket created'
    AND l."userId" IS NOT NULL
    AND l."details"->>'ticketId' IS NOT NULL
  ORDER BY l."details"->>'ticketId', l."timestamp" ASC, l."id" ASC
) c
WHERE t."id" = c."ticketId"
  AND t."createdById" IS NULL;

-- 3. Backfill assigner (best effort from existing assignment audit entries).
-- Deterministic latest valid "Ticket assigned" audit entry per ticket.
UPDATE "Ticket" t
SET "assignedById" = l."userId"
FROM (
  SELECT DISTINCT ON (al."details"->>'ticketId')
    al."details"->>'ticketId' AS "ticketId",
    al."userId" AS "userId"
  FROM "ApplicationLog" al
  JOIN "AdminAccount" a ON a."id" = al."userId"
  WHERE al."message" = 'Ticket assigned'
    AND al."userId" IS NOT NULL
    AND al."details"->>'ticketId' IS NOT NULL
  ORDER BY al."details"->>'ticketId', al."timestamp" DESC, al."id" DESC
) l
WHERE t."id" = l."ticketId"
  AND t."assignedById" IS NULL
  AND t."assignedAdminId" IS NOT NULL;

-- 4. Normalize legacy statuses to the 3-status model (timestamps preserved).
UPDATE "TicketStatusHistory" SET "fromStatus" = 'IN_PROGRESS'::"TicketStatus" WHERE "fromStatus" = 'WAITING_USER'::"TicketStatus";
UPDATE "TicketStatusHistory" SET "toStatus" = 'IN_PROGRESS'::"TicketStatus" WHERE "toStatus" = 'WAITING_USER'::"TicketStatus";
UPDATE "TicketStatusHistory" SET "fromStatus" = 'CLOSED'::"TicketStatus" WHERE "fromStatus" = 'RESOLVED'::"TicketStatus";
UPDATE "TicketStatusHistory" SET "toStatus" = 'CLOSED'::"TicketStatus" WHERE "toStatus" = 'RESOLVED'::"TicketStatus";

UPDATE "Ticket"
SET "status" = 'IN_PROGRESS'::"TicketStatus"
WHERE "status" = 'WAITING_USER'::"TicketStatus";

UPDATE "Ticket"
SET "status" = 'CLOSED'::"TicketStatus",
    "resolvedAt" = COALESCE("resolvedAt", "updatedAt"),
    "closedAt" = COALESCE("closedAt", "resolvedAt", "updatedAt")
WHERE "status" = 'RESOLVED'::"TicketStatus";

-- 5. Normalize legacy transfer request state (APPROVED is now ACCEPTED).
UPDATE "TicketTransferRequest"
SET "status" = 'ACCEPTED'::"TicketTransferRequestStatus"
WHERE "status" = 'APPROVED'::"TicketTransferRequestStatus";
