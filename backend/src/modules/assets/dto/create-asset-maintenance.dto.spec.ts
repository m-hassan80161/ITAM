import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import {
  CreateAssetMaintenanceDto,
  CreateAssetMaintenanceItemDto,
} from "./create-asset-maintenance.dto";

describe("CreateAssetMaintenanceDto multipart items", () => {
  it("transforms JSON FormData items into validated maintenance item DTOs", () => {
    const dto = plainToInstance(CreateAssetMaintenanceDto, {
      summary: "Printer service",
      items: JSON.stringify([{
        catalogItemId: "c4e7e98f-ced0-4ba7-8b19-5d6e5f65bb50",
        itemName: "Toner",
        quantity: 1,
        unitPrice: 5,
      }]),
    });

    expect(dto.items?.[0]).toBeInstanceOf(CreateAssetMaintenanceItemDto);
    expect(dto.items?.[0]).toMatchObject({
      catalogItemId: "c4e7e98f-ced0-4ba7-8b19-5d6e5f65bb50",
      itemName: "Toner",
      quantity: 1,
      unitPrice: 5,
    });
    expect(validateSync(dto, { whitelist: true })).toEqual([]);
  });
});
