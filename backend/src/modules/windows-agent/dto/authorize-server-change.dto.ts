import { IsString, IsUUID, MaxLength, MinLength } from "class-validator";

export class AuthorizeServerChangeDto {
  @IsUUID()
  installId: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}
