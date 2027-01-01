import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

/**
 * Administrative credential/rollout actions reuse the existing Agent
 * management password gate (`WindowsAgentConfigurationPassword`) plus the
 * existing `agents.manage` permission. No new permission is introduced and no
 * existing role assignment changes.
 */
export class AgentCredentialActionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AgentUpdatePauseDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @IsBoolean()
  paused: boolean;
}

/**
 * Server-address migration for a single Agent. Only a bare HTTPS origin is
 * accepted (no path, query, or fragment) so the Agent can never be pointed at
 * an arbitrary endpoint that is not the ITAM API origin.
 */
export const AGENT_SERVER_URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?\/?$/;

export class AgentServerUrlDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @IsString()
  @MaxLength(200)
  @Matches(AGENT_SERVER_URL_PATTERN, {
    message: "serverUrl must be an HTTPS origin without a path, query, or fragment",
  })
  serverUrl: string;
}
