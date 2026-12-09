import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateCpanelAccountDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  displayName?: string;
}
