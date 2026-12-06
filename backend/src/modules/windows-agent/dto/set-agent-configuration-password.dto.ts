import { IsString, MaxLength, MinLength } from "class-validator";

export class SetAgentConfigurationPasswordDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  confirmation: string;
}
