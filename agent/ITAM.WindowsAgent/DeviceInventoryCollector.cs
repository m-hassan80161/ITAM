using System.Globalization;
using System.Net;
using System.Runtime.InteropServices;
using System.Management;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;

namespace ITAM.WindowsAgent;

public sealed class DeviceInventoryCollector
{
    private static readonly HashSet<string> InvalidComputerSerialNumbers = new(StringComparer.OrdinalIgnoreCase)
    {
        "Default string",
        "Not Applicable",
        "Not Specified",
        "None",
        "System Serial Number",
        "To be filled by OEM",
        "To be filled by O.E.M.",
        "Unknown",
        "N/A",
        "NA",
        "OEM",
        "123456789",
        "0123456789",
        "Serial Number",
        "Chassis Serial Number",
        "00000000",
        "Not Available",
        "Invalid",
        "12345678",
    };

    private static readonly string[] InvalidSerialMarkers =
    {
        "TOBEFILLED",
        "DEFAULTSTRING",
        "NOTAPPLICABLE",
        "NOTSPECIFIED",
        "SYSTEMSERIAL",
        "CHASSISSERIAL",
        "SERIALNUMBER",
        "UNKNOWN",
    };

    private static readonly string[] VirtualAdapterMarkers =
    {
        "virtual",
        "vmware",
        "vbox",
        "virtualbox",
        "hyper-v",
        "vethernet",
        "loopback",
        "pseudo",
        "tunnel",
        "vpn",
        "tap-",
        "tun",
        "wan miniport",
        "npcap",
        "bluetooth",
    };

    private readonly ILogger<DeviceInventoryCollector> _logger;

    /// <summary>WMI namespace of the Storage Management API (Windows 8 / Server 2012+).</summary>
    private const string StorageNamespace = @"\\.\root\Microsoft\Windows\Storage";

    public DeviceInventoryCollector(ILogger<DeviceInventoryCollector> logger)
    {
        _logger = logger;
    }

    public AgentIdentity CollectIdentity(string agentVersion)
    {
        var system = First("SELECT UserName, Domain FROM Win32_ComputerSystem");
        var bios = First("SELECT SerialNumber FROM Win32_BIOS");
        var biosSerial = NormalizeBiosSerial(OptionalText(bios, "SerialNumber"));
        var physicalMacAddresses = CollectPhysicalMacAddresses();
        var ipAddresses = CollectIpAddresses();

        using var osKey = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        var osName = osKey?.GetValue("ProductName") as string ?? "Windows";
        var displayVersion = osKey?.GetValue("DisplayVersion") as string;
        var build = osKey?.GetValue("CurrentBuildNumber") as string;
        var osVersion = string.Join(" ", new[] { displayVersion, build }.Where(value => !string.IsNullOrWhiteSpace(value)));

        return new AgentIdentity(
            Environment.MachineName,
            Text(system, "UserName"),
            Text(system, "Domain"),
            osName,
            string.IsNullOrWhiteSpace(osVersion) ? Environment.OSVersion.Version.ToString() : osVersion,
            agentVersion,
            physicalMacAddresses,
            physicalMacAddresses,
            biosSerial,
            ipAddresses);
    }

    private static string[] CollectPhysicalMacAddresses() =>
        NetworkInterface.GetAllNetworkInterfaces()
            .Where(adapter =>
                adapter.OperationalStatus == OperationalStatus.Up &&
                adapter.NetworkInterfaceType is not NetworkInterfaceType.Loopback
                    and not NetworkInterfaceType.Tunnel
                    and not NetworkInterfaceType.Ppp &&
                !IsVirtualAdapter(adapter))
            .Select(adapter => adapter.GetPhysicalAddress()?.GetAddressBytes() ?? Array.Empty<byte>())
            .Select(NormalizeMacBytes)
            .Where(address => address is not null)
            .Select(address => address!)
            .Distinct(StringComparer.Ordinal)
            .OrderBy(address => address, StringComparer.Ordinal)
            .ToArray();

