import { DiskType } from "@prisma/client";
import {
  BYTES_PER_GB,
  BYTES_PER_GIB,
  classifyStorage,
  normalizeDeviceStorageVolumes,
  normalizeDiskAssociationStatus,
  normalizePhysicalCapacityBytes,
  normalizePhysicalDisk,
  normalizeStorageCollectionIssues,
  normalizeStorageCollectionStatus,
  normalizeStorageVolumes,
  normalizeVolumeAssociationStatus,
  shouldReplaceStorageInventory,
  storageInterfaceFromBusType,
  toDecimalGigabytes,
} from "./storage-classification.util";

/** Exact byte counts as reported by real hardware (Windows `MSFT_PhysicalDisk.Size`). */
const BYTES_128_GB = 128_035_676_160;
const BYTES_256_GB = 256_060_514_304;
const BYTES_500_GB = 500_107_862_016;
const BYTES_1_TB = 1_000_204_886_016;
const BYTES_512_GB = 512_110_190_592;

describe("physical storage classification", () => {
  it("detects a hard disk from an unambiguous media type", () => {
    expect(classifyStorage({ mediaType: "3", busType: "11" })).toEqual({
      type: "HDD",
      storageInterface: "SATA",
      formFactor: "UNKNOWN",
    });
    expect(classifyStorage({ type: "HDD", storageInterface: "SAS", mediaType: "HDD" })).toEqual({
      type: "HDD",
      storageInterface: "SAS",
      formFactor: "UNKNOWN",
    });
  });

  it("detects a SATA SSD and keeps the interface separate from the technology", () => {
    expect(classifyStorage({ mediaType: "4", busType: "11" })).toEqual({
      type: "SSD",
      storageInterface: "SATA",
      formFactor: "UNKNOWN",
    });
  });

  it("detects an NVMe SSD without inventing a form factor", () => {
    const classification = classifyStorage({ mediaType: "4", busType: "17" });
    expect(classification).toEqual({
      type: "SSD",
      storageInterface: "NVME",
      formFactor: "UNKNOWN",
    });
    // NVMe is a protocol: being NVMe must never imply M.2.
    expect(classification.formFactor).not.toBe("M.2");
  });

  it("accepts M.2 only from an explicit, trustworthy form-factor value", () => {
    expect(classifyStorage({ mediaType: "4", busType: "11", formFactor: "M.2" })).toEqual({
      type: "SSD",
      storageInterface: "SATA",
      formFactor: "M.2",
    });
    expect(classifyStorage({ mediaType: "4", busType: "17", formFactor: "m.2" })).toEqual({
      type: "SSD",
      storageInterface: "NVME",
      formFactor: "M.2",
    });
  });

  it("reports an SSD with an unknown form factor and an unknown storage technology", () => {
    expect(classifyStorage({ type: "SSD" })).toEqual({
      type: "SSD",
      storageInterface: "UNKNOWN",
      formFactor: "UNKNOWN",
    });
    expect(classifyStorage({ mediaType: "0", busType: "0" })).toEqual({
      type: "UNKNOWN",
      storageInterface: "UNKNOWN",
      formFactor: "UNKNOWN",
    });
    expect(classifyStorage({})).toEqual({
      type: "UNKNOWN",
      storageInterface: "UNKNOWN",
      formFactor: "UNKNOWN",
    });
  });

  it("never treats SSD hardware as HDD because of ambiguous Win32 media text", () => {
    // A 256 GB SanDisk SD8SN8U SSD reports "Fixed hard disk media" through
    // Win32_DiskDrive. That string is not evidence of rotating media.
    const fromWin32Only = classifyStorage({
      mediaType: "Fixed hard disk media",
      interfaceType: "SCSI",
    });
    expect(fromWin32Only.type).toBe("UNKNOWN");
    expect(fromWin32Only.storageInterface).toBe("UNKNOWN");

    // With the real Storage Management API evidence it is correctly an SSD.
    expect(classifyStorage({ mediaType: "Fixed hard disk media", busType: "SATA" })).toEqual({
      type: "UNKNOWN",
      storageInterface: "SATA",
      formFactor: "UNKNOWN",
    });
    expect(classifyStorage({ mediaType: "4", busType: "11" })).toEqual({
      type: "SSD",
      storageInterface: "SATA",
      formFactor: "UNKNOWN",
    });
  });

  it("does not classify a disk from its model name alone", () => {
    expect(normalizePhysicalDisk({ type: "UNKNOWN", model: "Samsung SSD 860 EVO 500GB" }).type)
      .toBe(DiskType.UNKNOWN);
    expect(normalizePhysicalDisk({ type: "UNKNOWN", model: "ST2000DM008-2FR102" }).type)
      .toBe(DiskType.UNKNOWN);
  });


  it("keeps USB storage off the internal SATA/NVMe classifications", () => {
    expect(classifyStorage({ mediaType: "4", busType: "7" })).toEqual({
      type: "SSD",
      storageInterface: "USB",
      formFactor: "UNKNOWN",
    });
    expect(classifyStorage({ mediaType: "3", interfaceType: "USB" }).storageInterface).toBe("USB");
    // Bus type evidence wins over the ambiguous Win32 interface string.
    expect(classifyStorage({ busType: "SATA", interfaceType: "USB" }).storageInterface).toBe("SATA");
  });

  it("maps legacy Agent values without losing meaning", () => {
    // Old Agents used "NVME" as a technology value; NVMe drives are SSDs.
    expect(classifyStorage({ type: "NVME" })).toEqual({
      type: "SSD",
      storageInterface: "NVME",
      formFactor: "UNKNOWN",
    });
    expect(classifyStorage({ type: "nvme", formFactor: "M.2" })).toEqual({
      type: "SSD",
      storageInterface: "NVME",
      formFactor: "M.2",
    });
    expect(classifyStorage({ type: "something-else" }).type).toBe("UNKNOWN");
  });

  it("classifies every disk of a machine with multiple physical disks", () => {
    const disks = [
      { diskNumber: 0, mediaType: "4", busType: "17" },
      { diskNumber: 1, mediaType: "3", busType: "11" },
      { diskNumber: 2, mediaType: "0", busType: "7" },
    ].map((disk) => normalizePhysicalDisk(disk));
    expect(disks.map((disk) => disk.type)).toEqual([DiskType.SSD, DiskType.HDD, DiskType.UNKNOWN]);
    expect(disks.map((disk) => disk.storageInterface)).toEqual(["NVME", "SATA", "USB"]);
    expect(disks.map((disk) => disk.diskNumber)).toEqual([0, 1, 2]);
  });
});

