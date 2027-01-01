import { Type } from "class-transformer";
import { IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";
import { SoftwareCriticality } from "@prisma/client";

export const SOFTWARE_COMPLIANCE_STATES = ["COMPLIANT", "CRITICAL", "ERROR", "UNKNOWN", "EXEMPT"] as const;
export type SoftwareComplianceStateQuery = (typeof SOFTWARE_COMPLIANCE_STATES)[number];

/**
 * Inventory freshness of one evaluation result. It is derived from the device's
 * recorded `lastInventoryAt` and the existing staleness threshold only, so a
 * compliance classification (EXEMPT, COMPLIANT, CRITICAL, ERROR, UNKNOWN) can
 * never change it:
 * - NEVER: no inventory was ever collected for the device.
 * - STALE: the recorded inventory is older than the staleness threshold.
 * - FRESH: the inventory is within the staleness threshold.
 */
export const SOFTWARE_COMPLIANCE_FRESHNESS = ["FRESH", "STALE", "NEVER"] as const;
export type SoftwareComplianceFreshnessQuery = (typeof SOFTWARE_COMPLIANCE_FRESHNESS)[number];

export class SoftwareComplianceOverviewQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @IsOptional()
  @IsEnum(SoftwareCriticality)
  criticality?: SoftwareCriticality;

  /** ENABLED (default) | DISABLED | ALL */
  @IsOptional()
  @IsIn(["ENABLED", "DISABLED", "ALL"])
  status?: "ENABLED" | "DISABLED" | "ALL";

  @IsOptional()
  @IsIn(["name", "category", "criticality", "installed", "compliant", "critical", "outdated", "compliancePercent"])
  sortBy?: "name" | "category" | "criticality" | "installed" | "compliant" | "critical" | "outdated" | "compliancePercent";

  @IsOptional()
  @IsIn(["asc", "desc"])
  sortDir?: "asc" | "desc";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(100)
  pageSize = 10;
}

export class SoftwareCompliancePolicyDevicesQueryDto {
  @IsOptional()
  @IsIn(SOFTWARE_COMPLIANCE_STATES)
  state?: SoftwareComplianceStateQuery;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  branch?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(100)
  pageSize = 10;
}

export class SoftwareComplianceReportQueryDto {
  @IsOptional()
  @IsUUID("4")
  policyId?: string;

  @IsOptional()
  @IsIn(SOFTWARE_COMPLIANCE_STATES)
  state?: SoftwareComplianceStateQuery;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  branch?: string;

  /** Department recorded on the device's linked tracked asset, when present. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  /** Device computer name or serial number (contains match). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  device?: string;

  @IsOptional()
  @IsEnum(SoftwareCriticality)
  criticality?: SoftwareCriticality;

  @IsOptional()
  @IsIn(SOFTWARE_COMPLIANCE_FRESHNESS)
  freshness?: SoftwareComplianceFreshnessQuery;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(100)
  pageSize = 10;
}

export class SoftwareComplianceHistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(100)
  pageSize = 10;
}
