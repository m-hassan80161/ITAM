import { DiskType } from "@prisma/client";

/**
 * Physical storage classification.
 *
 * Three independent concepts are kept apart on purpose — the previous
 * implementation mixed them and let a single value ("HDD"/"SSD"/"NVME") mean
 * either a technology or a protocol:
 *
 *   * storage technology   -> HDD | SSD | UNKNOWN          ("DiskDrive.type")
 *   * interface / protocol -> SATA | NVME | SAS | USB | SCSI | OTHER | UNKNOWN
 *   * physical form factor -> M.2 | 2.5_INCH | 3.5_INCH | PCIe_CARD | OTHER | UNKNOWN
 *
 * M.2 is a form factor, not an interface. NVMe is a protocol, not a form
 * factor. The rules below never infer one from the other and never classify a
 * disk from its model name: an SSD model name proves nothing about the media
 * type, and `Win32_DiskDrive.MediaType` reports "Fixed hard disk media" for
 * most SSDs.
 *
 * When the hardware does not expose enough information the result is UNKNOWN.
 */

export const STORAGE_TYPES = ["HDD", "SSD", "UNKNOWN"] as const;
export type StorageType = (typeof STORAGE_TYPES)[number];

export const STORAGE_INTERFACES = [
  "SATA",
  "NVME",
  "SAS",
  "USB",
  "SCSI",
  "OTHER",
  "UNKNOWN",
] as const;
export type StorageInterface = (typeof STORAGE_INTERFACES)[number];

export const STORAGE_FORM_FACTORS = [
  "M.2",
  "2.5_INCH",
  "3.5_INCH",
  "PCIe_CARD",
  "OTHER",
  "UNKNOWN",
] as const;
export type StorageFormFactor = (typeof STORAGE_FORM_FACTORS)[number];

/** Decimal gigabyte used for manufacturer-style capacity (1 GB = 1e9 bytes). */
export const BYTES_PER_GB = 1_000_000_000;
/** Binary gibibyte used by the legacy `totalSpaceGb`/`freeSpaceGb` columns. */
export const BYTES_PER_GIB = 1024 ** 3;

/** Above this a byte count can no longer be stored exactly in a JS number. */
export const MAX_STORAGE_BYTES = Number.MAX_SAFE_INTEGER;

/**
 * Provenance of a physical capacity value.
 *
 * `PHYSICAL_DEVICE` = read from the physical device itself (confirmed), so it may
 * be presented as the manufacturer-rated capacity. `OS_DISK` = only the capacity
 * the operating system exposes for the disk, which may be a RAID/Storage-Spaces/
 * virtual disk and therefore must not be presented as a manufacturer's physical
 * drive capacity. `UNKNOWN` = no usable size.
 */
export const STORAGE_CAPACITY_SOURCES = ["PHYSICAL_DEVICE", "OS_DISK", "UNKNOWN"] as const;
export type StorageCapacitySource = (typeof STORAGE_CAPACITY_SOURCES)[number];

/** Whether a disk row corresponds to a disk the operating system exposes. */
export const DISK_ASSOCIATION_STATUSES = ["ASSOCIATED", "UNASSOCIATED"] as const;
export type DiskAssociationStatus = (typeof DISK_ASSOCIATION_STATUSES)[number];

/** How a logical volume relates to the physical disks. */
export const VOLUME_ASSOCIATION_STATUSES = ["LINKED", "UNASSOCIATED", "AMBIGUOUS"] as const;
export type VolumeAssociationStatus = (typeof VOLUME_ASSOCIATION_STATUSES)[number];

/** Completeness of one storage collection run. */
export const STORAGE_COLLECTION_STATUSES = ["COMPLETE", "PARTIAL", "FAILED"] as const;
export type StorageCollectionStatus = (typeof STORAGE_COLLECTION_STATUSES)[number];

