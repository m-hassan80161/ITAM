import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { PartialType } from "@nestjs/swagger";
import {
  SoftwareCriticality,
  SoftwareScopeMode,
  SoftwareVersionComparisonMode,
} from "@prisma/client";

export class SoftwarePolicyAliasDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  publisher?: string;
}

export class CreateSoftwarePolicyDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  publisher?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  approvedVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  minimumVersion?: string;

  @IsOptional()
  @IsEnum(SoftwareVersionComparisonMode)
  comparisonMode?: SoftwareVersionComparisonMode;

  @IsOptional()
  @IsEnum(SoftwareCriticality)
  criticality?: SoftwareCriticality;

  @IsOptional()
  @IsBoolean()
  isMandatory?: boolean;

  @IsOptional()
  @IsEnum(SoftwareScopeMode)
  scopeMode?: SoftwareScopeMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  scopeBranchNames?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID("4", { each: true })
  scopeDeviceIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SoftwarePolicyAliasDto)
  aliases?: SoftwarePolicyAliasDto[];
}

export class UpdateSoftwarePolicyDto extends PartialType(CreateSoftwarePolicyDto) {}

export class SetSoftwarePolicyStatusDto {
  @IsBoolean()
  isActive: boolean;
}

export class CreateSoftwarePolicyExemptionDto {
  @IsUUID("4")
  deviceId: string;

  @IsString()
  @MaxLength(500)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  expiresAt?: string;
}
