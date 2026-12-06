import { IsEmail, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class CompletePasswordResetDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code: string;

  @IsString()
  @MinLength(12)
  @MaxLength(256)
  password: string;
}
