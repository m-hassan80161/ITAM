/**
 * Physical storage presentation helpers.
 *
 * Three separate concepts are displayed, never merged into one value:
 *   technology (HDD/SSD) | interface/protocol (SATA/NVMe/SAS/USB) | form factor (M.2/2.5"/3.5").
 *
 * Capacity rules:
 *   * physical disk capacity is the manufacturer byte count and is shown in
 *     decimal GB (bytes / 1e9), rounded for display only — the stored byte count
 *     is never modified;
 *   * the legacy `totalSpaceGb`/`freeSpaceGb` columns are binary gibibytes
 *     (bytes / 1024^3) and are therefore labelled "GiB", never "GB".
 */

export type StorageType = "HDD" | "SSD" | "UNKNOWN";
export type StorageInterface = "SATA" | "NVME" | "SAS" | "USB" | "SCSI" | "OTHER" | "UNKNOWN";
export type StorageFormFactor = "M.2" | "2.5_INCH" | "3.5_INCH" | "PCIe_CARD" | "OTHER" | "UNKNOWN";

export const BYTES_PER_GB = 1_000_000_000;
export const BYTES_PER_GIB = 1024 ** 3;

export interface StorageVolumeLike {
  driveLetter?: string | null;
  volumeLabel?: string | null;
  fileSystem?: string | null;
  driveType?: string | null;
  capacityBytes?: number | null;
  freeBytes?: number | null;
  /** LINKED | UNASSOCIATED | AMBIGUOUS */
  associationStatus?: string | null;
  associatedDiskNumbers?: number[] | null;
}

export interface StorageDiskLike {
  id?: string | null;
  type?: string | null;
  storageInterface?: string | null;
  formFactor?: string | null;
  physicalCapacityBytes?: number | null;
  /** PHYSICAL_DEVICE | OS_DISK | UNKNOWN */
  capacitySource?: string | null;
  /** ASSOCIATED | UNASSOCIATED */
  associationStatus?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  serialNumber?: string | null;
  firmwareRevision?: string | null;
  /** Legacy binary gibibytes. */
  totalSpaceGb?: number | null;
  /** Legacy binary gibibytes. */
  freeSpaceGb?: number | null;
  volumes?: StorageVolumeLike[] | null;
}

function token(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim().toUpperCase().replace(/[\s-]+/g, "_");
}

/** Storage technology. The legacy "NVME" value was a technology value and means SSD. */
export function normalizeStorageType(value: unknown): StorageType {
  switch (token(value)) {
    case "HDD":
    case "HARD_DISK":
    case "HARD_DISK_DRIVE":
      return "HDD";
    case "SSD":
    case "SOLID_STATE":
    case "SOLID_STATE_DRIVE":
    case "NVME":
    case "NVME_SSD":
      return "SSD";
    default:
      return "UNKNOWN";
  }
}

export function normalizeStorageInterface(value: unknown): StorageInterface {
  switch (token(value)) {
    case "SATA":
      return "SATA";
    case "NVME":
    case "NVME_SSD":
    case "NVM_EXPRESS":
      return "NVME";
    case "SAS":
      return "SAS";
    case "USB":
      return "USB";
    case "SCSI":
      return "SCSI";
    case "OTHER":
      return "OTHER";
    default:
      return "UNKNOWN";
  }
}

export function normalizeStorageFormFactor(value: unknown): StorageFormFactor {
  switch (token(value)) {
    case "M.2":
    case "M2":
    case "M_2":
      return "M.2";
    case "2.5":
    case "2.5_INCH":
    case "2.5INCH":
    case "2_5_INCH":
      return "2.5_INCH";
    case "3.5":
    case "3.5_INCH":
    case "3.5INCH":
    case "3_5_INCH":
      return "3.5_INCH";
    case "PCIE":
    case "PCIE_CARD":
    case "PCI_EXPRESS_CARD":
      return "PCIe_CARD";
    case "OTHER":
      return "OTHER";
    default:
      return "UNKNOWN";
  }
}

/** The interface of a row, including rows written by old Agents ("type = NVME"). */
export function effectiveStorageInterface(disk: StorageDiskLike): StorageInterface {
  const reported = normalizeStorageInterface(disk.storageInterface);
  if (reported !== "UNKNOWN") return reported;
  return token(disk.type) === "NVME" || token(disk.type) === "NVME_SSD" ? "NVME" : "UNKNOWN";
}

function unknownWord(isEnglish: boolean): string {
  return isEnglish ? "Unknown" : "غير معروف";
}

