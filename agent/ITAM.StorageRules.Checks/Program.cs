using ITAM.WindowsAgent;

// Zero-dependency checks for Agent storage collection and update scheduling rules.
// They compile the production storage rule files and assert their behaviour.
// Run with: dotnet run --project agent/ITAM.StorageRules.Checks
var failures = new List<string>();
var checks = 0;

void Check(string name, string actual, string expected)
{
    checks++;
    if (!string.Equals(actual, expected, StringComparison.Ordinal))
    {
        failures.Add($"{name}: expected '{expected}', got '{actual}'");
    }
}

void CheckTrue(string name, bool condition)
{
    checks++;
    if (!condition) failures.Add($"{name}: expected true");
}

void CheckFalse(string name, bool condition)
{
    checks++;
    if (condition) failures.Add($"{name}: expected false");
}

// --- Storage technology (HDD / SSD / UNKNOWN) ------------------------------
Check("media 3 is HDD", PhysicalStorageClassifier.StorageType("3"), "HDD");
Check("media 4 is SSD", PhysicalStorageClassifier.StorageType("4"), "SSD");
Check("media 0 is UNKNOWN", PhysicalStorageClassifier.StorageType("0"), "UNKNOWN");
Check("media empty is UNKNOWN", PhysicalStorageClassifier.StorageType(null), "UNKNOWN");
Check(
    "ambiguous Win32 media text is not HDD",
    PhysicalStorageClassifier.StorageType("Fixed hard disk media"),
    "UNKNOWN");
Check("removable media is UNKNOWN", PhysicalStorageClassifier.StorageType("Removable Media"), "UNKNOWN");
Check("SCM media is UNKNOWN", PhysicalStorageClassifier.StorageType("5"), "UNKNOWN");

// --- Interface / protocol --------------------------------------------------
Check("bus 17 is NVME", PhysicalStorageClassifier.StorageInterface("17", null), "NVME");
Check("bus 11 is SATA", PhysicalStorageClassifier.StorageInterface("11", null), "SATA");
Check("bus 10 is SAS", PhysicalStorageClassifier.StorageInterface("10", null), "SAS");
Check("bus 7 is USB", PhysicalStorageClassifier.StorageInterface("7", null), "USB");
Check("bus 1 is SCSI", PhysicalStorageClassifier.StorageInterface("1", null), "SCSI");
Check("bus 0 alone is UNKNOWN", PhysicalStorageClassifier.StorageInterface("0", null), "UNKNOWN");
Check("bus 0 + USB interface is USB", PhysicalStorageClassifier.StorageInterface("0", "USB"), "USB");
Check("empty bus + USB interface is USB", PhysicalStorageClassifier.StorageInterface("", "USB"), "USB");
Check("bus 0 + SCSI interface stays UNKNOWN", PhysicalStorageClassifier.StorageInterface("0", "SCSI"), "UNKNOWN");
Check("SATA bus is never overridden by USB", PhysicalStorageClassifier.StorageInterface("11", "USB"), "SATA");
Check("RAID bus is never overridden by USB", PhysicalStorageClassifier.StorageInterface("8", "USB"), "OTHER");
Check("virtual bus is OTHER", PhysicalStorageClassifier.StorageInterface("15", null), "OTHER");
Check("Storage Spaces bus is OTHER", PhysicalStorageClassifier.StorageInterface("16", null), "OTHER");
Check("ATA bus is OTHER, not SATA", PhysicalStorageClassifier.StorageInterface("3", null), "OTHER");

// --- Virtual / pooled buses ------------------------------------------------
CheckTrue("bus 14 is virtual/pooled", PhysicalStorageClassifier.IsVirtualOrPooledBus("14"));
CheckTrue("bus 15 is virtual/pooled", PhysicalStorageClassifier.IsVirtualOrPooledBus("15"));
CheckTrue("bus 16 is virtual/pooled", PhysicalStorageClassifier.IsVirtualOrPooledBus("16"));
CheckFalse("bus 11 is not virtual/pooled", PhysicalStorageClassifier.IsVirtualOrPooledBus("11"));
CheckFalse("bus 17 is not virtual/pooled", PhysicalStorageClassifier.IsVirtualOrPooledBus("17"));
CheckFalse("bus 0 is not virtual/pooled", PhysicalStorageClassifier.IsVirtualOrPooledBus("0"));
CheckFalse("missing bus is not virtual/pooled", PhysicalStorageClassifier.IsVirtualOrPooledBus(null));