    private static bool IsVirtualAdapter(NetworkInterface adapter)
    {
        var identity = $"{adapter.Name} {adapter.Description}".ToLowerInvariant();
        return VirtualAdapterMarkers.Any(marker => identity.Contains(marker, StringComparison.Ordinal));
    }

    private static string? NormalizeMacBytes(byte[] bytes)
    {
        if (bytes.Length != 6) return null;
        var first = bytes[0];
        // I/G bit set => multicast/broadcast; U/L bit set => locally administered/randomized.
        if ((first & 0x01) != 0 || (first & 0x02) != 0) return null;
        if (bytes.All(value => value == 0x00) || bytes.All(value => value == 0xFF)) return null;
        return string.Join(':', bytes.Select(value => value.ToString("x2", CultureInfo.InvariantCulture)));
    }

    private static string? NormalizeBiosSerial(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var normalized = new string(value
            .Where(character => character != '\0' && !char.IsWhiteSpace(character))
            .ToArray())
            .Trim()
            .ToUpperInvariant();
        if (normalized.Length < 4 || normalized.Length > 100) return null;
        if (!System.Text.RegularExpressions.Regex.IsMatch(normalized, "^[A-Z0-9][A-Z0-9._/-]*$")) return null;
        if (InvalidComputerSerialNumbers.Contains(normalized)) return null;
        if (InvalidSerialMarkers.Any(marker => normalized.Contains(marker, StringComparison.Ordinal))) return null;
        if (normalized.Distinct().Count() == 1) return null;
        return normalized;
    }

    public AgentSnapshot CollectInventory(string agentVersion)
    {
        var identity = CollectIdentity(agentVersion);
        var system = First("SELECT Manufacturer, Model, PCSystemType FROM Win32_ComputerSystem");
        var bios = First("SELECT SerialNumber FROM Win32_BIOS");
        var processor = First("SELECT Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed, Architecture FROM Win32_Processor");
        var board = First("SELECT Manufacturer, Product, SerialNumber FROM Win32_BaseBoard");
        var cpuName = Text(processor, "Name") ?? "Unknown processor";
        var cpuCores = Number(processor, "NumberOfCores", 0);
        var cpuThreads = Number(processor, "NumberOfLogicalProcessors", cpuCores);
        var architecture = Number(processor, "Architecture", 9) switch
        {
            0 => "x86",
            5 => "arm",
            9 => "x86_64",
            12 => "arm64",
            _ => "unknown",
        };

        var memoryModules = Query("SELECT Capacity, Speed, SerialNumber, DeviceLocator FROM Win32_PhysicalMemory")
            .Select(module => new
            {
                capacityGb = Math.Round(Number64(module, "Capacity") / 1024d / 1024d / 1024d, 2),
                speedMhz = Number(module, "Speed", 0),
                serialNumber = Text(module, "SerialNumber"),
                slot = Text(module, "DeviceLocator"),
            })
            .ToArray();

        // OS disks and physical devices are kept independent because Windows does
        // not expose a documented identity association between those inventories.
        // Storage failures are isolated so the rest of the snapshot still collects.
        var storage = StorageCollectionRules.CollectSafely(
            CollectPhysicalStorage,
            exception => _logger.LogError(exception, "Physical storage collection failed."));

        using var osKey = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        var osBuild = osKey?.GetValue("CurrentBuildNumber") as string;
        var snapshot = new
        {
            computerName = identity.ComputerName,
            loggedInUser = identity.LoggedInUser,
            osName = identity.OsName,
            osVersion = identity.OsVersion,
            osBuild,
            domain = identity.Domain,
            ipAddresses = identity.IpAddresses,
            computerManufacturer = OptionalText(system, "Manufacturer"),
            computerModel = OptionalText(system, "Model"),
            computerSerialNumber = ComputerSerialNumber(bios),
            formFactor = GetFormFactor(system),
            cpu = new
            {
                model = cpuName,
                cores = cpuCores,
                threads = cpuThreads,
                clockSpeedMhz = Number(processor, "MaxClockSpeed", 0),
                architecture,
            },
            motherboard = new
            {
                manufacturer = Text(board, "Manufacturer") ?? "Unknown",
                model = Text(board, "Product") ?? "Unknown",
                serialNumber = Text(board, "SerialNumber"),
            },
            ramModules = memoryModules,
            disks = storage.Disks,
            // Volumes that could not be linked to exactly one disk (unassociated or
            // shared/ambiguous) are reported at device level, never dropped.
            storageVolumes = storage.Volumes,
            storageCollectionStatus = storage.Status,
            storageCollectionIssues = storage.Issues,
            software = ReadInstalledSoftware(),
        };

        return new AgentSnapshot(identity, snapshot);
    }

