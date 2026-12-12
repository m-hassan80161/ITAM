import { LookupKind } from "@prisma/client";
import { IsEnum, IsString, MaxLength, MinLength } from "class-validator";

export class CreateLookupDto {
  @IsEnum(LookupKind)
  kind: LookupKind;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name: string;
}
