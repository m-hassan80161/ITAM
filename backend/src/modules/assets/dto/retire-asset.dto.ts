import { AssetRetirementReason } from "@prisma/client";
import { IsEnum, IsOptional, IsString, MaxLength } from "class-validator";

export class RetireAssetDto {
  @IsEnum(AssetRetirementReason)
  reason: AssetRetirementReason;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
