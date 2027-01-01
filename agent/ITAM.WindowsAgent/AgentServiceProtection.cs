using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using Microsoft.Extensions.Logging;
using Microsoft.Win32.SafeHandles;

namespace ITAM.WindowsAgent;

/// <summary>
/// Hardens the Windows service object, its recovery behaviour and the installed
/// binaries against ordinary (non-administrative) users.
///
/// Design notes (see docs/ai-context/AGENT_SERVICE_PROTECTION_DESIGN.md):
/// * The service runs as LocalSystem and therefore owns WRITE_DAC on its own
///   service object, so it re-applies the DACL on every start. That makes the
///   protection self-healing: an administrator who loosens the descriptor gets it
///   tightened again on the next boot, without needing the MSI.
/// * Ordinary users keep only read-style access (query config/status, read
///   control). SERVICE_STOP, SERVICE_PAUSE_CONTINUE, SERVICE_CHANGE_CONFIG,
///   DELETE, WRITE_DAC and WRITE_OWNER are granted to SYSTEM and Administrators
///   only.
/// * Recovery actions use Windows' own failure-action mechanism: restart after
///   60 s, then restart after 300 s, and no action beyond that, with the failure
///   counter reset after one hour of healthy running. There is no tight restart
///   loop; an administrator can still stop the service deliberately.
/// * None of this can defeat a local administrator: a member of Administrators or
///   SYSTEM can always take ownership, rewrite the DACL, or stop the service. The
///   goal is to stop ordinary users, and to make tampering loud rather than silent.
/// </summary>
internal static class AgentServiceProtection
{
    private const string ServiceName = "ITAM Windows Agent";

    /// <summary>
    /// SYSTEM: full service control. Administrators: full service control
    /// (authorized maintenance). INTERACTIVE/SERVICE: query config, query status,
    /// enumerate dependents, interrogate, read control — and nothing that can stop,
    /// pause, reconfigure, re-permission or delete the service.
    ///
    /// SYSTEM keeps the full mask on purpose (not just the Windows default
    /// <c>CCLCSWRPWPDTLOCRRC</c>): the Agent installs its own updates by launching
    /// <c>msiexec /i</c> from the LocalSystem service, and a major upgrade has to
    /// stop, reconfigure and delete this service object. Without
    /// SERVICE_CHANGE_CONFIG/SERVICE_DELETE for SYSTEM that self-update path fails
    /// with access denied, which would be a real regression for exactly the accounts
    /// that are supposed to be allowed to maintain the Agent. Granting SYSTEM the
    /// full mask is not a privilege escalation: LocalSystem can already take
    /// ownership of any local object.
    /// </summary>
    private const string ServiceSddl =
        "D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)";

    private const uint ScManagerConnect = 0x0001;
    private const uint ServiceChangeConfig = 0x0002;
    private const uint WriteDac = 0x00040000;
    private const uint DaclSecurityInformation = 0x00000004;
    private const uint SddlRevision1 = 1;
    private const uint ServiceConfigFailureActions = 2;
    private const uint ServiceConfigFailureActionsFlag = 4;
    private const int ErrorAccessDenied = 5;
    private const int ErrorServiceDoesNotExist = 1060;

    private const int ScActionNone = 0;
    private const int ScActionRestart = 1;
    /// <summary>Reset the failure counter once the service has run for an hour.</summary>
    private const int FailureResetPeriodSeconds = 3600;
    private const int FirstRestartDelayMs = 60_000;
    private const int SecondRestartDelayMs = 300_000;

    /// <summary>
    /// Applies every local protection that the service can apply to itself.
    /// Never throws: a hardening failure must not take inventory collection down.
    /// Returns a short human-readable summary for the log.
    /// </summary>
    public static string Apply(ILogger logger)
    {
        var applied = new List<string>();
        if (TryApplyServiceDacl(logger)) applied.Add("serviceDacl");
        if (TryApplyRecoveryActions(logger)) applied.Add("recovery");
        if (TryHardenInstallDirectory(logger)) applied.Add("installDirectory");
        if (TryHardenProgramData(logger)) applied.Add("programData");
        return applied.Count == 0 ? "none" : string.Join(",", applied);
    }

