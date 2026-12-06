import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export const AGENT_UPDATE_STATUSES = [
  "CURRENT",
  "AVAILABLE",
  "DOWNLOADING",
  "VERIFYING",
  "INSTALLING",
  "FAILED",
] as const;

export class AgentUpdateStatusDto {
  @IsIn(AGENT_UPDATE_STATUSES)
  status: (typeof AGENT_UPDATE_STATUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  targetVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;
}
