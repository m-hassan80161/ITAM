import { IsDateString, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class UpdateAssetMaintenanceDto {
  @IsOptional()
  @IsDateString()
  maintenanceDate?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  summary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  details?: string | null;
}
