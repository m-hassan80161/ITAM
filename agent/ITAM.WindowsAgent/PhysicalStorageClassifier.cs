namespace ITAM.WindowsAgent;

/// <summary>
/// Physical storage classification rules.
///
/// Three independent concepts are reported separately, because the previous
/// implementation collapsed them into one field:
///   * storage technology  -> HDD | SSD | UNKNOWN
///   * interface/protocol  -> SATA | NVME | SAS | USB | SCSI | OTHER | UNKNOWN
///   * physical form factor-> M.2 | 2.5_INCH | 3.5_INCH | PCIE_CARD | OTHER | UNKNOWN
///
/// The technology comes from the Storage Management API media type
/// (MSFT_PhysicalDisk.MediaType: 3 = HDD, 4 = SSD). It is NEVER defaulted to
/// HDD: an unrecognised or missing media type returns UNKNOWN. The previous
/// implementation returned "HDD" for any model name it did not recognise, which
/// is why a SanDisk SD8SN8U SSD was reported as a hard disk.
///
/// The interface comes from MSFT_PhysicalDisk.BusType (17 = NVMe, 11 = SATA,
/// 10 = SAS, 7 = USB, 1 = SCSI). Win32_DiskDrive.InterfaceType is only trusted
/// for USB, because modern SATA and SAS disks both report "SCSI" there.
///
/// The physical form factor is never inferred: M.2 is a form factor, NVMe is a
/// protocol, and the Windows storage APIs used here do not expose a reliable
/// per-disk form factor. Model names are not used to guess hardware.
/// </summary>
public static class PhysicalStorageClassifier
{
    public const string TypeHdd = "HDD";
    public const string TypeSsd = "SSD";
    public const string Unknown = "UNKNOWN";
    public const string InterfaceOther = "OTHER";

    /// <summary>Storage technology from a media type report (MSFT or Win32 value).</summary>
    public static string StorageType(string? mediaType)
    {
        switch (Token(mediaType))
        {
            case "3":
            case "HDD":
            case "HARD DISK":
            case "HARD DISK DRIVE":
                return TypeHdd;
            case "4":
            case "SSD":
            case "SOLID STATE":
            case "SOLID STATE DRIVE":
                return TypeSsd;
            default:
                // Includes Win32_DiskDrive "Fixed hard disk media", which SSDs
                // also report, and "Removable Media". Both are ambiguous.
                return Unknown;
        }
    }

    /// <summary>Interface/protocol from the bus type, with a USB-only Win32 fallback.</summary>
    public static string StorageInterface(string? busType, string? win32InterfaceType)
    {
        switch (Token(busType))
        {
            case "17":
            case "NVME":
                return "NVME";
            case "11":
            case "SATA":
                return "SATA";
            case "10":
            case "SAS":
                return "SAS";
            case "7":
            case "USB":
                return "USB";
            case "1":
            case "SCSI":
                return "SCSI";
            // BusType 0 is documented as "the bus type is unknown". An unknown bus
            // may still be filled from a reliable USB signal below.
            case "":
            case "0":
            case "UNKNOWN":
                break;
            default:
                // A known, non-USB bus (ATA, ATAPI, 1394, RAID, iSCSI, SD, MMC,
                // virtual, Storage Spaces, reserved) must never be overridden by
                // fallback evidence.
                return InterfaceOther;
        }

        switch (Token(win32InterfaceType))
        {
            case "USB":
                return "USB";
            case "1394":
            case "FIREWIRE":
                return InterfaceOther;
            default:
                return Unknown;
        }
    }

    /// <summary>
    /// True for bus types that describe a virtual/pooled device rather than a
    /// directly attached physical drive: 14 (reserved for system use, documented
    /// as "MAX" on MSFT_PhysicalDisk), 15 (file-backed virtual) and 16 (Storage
    /// Spaces).
    /// </summary>
    public static bool IsVirtualOrPooledBus(string? busType)
    {
        switch (Token(busType))
        {
            case "14":
            case "MAX":
            case "15":
            case "FILE BACKED VIRTUAL":
            case "16":
            case "STORAGE SPACES":
            case "VIRTUAL":
                return true;
            default:
                return false;
        }
    }

    /// <summary>
    /// Form factor from an actual hardware property. Nothing in the storage APIs
    /// used by the Agent exposes M.2/2.5"/3.5"/add-in card, so callers pass null
    /// and the result is UNKNOWN.
    /// </summary>
    public static string FormFactor(string? hardwareFormFactor)
    {
        switch (Token(hardwareFormFactor))
        {
            case "M.2":
            case "M 2":
            case "M2":
                return "M.2";
            case "2.5":
            case "2.5 INCH":
            case "2.5INCH":
                return "2.5_INCH";
            case "3.5":
            case "3.5 INCH":
            case "3.5INCH":
                return "3.5_INCH";
            case "PCIE":
            case "PCIE CARD":
            case "ADD IN CARD":
                return "PCIE_CARD";
            case "OTHER":
                return InterfaceOther;
            default:
                return Unknown;
        }
    }

    private static string Token(string? value) =>
        string.IsNullOrWhiteSpace(value)
            ? string.Empty
            : value.Trim().ToUpperInvariant().Replace('-', ' ').Replace('_', ' ');
}

