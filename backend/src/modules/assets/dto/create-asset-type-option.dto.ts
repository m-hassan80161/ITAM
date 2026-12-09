import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class CreateAssetTypeOptionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @IsNotEmpty()
  nameAr: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @IsNotEmpty()
  nameEn: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{2,10}$/)
  codePrefix: string;
}