export interface StorageEvidence {
  /** Canonical value reported by the Agent ("HDD" | "SSD" | "UNKNOWN"; legacy "NVME"). */
  type?: string | null;
  /** Canonical value reported by the Agent. */
  storageInterface?: string | null;
  /** Canonical value reported by the Agent. */
  formFactor?: string | null;
  /** `MSFT_PhysicalDisk.MediaType` (0 Unspecified, 3 HDD, 4 SSD, 5 SCM) or `Win32_DiskDrive.MediaType`. */
  mediaType?: string | null;
  /** `MSFT_PhysicalDisk.BusType` (1 SCSI, 3 ATA, 7 USB, 10 SAS, 11 SATA, 17 NVMe, …). */
  busType?: string | null;
  /** `Win32_DiskDrive.InterfaceType` ("SCSI", "IDE", "USB"). */
  interfaceType?: string | null;
}

export interface StorageClassification {
  type: StorageType;
  storageInterface: StorageInterface;
  formFactor: StorageFormFactor;
}

export interface VolumeEvidence {
  driveLetter?: string | null;
  volumeLabel?: string | null;
  fileSystem?: string | null;
  driveType?: string | null;
  capacityBytes?: number | null;
  freeBytes?: number | null;
  /** LINKED | UNASSOCIATED | AMBIGUOUS (reported by the Agent). */
  associationStatus?: string | null;
  /** Disk numbers that claim this volume (used for shared/ambiguous volumes). */
  associatedDiskNumbers?: number[] | null;
}

export interface NormalizedVolume {
  driveLetter: string | null;
  volumeLabel: string | null;
  fileSystem: string | null;
  driveType: string | null;
  capacityBytes: number | null;
  freeBytes: number | null;
  associationStatus: VolumeAssociationStatus | null;
  associatedDiskNumbers: number[];
}

const MAX_DISK_VOLUMES = 64;

