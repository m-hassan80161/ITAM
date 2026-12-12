import { Type } from "class-transformer";
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { AssetAnalyticsFilterDto } from "../analytics/asset-analytics.dto";

export class AssetMaintenanceLogQueryDto extends AssetAnalyticsFilterDto {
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
  pageSize = 25;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  assetId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  itemName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;
}
