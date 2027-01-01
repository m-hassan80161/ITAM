import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { InventoryPayloadDto } from "./inventory-payload.dto";

function payload(disks: Record<string, unknown>[]) {
  return plainToInstance(InventoryPayloadDto, {
    computerName: "PC-01",
    cpu: { model: "CPU", cores: 4, threads: 8, clockSpeedMhz: 2400, architecture: "x64" },
    motherboard: { manufacturer: "M", model: "B" },
    ramModules: [],
    disks,
    software: [],
  });
}

describe("InventoryPayloadDto physical storage validation", () => {
  it("accepts documented volume associations and removes a forged diskDriveId", () => {
    const dto = payload([{
      type: "SSD",
      totalSpaceGb: 238.47,
      capacitySource: "PHYSICAL_DEVICE",
      physicalCapacityBytes: 256_060_514_304,
      volumes: [
        { driveLetter: "C:", associationStatus: "LINKED", associatedDiskNumbers: [0] },
        { driveLetter: "D:", associationStatus: "AMBIGUOUS", associatedDiskNumbers: [0, 1] },
        { driveLetter: "E:", associationStatus: "UNASSOCIATED", associatedDiskNumbers: [] },
        {
          driveLetter: "F:",
          associationStatus: "AMBIGUOUS",
          associatedDiskNumbers: [0, 1],
          diskDriveId: "attacker-chosen-id",
        },
      ],
    }]);

    expect(validateSync(dto, { whitelist: true })).toEqual([]);
    expect(dto.disks[0].volumes?.[3]).not.toHaveProperty("diskDriveId");
  });

  it("rejects malformed association values, fractional disk numbers, and untrusted capacity sources", () => {
    const dto = payload([{
      type: "SSD",
      totalSpaceGb: 238.47,
      capacitySource: "PHYSICAL",
      volumes: [{
        driveLetter: "C:",
        associationStatus: "AMBIGUOUS_LINKED",
        associatedDiskNumbers: [0.5],
      }],
    }]);

    expect(validateSync(dto, { whitelist: true }).length).toBeGreaterThan(0);
  });
});