describe("physical disk capacity", () => {
  it("keeps the exact manufacturer byte count for common disk sizes", () => {
    for (const bytes of [BYTES_128_GB, BYTES_256_GB, BYTES_500_GB, BYTES_1_TB]) {
      expect(normalizePhysicalCapacityBytes(bytes)).toBe(bytes);
    }
    // A real 512 GB device is not rounded to a nominal 512e9 value.
    expect(normalizePhysicalCapacityBytes(BYTES_512_GB)).toBe(BYTES_512_GB);
  });

  it("converts bytes to decimal gigabytes, not binary gibibytes", () => {
    expect(BYTES_PER_GB).toBe(1_000_000_000);
    expect(BYTES_PER_GIB).toBe(1_073_741_824);
    expect(toDecimalGigabytes(BYTES_256_GB)).toBeCloseTo(256.06, 2);
    expect(toDecimalGigabytes(BYTES_1_TB)).toBeCloseTo(1000.2, 1);
    // The old Workspace value (238.47) was the binary interpretation of the same
    // 256 GB disk, printed as "GB".
    expect(BYTES_256_GB / BYTES_PER_GIB).toBeCloseTo(238.47, 1);
    expect(BYTES_256_GB / BYTES_PER_GIB).not.toBeCloseTo(toDecimalGigabytes(BYTES_256_GB), 1);
  });

  it("never derives physical capacity from partition or volume sizes", () => {
    const disk = normalizePhysicalDisk({
      mediaType: "4",
      busType: "11",
      totalSpaceGb: 238.42,
      freeSpaceGb: 132.96,
      volumes: [
        { driveLetter: "C:", capacityBytes: 255_000_000_000, freeBytes: 132_960_000_000 },
      ],
    });
    expect(disk.physicalCapacityBytes).toBeNull();
    expect(disk.volumes[0].capacityBytes).toBe(255_000_000_000);
  });

  it("rejects unusable capacity values instead of defaulting them", () => {
    expect(normalizePhysicalCapacityBytes(0)).toBeNull();
    expect(normalizePhysicalCapacityBytes(-1)).toBeNull();
    expect(normalizePhysicalCapacityBytes(Number.NaN)).toBeNull();
    expect(normalizePhysicalCapacityBytes("256000000000")).toBeNull();
    expect(normalizePhysicalCapacityBytes(undefined)).toBeNull();
  });
});