/// <summary>One logical volume (partition) of a physical disk.</summary>
public sealed record PhysicalDiskVolumeSnapshot
{
    /// <summary>Drive letter such as "C:" (null when the volume has no letter).</summary>
    public string? DriveLetter { get; init; }
    public string? VolumeLabel { get; init; }
    public string? FileSystem { get; init; }
    /// <summary>Fixed | Removable | Network | CDRom | Ram | Unknown.</summary>
    public string? DriveType { get; init; }
    /// <summary>Formatted volume capacity in bytes (never used as disk capacity).</summary>
    public long? CapacityBytes { get; init; }
    /// <summary>Free bytes; null when the operating system did not report it.</summary>
    public long? FreeBytes { get; init; }
    /// <summary>LINKED | UNASSOCIATED | AMBIGUOUS.</summary>
    public string AssociationStatus { get; init; } = "UNASSOCIATED";
    /// <summary>Disk numbers that claim this volume (more than one = ambiguous).</summary>
    public int[] AssociatedDiskNumbers { get; init; } = Array.Empty<int>();
}

/// <summary>Completeness of one storage collection run.</summary>
public static class StorageCollectionStatus
{
    /// <summary>Every storage source answered; the result is authoritative.</summary>
    public const string Complete = "COMPLETE";
    /// <summary>Some storage information could not be collected.</summary>
    public const string Partial = "PARTIAL";
    /// <summary>Storage collection could not be completed at all.</summary>
    public const string Failed = "FAILED";
}

/// <summary>Where the physical capacity of a row came from.</summary>
public static class StorageCapacitySource
{
    /// <summary>Read from the physical device itself (MSFT_PhysicalDisk.Size).</summary>
    public const string PhysicalDevice = "PHYSICAL_DEVICE";
    /// <summary>Only the capacity the operating system exposes for the disk.</summary>
    public const string OsDisk = "OS_DISK";
    /// <summary>No usable capacity was available.</summary>
    public const string Unknown = "UNKNOWN";
}

/// <summary>Whether a disk row corresponds to an OS disk.</summary>
public static class StorageAssociationStatus
{
    public const string Associated = "ASSOCIATED";
    public const string Unassociated = "UNASSOCIATED";
    public const string Linked = "LINKED";
    public const string Ambiguous = "AMBIGUOUS";
}

/// <summary>Result of one storage collection (disks + unassociated volumes).</summary>
public sealed record StorageCollectionResult
{
    public PhysicalDiskSnapshot[] Disks { get; init; } = Array.Empty<PhysicalDiskSnapshot>();
    /// <summary>Volumes that could not be linked to exactly one disk.</summary>
    public PhysicalDiskVolumeSnapshot[] Volumes { get; init; } = Array.Empty<PhysicalDiskVolumeSnapshot>();
    public string Status { get; init; } = StorageCollectionStatus.Failed;
    /// <summary>Machine-readable reasons a collection was partial/failed.</summary>
    public string[] Issues { get; init; } = Array.Empty<string>();
}

/// <summary>
/// One physical disk. <see cref="PhysicalCapacityBytes"/> is the manufacturer
/// byte count read from the physical disk itself and is the authoritative
/// capacity; <see cref="TotalSpaceGb"/>/<see cref="FreeSpaceGb"/> are kept only
/// for backward compatibility with older servers and are binary gibibytes.
/// </summary>
public sealed record PhysicalDiskSnapshot
{
    /// <summary>HDD | SSD | UNKNOWN (storage technology only).</summary>
    public string Type { get; init; } = PhysicalStorageClassifier.Unknown;
    /// <summary>SATA | NVME | SAS | USB | SCSI | OTHER | UNKNOWN.</summary>
    public string StorageInterface { get; init; } = PhysicalStorageClassifier.Unknown;
    /// <summary>M.2 | 2.5_INCH | 3.5_INCH | PCIE_CARD | OTHER | UNKNOWN.</summary>
    public string FormFactor { get; init; } = PhysicalStorageClassifier.Unknown;

    /// <summary>Raw MSFT_PhysicalDisk.MediaType value used for the classification.</summary>
    public string? MediaType { get; init; }
    /// <summary>Raw MSFT_PhysicalDisk.BusType value used for the classification.</summary>
    public string? BusType { get; init; }
    /// <summary>Raw Win32_DiskDrive.InterfaceType value.</summary>
    public string? InterfaceType { get; init; }

    public int? DiskNumber { get; init; }
    public string? Model { get; init; }
    public string? Manufacturer { get; init; }
    public string? SerialNumber { get; init; }
    public string? FirmwareRevision { get; init; }
    /// <summary>Only set when the capacity is confirmed from the physical device.</summary>
    public long? PhysicalCapacityBytes { get; init; }
    /// <summary>PHYSICAL_DEVICE | OS_DISK | UNKNOWN — provenance of the capacity.</summary>
    public string CapacitySource { get; init; } = StorageCapacitySource.Unknown;
    /// <summary>ASSOCIATED (an OS disk) | UNASSOCIATED (a physical device only).</summary>
    public string AssociationStatus { get; init; } = StorageAssociationStatus.Associated;

    /// <summary>Legacy aggregate value in binary gibibytes (bytes / 1024^3).</summary>
    public double TotalSpaceGb { get; init; }
    /// <summary>Legacy aggregate free space in binary gibibytes; null = unknown.</summary>
    public double? FreeSpaceGb { get; init; }

    public PhysicalDiskVolumeSnapshot[] Volumes { get; init; } = Array.Empty<PhysicalDiskVolumeSnapshot>();
}