// --- Physical form factor --------------------------------------------------
Check("no form factor is UNKNOWN", PhysicalStorageClassifier.FormFactor(null), "UNKNOWN");
Check("M.2 is accepted verbatim", PhysicalStorageClassifier.FormFactor("M.2"), "M.2");
Check("2.5-inch normalizes", PhysicalStorageClassifier.FormFactor("2.5-inch"), "2.5_INCH");
Check("3.5 inch normalizes", PhysicalStorageClassifier.FormFactor("3.5 INCH"), "3.5_INCH");
Check("add-in card normalizes", PhysicalStorageClassifier.FormFactor("Add-in Card"), "PCIE_CARD");
Check("garbage form factor is UNKNOWN", PhysicalStorageClassifier.FormFactor("NVMe"), "UNKNOWN");

// --- Sanity: the classifier never uses the model name ----------------------
// The API has no model parameter at all; this documents that a device model can
// never influence the technology classification.
Check("SSD is not inferred from NVMe text in a non-media field", PhysicalStorageClassifier.StorageType("NVMe"), "UNKNOWN");

// --- Disk identifiers and collection completeness -------------------------
Check(
    "missing OS disk number is incomplete",
    StorageCollectionRules.DiskNumberIssue(null, out var missingDiskNumber) ?? "valid",
    "disk-number-missing");
Check(
    "missing OS disk number makes collection partial",
    StorageCollectionRules.CompleteOrPartial(["disk-number-missing"]),
    StorageCollectionStatus.Partial);
Check("missing disk number sentinel", missingDiskNumber.ToString(), "-1");
Check(
    "invalid OS disk number is incomplete",
    StorageCollectionRules.DiskNumberIssue("not-a-number", out var invalidDiskNumber) ?? "valid",
    "disk-number-invalid");
Check(
    "invalid OS disk number makes collection partial",
    StorageCollectionRules.CompleteOrPartial(["disk-number-invalid"]),
    StorageCollectionStatus.Partial);
Check("invalid disk number sentinel", invalidDiskNumber.ToString(), "-1");
Check(
    "negative OS disk number is invalid",
    StorageCollectionRules.DiskNumberIssue("-1", out _) ?? "valid",
    "disk-number-invalid");
Check(
    "valid zero disk number is accepted",
    StorageCollectionRules.DiskNumberIssue("0", out var validDiskNumber) ?? "valid",
    "valid");
Check("zero disk number is preserved", validDiskNumber.ToString(), "0");
Check(
    "unavailable required association makes collection partial",
    StorageCollectionRules.CompleteOrPartial(["volume-association-failed"]),
    StorageCollectionStatus.Partial);
Check(
    "unavailable partition association makes collection partial",
    StorageCollectionRules.CompleteOrPartial(["partition-association-failed"]),
    StorageCollectionStatus.Partial);
Check(
    "no collection issues is complete",
    StorageCollectionRules.CompleteOrPartial([]),
    StorageCollectionStatus.Complete);

var unexpectedStorageFailureLogged = false;
var unrelatedInventorySectionCollected = false;
var storageFailure = StorageCollectionRules.CollectSafely(
    () => throw new InvalidOperationException("unexpected storage provider failure"),
    exception => unexpectedStorageFailureLogged = exception is InvalidOperationException);
unrelatedInventorySectionCollected = true;
Check("unexpected storage exception is logged", unexpectedStorageFailureLogged.ToString(), "True");
Check("unexpected storage exception is isolated", storageFailure.Status, StorageCollectionStatus.Failed);
Check(
    "unexpected storage exception has a stable issue code",
    storageFailure.Issues.Single(),
    "storage-collection-failed");
Check("unrelated inventory collection can continue after storage failure", unrelatedInventorySectionCollected.ToString(), "True");

// --- Canonical volume identities prevent duplicate query-path records --------
CheckTrue(
    "volume UniqueId is a stable identity",
    StorageCollectionRules.HasStableVolumeIdentity("volume-id", null, null));
CheckTrue(
    "normalized drive letter is a stable legacy identity",
    StorageCollectionRules.HasStableVolumeIdentity(null, "C:", null));
CheckTrue(
    "provider ObjectId remains a same-provider fallback identity",
    StorageCollectionRules.HasStableVolumeIdentity(null, null, "object-id"));