describe("physical disks versus logical volumes", () => {
  it("keeps several partitions of one physical disk as separate volumes", () => {
    const disk = normalizePhysicalDisk({
      type: "SSD",
      storageInterface: "NVME",
      physicalCapacityBytes: BYTES_512_GB,
      capacitySource: "PHYSICAL_DEVICE",
      diskNumber: 0,
      volumes: [
        { driveLetter: "C:", fileSystem: "NTFS", capacityBytes: 400_000_000_000, freeBytes: 100_000_000_000 },
        { driveLetter: "D:", fileSystem: "NTFS", capacityBytes: 112_000_000_000, freeBytes: 12_000_000_000 },
      ],
    });
    expect(disk.physicalCapacityBytes).toBe(BYTES_512_GB);
    expect(disk.volumes).toHaveLength(2);
    expect(disk.volumes.map((volume) => volume.driveLetter)).toEqual(["C", "D"]);
    const volumeTotal = disk.volumes.reduce((sum, volume) => sum + (volume.capacityBytes ?? 0), 0);
    expect(volumeTotal).not.toBe(disk.physicalCapacityBytes);
  });

  it("normalizes volume fields and clamps impossible free space", () => {
    expect(
      normalizeStorageVolumes([
        {
          driveLetter: "c:\\",
          volumeLabel: "  System  ",
          fileSystem: "ntfs",
          driveType: "Fixed",
          capacityBytes: 1000,
          freeBytes: 4000,
        },
        { driveLetter: "", capacityBytes: null },
        "not-a-volume",
      ]),
    ).toEqual([
      {
        driveLetter: "C",
        volumeLabel: "System",
        fileSystem: "ntfs",
        driveType: "Fixed",
        capacityBytes: 1000,
        freeBytes: 1000,
        associationStatus: null,
        associatedDiskNumbers: [],
      },
    ]);
    expect(normalizeStorageVolumes(undefined)).toEqual([]);
    expect(normalizeStorageVolumes("C:")).toEqual([]);
  });
});