function token(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

/** Storage technology from the Agent's canonical value (never from a model name). */
export function normalizeStorageType(value: unknown): StorageType {
  switch (token(value)) {
    case "HDD":
    case "HARD_DISK":
    case "HARD_DISK_DRIVE":
      return "HDD";
    case "SSD":
    case "SOLID_STATE":
    case "SOLID_STATE_DRIVE":
    // A legacy Agent used "NVME" as a *technology* value. NVMe drives are flash
    // devices, so the technology is SSD; the protocol is recorded separately.
    case "NVME":
    case "NVME_SSD":
      return "SSD";
    default:
      return "UNKNOWN";
  }
}

/**
 * Storage technology from a media-type report.
 *
 * Only an unambiguous media type is accepted. `Win32_DiskDrive.MediaType`
 * returns "Fixed hard disk media" for SSDs as well, so that string (and
 * "Removable Media") is deliberately NOT treated as HDD evidence — that
 * assumption is exactly what misclassified SSD devices before.
 */
export function storageTypeFromMediaType(value: unknown): StorageType {
  switch (token(value)) {
    case "SSD":
    case "SOLID_STATE":
    case "SOLID_STATE_DRIVE":
    // MSFT_PhysicalDisk.MediaType
    case "4":
      return "SSD";
    case "HDD":
    case "HARD_DISK":
    case "HARD_DISK_DRIVE":
    // MSFT_PhysicalDisk.MediaType
    case "3":
      return "HDD";
    default:
      return "UNKNOWN";
  }
}

/** Storage interface/protocol from a canonical value. */
export function normalizeStorageInterface(value: unknown): StorageInterface {
  switch (token(value)) {
    case "SATA":
      return "SATA";
    case "NVME":
    case "NVME_SSD":
    case "NVM_EXPRESS":
    case "NVM":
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

/**
 * Storage interface from `MSFT_PhysicalDisk.BusType` (values or names).
 * Ambiguous legacy words ("ATA", RAID, virtual, iSCSI, …) become OTHER.
 */
export function storageInterfaceFromBusType(value: unknown): StorageInterface {
  switch (token(value)) {
    case "NVME":
    case "17":
      return "NVME";
    case "SATA":
    case "11":
      return "SATA";
    case "SAS":
    case "10":
      return "SAS";
    case "USB":
    case "7":
      return "USB";
    case "SCSI":
    case "1":
      return "SCSI";
    case "ATA":
    case "ATAPI":
    case "2":
    case "3":
    case "1394":
    case "4":
    case "SSA":
    case "5":
    case "FIBRE_CHANNEL":
    case "FIBER_CHANNEL":
    case "6":
    case "RAID":
    case "8":
    case "ISCSI":
    case "9":
    case "SD":
    case "12":
    case "MMC":
    case "13":
    case "VIRTUAL":
    case "14":
    case "FILE_BACKED_VIRTUAL":
    case "15":
    case "STORAGE_SPACES":
    case "16":
    case "SCM":
    case "18":
    case "UFS":
    case "19":
      return "OTHER";
    default:
      return "UNKNOWN";
  }
}

/**
 * Storage interface from `Win32_DiskDrive.InterfaceType`.
 *
 * Only USB/1394 are trustworthy here. Modern SATA *and* SAS disks both report
 * "SCSI" and older SATA disks report "IDE", so those values stay UNKNOWN
 * instead of being guessed — the Agent prefers `MSFT_PhysicalDisk.BusType`.
 */
export function storageInterfaceFromInterfaceType(value: unknown): StorageInterface {
  switch (token(value)) {
    case "USB":
      return "USB";
    case "1394":
    case "FIREWIRE":
      return "OTHER";
    default:
      return "UNKNOWN";
  }
}

/** Physical form factor from a canonical value; never inferred from the interface. */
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
    case "ADD_IN_CARD":
      return "PCIe_CARD";
    case "OTHER":
      return "OTHER";
    default:
      return "UNKNOWN";
  }
}

function firstKnown(...values: StorageInterface[]): StorageInterface {
  return values.find((value) => value !== "UNKNOWN") ?? "UNKNOWN";
}

/**
 * Classifies one physical disk from everything the Agent reported.
 *
 * Precedence: explicit Agent classification → hardware media/bus evidence →
 * UNKNOWN. An explicit "UNKNOWN" falls back to the raw evidence so an Agent
 * that only sends media/bus values still classifies correctly.
 */
export function classifyStorage(evidence: StorageEvidence): StorageClassification {
  const rawType = token(evidence.type);
  const legacyNvme = rawType === "NVME" || rawType === "NVME_SSD";

  let type = normalizeStorageType(rawType);
  if (type === "UNKNOWN") {
    type = storageTypeFromMediaType(evidence.mediaType);
  }

  const reportedInterface = normalizeStorageInterface(evidence.storageInterface);
  const evidenceInterface: StorageInterface = legacyNvme
    ? "NVME"
    : firstKnown(
        storageInterfaceFromBusType(evidence.busType),
        storageInterfaceFromInterfaceType(evidence.interfaceType),
      );
  const storageInterface = reportedInterface !== "UNKNOWN"
    ? reportedInterface
    : evidenceInterface;

  return {
    type,
    storageInterface,
    formFactor: normalizeStorageFormFactor(evidence.formFactor),
  };
}

/** Maps a classification onto the persisted (legacy-compatible) enum. */
export function toDiskTypeEnum(type: StorageType): DiskType {
  return type === "HDD" ? DiskType.HDD : type === "SSD" ? DiskType.SSD : DiskType.UNKNOWN;
}

/**
 * Manufacturer-rated physical capacity in bytes.
 *
 * Returns null (never 0) for an unusable value so the Workspace shows
 * "not detected" instead of a wrong number. The byte count is stored exactly;
 * display rounding happens in the Workspace and never changes the stored value.
 */
export function normalizePhysicalCapacityBytes(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const rounded = Math.round(value);
  if (rounded <= 0 || rounded > MAX_STORAGE_BYTES) return null;
  return rounded;
}

/** Trims free-text hardware strings and drops control characters. */
export function cleanStorageText(value: unknown, maxLength = 160): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLength);
}

function cleanDriveLetter(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = value.trim().toUpperCase().match(/^([A-Z])(?::|\\|\/|$)/);
  return match ? match[1] : null;
}

function cleanBytes(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const rounded = Math.round(value);
  return rounded <= MAX_STORAGE_BYTES ? rounded : null;
}

export function normalizeVolumeAssociationStatus(value: unknown): VolumeAssociationStatus | null {
  switch (token(value)) {
    case "LINKED":
      return "LINKED";
    case "UNASSOCIATED":
    case "UNLINKED":
    case "UNKNOWN_ASSOCIATION":
      return "UNASSOCIATED";
    case "AMBIGUOUS":
    case "SHARED":
      return "AMBIGUOUS";
    default:
      return null;
  }
}

