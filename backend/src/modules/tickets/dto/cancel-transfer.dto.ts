import { IsOptional, IsString, MaxLength } from "class-validator";

export class CancelTransferDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
