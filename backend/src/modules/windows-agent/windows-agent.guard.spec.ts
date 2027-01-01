import { UnauthorizedException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../../common/prisma/prisma.service";
import { WindowsAgentGuard } from "./windows-agent.guard";

const SECRET = "a".repeat(43);
const SECRET_HASH = createHash("sha256").update(SECRET).digest("hex");

function contextFor(authorization?: string) {
  const request: { headers: Record<string, string>; windowsAgentId?: string } = { headers: {} };
  if (authorization) request.headers.authorization = authorization;
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

function guardWith(agent: Record<string, unknown> | null) {
  const findUnique = jest.fn(async () => agent);
  const prisma = { windowsAgent: { findUnique } } as unknown as PrismaService;
  return { guard: new WindowsAgentGuard(prisma), findUnique };
}

async function expectRejection(promise: Promise<boolean>) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(UnauthorizedException);
    const response = (error as UnauthorizedException).getResponse() as {
      statusCode: number;
      code: string;
    };
    return response.code;
  }
  throw new Error("Expected the guard to reject the request");
}

describe("WindowsAgentGuard", () => {
  it("rejects a request without a Bearer credential", async () => {
    const { guard, findUnique } = guardWith(null);
    const { context } = contextFor();
    expect(await expectRejection(guard.canActivate(context))).toBe("AGENT_CREDENTIAL_MISSING");
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("hashes the presented credential before lookup and accepts a valid one", async () => {
    const { guard, findUnique } = guardWith({
      id: "agent-id",
      isEnabled: true,
      isDeleted: false,
      credentialRevokedAt: null,
      enrollmentMethod: "TOKEN",
    });
    const { context, request } = contextFor(`Bearer ${SECRET}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { secretHash: SECRET_HASH } }));
    expect(request.windowsAgentId).toBe("agent-id");
    expect(JSON.stringify(findUnique.mock.calls)).not.toContain(SECRET);
  });

  it("reports an unknown credential as invalid", async () => {
    const { guard } = guardWith(null);
    const { context } = contextFor(`Bearer ${SECRET}`);
    expect(await expectRejection(guard.canActivate(context))).toBe("AGENT_CREDENTIAL_INVALID");
  });

  it("distinguishes disabled, deleted and revoked Agents", async () => {
    const base = { id: "agent-id", isEnabled: true, isDeleted: false, credentialRevokedAt: null };

    const disabled = guardWith({ ...base, isEnabled: false });
    const deleted = guardWith({ ...base, isDeleted: true });
    const revoked = guardWith({ ...base, credentialRevokedAt: new Date() });

    expect(await expectRejection(disabled.guard.canActivate(contextFor(`Bearer ${SECRET}`).context)))
      .toBe("AGENT_DISABLED");
    expect(await expectRejection(deleted.guard.canActivate(contextFor(`Bearer ${SECRET}`).context)))
      .toBe("AGENT_DELETED");
    expect(await expectRejection(revoked.guard.canActivate(contextFor(`Bearer ${SECRET}`).context)))
      .toBe("AGENT_CREDENTIAL_REVOKED");
  });
});