describe("Agent payload compatibility", () => {
  it("accepts an inventory from an Agent older than 2027-01-01", () => {
    const disk = normalizePhysicalDisk({
      type: "SSD",
      serialNumber: "165005804480",
      totalSpaceGb: 238.47,
      freeSpaceGb: 132.96,
    });
    expect(disk).toEqual({
      type: DiskType.SSD,
      serialNumber: "165005804480",
      totalSpaceGb: 238.47,
      freeSpaceGb: 132.96,
      physicalCapacityBytes: null,
      capacitySource: "OS_DISK",
      associationStatus: null,
      model: null,
      manufacturer: null,
      firmwareRevision: null,
      storageInterface: null,
      formFactor: null,
      diskNumber: null,
      volumes: [],
    });
  });

  it("accepts a complete inventory from the current Agent", () => {
    const disk = normalizePhysicalDisk({
      type: "SSD",
      storageInterface: "NVME",
      formFactor: "M.2",
      busType: "17",
      mediaType: "4",
      serialNumber: "165005804480",
      model: "SanDisk SD8SN8U - 256G",
      manufacturer: "SanDisk",
      firmwareRevision: "X41510RL",
      physicalCapacityBytes: BYTES_256_GB,
      capacitySource: "PHYSICAL_DEVICE",
      totalSpaceGb: 238.47,
      freeSpaceGb: 132.96,
      diskNumber: 0,
      volumes: [{ driveLetter: "C", fileSystem: "NTFS", capacityBytes: BYTES_256_GB, freeBytes: 132_960_000_000 }],
    });
    expect(disk.type).toBe(DiskType.SSD);
    expect(disk.storageInterface).toBe("NVME");
    expect(disk.formFactor).toBe("M.2");
    expect(disk.physicalCapacityBytes).toBe(BYTES_256_GB);
    expect(disk.volumes).toHaveLength(1);
  });

  it("records UNKNOWN when the hardware is detected but exposes nothing usable", () => {
    const disk = normalizePhysicalDisk({
      type: "UNKNOWN",
      storageInterface: "UNKNOWN",
      formFactor: "UNKNOWN",
      totalSpaceGb: 0,
      freeSpaceGb: 0,
    });
    expect(disk.type).toBe(DiskType.UNKNOWN);
    // "UNKNOWN" was actually reported, so it is stored instead of NULL.
    expect(disk.storageInterface).toBe("UNKNOWN");
    expect(disk.formFactor).toBe("UNKNOWN");
  });

  it("records NULL interface/form factor when the payload carried no evidence", () => {
    const disk = normalizePhysicalDisk({ type: "HDD", totalSpaceGb: 931.51, freeSpaceGb: 100 });
    expect(disk.storageInterface).toBeNull();
    expect(disk.formFactor).toBeNull();
  });

  it("sanitizes hostile or malformed hardware strings", () => {
    const disk = normalizePhysicalDisk({
      type: "SSD",
      serialNumber: "  SN\u0000-1  ",
      model: "Model".repeat(100),
      manufacturer: "   ",
      firmwareRevision: "FW\n1",
      physicalCapacityBytes: Number.POSITIVE_INFINITY,
    });
    expect(disk.serialNumber).toBe("SN -1");
    expect(disk.manufacturer).toBeNull();
    expect(disk.model).toHaveLength(160);
    expect(disk.firmwareRevision).toBe("FW 1");
    expect(disk.physicalCapacityBytes).toBeNull();
  });
});


describe("storage collection completeness", () => {
  it("normalizes only the documented statuses", () => {
    expect(normalizeStorageCollectionStatus("COMPLETE")).toBe("COMPLETE");
    expect(normalizeStorageCollectionStatus(" partial ")).toBe("PARTIAL");
    expect(normalizeStorageCollectionStatus("FAILED")).toBe("FAILED");
    expect(normalizeStorageCollectionStatus("SOMETHING")).toBeNull();
    expect(normalizeStorageCollectionStatus(undefined)).toBeNull();
  });

  it("sanitizes the reported issues", () => {
    expect(normalizeStorageCollectionIssues([
      "Physical Disk Query Failed",
      "physical disk query failed",
      "  ",
      42,
      "volume-association-failed",
    ])).toEqual(["physical-disk-query-failed", "volume-association-failed"]);
    expect(normalizeStorageCollectionIssues("nope")).toEqual([]);
  });

  it("only lets an authoritative snapshot replace stored storage records", () => {
    // COMPLETE is authoritative, including a legitimately empty inventory.
    expect(shouldReplaceStorageInventory("COMPLETE", true)).toBe(true);
    expect(shouldReplaceStorageInventory("COMPLETE", false)).toBe(true);
    // PARTIAL/FAILED must never delete what is already stored.
    expect(shouldReplaceStorageInventory("PARTIAL", true)).toBe(false);
    expect(shouldReplaceStorageInventory("FAILED", true)).toBe(false);
    // A failed collection cannot seed anything either.
    expect(shouldReplaceStorageInventory("FAILED", false)).toBe(false);
    // No status (legacy Agent) may only seed a device that has nothing stored.
    expect(shouldReplaceStorageInventory(null, true)).toBe(false);
    expect(shouldReplaceStorageInventory(null, false)).toBe(true);
  });
});