export function storageTypeLabel(value: unknown, isEnglish: boolean): string {
  const type = normalizeStorageType(value);
  return type === "UNKNOWN" ? unknownWord(isEnglish) : type;
}

export function storageInterfaceLabel(value: unknown, isEnglish: boolean): string {
  const stored = normalizeStorageInterface(value);
  if (stored === "UNKNOWN") return unknownWord(isEnglish);
  if (stored === "OTHER") return isEnglish ? "Other" : "أخرى";
  return stored === "NVME" ? "NVMe" : stored;
}

export function storageFormFactorLabel(value: unknown, isEnglish: boolean): string {
  switch (normalizeStorageFormFactor(value)) {
    case "M.2":
      return "M.2";
    case "2.5_INCH":
      return '2.5"';
    case "3.5_INCH":
      return '3.5"';
    case "PCIe_CARD":
      return "PCIe";
    case "OTHER":
      return isEnglish ? "Other" : "أخرى";
    default:
      return unknownWord(isEnglish);
  }
}

/**
 * Combined, user-friendly label, e.g. "M.2 NVMe SSD", "SATA SSD",
 * "SSD — Form Factor Unknown", "USB HDD", "Unknown Storage".
 */
export function storageDisplayLabel(disk: StorageDiskLike, isEnglish: boolean): string {
  const type = normalizeStorageType(disk.type);
  const storageInterface = effectiveStorageInterface(disk);
  const formFactor = normalizeStorageFormFactor(disk.formFactor);

  if (type === "UNKNOWN") return isEnglish ? "Unknown Storage" : "تخزين غير معروف";
  if (storageInterface === "USB") return `USB ${type}`;
  if (type === "HDD") return "HDD";

  const formPart =
    formFactor === "M.2" ? "M.2"
      : formFactor === "2.5_INCH" ? '2.5"'
        : formFactor === "3.5_INCH" ? '3.5"'
          : formFactor === "PCIe_CARD" ? "PCIe"
            : "";
  const interfacePart =
    storageInterface === "NVME" ? "NVMe"
      : storageInterface === "SATA" ? "SATA"
        : storageInterface === "SAS" ? "SAS"
          : storageInterface === "SCSI" ? "SCSI"
            : "";

  const combined = [formPart, interfacePart, "SSD"].filter(Boolean).join(" ");
  if (formPart || interfacePart) return combined;
  return isEnglish ? "SSD — Form Factor Unknown" : "SSD — عامل الشكل غير معروف";
}


