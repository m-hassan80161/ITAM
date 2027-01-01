import assert from "node:assert/strict";
import test from "node:test";
import {
  BYTES_PER_GB,
  BYTES_PER_GIB,
  capacitySourceLabel,
  diskCapacityText,
  diskHasDetailedStorage,
  flattenDiskVolumes,
  linkedStorageVolumeRows,
  formatDecimalCapacity,
  formatLegacyGibibytes,
  formatNominalCapacity,
  storageCollectionNotice,
  storageDisplayLabel,
  storageFormFactorLabel,
  storageInterfaceLabel,
  storageVolumeRows,
  toBinaryGibibytes,
  toDecimalGigabytes,
  volumeAssociationLabel,
  volumeDriveLabel,
  volumeFreePercent,
  volumeFreeText,
  volumeUsedBytes,
  volumeUsedText,
} from "../src/lib/storageLabels.ts";

const GB_128 = 128_035_676_160;
const GB_256 = 256_060_514_304;
const GB_500 = 500_107_862_016;
const TB_1 = 1_000_204_886_016;

test("physical disk capacity is shown as a nominal decimal capacity", () => {
  assert.equal(formatNominalCapacity(GB_128), "128 GB");
  assert.equal(formatNominalCapacity(GB_256), "256 GB");
  assert.equal(formatNominalCapacity(GB_500), "500 GB");
  assert.equal(formatNominalCapacity(TB_1), "1 TB");
  assert.equal(formatNominalCapacity(null), null);
  assert.equal(formatNominalCapacity(0), null);
});

test("decimal GB and binary GiB stay distinct for the same disk", () => {
  assert.equal(BYTES_PER_GB, 1_000_000_000);
  assert.equal(BYTES_PER_GIB, 1_073_741_824);
  assert.equal(toDecimalGigabytes(GB_256).toFixed(2), "256.06");
  // The old Workspace showed 238.47 "GB" — that number is binary gibibytes.
  assert.equal(toBinaryGibibytes(GB_256).toFixed(2), "238.47");
  assert.equal(formatLegacyGibibytes(238.47), "238.47 GiB");
  assert.equal(formatDecimalCapacity(132_960_000_000), "132.96 GB");
  assert.equal(formatDecimalCapacity(255_000_000_000), "255 GB");
});

test("combined labels separate technology, interface and form factor", () => {
  const label = (disk: Parameters<typeof storageDisplayLabel>[0]) => storageDisplayLabel(disk, true);

  assert.equal(label({ type: "HDD", storageInterface: "SATA" }), "HDD");
  assert.equal(label({ type: "SSD", storageInterface: "SATA" }), "SATA SSD");
  assert.equal(label({ type: "SSD", storageInterface: "NVME" }), "NVMe SSD");
  assert.equal(label({ type: "SSD", storageInterface: "SATA", formFactor: "M.2" }), "M.2 SATA SSD");
  assert.equal(label({ type: "SSD", storageInterface: "NVME", formFactor: "M.2" }), "M.2 NVMe SSD");
  assert.equal(label({ type: "SSD", storageInterface: "SAS", formFactor: "2.5_INCH" }), '2.5" SAS SSD');
  assert.equal(label({ type: "SSD" }), "SSD — Form Factor Unknown");
  assert.equal(label({ type: "UNKNOWN", storageInterface: "SATA" }), "Unknown Storage");
  assert.equal(label({}), "Unknown Storage");
});

test("USB disks are never presented as internal SATA/NVMe disks", () => {
  assert.equal(storageDisplayLabel({ type: "SSD", storageInterface: "USB" }, true), "USB SSD");
  assert.equal(storageDisplayLabel({ type: "HDD", storageInterface: "USB" }, true), "USB HDD");
  assert.notEqual(storageDisplayLabel({ type: "SSD", storageInterface: "USB" }, true), "SATA SSD");
});

test("rows written by older Agents keep a correct label", () => {
  // Legacy rows stored "NVME" as the technology value and no interface.
  assert.equal(storageDisplayLabel({ type: "NVME" }, true), "NVMe SSD");
  assert.equal(storageDisplayLabel({ type: "NVME" }, false), "NVMe SSD");
  // An SSD whose interface was never reported must not claim SATA or NVMe.
  assert.equal(storageDisplayLabel({ type: "SSD" }, true), "SSD — Form Factor Unknown");
  assert.equal(storageDisplayLabel({ type: "SSD" }, false), "SSD — عامل الشكل غير معروف");
});

