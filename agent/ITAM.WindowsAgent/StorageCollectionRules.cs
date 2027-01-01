using System.Globalization;

namespace ITAM.WindowsAgent;

public static class StorageCollectionRules
{
    public static bool HasStableVolumeIdentity(
        string? uniqueId,
        string? driveLetter,
        string? objectId) =>
        !string.IsNullOrWhiteSpace(uniqueId) ||
        !string.IsNullOrWhiteSpace(driveLetter) ||
        !string.IsNullOrWhiteSpace(objectId);

    public static string VolumeIdentityKey(
        string? uniqueId,
        string? driveLetter,
        string? objectId,
        string? fallback)
    {
        if (!string.IsNullOrWhiteSpace(uniqueId)) return $"unique:{uniqueId.Trim()}";
        if (!string.IsNullOrWhiteSpace(driveLetter)) return $"letter:{driveLetter.Trim().ToUpperInvariant()}";
        if (!string.IsNullOrWhiteSpace(objectId)) return $"object:{objectId.Trim()}";
        if (!string.IsNullOrWhiteSpace(fallback)) return $"fallback:{fallback.Trim()}";
        return $"unidentified:{Guid.NewGuid():N}";
    }

    public static string? DiskNumberIssue(string? raw, out int diskNumber)
    {
        if (int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out diskNumber) &&
            diskNumber >= 0)
        {
            return null;
        }

        diskNumber = -1;
        return string.IsNullOrWhiteSpace(raw) ? "disk-number-missing" : "disk-number-invalid";
    }

    public static string CompleteOrPartial(IEnumerable<string> issues) =>
        issues.Any() ? StorageCollectionStatus.Partial : StorageCollectionStatus.Complete;

    public static StorageCollectionResult CollectSafely(
        Func<StorageCollectionResult> collect,
        Action<Exception> onFailure)
    {
        try
        {
            return collect();
        }
        catch (Exception exception)
        {
            onFailure(exception);
            return new StorageCollectionResult
            {
                Status = StorageCollectionStatus.Failed,
                Issues = ["storage-collection-failed"],
            };
        }
    }

    public static PhysicalDiskSnapshot[] MergeByUniqueId(
        IEnumerable<DiskIdentityEvidence> osDisks,
        IEnumerable<DiskIdentityEvidence> physicalDisks)
    {
        var operatingSystemDisks = osDisks.ToArray();
        var physicalDevices = physicalDisks.ToArray();
        var osCounts = CountUniqueIds(operatingSystemDisks);
        var physicalCounts = CountUniqueIds(physicalDevices);
        var mergedPhysicalIndexes = new HashSet<int>();
        var result = new List<PhysicalDiskSnapshot>(operatingSystemDisks.Length + physicalDevices.Length);

        foreach (var osDisk in operatingSystemDisks)
        {
            var uniqueId = NormalizeUniqueId(osDisk.UniqueId);
            if (uniqueId is null ||
                osCounts[uniqueId] != 1 ||
                !physicalCounts.TryGetValue(uniqueId, out var physicalCount) ||
                physicalCount != 1)
            {
                result.Add(osDisk.Snapshot);
                continue;
            }

            var physicalIndex = Array.FindIndex(
                physicalDevices,
                candidate => string.Equals(NormalizeUniqueId(candidate.UniqueId), uniqueId, StringComparison.Ordinal));
            if (physicalIndex < 0)
            {
                result.Add(osDisk.Snapshot);
                continue;
            }

            var physicalSnapshot = physicalDevices[physicalIndex].Snapshot;
            result.Add(physicalSnapshot with
            {
                DiskNumber = osDisk.Snapshot.DiskNumber,
                CapacitySource = physicalSnapshot.PhysicalCapacityBytes is not null &&
                    physicalSnapshot.CapacitySource == StorageCapacitySource.PhysicalDevice
                        ? StorageCapacitySource.PhysicalDevice
                        : osDisk.Snapshot.CapacitySource,
                TotalSpaceGb = osDisk.Snapshot.TotalSpaceGb,
                FreeSpaceGb = osDisk.Snapshot.FreeSpaceGb,
                AssociationStatus = osDisk.Snapshot.AssociationStatus,
                Volumes = osDisk.Snapshot.Volumes,
            });
            mergedPhysicalIndexes.Add(physicalIndex);
        }

        for (var index = 0; index < physicalDevices.Length; index++)
        {
            if (!mergedPhysicalIndexes.Contains(index)) result.Add(physicalDevices[index].Snapshot);
        }

        return result.ToArray();
    }

    private static Dictionary<string, int> CountUniqueIds(IEnumerable<DiskIdentityEvidence> disks) =>
        disks.Select(disk => NormalizeUniqueId(disk.UniqueId))
            .Where(uniqueId => uniqueId is not null)
            .GroupBy(uniqueId => uniqueId!, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Count(), StringComparer.Ordinal);

    private static string? NormalizeUniqueId(string? uniqueId) =>
        string.IsNullOrWhiteSpace(uniqueId) ? null : uniqueId.Trim();
}