CheckFalse(
    "query path alone does not count as stable volume identity",
    StorageCollectionRules.HasStableVolumeIdentity(null, null, null));
Check(
    "volume UniqueId is preferred over a provider-specific ObjectId",
    StorageCollectionRules.VolumeIdentityKey("volume-unique", "C:", "path-a", null),
    StorageCollectionRules.VolumeIdentityKey(" volume-unique ", "C:", "path-b", null));
CheckFalse(
    "opaque volume UniqueIds are compared exactly",
    string.Equals(
        StorageCollectionRules.VolumeIdentityKey("volume-unique", null, null, null),
        StorageCollectionRules.VolumeIdentityKey("VOLUME-UNIQUE", null, null, null),
        StringComparison.Ordinal));
Check(
    "drive letter deduplicates volume views when UniqueId is missing",
    StorageCollectionRules.VolumeIdentityKey(null, "C:", "path-a", null),
    StorageCollectionRules.VolumeIdentityKey(null, "c:", "path-b", null));
Check(
    "system volume uses UniqueId when it has no drive letter",
    StorageCollectionRules.VolumeIdentityKey("system-volume", null, "path-a", null),
    StorageCollectionRules.VolumeIdentityKey("system-volume", null, "path-b", null));
Check(
    "different object IDs remain distinct without stronger identity",
    StorageCollectionRules.VolumeIdentityKey(null, null, "path-a", null) ==
        StorageCollectionRules.VolumeIdentityKey(null, null, "path-b", null)
            ? "same"
            : "different",
    "different");

var linkedVolume = new PhysicalDiskVolumeSnapshot { DriveLetter = "C:", CapacityBytes = 255_000_000_000 };
var volumeClaims = new PhysicalStorageVolumeAssociations();
var cVolumeKeyA = StorageCollectionRules.VolumeIdentityKey(null, "C:", "provider-path-a", null);
var cVolumeKeyB = StorageCollectionRules.VolumeIdentityKey(null, "C:", "provider-path-b", null);
Check("C volume views resolve to the same key", cVolumeKeyA, cVolumeKeyB);
CheckTrue("first C volume seed accepted", volumeClaims.AddUnassociated(cVolumeKeyA, linkedVolume));
CheckTrue(
    "partition relationship updates existing C volume",
    volumeClaims.AddClaim(cVolumeKeyB, linkedVolume, 0));
Check("C: exists once as a linked volume", volumeClaims.LinkedVolumesFor(0).Length.ToString(), "1");
Check("C: is not also emitted at device level", volumeClaims.UnlinkedVolumes().Length.ToString(), "0");
Check(
    "a system partition without a drive letter is keyed by UniqueId",
    StorageCollectionRules.VolumeIdentityKey("system-volume", null, "object-a", null),
    StorageCollectionRules.VolumeIdentityKey("system-volume", null, "object-b", null));
var systemPartitionClaims = new PhysicalStorageVolumeAssociations();
var systemPartitionKeyA = StorageCollectionRules.VolumeIdentityKey(
    "system-volume",
    null,
    "object-a",
    null);
var systemPartitionKeyB = StorageCollectionRules.VolumeIdentityKey(
    "system-volume",
    null,
    "object-b",
    null);
systemPartitionClaims.AddUnassociated(systemPartitionKeyA, new PhysicalDiskVolumeSnapshot
{
    CapacityBytes = 500_000_000,
});
systemPartitionClaims.AddClaim(systemPartitionKeyB, new PhysicalDiskVolumeSnapshot
{
    CapacityBytes = 500_000_000,
}, 0);
Check(
    "system partition is emitted once through its partition relationship",
    systemPartitionClaims.LinkedVolumesFor(0).Length.ToString(),
    "1");

var sharedVolumeKey = StorageCollectionRules.VolumeIdentityKey("shared-volume", null, "object-a", null);
var sharedVolume = new PhysicalDiskVolumeSnapshot { DriveLetter = "S:" };
var sharedClaims = new PhysicalStorageVolumeAssociations();
sharedClaims.AddUnassociated(sharedVolumeKey, sharedVolume);
sharedClaims.AddClaim(sharedVolumeKey, sharedVolume, 0);
sharedClaims.AddClaim(sharedVolumeKey, sharedVolume, 1);
Check("shared volume is not linked to disk 0", sharedClaims.LinkedVolumesFor(0).Length.ToString(), "0");
Check("shared volume is not linked to disk 1", sharedClaims.LinkedVolumesFor(1).Length.ToString(), "0");
var ambiguousVolume = sharedClaims.UnlinkedVolumes().Single();
Check("shared volume is ambiguous", ambiguousVolume.AssociationStatus, StorageAssociationStatus.Ambiguous);
Check("ambiguous volume retains both claimant numbers", string.Join(",", ambiguousVolume.AssociatedDiskNumbers), "0,1");