test("individual field labels fall back to an explicit unknown value", () => {
  assert.equal(storageInterfaceLabel("NVME", true), "NVMe");
  assert.equal(storageInterfaceLabel(null, true), "Unknown");
  assert.equal(storageInterfaceLabel(null, false), "غير معروف");
  assert.equal(storageFormFactorLabel("M.2", true), "M.2");
  assert.equal(storageFormFactorLabel("2.5_INCH", true), '2.5"');
  assert.equal(storageFormFactorLabel("UNKNOWN", true), "Unknown");
  assert.equal(storageFormFactorLabel(null, false), "غير معروف");
});

test("volume free space, used space and drive letters come from volume data", () => {
  const volume = {
    driveLetter: "c",
    capacityBytes: 255_000_000_000,
    freeBytes: 132_960_000_000,
  };
  assert.equal(volumeFreePercent(volume), 52.1);
  assert.equal(volumeUsedBytes(volume), 122_040_000_000);
  assert.equal(volumeDriveLabel(volume), "C:");
  assert.equal(volumeDriveLabel({ driveLetter: null }), null);
  assert.equal(volumeFreePercent({ capacityBytes: 0, freeBytes: 10 }), null);
  assert.equal(volumeFreePercent({ capacityBytes: 1000, freeBytes: 4000 }), 100);
  assert.equal(volumeUsedBytes({}), null);
});

test("several partitions of one physical disk stay separate volume rows", () => {
  const disks = [
    {
      type: "SSD",
      physicalCapacityBytes: 512_110_190_592,
      volumes: [
        { driveLetter: "C", capacityBytes: 400_000_000_000, freeBytes: 100_000_000_000 },
        { driveLetter: "D", capacityBytes: 112_000_000_000, freeBytes: 12_000_000_000 },
      ],
    },
    { type: "HDD", totalSpaceGb: 931.51, freeSpaceGb: 400 },
  ];
  const rows = flattenDiskVolumes(disks);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.volume.driveLetter), ["C", "D"]);
  assert.equal(rows.every((row) => row.disk === disks[0]), true);
  assert.equal(flattenDiskVolumes(null).length, 0);
});

test("device-level volumes cannot be labelled Linked without a disk", () => {
  const rows = storageVolumeRows([], [
    { driveLetter: "C:", associationStatus: "LINKED", associatedDiskNumbers: [0] },
    { driveLetter: "D:", associationStatus: "AMBIGUOUS", associatedDiskNumbers: [0, 1] },
  ]);
  assert.equal(rows[0].disk, null);
  assert.equal(rows[0].volume.associationStatus, "UNASSOCIATED");
  assert.deepEqual(rows[0].volume.associatedDiskNumbers, []);
  assert.equal(volumeAssociationLabel(rows[0].volume, true), "Not linked to a disk");
  assert.equal(rows[1].disk, null);
  assert.equal(rows[1].volume.associationStatus, "AMBIGUOUS");
});

test("legacy and new inventory shapes are recognised", () => {
  assert.equal(diskHasDetailedStorage({ type: "HDD", totalSpaceGb: 931.51 }), false);
  assert.equal(diskHasDetailedStorage({ type: "SSD", storageInterface: "UNKNOWN" }), false);
  assert.equal(diskHasDetailedStorage({ type: "SSD", physicalCapacityBytes: GB_256 }), true);
  assert.equal(diskHasDetailedStorage({ type: "SSD", storageInterface: "NVME" }), true);
});


test("unknown free space is never shown as 0 GiB", () => {
  assert.equal(formatLegacyGibibytes(0), null);
  assert.equal(formatLegacyGibibytes(null), null);
  assert.equal(formatLegacyGibibytes(undefined), null);
  assert.equal(formatLegacyGibibytes(238.47), "238.47 GiB");
  assert.equal(volumeFreeText({ capacityBytes: 1000, freeBytes: 0 }), "0 MB");
  assert.equal(volumeFreeText({ capacityBytes: 1000, freeBytes: null }), null);
  assert.equal(volumeFreeText({ capacityBytes: 1000 }), null);
  assert.equal(volumeUsedText({ capacityBytes: 1000 }), null);
});

