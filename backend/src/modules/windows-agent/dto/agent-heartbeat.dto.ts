import { IsArray, IsIP, IsMACAddress, IsObject, IsOptional, IsString, MaxLength } from "class-validator";
import { Prisma } from "@prisma/client";

export class AgentHeartbeatDto {
  @IsString()
  @MaxLength(200)
  computerName: string;

  @IsString()
  @MaxLength(100)
  agentVersion: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  loggedInUser?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  domain?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  osName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  osVersion?: string | null;

  @IsArray()
  @IsMACAddress(undefined, { each: true })
  macAddresses: string[];

  @IsOptional()
  @IsArray()
  @IsIP(undefined, { each: true })
  ipAddresses?: string[];

  @IsOptional()
  @IsObject()
  snapshot?: Prisma.InputJsonObject;
}
