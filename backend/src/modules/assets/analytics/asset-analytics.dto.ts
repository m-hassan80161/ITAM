import { Type } from "class-transformer";
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export const ASSET_STATUS_FILTERS = ["ASSIGNED", "AVAILABLE", "RETIRED"] as const;
export type AssetStatusFilter = (typeof ASSET_STATUS_FILTERS)[number];

export const ASSET_TABLE_SORT_FIELDS = [
  "assetCode",
  "modelName",
  "category",
  "serialNumber",
  "status",
  "employee",
  "department",
  "location",
  "createdAt",
] as const;
export type AssetTableSortField = (typeof ASSET_TABLE_SORT_FIELDS)[number];

export class AssetAnalyticsFilterDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  type?: string;

  @IsOptional()
  @IsIn(ASSET_STATUS_FILTERS)
  status?: AssetStatusFilter;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  branch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  employeeId?: string;
}

export class AssetAnalyticsSummaryQueryDto extends AssetAnalyticsFilterDto {
  @IsOptional()
  @IsIn(["month", "year"])
  trendGroup?: "month" | "year";
}

export class AssetAnalyticsTableQueryDto extends AssetAnalyticsFilterDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsIn(ASSET_TABLE_SORT_FIELDS)
  sortBy?: AssetTableSortField;

  @IsOptional()
  @IsIn(["asc", "desc"])
  sortDir?: "asc" | "desc";
}
