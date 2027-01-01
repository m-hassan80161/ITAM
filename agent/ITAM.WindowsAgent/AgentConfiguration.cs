using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;

namespace ITAM.WindowsAgent;

public sealed record AgentUpdateMarker(string Version, DateTime StartedAtUtc);

public sealed record AgentUpdateFailure(string Version, DateTime FailedAtUtc);

/// <summary>
/// Local Agent state: registry configuration, DPAPI-protected credential storage,
/// update bookkeeping and server-address migration.
///
/// Security notes:
/// - The long-term credential is DPAPI-protected with <see cref="DataProtectionScope.CurrentUser"/>.
///   The service runs as LocalSystem, so the DPAPI master key belongs to the SYSTEM
///   profile and only SYSTEM can decrypt the blob. `LocalMachine` scope was rejected on
///   purpose: any interactive user on the device could then decrypt it.
/// - The storage directory is ACL-restricted to SYSTEM + Administrators. The registry
///   key is restricted the same way, with read-only access kept for Users because the
///   tray app displays the configured server address.
/// </summary>
public sealed class AgentConfiguration
{
    private const string RegistryPath = @"SOFTWARE\ITAM\WindowsAgent";
    private const string DataDirectory = @"ITAM\WindowsAgent";
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("ITAM.WindowsAgent.v1");
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public string InstallId => ReadOrCreateInstallId();