var conflictingClaims = new PhysicalStorageVolumeAssociations();
conflictingClaims.AddUnassociated(
    "conflicting-volume",
    new PhysicalDiskVolumeSnapshot { DriveLetter = "C:", CapacityBytes = 100 });
CheckFalse(
    "conflicting volume metadata is reported",
    conflictingClaims.AddClaim(
        "conflicting-volume",
        new PhysicalDiskVolumeSnapshot { DriveLetter = "D:", CapacityBytes = 200 },
        0));
Check("conflicting volume cannot be linked", conflictingClaims.LinkedVolumesFor(0).Length.ToString(), "0");
var conflictedVolume = conflictingClaims.UnlinkedVolumes().Single();
Check("conflicted volume is unassociated", conflictedVolume.AssociationStatus, StorageAssociationStatus.Unassociated);
Check("conflicted volume does not retain a false disk claim", conflictedVolume.AssociatedDiskNumbers.Length.ToString(), "0");
Check(
    "conflicting volume metadata makes the collection partial",
    StorageCollectionRules.CompleteOrPartial(["volume-identity-conflict"]),
    StorageCollectionStatus.Partial);
Check(
    "missing stable volume identity makes the collection partial",
    StorageCollectionRules.CompleteOrPartial(["volume-identity-missing"]),
    StorageCollectionStatus.Partial);

// --- Physical identity is merged only on unique exact UniqueId matches -------
PhysicalDiskSnapshot OsDisk(double totalSpaceGb = 238.47, int diskNumber = 0) => new()
{
    Type = PhysicalStorageClassifier.Unknown,
    DiskNumber = diskNumber,
    TotalSpaceGb = totalSpaceGb,
    CapacitySource = StorageCapacitySource.OsDisk,
    AssociationStatus = StorageAssociationStatus.Associated,
    Volumes = [new PhysicalDiskVolumeSnapshot { DriveLetter = $"D{diskNumber}:" }],
};

PhysicalDiskSnapshot PhysicalDevice(string model, string busType, long? capacity = 256_060_514_304) => new()
{
    Type = PhysicalStorageClassifier.TypeSsd,
    BusType = busType,
    StorageInterface = PhysicalStorageClassifier.StorageInterface(busType, null),
    Model = model,
    SerialNumber = $"{model}-SERIAL",
    PhysicalCapacityBytes = capacity,
    CapacitySource = capacity is null ? StorageCapacitySource.Unknown : StorageCapacitySource.PhysicalDevice,
    AssociationStatus = StorageAssociationStatus.Unassociated,
};

var singleDiskMatch = StorageCollectionRules.MergeByUniqueId(
    [new DiskIdentityEvidence("disk-unique", OsDisk())],
    [new DiskIdentityEvidence("disk-unique", PhysicalDevice("SanDisk", "17"))]);
Check("one OS disk and physical device produce one row", singleDiskMatch.Length.ToString(), "1");
Check("exact UniqueId match brings the physical model", singleDiskMatch[0].Model ?? "null", "SanDisk");
Check("exact UniqueId match preserves OS disk number", singleDiskMatch[0].DiskNumber?.ToString() ?? "null", "0");
Check("exact UniqueId match retains OS-linked volumes", singleDiskMatch[0].Volumes.Length.ToString(), "1");
Check("merged row keeps confirmed physical provenance", singleDiskMatch[0].CapacitySource, StorageCapacitySource.PhysicalDevice);

var matchedVirtualDisk = StorageCollectionRules.MergeByUniqueId(
    [new DiskIdentityEvidence("virtual-id", OsDisk())],
    [new DiskIdentityEvidence("virtual-id", PhysicalDevice("Virtual disk", "15", null))]);
Check(
    "exact identity match without physical capacity keeps OS provenance",
    matchedVirtualDisk.Single().CapacitySource,
    StorageCapacitySource.OsDisk);

