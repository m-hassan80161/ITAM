import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { Request } from "express";
import { createHash } from "node:crypto";
import { PrismaService } from "../../common/prisma/prisma.service";

/**
 * Machine-readable reasons for a rejected Agent credential. Agents must be able
 * to distinguish "this server no longer knows my credential" (recoverable by
 * re-enrollment) from "my credential was revoked/disabled" (an administrative
 * decision that must never trigger a destructive local reset).
 */
export const AGENT_AUTH_ERROR = {
  MISSING: "AGENT_CREDENTIAL_MISSING",
  INVALID: "AGENT_CREDENTIAL_INVALID",
  DISABLED: "AGENT_DISABLED",
  DELETED: "AGENT_DELETED",
  REVOKED: "AGENT_CREDENTIAL_REVOKED",
} as const;

export type AgentAuthErrorCode = (typeof AGENT_AUTH_ERROR)[keyof typeof AGENT_AUTH_ERROR];

export interface WindowsAgentRequest extends Request {
  windowsAgentId?: string;
}

export function agentUnauthorized(message: string, code: AgentAuthErrorCode) {
  return new UnauthorizedException({ statusCode: 401, message, code });
}

export function hashAgentSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

export function extractAgentSecret(authorization: string | undefined): string | null {
  const match = authorization?.match(/^Bearer ([A-Za-z0-9_-]{40,})$/);
  return match ? match[1] : null;
}

export interface AgentCredentialRecord {
  id: string;
  isEnabled: boolean;
  isDeleted: boolean;
  credentialRevokedAt: Date | null;
  enrollmentMethod: string;
}

/**
 * Shared credential-state validation used by every Agent-authenticated route.
 * A deleted, disabled or revoked Agent is rejected before the route handler
 * runs, so a revoked credential can never perform any Agent operation.
 */
export function assertAgentCredentialUsable(agent: AgentCredentialRecord) {
  if (agent.isDeleted) {
    throw agentUnauthorized("Agent credential is invalid or disabled", AGENT_AUTH_ERROR.DELETED);
  }
  if (!agent.isEnabled) {
    throw agentUnauthorized("Agent credential is invalid or disabled", AGENT_AUTH_ERROR.DISABLED);
  }
  if (agent.credentialRevokedAt) {
    throw agentUnauthorized("Agent credential has been revoked", AGENT_AUTH_ERROR.REVOKED);
  }
}

@Injectable()
export class WindowsAgentGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<WindowsAgentRequest>();
    const secret = extractAgentSecret(request.headers.authorization);
    if (!secret) throw agentUnauthorized("Agent authentication required", AGENT_AUTH_ERROR.MISSING);

    const agent = await this.prisma.windowsAgent.findUnique({
      where: { secretHash: hashAgentSecret(secret) },
      select: {
        id: true,
        isEnabled: true,
        isDeleted: true,
        credentialRevokedAt: true,
        enrollmentMethod: true,
      },
    });
    if (!agent) {
      throw agentUnauthorized("Agent credential is invalid or disabled", AGENT_AUTH_ERROR.INVALID);
    }
    assertAgentCredentialUsable(agent);
    request.windowsAgentId = agent.id;
    return true;
  }
}