    /// <summary>
    /// Replaces the service DACL with <see cref="ServiceSddl"/> so ordinary users
    /// cannot stop, pause, reconfigure, re-permission or delete the service.
    /// </summary>
    private static bool TryApplyServiceDacl(ILogger logger)
    {
        SafeServiceHandle? manager = null;
        SafeServiceHandle? service = null;
        IntPtr descriptor = IntPtr.Zero;
        try
        {
            manager = OpenSCManagerW(null, null, ScManagerConnect);
            if (manager.IsInvalid) return Skip(logger, "service DACL", Marshal.GetLastWin32Error());

            service = OpenServiceW(manager, ServiceName, WriteDac | ServiceChangeConfig);
            if (service.IsInvalid) return Skip(logger, "service DACL", Marshal.GetLastWin32Error());

            if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(ServiceSddl, SddlRevision1, out descriptor, out _))
            {
                logger.LogWarning(
                    "The Agent service DACL could not be built ({Error}); the previous service permissions are unchanged.",
                    Marshal.GetLastWin32Error());
                return false;
            }

            if (!SetServiceObjectSecurity(service, DaclSecurityInformation, descriptor))
            {
                logger.LogWarning(
                    "The Agent service DACL could not be applied ({Error}); the previous service permissions are unchanged.",
                    Marshal.GetLastWin32Error());
                return false;
            }

            logger.LogInformation(
                "Agent service permissions applied: ordinary users can read the service state but cannot stop, pause, reconfigure, re-permission or delete it.");
            return true;
        }
        catch (Exception exception) when (
            exception is Win32Exception or UnauthorizedAccessException or
                System.Security.SecurityException or InvalidOperationException or
                DllNotFoundException or EntryPointNotFoundException)
        {
            logger.LogWarning(exception, "The Agent service DACL could not be applied.");
            return false;
        }
        finally
        {
            if (descriptor != IntPtr.Zero) _ = LocalFree(descriptor);
            service?.Dispose();
            manager?.Dispose();
        }
    }

    /// <summary>
    /// Configures Windows service recovery: restart after 60 s, restart after
    /// 300 s, then no further action until the failure counter is reset by an hour
    /// of healthy running. This avoids an infinite tight restart loop. Non-zero
    /// exits (not only hard crashes) count as failures; a deliberate stop does not.
    /// </summary>
    private static bool TryApplyRecoveryActions(ILogger logger)
    {
        SafeServiceHandle? manager = null;
        SafeServiceHandle? service = null;
        IntPtr actionsBuffer = IntPtr.Zero;
        try
        {
            manager = OpenSCManagerW(null, null, ScManagerConnect);
            if (manager.IsInvalid) return Skip(logger, "service recovery", Marshal.GetLastWin32Error());

            service = OpenServiceW(manager, ServiceName, ServiceChangeConfig);
            if (service.IsInvalid) return Skip(logger, "service recovery", Marshal.GetLastWin32Error());

            var actions = new[]
            {
                new ServiceAction { Type = ScActionRestart, Delay = FirstRestartDelayMs },
                new ServiceAction { Type = ScActionRestart, Delay = SecondRestartDelayMs },
                new ServiceAction { Type = ScActionNone, Delay = 0 },
            };
            var actionSize = Marshal.SizeOf<ServiceAction>();
            actionsBuffer = Marshal.AllocHGlobal(actionSize * actions.Length);
            for (var index = 0; index < actions.Length; index += 1)
            {
                Marshal.StructureToPtr(actions[index], actionsBuffer + (index * actionSize), fDeleteOld: false);
            }

            var failureActions = new ServiceFailureActions
            {
                ResetPeriod = FailureResetPeriodSeconds,
                RebootMessage = null,
                Command = null,
                ActionCount = actions.Length,
                Actions = actionsBuffer,
            };

            if (!ChangeServiceConfig2W(service, ServiceConfigFailureActions, ref failureActions))
            {
                logger.LogWarning(
                    "Agent service recovery actions could not be configured ({Error}).",
                    Marshal.GetLastWin32Error());
                return false;
            }

            // Treat a non-zero service exit as a failure too, not only a hard crash.
            // A deliberate stop (services.msc, sc.exe, the authorized maintenance
            // exit) still reports success and is therefore never restarted.
            var failureActionsOnNonCrashFailures = 1;
            if (!ChangeServiceConfig2Flag(
                    service, ServiceConfigFailureActionsFlag, ref failureActionsOnNonCrashFailures))
            {
                logger.LogWarning(
                    "Agent service non-crash failure handling could not be enabled ({Error}).",
                    Marshal.GetLastWin32Error());
            }

            logger.LogInformation(
                "Agent service recovery configured: restart after 60 s and after 300 s, then stop retrying until the counter resets.");
            return true;
        }
        catch (Exception exception) when (
            exception is Win32Exception or UnauthorizedAccessException or
                System.Security.SecurityException or InvalidOperationException or
                DllNotFoundException or EntryPointNotFoundException)
        {
            logger.LogWarning(exception, "Agent service recovery actions could not be configured.");
            return false;
        }
        finally
        {
            if (actionsBuffer != IntPtr.Zero) Marshal.FreeHGlobal(actionsBuffer);
            service?.Dispose();
            manager?.Dispose();
        }
    }

    /// <summary>
    /// Installed binaries: SYSTEM and Administrators full control, Users read +
    /// execute only. This blocks DLL/EXE replacement by a non-administrator even
    /// if the Program Files inheritance were ever loosened. MSI upgrades still work
    /// because Windows Installer runs as SYSTEM.
    /// </summary>
    private static bool TryHardenInstallDirectory(ILogger logger)
    {
        var directory = AppContext.BaseDirectory;
        if (string.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory)) return false;
        return TryTightenDirectory(
            logger,
            directory.TrimEnd(Path.DirectorySeparatorChar),
            "install directory",
            includeUsersReadExecute: true);
    }

    /// <summary>
    /// %ProgramData%\ITAM\WindowsAgent holds the credential, the install id and the
    /// staged update packages. SYSTEM and Administrators only — no user access.
    /// </summary>
    private static bool TryHardenProgramData(ILogger logger)
    {
        var directory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "ITAM",
            "WindowsAgent");
        try
        {
            Directory.CreateDirectory(directory);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return false;
        }
        return TryTightenDirectory(logger, directory, "state directory", includeUsersReadExecute: false);
    }

    private static bool TryTightenDirectory(
        ILogger logger,
        string directory,
        string label,
        bool includeUsersReadExecute)
    {
        try
        {
            var info = new DirectoryInfo(directory);
            var security = info.GetAccessControl();
            security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
            foreach (var rule in security
                .GetAccessRules(includeExplicit: true, includeInherited: false, targetType: typeof(SecurityIdentifier))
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
            if (includeUsersReadExecute)
            {
                security.AddAccessRule(new FileSystemAccessRule(
                    new SecurityIdentifier(WellKnownSidType.BuiltinUsersSid, null),
                    FileSystemRights.ReadAndExecute,
                    inherit,
                    PropagationFlags.None,
                    AccessControlType.Allow));
            }

            info.SetAccessControl(security);
            logger.LogInformation(
                "Agent {Label} permissions applied (SYSTEM/Administrators full control{Users}).",
                label,
                includeUsersReadExecute ? ", Users read+execute" : ", no user access");
            return true;
        }
        catch (Exception exception) when (
            exception is UnauthorizedAccessException or System.Security.SecurityException or
                IOException or PlatformNotSupportedException or InvalidOperationException)
        {
            logger.LogWarning(exception, "Agent {Label} permissions could not be applied.", label);
            return false;
        }
    }

    private static bool Skip(ILogger logger, string what, int error)
    {
        if (error is ErrorAccessDenied or ErrorServiceDoesNotExist)
        {
            // Expected when the binary runs outside the installed service (tests,
            // diagnostics) or while the service is being upgraded.
            logger.LogDebug("Skipped {What} hardening (Win32 error {Error}).", what, error);
        }
        else
        {
            logger.LogWarning("Skipped {What} hardening (Win32 error {Error}).", what, error);
        }
        return false;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ServiceAction
    {
        public int Type;
        public int Delay;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ServiceFailureActions
    {
        public int ResetPeriod;
        [MarshalAs(UnmanagedType.LPWStr)] public string? RebootMessage;
        [MarshalAs(UnmanagedType.LPWStr)] public string? Command;
        public int ActionCount;
        public IntPtr Actions;
    }

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern SafeServiceHandle OpenSCManagerW(string? machineName, string? databaseName, uint desiredAccess);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern SafeServiceHandle OpenServiceW(SafeServiceHandle manager, string serviceName, uint desiredAccess);

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetServiceObjectSecurity(
        SafeServiceHandle service,
        uint securityInformation,
        IntPtr securityDescriptor);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ChangeServiceConfig2W(
        SafeServiceHandle service,
        uint infoLevel,
        ref ServiceFailureActions info);

    /// <summary>
    /// Same native entry point as <see cref="ChangeServiceConfig2W"/>, used for the
    /// BOOL-valued <c>SERVICE_CONFIG_FAILURE_ACTIONS_FLAG</c> information level.
    /// </summary>
    [DllImport("advapi32.dll", EntryPoint = "ChangeServiceConfig2W", SetLastError = true, CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ChangeServiceConfig2Flag(
        SafeServiceHandle service,
        uint infoLevel,
        ref int info);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(
        string stringSecurityDescriptor,
        uint stringSdRevision,
        out IntPtr securityDescriptor,
        out uint securityDescriptorSize);

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);

    /// <summary>Service/SCM handle wrapper (there is no built-in SafeServiceHandle in .NET).</summary>
    private sealed class SafeServiceHandle : SafeHandleZeroOrMinusOneIsInvalid
    {
        public SafeServiceHandle() : base(ownsHandle: true)
        {
        }

        protected override bool ReleaseHandle() => CloseServiceHandle(handle);

        [DllImport("advapi32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseServiceHandle(IntPtr serviceHandle);
    }
}
