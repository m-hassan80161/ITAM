import { Type } from "class-transformer";
import {
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";
import { DeviceComponentDto } from "./device-component.dto";

export class CpuDto {
  @IsString() model: string;
  @IsNumber() cores: number;
  @IsNumber() threads: number;
  @IsNumber() clockSpeedMhz: number;
  @IsString() architecture: string;
}

export class MotherboardDto {
  @IsString() manufacturer: string;
  @IsString() model: string;
  @IsOptional() @IsString() serialNumber?: string;
}

export class RamModuleDto {
  @IsNumber() capacityGb: number;
  @IsNumber() speedMhz: number;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsString() slot?: string;
}

/**
 * Logical volume / partition reported by the Agent. Kept separate from the
 * OS disk: a disk can hold several volumes and a volume cannot always be
 * mapped to exactly one OS disk.
 */
export class DiskVolumeDto {
  @IsOptional() @IsString() driveLetter?: string;
  @IsOptional() @IsString() volumeLabel?: string;
  @IsOptional() @IsString() fileSystem?: string;
  @IsOptional() @IsString() driveType?: string;
  @IsOptional() @IsNumber() @Min(0) capacityBytes?: number;
  @IsOptional() @IsNumber() @Min(0) freeBytes?: number;
  /** LINKED | UNASSOCIATED | AMBIGUOUS */
  @IsOptional() @IsIn(["LINKED", "UNASSOCIATED", "AMBIGUOUS"]) associationStatus?: string;
  /** Disk numbers that claim this volume (ambiguous/shared volumes). */
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(0, { each: true })
  associatedDiskNumbers?: number[];
}

/**
 * Disk inventory row. Physical-device observations and OS-disk observations are
 * independent; physical identity is never inferred from an OS disk. `type` is
 * storage technology only (HDD/SSD/UNKNOWN; legacy "NVME" remains accepted).
 * New fields are optional for older Agent compatibility.
 */
export class DiskDriveDto {
  @IsString() type: "SSD" | "HDD" | "NVME" | "UNKNOWN";
  @IsOptional() @IsString() serialNumber?: string;
  @IsNumber() totalSpaceGb: number;
  /** Legacy aggregate free space in binary gibibytes; omitted/NULL = unknown. */
  @IsOptional() @IsNumber() @Min(0) freeSpaceGb?: number;

  @IsOptional() @IsString() model?: string;
  @IsOptional() @IsString() manufacturer?: string;
  @IsOptional() @IsString() firmwareRevision?: string;
  /** Manufacturer-rated physical capacity in bytes (only when confirmed). */
  @IsOptional() @IsNumber() @Min(0) physicalCapacityBytes?: number;
  /** PHYSICAL_DEVICE | OS_DISK | UNKNOWN — provenance of physicalCapacityBytes. */
  @IsOptional() @IsIn(["PHYSICAL_DEVICE", "OS_DISK", "UNKNOWN"]) capacitySource?: string;
  /** ASSOCIATED | UNASSOCIATED — whether this row corresponds to an OS disk. */
  @IsOptional() @IsIn(["ASSOCIATED", "UNASSOCIATED"]) associationStatus?: string;
  /** SATA | NVME | SAS | USB | SCSI | OTHER | UNKNOWN */
  @IsOptional() @IsString() storageInterface?: string;
  /** M.2 | 2.5_INCH | 3.5_INCH | PCIe_CARD | OTHER | UNKNOWN */
  @IsOptional() @IsString() formFactor?: string;
  /** Raw `MSFT_PhysicalDisk.MediaType` evidence (used when `type` is absent/UNKNOWN). */
  @IsOptional() @IsString() mediaType?: string;
  /** Raw `MSFT_PhysicalDisk.BusType` evidence (used when `storageInterface` is absent). */
  @IsOptional() @IsString() busType?: string;
  /** Raw `Win32_DiskDrive.InterfaceType` evidence. */
  @IsOptional() @IsString() interfaceType?: string;
  /** OS disk number used with documented volume associations; not a physical-device join key. */
  @IsOptional() @IsNumber() @Min(0) diskNumber?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DiskVolumeDto)
  volumes?: DiskVolumeDto[];
}

export class InstalledSoftwareDto {
  @IsString() name: string;
  @IsString() version: string;
  @IsOptional() @IsString() publisher?: string;
  @IsOptional() @IsString() installDate?: string;
}

export class GitConfigDto {
  @IsOptional() @IsString() userName?: string;
  @IsOptional() @IsString() userEmail?: string;
  @IsOptional() @IsString() gitVersion?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) sshPublicKeys?: string[];
}

export class InventoryPayloadDto {
  @IsString() computerName: string;
  @IsOptional() @IsString() computerManufacturer?: string;
  @IsOptional() @IsString() computerModel?: string;
  @IsOptional() @IsString() computerSerialNumber?: string;
  @IsOptional() @IsString() loggedInUser?: string;
  @IsOptional() @IsString() osName?: string;
  @IsOptional() @IsString() osVersion?: string;
  @IsOptional() @IsString() osBuild?: string;
  @IsOptional() @IsString() domain?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) ipAddresses?: string[];
  @IsOptional() @IsIn(["LAPTOP", "PC", "UNKNOWN"])
  formFactor?: "LAPTOP" | "PC" | "UNKNOWN";

  @ValidateNested() @Type(() => CpuDto) cpu: CpuDto;
  @ValidateNested() @Type(() => MotherboardDto) motherboard: MotherboardDto;

  @IsArray() @ValidateNested({ each: true }) @Type(() => RamModuleDto)
  ramModules: RamModuleDto[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => DiskDriveDto)
  disks: DiskDriveDto[];

  /**
   * Volumes that could not be linked to exactly one physical disk (unassociated or
   * ambiguous/shared). Reported at device level so they are never dropped or
   * attached to an arbitrary disk. Optional: older Agents do not send it.
   */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DiskVolumeDto)
  storageVolumes?: DiskVolumeDto[];

  /** COMPLETE | PARTIAL | FAILED — completeness of the storage collection. */
  @IsOptional() @IsString() storageCollectionStatus?: string;
  /** Machine-readable reasons why a storage collection was partial/failed. */
  @IsOptional() @IsArray() @IsString({ each: true }) storageCollectionIssues?: string[];

  @IsArray() @ValidateNested({ each: true }) @Type(() => InstalledSoftwareDto)
  software: InstalledSoftwareDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DeviceComponentDto)
  components?: DeviceComponentDto[];

  @IsOptional() @ValidateNested() @Type(() => GitConfigDto)
  gitConfig?: GitConfigDto;
}