export function normalizeDiskAssociationStatus(value: unknown): DiskAssociationStatus | null {
  switch (token(value)) {
    case "ASSOCIATED":
      return "ASSOCIATED";
    case "UNASSOCIATED":
      return "UNASSOCIATED";
    default:
      return null;
  }
}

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

/** Completeness reported by the Agent, or null when it was not reported at all. */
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

/** Sanitized, de-duplicated machine-readable collection issues (max 10). */
export function normalizeStorageCollectionIssues(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const issues = new Set<string>();
  for (const entry of values.slice(0, 10)) {
    const issue = cleanStorageText(entry, 60)?.toLowerCase().replace(/\s+/g, "-");
    if (issue) issues.add(issue);
  }
  return [...issues];
}

/**
 * Decides whether a storage snapshot may replace what is already stored.
 *
 * Only an explicitly COMPLETE snapshot is authoritative. PARTIAL/FAILED snapshots
 * must never delete previously valid disk and volume records; they may only seed a
 * device that has no stored storage rows yet (nothing can be lost), and never when
 * the collection failed outright. A snapshot without a status comes from an Agent
 * that cannot attest completeness, so it is treated the same way as PARTIAL.
 */
export function shouldReplaceStorageInventory(
  status: StorageCollectionStatus | null,
  hasExistingRows: boolean,
): boolean {
  if (status === "COMPLETE") return true;
  if (status === "FAILED") return false;
  return !hasExistingRows;
}

/**
 * Normalizes the logical volume list of one physical disk.
 *
 * Volumes are never derived from the physical size and the physical size is
 * never derived from a volume: the Agent reports them separately. A missing free
 * space stays NULL (unknown) and is never coerced to 0.
 */
export function normalizeStorageVolumes(
  values: unknown,
  defaultStatus: VolumeAssociationStatus | null = null,
): NormalizedVolume[] {
  if (!Array.isArray(values)) return [];
  const volumes: NormalizedVolume[] = [];
  for (const entry of values.slice(0, MAX_DISK_VOLUMES)) {
    if (!entry || typeof entry !== "object") continue;
    const volume = entry as VolumeEvidence;
    const driveLetter = cleanDriveLetter(volume.driveLetter);
    const capacityBytes = cleanBytes(volume.capacityBytes);
    const reportedFree = cleanBytes(volume.freeBytes);
    const freeBytes = reportedFree !== null && capacityBytes !== null
      ? Math.min(reportedFree, capacityBytes)
      : reportedFree;
    if (!driveLetter && capacityBytes === null) continue;
    volumes.push({
      driveLetter,
      volumeLabel: cleanStorageText(volume.volumeLabel, 120),
      fileSystem: cleanStorageText(volume.fileSystem, 40),
      driveType: cleanStorageText(volume.driveType, 40),
      capacityBytes,
      freeBytes,
      associationStatus: normalizeVolumeAssociationStatus(volume.associationStatus) ?? defaultStatus,
      associatedDiskNumbers: normalizeDiskNumbers(volume.associatedDiskNumbers),
    });
  }
  return volumes;
}

function normalizeDiskNumbers(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const numbers = new Set<number>();
  for (const entry of value.slice(0, 32)) {
    if (typeof entry === "number" && Number.isInteger(entry) && entry >= 0) numbers.add(entry);
  }
  return [...numbers].sort((a, b) => a - b);
}

/**
 * Normalizes the device-level volume list (volumes that could not be linked to
 * exactly one disk) and removes duplicates by drive letter/identity, so a shared
 * volume is never stored twice.
 */