function validBytes(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function decimalText(value: number, digits: number): string {
  const text = value.toFixed(digits);
  // Strip trailing zeros only inside a fractional part ("1.0" -> "1", but
  // "500" must stay "500").
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

/** Bytes to decimal gigabytes (manufacturer-style capacity). */
export function toDecimalGigabytes(bytes: number): number {
  return bytes / BYTES_PER_GB;
}

/** Bytes to binary gibibytes (legacy column unit). */
export function toBinaryGibibytes(bytes: number): number {
  return bytes / BYTES_PER_GIB;
}

/**
 * Rounded, user-friendly nominal physical capacity of a real byte count:
 * 128035676160 -> "128 GB", 256060514304 -> "256 GB", 1000204886016 -> "1 TB".
 * The value is only rounded for display; the stored byte count is unchanged.
 */
export function formatNominalCapacity(bytes: number | null | undefined): string | null {
  const value = validBytes(bytes);
  if (value === null) return null;
  const gigabytes = value / BYTES_PER_GB;
  if (gigabytes >= 999.5) return `${decimalText(gigabytes / 1000, 1)} TB`;
  if (gigabytes >= 1) return `${decimalText(gigabytes, 0)} GB`;
  const megabytes = value / 1_000_000;
  if (megabytes >= 1) return `${decimalText(megabytes, 0)} MB`;
  return `${Math.round(value)} B`;
}

/** Exact decimal capacity, e.g. "132.96 GB" (2 decimals, trailing zeros dropped). */
export function formatDecimalCapacity(bytes: number | null | undefined): string | null {
  // 0 is a real value here (a full volume), unlike a missing (null) value.
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return null;
  const gigabytes = bytes / BYTES_PER_GB;
  if (gigabytes >= 1) return `${decimalText(gigabytes, 2)} GB`;
  return `${decimalText(bytes / 1_000_000, 1)} MB`;
}

/** Legacy binary column value, labelled GiB on purpose (it is not a GB value). */
export function formatLegacyGibibytes(value: number | null | undefined): string | null {
  // 0 means "not reported": it must never be displayed as a real "0 GiB" value.
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return `${decimalText(value, 2)} GiB`;
}

/** Free space percentage of a volume; null when it cannot be computed. */
export function volumeFreePercent(volume: StorageVolumeLike): number | null {
  const capacity = validBytes(volume.capacityBytes);
  const free = volume.freeBytes;
  if (capacity === null || typeof free !== "number" || !Number.isFinite(free) || free < 0) return null;
  const percent = (free / capacity) * 100;
  return Math.min(100, Math.max(0, Math.round(percent * 10) / 10));
}

/** Used space of a volume in bytes, when both values are known. */
export function volumeUsedBytes(volume: StorageVolumeLike): number | null {
  const capacity = validBytes(volume.capacityBytes);
  const free = volume.freeBytes;
  if (capacity === null || typeof free !== "number" || !Number.isFinite(free) || free < 0) return null;
  return Math.max(0, capacity - free);
}

export function volumeDriveLabel(volume: StorageVolumeLike): string | null {
  const letter = typeof volume.driveLetter === "string" ? volume.driveLetter.trim().toUpperCase() : "";
  return /^[A-Z]$/.test(letter) ? `${letter}:` : null;
}

/** True when a disk row was reported by an Agent that sends the new storage fields. */
export function diskHasDetailedStorage(disk: StorageDiskLike): boolean {
  return validBytes(disk.physicalCapacityBytes) !== null ||
    normalizeStorageInterface(disk.storageInterface) !== "UNKNOWN" ||
    normalizeStorageFormFactor(disk.formFactor) !== "UNKNOWN";
}

export interface DiskVolumeRow {
  disk: StorageDiskLike | null;
  volume: StorageVolumeLike;
}

/** Flattens disks into one list of volume rows for the paginated volume table. */
export function flattenDiskVolumes(disks: StorageDiskLike[] | null | undefined): DiskVolumeRow[] {
  const rows: DiskVolumeRow[] = [];
  for (const disk of disks ?? []) {
    for (const volume of disk.volumes ?? []) {
      rows.push({ disk, volume });
    }
  }
  return rows;
}

/** Volumes that are actually nested under a disk; legacy nested rows imply a disk link. */
export function linkedStorageVolumeRows(
  disks: StorageDiskLike[] | null | undefined,
): DiskVolumeRow[] {
  return flattenDiskVolumes(disks)
    .filter(({ volume }) => {
      const association = normalizeVolumeAssociation(volume.associationStatus);
      return association === null || association === "LINKED";
    })
    .map(({ disk, volume }) => ({
      disk,
      volume: normalizeVolumeAssociation(volume.associationStatus) === null
        ? { ...volume, associationStatus: "LINKED" }
        : volume,
    }));
}

/**
 * All volumes of a device: those linked to a disk plus the device-level volumes the
 * Agent could not link to exactly one disk (unassociated/ambiguous). Nothing is
 * dropped and no relationship is invented for the unlinked ones.
 */
export function storageVolumeRows(
  disks: StorageDiskLike[] | null | undefined,
  deviceVolumes: StorageVolumeLike[] | null | undefined,
): DiskVolumeRow[] {
  return [
    ...flattenDiskVolumes(disks),
    ...(deviceVolumes ?? []).map((volume) => ({
      disk: null,
      volume: volume.associationStatus?.trim().toUpperCase() === "LINKED"
        ? { ...volume, associationStatus: "UNASSOCIATED", associatedDiskNumbers: [] }
        : volume,
    })),
  ];
}

export type StorageCapacitySource = "PHYSICAL_DEVICE" | "OS_DISK" | "UNKNOWN";
export type StorageCollectionStatus = "COMPLETE" | "PARTIAL" | "FAILED";
export type VolumeAssociationStatus = "LINKED" | "UNASSOCIATED" | "AMBIGUOUS";

export function normalizeCapacitySource(value: unknown): StorageCapacitySource | null {
  switch (token(value)) {
    case "PHYSICAL_DEVICE":
      return "PHYSICAL_DEVICE";
    case "OS_DISK":
      return "OS_DISK";
    case "UNKNOWN":
      return "UNKNOWN";
    default:
      return null;
  }
}

export function normalizeStorageCollectionStatus(value: unknown): StorageCollectionStatus | null {
  switch (token(value)) {
    case "COMPLETE":
      return "COMPLETE";
    case "PARTIAL":
      return "PARTIAL";
    case "FAILED":
      return "FAILED";
    default:
      return null;
  }
}

export function normalizeVolumeAssociation(value: unknown): VolumeAssociationStatus | null {
  switch (token(value)) {
    case "LINKED":
      return "LINKED";
    case "UNASSOCIATED":
      return "UNASSOCIATED";
    case "AMBIGUOUS":
      return "AMBIGUOUS";
    default:
      return null;
  }
}

export interface DiskCapacityText {
  text: string;
  source: StorageCapacitySource;
}

/**
 * Capacity shown for one physical disk.
 *
 * A nominal decimal capacity is only shown when it is confirmed from the physical
 * device. Otherwise the OS-reported size is shown in GiB and labelled as such — an
 * OS/RAID/virtual capacity is never presented as a manufacturer's drive capacity.
 */
export function diskCapacityText(
  disk: StorageDiskLike,
  isEnglish: boolean,
): DiskCapacityText | null {
  const reportedBytes = typeof disk.physicalCapacityBytes === "number" &&
    Number.isFinite(disk.physicalCapacityBytes) && disk.physicalCapacityBytes > 0
    ? disk.physicalCapacityBytes
    : null;
  const osCapacity = formatLegacyGibibytes(disk.totalSpaceGb);
  const reportedSource = normalizeCapacitySource(disk.capacitySource);
  const source = reportedSource ?? (osCapacity ? "OS_DISK" : "UNKNOWN");

  if (source === "PHYSICAL_DEVICE" && reportedBytes !== null) {
    const nominal = formatNominalCapacity(reportedBytes);
    if (nominal) return { text: nominal, source: "PHYSICAL_DEVICE" };
  }
  if (source === "OS_DISK" && osCapacity) return { text: osCapacity, source: "OS_DISK" };
  return isEnglish ? { text: "Unknown", source: "UNKNOWN" } : { text: "غير معروفة", source: "UNKNOWN" };
}

export function capacitySourceLabel(source: StorageCapacitySource, isEnglish: boolean): string {
  switch (source) {
    case "PHYSICAL_DEVICE":
      return isEnglish ? "physical device capacity" : "سعة القرص الفيزيائي";
    case "OS_DISK":
      return isEnglish
        ? "capacity reported by the operating system"
        : "السعة كما يعرضها نظام التشغيل";
    default:
      return isEnglish ? "capacity unknown" : "السعة غير معروفة";
  }
}

/** Banner text for a non-authoritative storage snapshot; null when complete. */
export function storageCollectionNotice(
  status: unknown,
  isEnglish: boolean,
): string | null {
  switch (normalizeStorageCollectionStatus(status)) {
    case "PARTIAL":
      return isEnglish
        ? "The last storage collection was incomplete. The previously stored storage inventory is kept unchanged."
        : "لم تكتمل قراءة بيانات التخزين في آخر فحص، وتم الإبقاء على آخر بيانات تخزين مكتملة.";
    case "FAILED":
      return isEnglish
        ? "The last storage collection failed. The previously stored storage inventory is kept unchanged."
        : "فشلت قراءة بيانات التخزين في آخر فحص، وتم الإبقاء على آخر بيانات تخزين مكتملة.";
    default:
      return null;
  }
}

/** How a volume relates to disks; null for legacy rows without a status. */
export function volumeAssociationLabel(
  volume: StorageVolumeLike,
  isEnglish: boolean,
): string | null {
  const diskNumbers = (volume.associatedDiskNumbers ?? []).filter(
    (value) => typeof value === "number" && Number.isInteger(value),
  );
  switch (normalizeVolumeAssociation(volume.associationStatus)) {
    case "AMBIGUOUS":
      return isEnglish
        ? `Ambiguous (disks ${diskNumbers.join(", ")})`
        : `مرتبط بأكثر من قرص (${diskNumbers.join(", ")})`;
    case "UNASSOCIATED":
      return isEnglish ? "Not linked to a disk" : "غير مرتبط بقرص";
    case "LINKED":
      return isEnglish ? "Linked" : "مرتبط";
    default:
      return null;
  }
}

/** Free space text for a volume; null when it is unknown (never "0"). */
export function volumeFreeText(volume: StorageVolumeLike): string | null {
  return formatDecimalCapacity(volume.freeBytes);
}

/** Used space text for a volume; null when it cannot be computed. */
export function volumeUsedText(volume: StorageVolumeLike): string | null {
  return formatDecimalCapacity(volumeUsedBytes(volume));
}