test("physical capacity is only shown when confirmed from the physical device", () => {
  const physical = diskCapacityText({ capacitySource: "PHYSICAL_DEVICE", physicalCapacityBytes: GB_256 }, true);
  assert.deepEqual(physical, { text: "256 GB", source: "PHYSICAL_DEVICE" });

  // An OS/RAID/virtual capacity must be labelled as such, in GiB.
  const osOnly = diskCapacityText(
    { capacitySource: "OS_DISK", physicalCapacityBytes: GB_256, totalSpaceGb: 238.47 },
    true,
  );
  assert.deepEqual(osOnly, { text: "238.47 GiB", source: "OS_DISK" });

  // Byte capacity without provenance cannot be promoted to manufacturer capacity.
  assert.deepEqual(
    diskCapacityText({ physicalCapacityBytes: GB_128, totalSpaceGb: 119.2 }, true),
    { text: "119.2 GiB", source: "OS_DISK" },
  );
  assert.deepEqual(
    diskCapacityText({ physicalCapacityBytes: GB_128 }, true),
    { text: "Unknown", source: "UNKNOWN" },
  );
  assert.deepEqual(
    diskCapacityText({ capacitySource: "INVALID", physicalCapacityBytes: GB_128, totalSpaceGb: 119.2 }, true),
    { text: "119.2 GiB", source: "OS_DISK" },
  );
  assert.deepEqual(
    diskCapacityText({ capacitySource: null, physicalCapacityBytes: GB_128 }, false),
    { text: "غير معروفة", source: "UNKNOWN" },
  );
  assert.deepEqual(
    diskCapacityText({ capacitySource: "UNKNOWN", physicalCapacityBytes: GB_128, totalSpaceGb: 119.2 }, true),
    { text: "Unknown", source: "UNKNOWN" },
  );
  // Nothing known at all.
  assert.deepEqual(diskCapacityText({}, false), { text: "غير معروفة", source: "UNKNOWN" });
  assert.equal(capacitySourceLabel("OS_DISK", true), "capacity reported by the operating system");
  assert.equal(capacitySourceLabel("PHYSICAL_DEVICE", false), "سعة القرص الفيزيائي");
});

test("a non-authoritative storage collection is announced", () => {
  assert.match(storageCollectionNotice("PARTIAL", true) ?? "", /incomplete/i);
  assert.match(storageCollectionNotice("FAILED", true) ?? "", /failed/i);
  assert.match(storageCollectionNotice("PARTIAL", false) ?? "", /لم تكتمل/);
  assert.equal(storageCollectionNotice("COMPLETE", true), null);
  assert.equal(storageCollectionNotice(null, true), null);
});

test("unassociated and ambiguous volumes are labelled without inventing a disk", () => {
  assert.equal(volumeAssociationLabel({ associationStatus: "LINKED" }, true), "Linked");
  assert.equal(volumeAssociationLabel({ associationStatus: "UNASSOCIATED" }, true), "Not linked to a disk");
  assert.equal(
    volumeAssociationLabel({ associationStatus: "AMBIGUOUS", associatedDiskNumbers: [0, 2] }, true),
    "Ambiguous (disks 0, 2)",
  );
  assert.match(
    volumeAssociationLabel({ associationStatus: "AMBIGUOUS", associatedDiskNumbers: [1] }, false) ?? "",
    /أكثر من قرص/,
  );
  assert.equal(volumeAssociationLabel({}, true), null);
});

test("device-level volumes are listed next to the nested ones", () => {
  const disks = [{
    type: "SSD",
    volumes: [{ driveLetter: "C", capacityBytes: 10, freeBytes: 5 }],
  }];
  const rows = storageVolumeRows(disks, [
    { driveLetter: "E", capacityBytes: 20, associationStatus: "UNASSOCIATED" },
  ]);
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].disk, null);
  assert.equal(rows[1].disk, null);
  assert.equal(rows[1].volume.driveLetter, "E");
  assert.equal(storageVolumeRows(null, null).length, 0);
});

test("the device detail list shows disk-linked volumes only", () => {
  const disk = {
    model: "SanDisk SD8SN8U-256G-1006",
    volumes: [
      { driveLetter: "C", fileSystem: "NTFS", capacityBytes: 255_450_000_000, freeBytes: 115_460_000_000 },
      { fileSystem: "NTFS", capacityBytes: 52_400_000, freeBytes: 31_900_000 },
      { fileSystem: "NTFS", capacityBytes: 555_700_000, freeBytes: 467_100_000 },
    ],
  };
  const rows = linkedStorageVolumeRows([disk]);

  assert.equal(rows.length, 3);
  assert.equal(rows.every((row) => row.disk === disk), true);
  assert.equal(rows.map(({ volume }) => volume.driveLetter ?? "—").join(","), "C,—,—");
  assert.equal(rows.every(({ volume }) => volumeAssociationLabel(volume, true) === "Linked"), true);
});

test("explicitly ambiguous or unassociated nested volumes are not shown as linked", () => {
  const rows = linkedStorageVolumeRows([{
    volumes: [
      { driveLetter: "C", associationStatus: "LINKED" },
      { driveLetter: "D", associationStatus: "AMBIGUOUS" },
      { driveLetter: "E", associationStatus: "UNASSOCIATED" },
    ],
  }]);

  assert.deepEqual(rows.map(({ volume }) => volume.driveLetter), ["C"]);
});
