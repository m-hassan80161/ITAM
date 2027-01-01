import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateEmployeeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName: string;

  @IsString()
  @IsEmail()
  @MaxLength(254)
  username: string;

  @IsOptional()
  @IsString()
  @Matches(/^[+0-9().\-\s]{7,32}$/)
  phone?: string;

  @IsString()
  @MinLength(6)
  @MaxLength(256)
  password: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  branch: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  department: string;
}