    private static string[] CollectIpAddresses() =>
        NetworkInterface.GetAllNetworkInterfaces()
            .Where(adapter =>
                adapter.OperationalStatus == OperationalStatus.Up &&
                adapter.NetworkInterfaceType is not NetworkInterfaceType.Loopback and not NetworkInterfaceType.Tunnel)
            .SelectMany(adapter => adapter.GetIPProperties().UnicastAddresses)
            .Select(unicast => unicast.Address)
            .Where(IsUsableIpAddress)
            .Select(address => address.ToString())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(address =>
                IPAddress.TryParse(address, out var parsed) &&
                parsed.AddressFamily == AddressFamily.InterNetwork ? 0 : 1)
            .ThenBy(address => address, StringComparer.OrdinalIgnoreCase)
            .ToArray();

    private static bool IsUsableIpAddress(IPAddress address)
    {
        if (IPAddress.IsLoopback(address) ||
            address.Equals(IPAddress.Any) ||
            address.Equals(IPAddress.IPv6Any) ||
            address.IsIPv6LinkLocal ||
            address.IsIPv6Multicast ||
            address.IsIPv4MappedToIPv6)
        {
            return false;
        }

        if (address.AddressFamily != AddressFamily.InterNetwork) return true;
        var bytes = address.GetAddressBytes();
        return !(bytes[0] == 169 && bytes[1] == 254) &&
            !(bytes[0] >= 224);
    }

    private static object[] ReadInstalledSoftware()
    {
        var entries = new List<object>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var paths = new[]
        {
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        };

        foreach (var path in paths)
        {
            using var key = Registry.LocalMachine.OpenSubKey(path);
            if (key is null) continue;
            foreach (var subKeyName in key.GetSubKeyNames())
            {
                using var subKey = key.OpenSubKey(subKeyName);
                var name = subKey?.GetValue("DisplayName") as string;
                if (string.IsNullOrWhiteSpace(name)) continue;
                var version = subKey?.GetValue("DisplayVersion") as string ?? "";
                var publisher = subKey?.GetValue("Publisher") as string;
                var identity = $"{name.Trim()}\0{version}\0{publisher}";
                if (!seen.Add(identity)) continue;
                entries.Add(new
                {
                    name = name.Trim(),
                    version,
                    publisher,
                    installDate = ParseRegistryDate(subKey?.GetValue("InstallDate") as string),
                });
            }
        }

        return entries.Take(500).ToArray();
    }

    /// <summary>
    /// Objects associated through a documented WMI/CIM association. Reports whether
    /// the query itself succeeded, because "no associated objects" and "the provider
    /// failed" must never be treated the same way.
    /// </summary>
    private IReadOnlyList<IReadOnlyDictionary<string, string?>> TryAssociated(
        IReadOnlyDictionary<string, string?> item,
        string association,
        string? scope,
        out bool succeeded)
    {
        var path = Text(item, "__PATH");
        if (string.IsNullOrWhiteSpace(path))
        {
            succeeded = false;
            return Array.Empty<IReadOnlyDictionary<string, string?>>();
        }
        return TryQuery($"ASSOCIATORS OF {{{path}}} WHERE AssocClass = {association}", scope, out succeeded);
    }