describe("capacity provenance", () => {
  it("keeps bytes only for a confirmed physical-device capacity", () => {
    const physical = normalizePhysicalDisk({
      type: "SSD",
      capacitySource: "PHYSICAL_DEVICE",
      physicalCapacityBytes: BYTES_256_GB,
    });
    expect(physical.physicalCapacityBytes).toBe(BYTES_256_GB);
    expect(physical.capacitySource).toBe("PHYSICAL_DEVICE");

    const osOnly = normalizePhysicalDisk({
      type: "UNKNOWN",
      capacitySource: "OS_DISK",
      physicalCapacityBytes: BYTES_256_GB,
      totalSpaceGb: 238.47,
    });
    // An OS/RAID/virtual capacity must not become a manufacturer capacity.
    expect(osOnly.physicalCapacityBytes).toBeNull();
    expect(osOnly.capacitySource).toBe("OS_DISK");
    expect(osOnly.totalSpaceGb).toBe(238.47);
  });

  it("derives the source for Agents that predate the field", () => {
    const legacyWithOsCapacity = normalizePhysicalDisk({
      type: "SSD",
      physicalCapacityBytes: BYTES_256_GB,
      totalSpaceGb: 238.47,
    });
    expect(legacyWithOsCapacity.capacitySource).toBe("OS_DISK");
    expect(legacyWithOsCapacity.physicalCapacityBytes).toBeNull();

    expect(normalizePhysicalDisk({ type: "HDD", totalSpaceGb: 931.51 }).capacitySource)
      .toBe("OS_DISK");
    expect(normalizePhysicalDisk({ type: "SSD", physicalCapacityBytes: BYTES_256_GB }).capacitySource)
      .toBe("UNKNOWN");
    expect(normalizePhysicalDisk({ type: "SSD", physicalCapacityBytes: BYTES_256_GB }).physicalCapacityBytes)
      .toBeNull();
    expect(normalizePhysicalDisk({
      type: "SSD",
      capacitySource: "WEIRD",
      physicalCapacityBytes: BYTES_256_GB,
      totalSpaceGb: 238.47,
    })).toMatchObject({ capacitySource: "OS_DISK", physicalCapacityBytes: null });
    expect(normalizePhysicalDisk({
      type: "SSD",
      capacitySource: "PHYSICAL",
      physicalCapacityBytes: BYTES_256_GB,
      totalSpaceGb: 238.47,
    })).toMatchObject({ capacitySource: "OS_DISK", physicalCapacityBytes: null });
    expect(normalizePhysicalDisk({
      type: "SSD",
      capacitySource: null,
      physicalCapacityBytes: BYTES_256_GB,
    })).toMatchObject({ capacitySource: "UNKNOWN", physicalCapacityBytes: null });
    expect(normalizePhysicalDisk({
      type: "SSD",
      capacitySource: "UNKNOWN",
      physicalCapacityBytes: BYTES_256_GB,
      totalSpaceGb: 238.47,
    })).toMatchObject({ capacitySource: "UNKNOWN", physicalCapacityBytes: null });
  });

  it("never turns unknown free space into zero", () => {
    const disk = normalizePhysicalDisk({
      type: "SSD",
      totalSpaceGb: 238.47,
      volumes: [{ driveLetter: "C:", capacityBytes: 1_000_000_000 }],
    });
    expect(disk.freeSpaceGb).toBeNull();
    expect(disk.volumes[0].freeBytes).toBeNull();
    expect(normalizePhysicalDisk({ type: "SSD", freeSpaceGb: 0, totalSpaceGb: 1 }).freeSpaceGb).toBeNull();
    expect(normalizePhysicalDisk({ type: "SSD", freeSpaceGb: 132.96, totalSpaceGb: 238.47 }).freeSpaceGb)
      .toBe(132.96);
  });

  it("records whether a row is an OS disk or only a physical device", () => {
    expect(normalizePhysicalDisk({ type: "HDD", associationStatus: "UNASSOCIATED" }).associationStatus)
      .toBe("UNASSOCIATED");
    expect(normalizePhysicalDisk({ type: "HDD" }).associationStatus).toBeNull();
  });
});