var twoDiskMatch = StorageCollectionRules.MergeByUniqueId(
    [
        new DiskIdentityEvidence("disk-a", OsDisk(238.47, 0)),
        new DiskIdentityEvidence("disk-b", OsDisk(465.76, 1)),
    ],
    [
        new DiskIdentityEvidence("disk-b", PhysicalDevice("Device B", "11", 500_000_000_000)),
        new DiskIdentityEvidence("disk-a", PhysicalDevice("Device A", "17", 256_000_000_000)),
    ]);
Check("two physical disks remain two rows", twoDiskMatch.Length.ToString(), "2");
Check(
    "two disks match by their identities rather than enumeration order",
    string.Join(",", twoDiskMatch.OrderBy(disk => disk.DiskNumber).Select(disk => disk.Model)),
    "Device A,Device B");

void CheckUnmatched(string name, string? osUniqueId, string? physicalUniqueId, string busType, bool sameCapacity = false)
{
    var os = OsDisk();
    var physical = PhysicalDevice("Physical Model", busType);
    if (sameCapacity) physical = physical with { TotalSpaceGb = os.TotalSpaceGb };
    var combined = StorageCollectionRules.MergeByUniqueId(
        [new DiskIdentityEvidence(osUniqueId, os)],
        [new DiskIdentityEvidence(physicalUniqueId, physical)]);
    Check($"{name}: unproven rows are retained separately", combined.Length.ToString(), "2");
    Check($"{name}: OS row never inherits physical model", combined[0].Model ?? "null", "null");
    Check($"{name}: physical row remains present", combined[1].Model ?? "null", "Physical Model");
}

CheckUnmatched("same capacity", "os-a", "physical-b", "11", sameCapacity: true);
CheckUnmatched("case-different opaque UniqueIds", "disk-id", "DISK-ID", "11");
CheckUnmatched("RAID", "raid-volume", "raid-member", "8");
CheckUnmatched("virtual disk", "virtual-volume", "physical-member", "15");
CheckUnmatched("USB disk", "usb-os-disk", "usb-physical-disk", "7");
CheckUnmatched("missing identifiers", null, null, "11");

var duplicatePhysicalIds = StorageCollectionRules.MergeByUniqueId(
    [new DiskIdentityEvidence("shared-id", OsDisk())],
    [
        new DiskIdentityEvidence("shared-id", PhysicalDevice("Physical A", "11")),
        new DiskIdentityEvidence("shared-id", PhysicalDevice("Physical B", "11")),
    ]);
Check("duplicate physical UniqueIds are ambiguous, not merged", duplicatePhysicalIds.Length.ToString(), "3");
Check("ambiguous physical mapping does not copy identity", duplicatePhysicalIds[0].Model ?? "null", "null");

var duplicateOsIds = StorageCollectionRules.MergeByUniqueId(
    [
        new DiskIdentityEvidence("shared-id", OsDisk(238.47, 0)),
        new DiskIdentityEvidence("shared-id", OsDisk(465.76, 1)),
    ],
    [new DiskIdentityEvidence("shared-id", PhysicalDevice("Physical A", "11"))]);
Check("duplicate OS UniqueIds are ambiguous, not merged", duplicateOsIds.Length.ToString(), "3");

// --- Agent update checks are automatic and phase-staggered per device -------
var checkInterval = TimeSpan.FromHours(1);
var now = new DateTime(2027, 1, 1, 12, 0, 0, DateTimeKind.Utc);
var firstAgentCheck = AgentUpdateScheduleRules.NextCheckUtc(now, "DEVICE-A", checkInterval);
CheckTrue("scheduled update check is in the future", firstAgentCheck > now);
CheckTrue("scheduled update check occurs within one interval", firstAgentCheck <= now + checkInterval);
Check(
    "device keeps a stable hourly check phase",
    AgentUpdateScheduleRules.NextCheckUtc(firstAgentCheck, "DEVICE-A", checkInterval).ToString("O"),
    firstAgentCheck.Add(checkInterval).ToString("O"));
CheckFalse(
    "different devices normally receive different hourly phases",
    AgentUpdateScheduleRules.NextCheckUtc(now, "DEVICE-A", checkInterval) ==
        AgentUpdateScheduleRules.NextCheckUtc(now, "DEVICE-B", checkInterval));

Console.WriteLine($"Storage rule checks: {checks - failures.Count}/{checks} passed.");
if (failures.Count > 0)
{
    foreach (var failure in failures) Console.WriteLine($"FAIL {failure}");
    Environment.ExitCode = 1;
}