    private string GetFormFactor(IReadOnlyDictionary<string, string?>? system)
    {
        var chassisTypes = Query("SELECT ChassisTypes FROM Win32_SystemEnclosure")
            .SelectMany(enclosure => (Text(enclosure, "ChassisTypes") ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            .Select(value => int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var type)
                ? type
                : 0)
            .ToHashSet();

        if (chassisTypes.Overlaps([8, 9, 10, 14, 30, 31, 32])) return "LAPTOP";
        if (chassisTypes.Overlaps([3, 4, 5, 6, 7, 15, 16, 24, 35])) return "PC";

        return Number(system, "PCSystemType", 0) switch
        {
            1 or 3 or 6 => "PC",
            2 => "LAPTOP",
            _ => "UNKNOWN",
        };
    }

    /// <summary>
    /// Collects the physical storage inventory and reports how complete it is.
    ///
    /// Documented sources only (see WINDOWS_AGENT.md):
    ///   * <c>MSFT_Disk</c> — the operating system's concept of a disk. It may be a
    ///     virtual disk exposed through a Storage Management Provider, so its size
    ///     is an OS-exposed capacity, not a manufacturer's physical drive capacity.
    ///   * <c>MSFT_DiskToPartition</c> and <c>MSFT_PartitionToVolume</c> — documented
    ///     associations used to attach volumes to their disk without guessing.
    ///   * <c>MSFT_PhysicalDisk</c> — a subsystem drive/spindle (the physical device)
    ///     exposing MediaType, BusType and the device's own Size.
    ///
    /// There is no documented identity association from <c>MSFT_PhysicalDisk</c> to
    /// <c>MSFT_Disk</c>. They therefore remain independent inventory records; numbers,
    /// capacity, bus type, RAID or virtualization characteristics never join them.
    /// Volumes are associated only through the documented association classes.
    /// </summary>
    private StorageCollectionResult CollectPhysicalStorage()
    {
        var issues = new List<string>();

        var osDisks = TryQuery("SELECT * FROM MSFT_Disk", StorageNamespace, out var osDisksOk);
        if (!osDisksOk)
        {
            issues.Add("storage-api-unavailable");
            return CollectStorageWithoutStorageApi(issues);
        }

        var physicalDisks = TryQuery("SELECT * FROM MSFT_PhysicalDisk", StorageNamespace, out var physicalOk);
        if (!physicalOk) issues.Add("physical-disk-query-failed");
        var allVolumes = TryQuery("SELECT * FROM MSFT_Volume", StorageNamespace, out var volumeListOk);
        if (!volumeListOk) issues.Add("volume-list-query-failed");

        // Every volume that exists plus the disks that claim it through documented
        // associations. A volume claimed twice is ambiguous, never "the first one".
        var claims = new PhysicalStorageVolumeAssociations();
        foreach (var volume in allVolumes)
        {
            var claim = BuildVolumeClaim(volume, "DriveLetter", "SizeRemaining");
            if (!claim.HasStableIdentity) issues.Add("volume-identity-missing");
            if (!claims.AddUnassociated(claim.Key, claim.Volume)) issues.Add("volume-identity-conflict");
        }

        foreach (var disk in osDisks)
        {
            var identifierIssue = StorageCollectionRules.DiskNumberIssue(Text(disk, "Number"), out var diskNumber);
            if (identifierIssue is not null)
            {
                issues.Add(identifierIssue);
                continue;
            }
            var partitions = TryAssociated(disk, "MSFT_DiskToPartition", StorageNamespace, out var partitionsOk);
            if (!partitionsOk)
            {
                issues.Add("partition-association-failed");
                continue;
            }
            foreach (var partition in partitions)
            {
                var partitionVolumes = TryAssociated(
                    partition, "MSFT_PartitionToVolume", StorageNamespace, out var volumeAssociationOk);
                if (!volumeAssociationOk)
                {
                    issues.Add("volume-association-failed");
                    continue;
                }
                foreach (var volume in partitionVolumes)
                {
                    var claim = BuildVolumeClaim(volume, "DriveLetter", "SizeRemaining");
                    if (!claim.HasStableIdentity) issues.Add("volume-identity-missing");
                    if (!claims.AddClaim(claim.Key, claim.Volume, diskNumber)) issues.Add("volume-identity-conflict");
                }
            }
        }

        var osRows = new List<DiskIdentityEvidence>();
        foreach (var disk in osDisks)
        {
            var identifierIssue = StorageCollectionRules.DiskNumberIssue(Text(disk, "Number"), out var diskNumber);
            if (identifierIssue is not null) issues.Add(identifierIssue);
            osRows.Add(new DiskIdentityEvidence(
                OptionalText(disk, "UniqueId"),
                BuildOsDiskSnapshot(
                    disk,
                    diskNumber < 0 ? Array.Empty<PhysicalDiskVolumeSnapshot>() : claims.LinkedVolumesFor(diskNumber))));
        }

        var physicalRows = physicalDisks
            .Select(disk => new DiskIdentityEvidence(
                OptionalText(disk, "UniqueId"),
                BuildUnassociatedPhysicalDiskSnapshot(disk)))
            .ToArray();

        return new StorageCollectionResult
        {
            Disks = StorageCollectionRules.MergeByUniqueId(osRows, physicalRows),
            Volumes = claims.UnlinkedVolumes(),
            Status = StorageCollectionRules.CompleteOrPartial(issues),
            Issues = issues.Distinct(StringComparer.OrdinalIgnoreCase).ToArray(),
        };
    }

    /// <summary>
    /// Fallback used when the Storage Management API is unavailable (for example
    /// Windows 7 / Server 2008): the documented Win32 disk and volume views are
    /// still authoritative for the disk list, but the media type and protocol
    /// cannot be established, so the collection is always PARTIAL.
    /// </summary>
    private StorageCollectionResult CollectStorageWithoutStorageApi(List<string> issues)
    {
        var disks = TryQuery(
            "SELECT DeviceID, Index, Model, Manufacturer, SerialNumber, Size, MediaType, InterfaceType, FirmwareRevision FROM Win32_DiskDrive",
            null,
            out var disksOk);
        if (!disksOk)
        {
            issues.Add("disk-enumeration-failed");
            return new StorageCollectionResult
            {
                Status = StorageCollectionStatus.Failed,
                Issues = issues.Distinct(StringComparer.OrdinalIgnoreCase).ToArray(),
            };
        }

        var allVolumes = TryQuery(
            "SELECT DeviceID, VolumeName, FileSystem, DriveType, Size, FreeSpace FROM Win32_LogicalDisk",
            null,
            out var volumeListOk);
        if (!volumeListOk) issues.Add("volume-list-query-failed");

        var claims = new PhysicalStorageVolumeAssociations();
        foreach (var volume in allVolumes)
        {
            var claim = BuildVolumeClaim(volume, "DeviceID", "FreeSpace");
            if (!claim.HasStableIdentity) issues.Add("volume-identity-missing");
            if (!claims.AddUnassociated(claim.Key, claim.Volume)) issues.Add("volume-identity-conflict");
        }

        foreach (var disk in disks)
        {
            var identifierIssue = StorageCollectionRules.DiskNumberIssue(Text(disk, "Index"), out var diskNumber);
            if (identifierIssue is not null)
            {
                issues.Add(identifierIssue);
                continue;
            }
            var partitions = TryAssociated(disk, "Win32_DiskDriveToDiskPartition", null, out var partitionsOk);
            if (!partitionsOk)
            {
                issues.Add("partition-association-failed");
                continue;
            }
            foreach (var partition in partitions)
            {
                var partitionVolumes = TryAssociated(
                    partition, "Win32_LogicalDiskToPartition", null, out var volumeAssociationOk);
                if (!volumeAssociationOk)
                {
                    issues.Add("volume-association-failed");
                    continue;
                }
                foreach (var volume in partitionVolumes)
                {
                    var claim = BuildVolumeClaim(volume, "DeviceID", "FreeSpace");
                    if (!claim.HasStableIdentity) issues.Add("volume-identity-missing");
                    if (!claims.AddClaim(claim.Key, claim.Volume, diskNumber)) issues.Add("volume-identity-conflict");
                }
            }
        }

        var rows = disks
            .Select(disk =>
            {
                var identifierIssue = StorageCollectionRules.DiskNumberIssue(Text(disk, "Index"), out var diskNumber);
                if (identifierIssue is not null) issues.Add(identifierIssue);
                var linked = diskNumber < 0
                    ? Array.Empty<PhysicalDiskVolumeSnapshot>()
                    : claims.LinkedVolumesFor(diskNumber);
                var sizeBytes = Bytes(disk, "Size");
                return new PhysicalDiskSnapshot
                {
                    // The Win32 media type is not reliable evidence of rotating media.
                    Type = PhysicalStorageClassifier.Unknown,
                    StorageInterface = PhysicalStorageClassifier.StorageInterface(
                        null, OptionalText(disk, "InterfaceType")),
                    FormFactor = PhysicalStorageClassifier.FormFactor(null),
                    MediaType = null,
                    InterfaceType = OptionalText(disk, "InterfaceType"),
                    DiskNumber = diskNumber >= 0 ? diskNumber : null,
                    // This fallback exposes OS disks only; its identity fields
                    // are not reliable evidence of a physical device.
                    Model = null,
                    Manufacturer = null,
                    SerialNumber = null,
                    FirmwareRevision = null,
                    // Only the OS capacity is known here: no manufacturer claim.
                    PhysicalCapacityBytes = null,
                    CapacitySource = sizeBytes is not null
                        ? StorageCapacitySource.OsDisk
                        : StorageCapacitySource.Unknown,
                    AssociationStatus = StorageAssociationStatus.Associated,
                    TotalSpaceGb = RoundGibibytes(sizeBytes),
                    FreeSpaceGb = RoundGibibytesOrNull(SumFreeBytes(linked)),
                    Volumes = linked,
                };
            })
            .ToArray();

        return new StorageCollectionResult
        {
            Disks = rows,
            Volumes = claims.UnlinkedVolumes(),
            Status = StorageCollectionStatus.Partial,
            Issues = issues.Distinct(StringComparer.OrdinalIgnoreCase).ToArray(),
        };
    }

    private static PhysicalDiskSnapshot BuildOsDiskSnapshot(
        IReadOnlyDictionary<string, string?> osDisk,
        PhysicalDiskVolumeSnapshot[] linkedVolumes)
    {
        var osBytes = Bytes(osDisk, "Size");
        var osBusType = OptionalText(osDisk, "BusType");
        var identifierIssue = StorageCollectionRules.DiskNumberIssue(Text(osDisk, "Number"), out var diskNumber);

        return new PhysicalDiskSnapshot
        {
            // MSFT_Disk describes an OS disk, not a proven physical device.
            Type = PhysicalStorageClassifier.Unknown,
            StorageInterface = PhysicalStorageClassifier.StorageInterface(osBusType, null),
            // Windows exposes no trustworthy disk-level form factor (M.2, 2.5",
            // 3.5", add-in card), so it is reported as UNKNOWN rather than guessed.
            FormFactor = PhysicalStorageClassifier.FormFactor(null),
            MediaType = null,
            BusType = osBusType,
            InterfaceType = null,
            DiskNumber = identifierIssue is null ? diskNumber : null,
            Model = null,
            Manufacturer = null,
            SerialNumber = null,
            FirmwareRevision = null,
            PhysicalCapacityBytes = null,
            CapacitySource = osBytes is not null
                ? StorageCapacitySource.OsDisk
                : StorageCapacitySource.Unknown,
            AssociationStatus = StorageAssociationStatus.Associated,
            TotalSpaceGb = RoundGibibytes(osBytes),
            FreeSpaceGb = RoundGibibytesOrNull(SumFreeBytes(linkedVolumes)),
            Volumes = linkedVolumes,
        };
    }

    private static PhysicalDiskSnapshot BuildUnassociatedPhysicalDiskSnapshot(
        IReadOnlyDictionary<string, string?> device)
    {
        var busType = OptionalText(device, "BusType");
        var bytes = Bytes(device, "Size");
        // A virtual/pooled device is not a manufacturer's physical drive, so its size
        // must not be presented as a physical capacity.
        var physicalBytes = PhysicalStorageClassifier.IsVirtualOrPooledBus(busType) ? null : bytes;
        return new PhysicalDiskSnapshot
        {
            Type = PhysicalStorageClassifier.StorageType(OptionalText(device, "MediaType")),
            StorageInterface = PhysicalStorageClassifier.StorageInterface(busType, null),
            FormFactor = PhysicalStorageClassifier.FormFactor(null),
            MediaType = OptionalText(device, "MediaType"),
            BusType = busType,
            InterfaceType = null,
            DiskNumber = null,
            Model = OptionalText(device, "Model") ?? OptionalText(device, "FriendlyName"),
            Manufacturer = OptionalText(device, "Manufacturer"),
            SerialNumber = OptionalText(device, "SerialNumber"),
            FirmwareRevision = OptionalText(device, "FirmwareVersion"),
            PhysicalCapacityBytes = physicalBytes,
            CapacitySource = physicalBytes is not null
                ? StorageCapacitySource.PhysicalDevice
                : StorageCapacitySource.Unknown,
            AssociationStatus = StorageAssociationStatus.Unassociated,
            TotalSpaceGb = RoundGibibytes(bytes),
            FreeSpaceGb = null,
            Volumes = Array.Empty<PhysicalDiskVolumeSnapshot>(),
        };
    }

    private static string DriveTypeName(int driveType) => driveType switch
    {
        2 => "Removable",
        3 => "Fixed",
        4 => "Network",
        5 => "CDRom",
        6 => "Ram",
        _ => "Unknown",
    };

    /// <summary>Exact unsigned byte count from a WMI property (null when absent/invalid).</summary>
    private static long? Bytes(IReadOnlyDictionary<string, string?>? item, string property)
    {
        var value = Text(item, property);
        if (string.IsNullOrWhiteSpace(value)) return null;
        return long.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var bytes) && bytes >= 0
            ? bytes
            : null;
    }

