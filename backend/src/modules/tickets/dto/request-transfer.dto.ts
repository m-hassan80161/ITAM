import { IsString, MaxLength, MinLength } from "class-validator";

export class RequestTransferDto {
  @IsString()
  @MinLength(1)
  targetAdminId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  message: string;
}