describe("volume association", () => {
  it("keeps unassociated and ambiguous volumes instead of dropping them", () => {
    expect(normalizeDeviceStorageVolumes([
      { driveLetter: "E:", capacityBytes: 10, associationStatus: "UNASSOCIATED" },
      { driveLetter: "F:", capacityBytes: 20, associationStatus: "AMBIGUOUS", associatedDiskNumbers: [2, 1] },
    ])).toEqual([
      expect.objectContaining({ driveLetter: "E", associationStatus: "UNASSOCIATED", associatedDiskNumbers: [] }),
      expect.objectContaining({ driveLetter: "F", associationStatus: "AMBIGUOUS", associatedDiskNumbers: [1, 2] }),
    ]);
  });

  it("removes duplicate volume records", () => {
    const volumes = normalizeDeviceStorageVolumes([
      { driveLetter: "D:", capacityBytes: 10, associationStatus: "AMBIGUOUS", associatedDiskNumbers: [0, 1] },
      { driveLetter: "d", capacityBytes: 10, associationStatus: "AMBIGUOUS", associatedDiskNumbers: [1, 0] },
    ]);
    expect(volumes).toHaveLength(1);
    expect(volumes[0].driveLetter).toBe("D");
  });

  it("marks volumes nested under a disk as linked", () => {
    const disk = normalizePhysicalDisk({
      type: "SSD",
      volumes: [{ driveLetter: "C:", capacityBytes: 10, associationStatus: "AMBIGUOUS" }],
    });
    // An explicit per-volume status wins over the nesting default.
    expect(disk.volumes[0].associationStatus).toBe("AMBIGUOUS");
    expect(normalizePhysicalDisk({ type: "SSD", volumes: [{ driveLetter: "C:", capacityBytes: 10 }] })
      .volumes[0].associationStatus).toBe("LINKED");
  });

  it("normalizes unsupported association values to null", () => {
    expect(normalizeVolumeAssociationStatus("weird")).toBeNull();
    expect(normalizeVolumeAssociationStatus("linked")).toBe("LINKED");
    expect(normalizeDiskAssociationStatus("unknown")).toBeNull();
    expect(normalizeDiskAssociationStatus("associated")).toBe("ASSOCIATED");
  });
});

describe("interface evidence (BusType 0 and USB fallback)", () => {
  it("treats BusType 0 as unknown and keeps USB only as a fallback", () => {
    expect(storageInterfaceFromBusType("0")).toBe("UNKNOWN");
    expect(storageInterfaceFromBusType("")).toBe("UNKNOWN");
    expect(classifyStorage({ busType: "0", interfaceType: "USB" }).storageInterface).toBe("USB");
    expect(classifyStorage({ busType: "11", interfaceType: "USB" }).storageInterface).toBe("SATA");
    expect(classifyStorage({ busType: "8", interfaceType: "USB" }).storageInterface).toBe("OTHER");
    expect(classifyStorage({ busType: "0", interfaceType: "SCSI" }).storageInterface).toBe("UNKNOWN");
  });
});