    /// <summary>Binary gibibytes for the legacy columns (bytes / 1024^3).</summary>
    private static double RoundGibibytes(long? bytes) =>
        bytes is null ? 0 : Math.Round(bytes.Value / 1024d / 1024d / 1024d, 2);

    /// <summary>Legacy gibibytes that stay NULL when the value is unknown.</summary>
    private static double? RoundGibibytesOrNull(long? bytes) =>
        bytes is null || bytes.Value <= 0 ? null : Math.Round(bytes.Value / 1024d / 1024d / 1024d, 2);

    /// <summary>
    /// Aggregate free space of the linked volumes: NULL unless at least one volume
    /// exists and every one of them reported its free space. A missing value must
    /// never be summed as 0.
    /// </summary>
    private static long? SumFreeBytes(PhysicalDiskVolumeSnapshot[] volumes)
    {
        if (volumes.Length == 0) return null;
        long total = 0;
        foreach (var volume in volumes)
        {
            if (volume.FreeBytes is null) return null;
            total += volume.FreeBytes.Value;
        }
        return total;
    }

    /// <summary>
    /// Builds one volume record from a documented volume object (MSFT_Volume or
    /// Win32_LogicalDisk). The key is the storage object identity when available, so
    /// the same volume reached from two disks is recognised as one ambiguous volume
    /// instead of being stored twice.
    /// </summary>
    private static VolumeClaimSeed BuildVolumeClaim(
        IReadOnlyDictionary<string, string?> item,
        string driveLetterProperty,
        string freeProperty)
    {
        var driveLetter = NormalizeDriveLetter(Text(item, driveLetterProperty));
        var uniqueId = OptionalText(item, "UniqueId");
        var objectId = OptionalText(item, "ObjectId");
        var key = StorageCollectionRules.VolumeIdentityKey(
            uniqueId,
            driveLetter,
            objectId,
            OptionalText(item, "__PATH") ?? OptionalText(item, "DeviceID"));
        return new VolumeClaimSeed(
            key,
            new PhysicalDiskVolumeSnapshot
            {
                DriveLetter = driveLetter,
                VolumeLabel = OptionalText(item, "FileSystemLabel") ?? OptionalText(item, "VolumeName"),
                FileSystem = OptionalText(item, "FileSystem"),
                DriveType = DriveTypeName(Number(item, "DriveType", 0)),
                CapacityBytes = Bytes(item, "Size"),
                FreeBytes = Bytes(item, freeProperty),
            },
            HasStableIdentity: StorageCollectionRules.HasStableVolumeIdentity(uniqueId, driveLetter, objectId));
    }

