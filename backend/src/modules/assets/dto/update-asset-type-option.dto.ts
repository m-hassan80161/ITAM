import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class UpdateAssetTypeOptionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nameAr?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{2,10}$/)
  codePrefix?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
