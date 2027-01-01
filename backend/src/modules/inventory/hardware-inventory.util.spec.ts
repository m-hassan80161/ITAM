import {
  EMPTY_CELL,
  HARDWARE_INVENTORY_COLUMNS,
  buildHardwareInventoryRow,
  buildHardwareInventoryRows,
  formatDisplays,
  formatInventoryCapacity,
  formatMotherboard,
  formatProcessor,
  formatTotalRam,
  storageCapacityLines,
} from "./hardware-inventory.util";

const GB = 1_000_000_000;

/** Physical-device row as the Agent reports it for a real drive. */
function physicalDisk(overrides: Record<string, unknown> = {}) {
  return {
    id: "disk-1",
    type: "SSD",
    serialNumber: "SN-1",
    diskNumber: 0,
    physicalCapacityBytes: 128 * GB,
    capacitySource: "PHYSICAL_DEVICE",
    associationStatus: "ASSOCIATED",
    ...overrides,
  };
}

describe("hardware inventory formatting", () => {
  it("lists the seven agreed columns in the agreed order", () => {
    expect([...HARDWARE_INVENTORY_COLUMNS]).toEqual([
      "اسم الجهاز",
      "الشاشة",
      "SSD",
      "HDD",
      "RAM",
      "Motherboard",
      "Processor",
    ]);
  });

  it("reports one SSD by its physical capacity", () => {
    const row = buildHardwareInventoryRow({
      computerName: "PC-001",
      disks: [physicalDisk()],
      ramModules: [{ capacityGb: 8 }],
    });
    expect(row).toEqual({
      deviceName: "PC-001",
      display: EMPTY_CELL,
      ssd: "128 GB",
      hdd: EMPTY_CELL,
      ram: "8 GB",
      motherboard: EMPTY_CELL,
      processor: EMPTY_CELL,
    });
  });

  it("reports one HDD by its physical capacity", () => {
    const row = buildHardwareInventoryRow({
      computerName: "PC-002",
      disks: [physicalDisk({ id: "disk-hdd", type: "HDD", serialNumber: "SN-HDD", physicalCapacityBytes: 1_000_204_886_016 })],
    });
    expect(row.hdd).toBe("1 TB");
    expect(row.ssd).toBe(EMPTY_CELL);
  });

  it("reports SSD and HDD together in their own columns", () => {
    const row = buildHardwareInventoryRow({
      computerName: "PC-003",
      disks: [
        physicalDisk({ id: "ssd", type: "SSD", serialNumber: "SSD-1", physicalCapacityBytes: 256 * GB }),
        physicalDisk({ id: "hdd", type: "HDD", serialNumber: "HDD-1", diskNumber: 1, physicalCapacityBytes: 500 * GB }),
      ],
    });
    expect(row.ssd).toBe("256 GB");
    expect(row.hdd).toBe("500 GB");
  });

  it("puts each extra SSD on its own line inside the same cell", () => {
    const row = buildHardwareInventoryRow({
      computerName: "PC-004",
      disks: [
        physicalDisk({ id: "ssd-1", serialNumber: "A", diskNumber: 0, physicalCapacityBytes: 128 * GB }),
        physicalDisk({ id: "ssd-2", serialNumber: "B", diskNumber: 1, physicalCapacityBytes: 120 * GB }),
        physicalDisk({ id: "ssd-3", serialNumber: "C", diskNumber: 2, physicalCapacityBytes: 256 * GB }),
      ],
    });
    expect(row.ssd).toBe("128 GB\n120 GB\n256 GB");
    expect(row.hdd).toBe(EMPTY_CELL);
  });

  it("puts each extra HDD on its own line inside the same cell", () => {
    const row = buildHardwareInventoryRow({
      computerName: "PC-005",
      disks: [
        physicalDisk({ id: "hdd-1", type: "HDD", serialNumber: "H1", diskNumber: 0, physicalCapacityBytes: 1_000 * GB }),
        physicalDisk({ id: "hdd-2", type: "HDD", serialNumber: "H2", diskNumber: 1, physicalCapacityBytes: 160 * GB }),
      ],
    });
    expect(row.hdd).toBe("1 TB\n160 GB");
  });

  it("shows em dashes for a device without storage inventory", () => {
    const row = buildHardwareInventoryRow({ computerName: "PC-006", disks: [] });
    expect(row.ssd).toBe(EMPTY_CELL);
    expect(row.hdd).toBe(EMPTY_CELL);
    expect(row.ram).toBe(EMPTY_CELL);
  });

  it("never puts UNKNOWN storage or an unconfirmed capacity under SSD or HDD", () => {
    const row = buildHardwareInventoryRow({
      computerName: "PC-007",
      disks: [
        physicalDisk({ id: "unknown", type: "UNKNOWN", serialNumber: "U1", physicalCapacityBytes: 512 * GB }),
        physicalDisk({ id: "os-only", type: "SSD", serialNumber: "O1", diskNumber: 1, capacitySource: "OS_DISK", physicalCapacityBytes: null }),
      ],
    });
    expect(row.ssd).toBe(EMPTY_CELL);
    expect(row.hdd).toBe(EMPTY_CELL);
  });

  it("does not list the same physical disk twice when an OS-disk row repeats it", () => {
    const osRow = physicalDisk({ id: "os-row", type: "SSD", serialNumber: "SAME-SERIAL", diskNumber: 0, capacitySource: "OS_DISK", physicalCapacityBytes: null });
    const physicalRow = physicalDisk({ id: "physical-row", type: "SSD", serialNumber: " same-serial ", physicalCapacityBytes: 256 * GB });
    expect(storageCapacityLines([osRow, physicalRow], "SSD")).toEqual(["256 GB"]);
  });

  it("deduplicates by OS disk number when no serial number is stored", () => {
    const disks = [
      physicalDisk({ id: "a", serialNumber: null, diskNumber: 0, physicalCapacityBytes: 240 * GB }),
      physicalDisk({ id: "b", serialNumber: "", diskNumber: 0, physicalCapacityBytes: 240 * GB }),
      physicalDisk({ id: "c", serialNumber: null, diskNumber: 1, physicalCapacityBytes: 480 * GB }),
    ];
    expect(storageCapacityLines(disks, "SSD")).toEqual(["240 GB", "480 GB"]);
  });

  it("keeps device data intact when several disks exist (no duplicated fields)", () => {
    const rows = buildHardwareInventoryRows([{
      computerName: "PC-008",
      cpu: { model: "Intel(R) Core(TM) i5-8265U CPU @ 1.60GHz", clockSpeedMhz: 1600 },
      motherboard: { manufacturer: "ASUSTeK COMPUTER INC.", model: "PRIME B450M-A" },
      ramModules: [{ capacityGb: 4 }, { capacityGb: 4 }],
      disks: [
        physicalDisk({ id: "s1", serialNumber: "S1", diskNumber: 0, physicalCapacityBytes: 128 * GB }),
        physicalDisk({ id: "h1", type: "HDD", serialNumber: "H1", diskNumber: 1, physicalCapacityBytes: 1_000 * GB }),
        physicalDisk({ id: "s2", serialNumber: "S2", diskNumber: 2, physicalCapacityBytes: 256 * GB }),
      ],
      components: [{ category: "MONITOR", name: 'Dell P2419H 24"' }],
    }]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      deviceName: "PC-008",
      display: 'Dell P2419H 24"',
      ssd: "128 GB\n256 GB",
      hdd: "1 TB",
      ram: "8 GB",
      motherboard: "ASUSTeK COMPUTER INC. PRIME B450M-A",
      processor: "Intel(R) Core(TM) i5-8265U CPU @ 1.60GHz, 1.60 GHz",
    });
  });

  it("formats total RAM only, without modules or slots", () => {
    expect(formatTotalRam([{ capacityGb: 8 }])).toBe("8 GB");
    expect(formatTotalRam([{ capacityGb: 4 }, { capacityGb: 4 }])).toBe("8 GB");
    expect(formatTotalRam([{ capacityGb: 8 }, { capacityGb: 2 }])).toBe("10 GB");
    expect(formatTotalRam([{ capacityGb: 1.5 }])).toBe("1.5 GB");
    expect(formatTotalRam([])).toBe(EMPTY_CELL);
    expect(formatTotalRam(null)).toBe(EMPTY_CELL);
  });

  it("does not present OEM placeholder motherboard models as real models", () => {
    expect(formatMotherboard({ manufacturer: "ASUSTeK COMPUTER INC.", model: "PRIME B450M-A" }))
      .toBe("ASUSTeK COMPUTER INC. PRIME B450M-A");
    expect(formatMotherboard({ manufacturer: "Dell Inc.", model: "0K5F5P" })).toBe("Dell Inc. 0K5F5P");
    expect(formatMotherboard({ manufacturer: "To Be Filled By O.E.M.", model: "To Be Filled By O.E.M." }))
      .toBe(EMPTY_CELL);
    expect(formatMotherboard({ manufacturer: "ASUS", model: "Default string" })).toBe("ASUS");
    expect(formatMotherboard({ manufacturer: "ASUS", model: "ASUS PRIME H610M" })).toBe("ASUS PRIME H610M");
    expect(formatMotherboard(null)).toBe(EMPTY_CELL);
  });

  it("formats the processor with its base clock and without cores or threads", () => {
    expect(formatProcessor({ model: "Intel Core i5-8265U", clockSpeedMhz: 1600 }))
      .toBe("Intel Core i5-8265U, 1.60 GHz");
    expect(formatProcessor({ model: "Intel Xeon Silver 4210", clockSpeedMhz: 2200 }))
      .toBe("Intel Xeon Silver 4210, 2.20 GHz");
    expect(formatProcessor({ model: "AMD Athlon 800", clockSpeedMhz: 800 })).toBe("AMD Athlon 800, 800 MHz");
    expect(formatProcessor({ model: "Unknown CPU", clockSpeedMhz: 0 })).toBe("Unknown CPU");
    expect(formatProcessor(null)).toBe(EMPTY_CELL);
  });

  it("never uses the device form factor as the monitor name", () => {
    expect(formatDisplays([{ category: "MONITOR", name: "Laptop" }])).toBe(EMPTY_CELL);
    expect(formatDisplays([{ category: "MONITOR", name: "Desktop", manufacturer: "Dell", model: "P2419H", sizeInches: 24 }]))
      .toBe('Dell P2419H 24"');
    expect(formatDisplays([{ category: "MONITOR", name: "Dell P2419H", sizeInches: 23.8 }])).toBe('Dell P2419H 23.8"');
    expect(formatDisplays([{ category: "MONITOR", name: "Screen A" }, { category: "MONITOR", name: "Screen B" }]))
      .toBe("Screen A\nScreen B");
    expect(formatDisplays([{ category: "KEYBOARD", name: "Keyboard" }])).toBe(EMPTY_CELL);
  });

  it("converts bytes to a consistent decimal GB/TB label", () => {
    expect(formatInventoryCapacity(128_035_676_160)).toBe("128 GB");
    expect(formatInventoryCapacity(256_060_514_304)).toBe("256 GB");
    expect(formatInventoryCapacity(1_000_204_886_016)).toBe("1 TB");
    expect(formatInventoryCapacity(2_000_398_934_016)).toBe("2 TB");
    expect(formatInventoryCapacity(0)).toBeNull();
    expect(formatInventoryCapacity(-1)).toBeNull();
    expect(formatInventoryCapacity(null)).toBeNull();
  });
});