    /// <summary>Normalizes a drive letter to "C:" form (null when there is none).</summary>
    private static string? NormalizeDriveLetter(string? value)
    {
        var trimmed = value?.Trim().TrimEnd('\\', ':').ToUpperInvariant();
        return trimmed is { Length: 1 } && trimmed[0] >= 'A' && trimmed[0] <= 'Z'
            ? $"{trimmed}:"
            : null;
    }

    private sealed record VolumeClaimSeed(
        string Key,
        PhysicalDiskVolumeSnapshot Volume,
        bool HasStableIdentity);

    private static string? ParseRegistryDate(string? value) =>
        DateTime.TryParseExact(value, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
            ? date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
            : null;

    private IReadOnlyDictionary<string, string?>? First(string query) => Query(query).FirstOrDefault();

    private IReadOnlyList<IReadOnlyDictionary<string, string?>> Query(string query) => TryQuery(query, null, out _);

    private IReadOnlyList<IReadOnlyDictionary<string, string?>> TryQuery(
        string query,
        string? scope,
        out bool succeeded)
    {
        var rows = new List<IReadOnlyDictionary<string, string?>>();
        succeeded = false;
        try
        {
            using var searcher = scope is null
                ? new ManagementObjectSearcher(query)
                : new ManagementObjectSearcher(new ManagementScope(scope), new ObjectQuery(query));
            using var results = searcher.Get();
            foreach (ManagementObject item in results)
            {
                using (item)
                {
                    var row = item.Properties
                        .Cast<PropertyData>()
                        .ToDictionary(
                            property => property.Name,
                            property => property.Value switch
                            {
                                Array values => string.Join(",", values.Cast<object>()),
                                null => null,
                                var value => value.ToString(),
                            });
                    row["__PATH"] = item.Path.Path;
                    rows.Add(row);
                }
            }
            succeeded = true;
        }
        catch (ManagementException exception)
        {
            _logger.LogWarning(exception, "WMI query failed; continuing with partial inventory. Query: {Query}", query);
        }
        catch (InvalidOperationException exception)
        {
            _logger.LogWarning(exception, "WMI returned an invalid object; continuing with partial inventory. Query: {Query}", query);
        }
        catch (COMException exception)
        {
            _logger.LogWarning(exception, "WMI provider is unavailable; continuing with partial inventory. Query: {Query}", query);
        }
        catch (UnauthorizedAccessException exception)
        {
            _logger.LogWarning(exception, "WMI access was denied; continuing with partial inventory. Query: {Query}", query);
        }

        return rows;
    }

    private static string? Text(IReadOnlyDictionary<string, string?>? item, string property) =>
        item is not null && item.TryGetValue(property, out var value) ? value?.Trim() : null;

    private static string? OptionalText(IReadOnlyDictionary<string, string?>? item, string property)
    {
        var value = Text(item, property);
        return string.IsNullOrWhiteSpace(value) ? null : value;
    }

    private static string? ComputerSerialNumber(IReadOnlyDictionary<string, string?>? bios) =>
        NormalizeBiosSerial(OptionalText(bios, "SerialNumber"));

    private static int Number(IReadOnlyDictionary<string, string?>? item, string property, int fallback) =>
        int.TryParse(Text(item, property), NumberStyles.Integer, CultureInfo.InvariantCulture, out var value)
            ? value
            : fallback;

    private static double Number64(IReadOnlyDictionary<string, string?> item, string property) =>
        double.TryParse(Text(item, property), NumberStyles.Float, CultureInfo.InvariantCulture, out var value)
            ? value
            : 0;
}

public sealed record AgentIdentity(
    string ComputerName,
    string? LoggedInUser,
    string? Domain,
    string OsName,
    string OsVersion,
    string AgentVersion,
    string[] MacAddresses,
    string[] PhysicalMacAddresses,
    string? BiosSerial,
    string[] IpAddresses);

public sealed record AgentSnapshot(AgentIdentity Identity, object Snapshot);
