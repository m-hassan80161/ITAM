-- Windows Agent credential lifecycle, rollout control and server-address
-- migration (additive only).
--
-- No existing row is modified: every new column is nullable or has a default,
-- and no existing credential, Device association or enrollment state changes.
-- Existing Agents keep authenticating with their current secretHash.

ALTER TABLE "WindowsAgent"
  ADD COLUMN "credentialRotationRequestedAt" TIMESTAMP(3),
  ADD COLUMN "credentialRotationExpiresAt" TIMESTAMP(3),
  ADD COLUMN "updateCheckRequestedAt" TIMESTAMP(3),
  ADD COLUMN "updatePaused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pendingServerUrl" TEXT,
  ADD COLUMN "pendingServerUrlSetAt" TIMESTAMP(3);