export function normalizeDeviceStorageVolumes(values: unknown): NormalizedVolume[] {
  const volumes = normalizeStorageVolumes(values);
  const seen = new Set<string>();
  return volumes.filter((volume) => {
    const key = volume.driveLetter
      ? `letter:${volume.driveLetter}`
      : `anon:${volume.volumeLabel ?? ""}|${volume.fileSystem ?? ""}|${volume.capacityBytes ?? ""}|${volume.freeBytes ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Converts bytes to decimal gigabytes (manufacturer-style capacity). */
export function toDecimalGigabytes(bytes: number): number {
  return bytes / BYTES_PER_GB;
}

/** Converts a legacy gibibyte column value back to bytes. */
export function gibibytesToBytes(gibibytes: number): number {
  return gibibytes * BYTES_PER_GIB;
}

/** Everything one physical disk report may contain. */
export interface PhysicalDiskEvidence extends StorageEvidence {
  serialNumber?: string | null;
  totalSpaceGb?: number | null;
  freeSpaceGb?: number | null;
  physicalCapacityBytes?: number | null;
  /** PHYSICAL_DEVICE | OS_DISK | UNKNOWN — provenance of `physicalCapacityBytes`. */
  capacitySource?: string | null;
  /** ASSOCIATED | UNASSOCIATED — whether this row is an OS disk. */
  associationStatus?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  firmwareRevision?: string | null;
  diskNumber?: number | null;
  volumes?: unknown;
}

/** Persistence-ready values for one `DiskDrive` row. */
export interface NormalizedPhysicalDisk {
  type: DiskType;
  serialNumber: string | null;
  totalSpaceGb: number;
  freeSpaceGb: number | null;
  physicalCapacityBytes: number | null;
  capacitySource: StorageCapacitySource;
  associationStatus: DiskAssociationStatus | null;
  model: string | null;
  manufacturer: string | null;
  firmwareRevision: string | null;
  storageInterface: StorageInterface | null;
  formFactor: StorageFormFactor | null;
  diskNumber: number | null;
  volumes: NormalizedVolume[];
}

function hasEvidence(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function legacyGibibytes(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}

/** Legacy giB value that stays NULL when the size was not reported (never 0). */
function optionalLegacyGibibytes(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Normalizes one physical disk report into the persisted shape.
 *
 * Capacity invariant: byte capacity is persisted only when its source is
 * confirmed `PHYSICAL_DEVICE`; an OS-only capacity (which may be a RAID /
 * Storage Spaces / virtual disk) never becomes `physicalCapacityBytes`.
 *
 * `storageInterface`/`formFactor`/`associationStatus` stay NULL when the report
 * carried no such evidence (an Agent older than these fields), so the Workspace
 * can tell "never reported" apart from "reported UNKNOWN".
 */
export function normalizePhysicalDisk(disk: PhysicalDiskEvidence): NormalizedPhysicalDisk {
  const classification = classifyStorage(disk);
  const interfaceReported =
    hasEvidence(disk.storageInterface) ||
    hasEvidence(disk.busType) ||
    hasEvidence(disk.interfaceType) ||
    String(disk.type ?? "").trim().toUpperCase() === "NVME";
  const diskNumber = typeof disk.diskNumber === "number" &&
    Number.isInteger(disk.diskNumber) && disk.diskNumber >= 0
    ? disk.diskNumber
    : null;
  const reportedBytes = normalizePhysicalCapacityBytes(disk.physicalCapacityBytes);
  const capacitySource = normalizeCapacitySource(disk.capacitySource)
    // Legacy capacity bytes without explicit provenance are not proof that they
    // came from a physical device. Retain OS capacity only when that field exists.
    ?? (optionalLegacyGibibytes(disk.totalSpaceGb) !== null ? "OS_DISK" : "UNKNOWN");

  return {
    type: toDiskTypeEnum(classification.type),
    serialNumber: cleanStorageText(disk.serialNumber, 120),
    totalSpaceGb: legacyGibibytes(disk.totalSpaceGb),
    freeSpaceGb: optionalLegacyGibibytes(disk.freeSpaceGb),
    physicalCapacityBytes: capacitySource === "PHYSICAL_DEVICE" ? reportedBytes : null,
    capacitySource,
    associationStatus: normalizeDiskAssociationStatus(disk.associationStatus),
    model: cleanStorageText(disk.model),
    manufacturer: cleanStorageText(disk.manufacturer),
    firmwareRevision: cleanStorageText(disk.firmwareRevision, 80),
    storageInterface: interfaceReported ? classification.storageInterface : null,
    formFactor: hasEvidence(disk.formFactor) ? classification.formFactor : null,
    diskNumber,
    volumes: normalizeStorageVolumes(disk.volumes, "LINKED"),
  };
}