    public string StorageDirectory =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), DataDirectory);

    private string SecretPath => Path.Combine(StorageDirectory, "credential.bin");
    private string PendingSecretPath => Path.Combine(StorageDirectory, "credential.bin.next");
    private string UpdateMarkerPath => Path.Combine(StorageDirectory, "update-state.json");
    private string UpdateFailurePath => Path.Combine(StorageDirectory, "update-failure.json");

    public Uri ServerBaseUri
    {
        get
        {
            using var key = Registry.LocalMachine.OpenSubKey(RegistryPath);
            var value = key?.GetValue("ServerUrl") as string;
            if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
                (uri.Scheme != Uri.UriSchemeHttps &&
                 !(uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback)) ||
                !string.IsNullOrEmpty(uri.Query) ||
                !string.IsNullOrEmpty(uri.Fragment))
            {
                throw new InvalidOperationException("The agent server URL must use HTTPS.");
            }
            return new Uri(uri, uri.AbsoluteUri.EndsWith('/') ? uri.AbsoluteUri : uri.AbsoluteUri + "/");
        }
    }

    /// <summary>Configured server origin (scheme + host + port) without a trailing slash.</summary>
    public string ServerOrigin => ServerBaseUri.GetLeftPart(UriPartial.Authority);

    /// <summary>
    /// Removes an enrollment token left behind by an earlier Agent version.
    ///
    /// Enrollment is automatic now (no tokens), so the value is obsolete. It is
    /// deleted instead of ignored because HKLM\SOFTWARE\ITAM\WindowsAgent grants
    /// ordinary users read access (the tray app shows the server address), and an
    /// old un-consumed token must not stay readable there.
    /// </summary>
    public void RemoveLegacyEnrollmentToken()
    {
        using var key = Registry.LocalMachine.OpenSubKey(RegistryPath, writable: true);
        key?.DeleteValue("EnrollmentToken", throwOnMissingValue: false);
    }

    public string? ReadSecret()
    {
        if (!File.Exists(SecretPath)) return null;
        return Unprotect(File.ReadAllBytes(SecretPath));
    }

    /// <summary>Reads a rotation credential that has been written but not activated yet.</summary>
    public string? ReadPendingSecret()
    {
        if (!File.Exists(PendingSecretPath)) return null;
        try
        {
            return Unprotect(File.ReadAllBytes(PendingSecretPath));
        }
        catch (CryptographicException)
        {
            // An undecryptable staged blob is useless; drop it so the Agent keeps
            // using its active credential instead of failing forever.
            DeletePendingSecret();
            return null;
        }
    }

    public void DeleteSecret()
    {
        if (File.Exists(SecretPath)) File.Delete(SecretPath);
    }

    public void SaveSecret(string secret)
    {
        Directory.CreateDirectory(StorageDirectory);
        WriteProtected(SecretPath, secret);
        DeletePendingSecret();
        RemoveLegacyEnrollmentToken();
    }

    /// <summary>
    /// Stages a rotation credential. It is only promoted after the server confirms
    /// the swap, so a crash never loses the working credential before the new one
    /// has been accepted.
    /// </summary>
    public void SavePendingSecret(string secret)
    {
        Directory.CreateDirectory(StorageDirectory);
        WriteProtected(PendingSecretPath, secret);
    }

    public void CommitPendingSecret()
    {
        if (!File.Exists(PendingSecretPath)) return;
        File.Move(PendingSecretPath, SecretPath, overwrite: true);
    }

    public void DeletePendingSecret()
    {
        if (File.Exists(PendingSecretPath)) File.Delete(PendingSecretPath);
    }

    /// <summary>
    /// Applies an administrator-requested server address while remembering the
    /// previous origin, so an unreachable address can be reverted without
    /// reinstalling the Agent.
    /// </summary>
    public void ApplyServerUrl(string serverUrl)
    {
        using var key = Registry.LocalMachine.CreateSubKey(RegistryPath, writable: true)
            ?? throw new InvalidOperationException("The Agent configuration registry key is not writable.");
        var current = key.GetValue("ServerUrl") as string;
        if (!string.IsNullOrWhiteSpace(current) &&
            !string.Equals(current.TrimEnd('/'), serverUrl.TrimEnd('/'), StringComparison.OrdinalIgnoreCase))
        {
            key.SetValue("ServerUrlPrevious", current, RegistryValueKind.String);
        }
        key.SetValue("ServerUrl", serverUrl, RegistryValueKind.String);
    }

    /// <summary>Restores the previous server origin and remembers the rejected one.</summary>
    public string? RevertServerUrl()
    {
        using var key = Registry.LocalMachine.OpenSubKey(RegistryPath, writable: true);
        if (key is null) return null;
        var previous = key.GetValue("ServerUrlPrevious") as string;
        if (string.IsNullOrWhiteSpace(previous)) return null;
        var current = key.GetValue("ServerUrl") as string;
        key.SetValue("ServerUrlRejected", current ?? string.Empty, RegistryValueKind.String);
        key.SetValue("ServerUrl", previous, RegistryValueKind.String);
        key.DeleteValue("ServerUrlPrevious", throwOnMissingValue: false);
        return previous;
    }

    public string? ReadRejectedServerUrl()
    {
        using var key = Registry.LocalMachine.OpenSubKey(RegistryPath);
        var value = key?.GetValue("ServerUrlRejected") as string;
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    public void ClearRejectedServerUrl()
    {
        using var key = Registry.LocalMachine.OpenSubKey(RegistryPath, writable: true);
        key?.DeleteValue("ServerUrlRejected", throwOnMissingValue: false);
    }

    public string GetReleasePublicKey()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "agent-update-public.pem");
        return File.ReadAllText(path);
    }

    public void WriteUpdateMarker(string version)
    {
        Directory.CreateDirectory(StorageDirectory);
        WriteAtomic(
            UpdateMarkerPath,
            JsonSerializer.SerializeToUtf8Bytes(new AgentUpdateMarker(version, DateTime.UtcNow), JsonOptions));
    }

    public AgentUpdateMarker? ReadUpdateMarker()
    {
        if (!File.Exists(UpdateMarkerPath)) return null;
        try
        {
            return JsonSerializer.Deserialize<AgentUpdateMarker>(File.ReadAllBytes(UpdateMarkerPath), JsonOptions);
        }
        catch (JsonException)
        {
            DeleteUpdateMarker();
            return null;
        }
    }

    public void DeleteUpdateMarker()
    {
        if (File.Exists(UpdateMarkerPath)) File.Delete(UpdateMarkerPath);
    }

    /// <summary>Remembers a failed update so the same package is not retried in a loop.</summary>
    public void RecordUpdateFailure(string version)
    {
        Directory.CreateDirectory(StorageDirectory);
        WriteAtomic(
            UpdateFailurePath,
            JsonSerializer.SerializeToUtf8Bytes(new AgentUpdateFailure(version, DateTime.UtcNow), JsonOptions));
    }

    public AgentUpdateFailure? ReadUpdateFailure()
    {
        if (!File.Exists(UpdateFailurePath)) return null;
        try
        {
            return JsonSerializer.Deserialize<AgentUpdateFailure>(File.ReadAllBytes(UpdateFailurePath), JsonOptions);
        }
        catch (JsonException)
        {
            ClearUpdateFailure();
            return null;
        }
    }

    public void ClearUpdateFailure()
    {
        if (File.Exists(UpdateFailurePath)) File.Delete(UpdateFailurePath);
    }

    /// <summary>
    /// Restricts the local state directory to SYSTEM and Administrators, the
    /// configuration registry key to SYSTEM/Administrators (read-only for Users),
    /// and the installed binaries to SYSTEM/Administrators with read+execute for
    /// Users. Best effort: a failure here must never stop inventory collection,
    /// and the same hardening is applied again by <see cref="AgentServiceProtection"/>.
    /// </summary>
    public void HardenStorage()
    {
        HardenDirectory();
        HardenRegistryKey();
        RemoveLegacyEnrollmentToken();
    }

    private void HardenDirectory()
    {
        try
        {
            var directory = Directory.CreateDirectory(StorageDirectory);
            var security = directory.GetAccessControl();
            security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
            foreach (var rule in security
                .GetAccessRules(true, false, typeof(SecurityIdentifier))
                .Cast<FileSystemAccessRule>())
            {
                security.RemoveAccessRule(rule);
            }
            const InheritanceFlags inherit = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
            security.AddAccessRule(new FileSystemAccessRule(
                new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
                FileSystemRights.FullControl,
                inherit,
                PropagationFlags.None,
                AccessControlType.Allow));
            security.AddAccessRule(new FileSystemAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null),
                FileSystemRights.FullControl,
                inherit,
                PropagationFlags.None,
                AccessControlType.Allow));
            directory.SetAccessControl(security);
        }
        catch (Exception exception) when (IsPermissionException(exception))
        {
            // Keep running with the previous ACLs.
        }
    }

    private void HardenRegistryKey()
    {
        try
        {
            using var key = Registry.LocalMachine.OpenSubKey(
                RegistryPath,
                RegistryKeyPermissionCheck.ReadWriteSubTree,
                RegistryRights.ChangePermissions | RegistryRights.ReadPermissions);
            if (key is null) return;
            var security = key.GetAccessControl();
            security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
            foreach (var rule in security
                .GetAccessRules(true, false, typeof(SecurityIdentifier))
                .Cast<RegistryAccessRule>())
            {
                security.RemoveAccessRule(rule);
            }
            security.AddAccessRule(new RegistryAccessRule(
                new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
                RegistryRights.FullControl,
                InheritanceFlags.ContainerInherit,
                PropagationFlags.None,
                AccessControlType.Allow));
            security.AddAccessRule(new RegistryAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null),
                RegistryRights.FullControl,
                InheritanceFlags.ContainerInherit,
                PropagationFlags.None,
                AccessControlType.Allow));
            // The tray app (interactive user) only reads ServerUrl and status values.
            const RegistryRights userRights =
                RegistryRights.ReadKey | RegistryRights.EnumerateSubKeys | RegistryRights.Notify;
            security.AddAccessRule(new RegistryAccessRule(
                new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null),
                userRights,
                InheritanceFlags.ContainerInherit,
                PropagationFlags.None,
                AccessControlType.Allow));
            key.SetAccessControl(security);
        }
        catch (Exception exception) when (IsPermissionException(exception))
        {
            // Best effort only.
        }
    }

    private static bool IsPermissionException(Exception exception) =>
        exception is UnauthorizedAccessException or
            System.Security.SecurityException or
            IOException or
            PlatformNotSupportedException or
            InvalidOperationException;

    private static string Unprotect(byte[] encrypted) =>
        Encoding.UTF8.GetString(ProtectedData.Unprotect(encrypted, Entropy, DataProtectionScope.CurrentUser));

    private static void WriteProtected(string path, string value)
    {
        var encrypted = ProtectedData.Protect(Encoding.UTF8.GetBytes(value), Entropy, DataProtectionScope.CurrentUser);
        WriteAtomic(path, encrypted);
    }

    /// <summary>Writes a file through a temporary sibling so a crash never leaves a partial secret.</summary>
    private static void WriteAtomic(string path, byte[] content)
    {
        var temporaryPath = path + ".tmp";
        using (var stream = new FileStream(temporaryPath, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            stream.Write(content, 0, content.Length);
            stream.Flush(flushToDisk: true);
        }
        File.Move(temporaryPath, path, overwrite: true);
        File.SetAttributes(path, FileAttributes.Hidden);
    }

    private static string ReadOrCreateInstallId()
    {
        var directory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            DataDirectory);
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, "install-id");
        if (File.Exists(path))
        {
            var saved = File.ReadAllText(path).Trim();
            if (Guid.TryParse(saved, out _))
            {
                using var existingKey = Registry.LocalMachine.CreateSubKey(RegistryPath, writable: true);
                existingKey?.SetValue("InstallId", saved, RegistryValueKind.String);
                return saved;
            }
        }

        var installId = Guid.NewGuid().ToString();
        File.WriteAllText(path, installId, Encoding.ASCII);
        File.SetAttributes(path, FileAttributes.Hidden);
        using (var key = Registry.LocalMachine.CreateSubKey(RegistryPath, writable: true))
            key?.SetValue("InstallId", installId, RegistryValueKind.String);
        return installId;
    }
}
