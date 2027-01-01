import { IsArray, IsIP, IsMACAddress, IsObject, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";
import { Prisma } from "@prisma/client";

/**
 * Automatic Agent enrollment payload.
 *
 * Enrollment is intentionally unauthenticated (a freshly installed Agent has no
 * credential yet), so this DTO is the *only* thing that constrains what an
 * anonymous caller can submit: an installation id, self-reported identity and an
 * optional inventory snapshot. No secret of any kind is accepted here — there is
 * no enrollment token by design (see AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md).
 * Abuse protection lives in the controller/service (IP rate limiting, body-size
 * limits at the proxy, identity resolution rules, audit logging).
 */
export class EnrollAgentDto {
  @IsUUID()
  installId: string;

  @IsString()
  @MaxLength(200)
  computerName: string;

  @IsString()
  @MaxLength(100)
  agentVersion: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  loggedInUser?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  domain?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  osName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  osVersion?: string;

  @IsArray()
  @IsMACAddress(undefined, { each: true })
  macAddresses: string[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  biosSerial?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  physicalMacAddresses?: string[];

  @IsOptional()
  @IsArray()
  @IsIP(undefined, { each: true })
  ipAddresses?: string[];

  @IsOptional()
  @IsObject()
  snapshot?: Prisma.InputJsonObject;
}
