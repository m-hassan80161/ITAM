import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class AssignDeviceOwnerDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  ownerId?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  displayName?: string;
}
