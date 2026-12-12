import { Type } from "class-transformer";
import { IsNumber, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class CreateMaintenanceCatalogItemDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  unitPrice: number;
}
