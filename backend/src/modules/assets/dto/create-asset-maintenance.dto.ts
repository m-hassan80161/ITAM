import { plainToInstance, Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsDateString, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from "class-validator";

export class CreateAssetMaintenanceItemDto {
  @IsOptional()
  @IsUUID()
  catalogItemId?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  itemName?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(999999999.999)
  quantity: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  unitPrice?: number;
}

export class CreateAssetMaintenanceDto {
  @IsOptional()
  @IsDateString()
  maintenanceDate?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  summary: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  details?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  laborCost?: number;

  @IsOptional()
  @Transform(({ value }) => {
    let items: unknown = value;
    if (typeof value === "string") {
      try {
        items = JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    }
    if (!Array.isArray(items)) return items;
    return items.map((item) =>
      plainToInstance(CreateAssetMaintenanceItemDto, item),
    );
  })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => CreateAssetMaintenanceItemDto)
  items?: CreateAssetMaintenanceItemDto[];
}
