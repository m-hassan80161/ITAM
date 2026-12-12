import { TicketPriority } from "@prisma/client";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsInt, Max, Min, ValidateNested } from "class-validator";

const MAX_MINUTES = 525_600;

export class SlaTargetDto {
  @IsEnum(TicketPriority)
  priority!: TicketPriority;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MINUTES)
  responseMinutes!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MINUTES)
  resolutionMinutes!: number;
}

export class UpdateSlaTargetsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => SlaTargetDto)
  targets!: SlaTargetDto[];
}
