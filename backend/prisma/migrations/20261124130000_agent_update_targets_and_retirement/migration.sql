ALTER TABLE "WindowsAgent"
ADD COLUMN "isDeleted" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "WindowsAgentRelease"
ADD COLUMN "targetAll" BOOLEAN NOT NULL DEFAULT true;

DROP TABLE "WindowsAgentServerChangeCredential";

CREATE TABLE "WindowsAgentReleaseTarget" (
    "releaseId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,

    CONSTRAINT "WindowsAgentReleaseTarget_pkey" PRIMARY KEY ("releaseId", "agentId")
);

CREATE INDEX "WindowsAgentReleaseTarget_agentId_idx"
ON "WindowsAgentReleaseTarget"("agentId");

ALTER TABLE "WindowsAgentReleaseTarget"
ADD CONSTRAINT "WindowsAgentReleaseTarget_releaseId_fkey"
FOREIGN KEY ("releaseId") REFERENCES "WindowsAgentRelease"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WindowsAgentReleaseTarget"
ADD CONSTRAINT "WindowsAgentReleaseTarget_agentId_fkey"
FOREIGN KEY ("agentId") REFERENCES "WindowsAgent"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
