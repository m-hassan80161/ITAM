using System.Diagnostics;
using System.Net;
using System.Reflection;
using Microsoft.Win32;

namespace ITAM.WindowsAgent.Tray;

internal sealed record ServerConnection(bool IsReachable, string Message);

internal static class AgentDiagnostics
{
    public static string ReadInstalledAgentVersion()
    {
        try
        {
            using var serviceKey = Registry.LocalMachine.OpenSubKey(
                @"SYSTEM\CurrentControlSet\Services\ITAM Windows Agent");
            var imagePath = serviceKey?.GetValue("ImagePath") as string;
            if (string.IsNullOrWhiteSpace(imagePath))
            {
                return "Not available";
            }

            var executablePath = ResolveExecutablePath(Environment.ExpandEnvironmentVariables(imagePath));
            if (string.IsNullOrWhiteSpace(executablePath))
            {
                return "Not available";
            }

            var assemblyPath = Path.ChangeExtension(executablePath, ".dll");
            if (File.Exists(assemblyPath))
            {
                return AssemblyName.GetAssemblyName(assemblyPath).Version?.ToString(3) ?? "Not available";
            }

            var productVersion = FileVersionInfo.GetVersionInfo(executablePath).ProductVersion;
            return string.IsNullOrWhiteSpace(productVersion)
                ? "Not available"
                : productVersion.Split('+', 2)[0];
        }
        catch (Exception exception) when (exception is
            IOException or
            UnauthorizedAccessException or
            System.Security.SecurityException or
            System.ComponentModel.Win32Exception or
            BadImageFormatException or
            ArgumentException)
        {
            return "Not available";
        }
    }

    public static async Task<ServerConnection> CheckServerAsync(string serverUrl)
    {
        if (!Uri.TryCreate(serverUrl, UriKind.Absolute, out var serverUri) ||
            (serverUri.Scheme != Uri.UriSchemeHttps &&
             !(serverUri.Scheme == Uri.UriSchemeHttp && serverUri.IsLoopback)))
        {
            return new ServerConnection(false, "The server URL is missing or unsafe.");
        }

        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
            using var response = await client.GetAsync(
                new Uri(serverUri, "api/v1/windows-agent/releases/latest"));
            if (response.IsSuccessStatusCode || response.StatusCode == HttpStatusCode.Unauthorized)
            {
                return new ServerConnection(true, "The server is reachable and its HTTPS certificate is trusted.");
            }

            return new ServerConnection(
                false,
                $"The server returned status {(int)response.StatusCode} ({response.ReasonPhrase}).");
        }
        catch (HttpRequestException exception)
        {
            return new ServerConnection(false, $"HTTPS connection or certificate validation failed: {exception.Message}");
        }
        catch (TaskCanceledException)
        {
            return new ServerConnection(false, "The connection to the server timed out.");
        }
    }

    public static string ReadLastError()
    {
        try
        {
            using var log = new EventLog("Application");
            for (var index = log.Entries.Count - 1; index >= 0; index--)
            {
                var entry = log.Entries[index];
                if (!string.Equals(entry.Source, "ITAM.WindowsAgent", StringComparison.OrdinalIgnoreCase) ||
                    entry.EntryType is not (EventLogEntryType.Error or EventLogEntryType.Warning))
                {
                    continue;
                }

                var message = entry.Message.Trim();
                message = message.Length <= 1200 ? message : message[..1200] + "…";
                return $"{entry.TimeGenerated:g} [{entry.EntryType}] {message}";
            }

            return "No errors or warnings are recorded in the Windows Application log.";
        }
        catch (Exception exception) when (exception is
            InvalidOperationException or
            System.ComponentModel.Win32Exception or
            UnauthorizedAccessException or
            System.Security.SecurityException)
        {
            return $"Could not read the error log: {exception.Message}";
        }
    }

    private static string? ResolveExecutablePath(string imagePath)
    {
        var value = imagePath.Trim();
        if (value.StartsWith('"'))
        {
            var closingQuote = value.IndexOf('"', 1);
            return closingQuote > 1 ? value[1..closingQuote] : null;
        }

        var executableExtension = value.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
        return executableExtension >= 0 ? value[..(executableExtension + 4)] : null;
    }
}