public sealed record DiskIdentityEvidence(string? UniqueId, PhysicalDiskSnapshot Snapshot);

public sealed class PhysicalStorageVolumeAssociations
{
    private readonly Dictionary<string, VolumeClaim> _claims = new(StringComparer.Ordinal);

    public bool AddUnassociated(string key, PhysicalDiskVolumeSnapshot volume)
    {
        if (!_claims.TryGetValue(key, out var claim))
        {
            _claims[key] = new VolumeClaim(volume);
            return true;
        }

        return claim.Observe(volume);
    }

    public bool AddClaim(string key, PhysicalDiskVolumeSnapshot volume, int diskNumber)
    {
        if (!_claims.TryGetValue(key, out var claim))
        {
            claim = new VolumeClaim(volume);
            _claims[key] = claim;
        }

        var consistent = claim.Observe(volume);
        claim.DiskNumbers.Add(diskNumber);
        return consistent;
    }

    public PhysicalDiskVolumeSnapshot[] LinkedVolumesFor(int diskNumber) =>
        _claims.Values
            .Where(claim => !claim.HasConflict &&
                claim.DiskNumbers.Count == 1 &&
                claim.DiskNumbers.Contains(diskNumber))
            .Select(claim => claim.Volume with
            {
                AssociationStatus = StorageAssociationStatus.Linked,
                AssociatedDiskNumbers = [diskNumber],
            })
            .OrderBy(volume => volume.DriveLetter ?? "~", StringComparer.OrdinalIgnoreCase)
            .ToArray();

    public PhysicalDiskVolumeSnapshot[] UnlinkedVolumes() =>
        _claims.Values
            .Where(claim => claim.HasConflict || claim.DiskNumbers.Count != 1)
            .Select(claim => claim.Volume with
            {
                AssociationStatus = claim.DiskNumbers.Count > 1
                    ? StorageAssociationStatus.Ambiguous
                    : StorageAssociationStatus.Unassociated,
                AssociatedDiskNumbers = claim.DiskNumbers.Count > 1
                    ? claim.DiskNumbers.OrderBy(number => number).ToArray()
                    : Array.Empty<int>(),
            })
            .OrderBy(volume => volume.DriveLetter ?? "~", StringComparer.OrdinalIgnoreCase)
            .ToArray();

    private sealed class VolumeClaim(PhysicalDiskVolumeSnapshot volume)
    {
        public PhysicalDiskVolumeSnapshot Volume { get; } = volume;
        public HashSet<int> DiskNumbers { get; } = [];
        public bool HasConflict { get; private set; }

        public bool Observe(PhysicalDiskVolumeSnapshot candidate)
        {
            if (Conflicts(Volume.DriveLetter, candidate.DriveLetter) ||
                Conflicts(Volume.CapacityBytes, candidate.CapacityBytes))
            {
                HasConflict = true;
            }

            return !HasConflict;
        }

        private static bool Conflicts(string? current, string? candidate) =>
            !string.IsNullOrWhiteSpace(current) &&
            !string.IsNullOrWhiteSpace(candidate) &&
            !string.Equals(current.Trim(), candidate.Trim(), StringComparison.OrdinalIgnoreCase);

        private static bool Conflicts(long? current, long? candidate) =>
            current is not null && candidate is not null && current.Value != candidate.Value;
    }
}
