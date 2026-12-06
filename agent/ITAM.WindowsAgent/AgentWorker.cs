using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ITAM.WindowsAgent;

public sealed class AgentWorker(
    IHttpClientFactory httpClientFactory,
    AgentConfiguration configuration,
    DeviceInventoryCollector inventoryCollector,
    SemaphoreSlim updateCheckRequested,
    ILogger<AgentWorker> logger) : BackgroundService
{
    private static readonly TimeSpan HeartbeatInterval = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan UpdateCheckInterval = TimeSpan.FromHours(1);
    private static readonly TimeSpan UpdateRolloutWindow = TimeSpan.FromHours(1);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private string? _secret;
    private DateTime _nextUpdateCheck = DateTime.MinValue;
    private string? _updateTargetVersion;
    private string? _scheduledUpdateVersion;
    private DateTime? _scheduledUpdateAtUtc;
    private readonly SemaphoreSlim _updateCheckLock = new(1, 1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        configuration.RemoveLegacyEnrollmentToken();
        logger.LogInformation("ITAM Windows Agent service started.");
        using var timer = new PeriodicTimer(HeartbeatInterval);
        try
        {
            await SendHeartbeatAsync(stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            return;
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Agent startup heartbeat failed; the agent will retry.");
        }

        try
        {
            await CheckForUpdateSafelyAsync(stoppingToken);
            await ProcessScheduledUpdateSafelyAsync(stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            return;
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Agent startup update check failed; the agent will retry.");
        }
        finally
        {
            _nextUpdateCheck = string.IsNullOrEmpty(_secret)
                ? DateTime.MinValue
                : DateTime.UtcNow + UpdateCheckInterval;
        }

        var tickTask = timer.WaitForNextTickAsync(stoppingToken).AsTask();
        var updateRequestTask = updateCheckRequested.WaitAsync(stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            bool requestedManually;
            try
            {
                var completedTask = await Task.WhenAny(tickTask, updateRequestTask);
                requestedManually = completedTask == updateRequestTask;
                if (requestedManually)
                {
                    await updateRequestTask;
                    updateRequestTask = updateCheckRequested.WaitAsync(stoppingToken);
                }
                else
                {
                    if (!await tickTask) break;
                    tickTask = timer.WaitForNextTickAsync(stoppingToken).AsTask();
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }

            try
            {
                if (!requestedManually) await SendHeartbeatAsync(stoppingToken);
                await ProcessScheduledUpdateSafelyAsync(stoppingToken);
                if (requestedManually || DateTime.UtcNow >= _nextUpdateCheck)
                {
                    await CheckForUpdateSafelyAsync(stoppingToken);
                    _nextUpdateCheck = string.IsNullOrEmpty(_secret)
                        ? DateTime.MinValue
                        : DateTime.UtcNow + UpdateCheckInterval;
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                logger.LogWarning(exception, "Agent cycle failed; the agent will retry.");
            }
        }
        logger.LogInformation("ITAM Windows Agent service stopped.");
    }

    private async Task CheckForUpdateSafelyAsync(CancellationToken cancellationToken)
    {
        await _updateCheckLock.WaitAsync(cancellationToken);
        try
        {
            await CheckForUpdateAsync(cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            await ReportUpdateStatusAsync("FAILED", _updateTargetVersion, exception.Message, cancellationToken);
            _updateTargetVersion = null;
            throw;
        }
        finally
        {
            _updateCheckLock.Release();
        }
    }

    private async Task SendHeartbeatAsync(CancellationToken cancellationToken)
    {
        _secret ??= configuration.ReadSecret();
        if (string.IsNullOrEmpty(_secret))
        {
            await EnrollAsync(cancellationToken);
            return;
        }

        var identity = inventoryCollector.CollectIdentity(AgentVersion);
        using var client = CreateClient(_secret);
        using var response = await client.PostAsJsonAsync(
            Endpoint("heartbeat"),
            new
            {
                computerName = identity.ComputerName,
                loggedInUser = identity.LoggedInUser,
                domain = identity.Domain,
                osName = identity.OsName,
                osVersion = identity.OsVersion,
                agentVersion = identity.AgentVersion,
                macAddresses = identity.MacAddresses,
                ipAddresses = identity.IpAddresses,
            },
            JsonOptions,
            cancellationToken);
        if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
        {
            logger.LogInformation("The configured server does not recognize this Agent credential; enrolling this installation.");
            configuration.DeleteSecret();
            _secret = null;
            await EnrollAsync(cancellationToken);
            return;
        }
        response.EnsureSuccessStatusCode();
        var heartbeatResult = await response.Content.ReadFromJsonAsync<HeartbeatResponse>(
            JsonOptions,
            cancellationToken);
        if (heartbeatResult?.UpdateRequest?.Version is { } approvedVersion &&
            IsNewerVersion(approvedVersion, AgentVersion))
        {
            _updateTargetVersion = approvedVersion;
            _scheduledUpdateVersion = approvedVersion;
            _scheduledUpdateAtUtc = DateTime.UtcNow;
        }
        if (heartbeatResult?.ScanRequest == true)
        {
            try
            {
                await SendInventoryScanAsync(cancellationToken);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception exception)
            {
                try
                {
                    await ReportInventoryScanFailureAsync(exception.Message, cancellationToken);
                }
                catch (Exception reportException)
                {
                    logger.LogWarning(reportException, "Could not report the failed inventory scan.");
                }
                throw;
            }
        }
        logger.LogDebug("Inventory heartbeat sent for {ComputerName}.", identity.ComputerName);
    }

    private async Task SendInventoryScanAsync(CancellationToken cancellationToken)
    {
        var inventory = inventoryCollector.CollectInventory(AgentVersion);
        var identity = inventory.Identity;
        using var client = CreateClient(_secret!);
        using var response = await client.PostAsJsonAsync(
            Endpoint("inventory-scan"),
            new
            {
                computerName = identity.ComputerName,
                loggedInUser = identity.LoggedInUser,
                domain = identity.Domain,
                osName = identity.OsName,
                osVersion = identity.OsVersion,
                agentVersion = identity.AgentVersion,
                macAddresses = identity.MacAddresses,
                ipAddresses = identity.IpAddresses,
                snapshot = inventory.Snapshot,
            },
            JsonOptions,
            cancellationToken);
        response.EnsureSuccessStatusCode();
        logger.LogInformation("On-demand inventory scan submitted for {ComputerName}.", identity.ComputerName);
    }

    private async Task ReportInventoryScanFailureAsync(
        string message,
        CancellationToken cancellationToken)
    {
        using var client = CreateClient(_secret!);
        using var response = await client.PostAsJsonAsync(
            Endpoint("inventory-scan/failure"),
            new { message },
            JsonOptions,
            cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    private async Task EnrollAsync(CancellationToken cancellationToken)
    {
        var inventory = inventoryCollector.CollectInventory(AgentVersion);
        var identity = inventory.Identity;
        using var client = httpClientFactory.CreateClient("itam-agent");
        using var response = await client.PostAsJsonAsync(
            Endpoint("enroll"),
            new
            {
                installId = configuration.InstallId,
                computerName = identity.ComputerName,
                loggedInUser = identity.LoggedInUser,
                domain = identity.Domain,
                osName = identity.OsName,
                osVersion = identity.OsVersion,
                agentVersion = identity.AgentVersion,
                macAddresses = identity.MacAddresses,
                ipAddresses = identity.IpAddresses,
                snapshot = inventory.Snapshot,
            },
            JsonOptions,
            cancellationToken);
        response.EnsureSuccessStatusCode();
        var enrollment = await response.Content.ReadFromJsonAsync<EnrollmentResponse>(JsonOptions, cancellationToken)
            ?? throw new InvalidOperationException("Enrollment response was empty.");
        configuration.SaveSecret(enrollment.Secret);
        _secret = enrollment.Secret;
        logger.LogInformation("Agent enrollment completed for {ComputerName}.", identity.ComputerName);
    }

    private async Task CheckForUpdateAsync(CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(_secret)) return;
        using var client = CreateClient(_secret);
        using var response = await client.GetAsync(Endpoint("releases/latest"), cancellationToken);
        response.EnsureSuccessStatusCode();
        var release = await response.Content.ReadFromJsonAsync<ReleaseResponse>(JsonOptions, cancellationToken);
        if (release?.UpdateStatus == "INSTALLING")
        {
            _updateTargetVersion = release.TargetVersion;
            return;
        }
        if (release?.UpdateStatus == "WAITING") return;
        if (release?.Version is null || !IsNewerVersion(release.Version, AgentVersion))
        {
            _scheduledUpdateVersion = null;
            _scheduledUpdateAtUtc = null;
            await ReportUpdateStatusAsync(
                "CURRENT",
                release?.Version,
                release?.Version is null ? "No applicable update is available." : $"Already running version {AgentVersion}.",
                cancellationToken);
            return;
        }

        if (_scheduledUpdateVersion == release.Version) return;

        _updateTargetVersion = release.Version;
        var delay = TimeSpan.FromSeconds(Random.Shared.Next(
            0,
            (int)UpdateRolloutWindow.TotalSeconds + 1));
        _scheduledUpdateVersion = release.Version;
        _scheduledUpdateAtUtc = DateTime.UtcNow + delay;
        var delayMinutes = (int)Math.Ceiling(delay.TotalMinutes);
        var scheduleMessage = delay == TimeSpan.Zero
            ? "A new Agent version is available and will start immediately."
            : $"A new Agent version is available; its download is staggered by up to one hour (scheduled in {delayMinutes} minutes).";
        logger.LogInformation(
            "Scheduled Agent update {Version} to start in {DelayMinutes} minutes.",
            release.Version,
            delayMinutes);
        await ReportUpdateStatusAsync("AVAILABLE", release.Version, scheduleMessage, cancellationToken);
    }

    private async Task ProcessScheduledUpdateSafelyAsync(CancellationToken cancellationToken)
    {
        var version = _scheduledUpdateVersion;
        if (version is null || _scheduledUpdateAtUtc is not DateTime scheduledAt ||
            DateTime.UtcNow < scheduledAt)
        {
            return;
        }

        await _updateCheckLock.WaitAsync(cancellationToken);
        try
        {
            if (_scheduledUpdateVersion != version ||
                _scheduledUpdateAtUtc is not DateTime currentSchedule ||
                DateTime.UtcNow < currentSchedule)
            {
                return;
            }

            _scheduledUpdateVersion = null;
            _scheduledUpdateAtUtc = null;
            await InstallUpdateAsync(version, cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            await ReportUpdateStatusAsync("FAILED", version, exception.Message, cancellationToken);
            _updateTargetVersion = null;
            throw;
        }
        finally
        {
            _updateCheckLock.Release();
        }
    }

    private async Task InstallUpdateAsync(string version, CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(_secret)) return;
        _updateTargetVersion = version;
        using var client = CreateClient(_secret);
        await ReportUpdateStatusAsync("DOWNLOADING", version, "Downloading the MSI package.", cancellationToken);
        using var packageResponse = await client.GetAsync(
            Endpoint($"releases/{Uri.EscapeDataString(version)}/package"),
            HttpCompletionOption.ResponseHeadersRead,
            cancellationToken);
        packageResponse.EnsureSuccessStatusCode();
        var expectedHash = packageResponse.Headers.GetValues("X-Agent-SHA256").Single();
        var signature = Convert.FromBase64String(packageResponse.Headers.GetValues("X-Agent-Signature").Single());
        var packageBytes = await packageResponse.Content.ReadAsByteArrayAsync(cancellationToken);
        await ReportUpdateStatusAsync("VERIFYING", version, "Verifying package hash and signature.", cancellationToken);
        var actualHash = Convert.ToHexString(SHA256.HashData(packageBytes)).ToLowerInvariant();
        if (!CryptographicOperations.FixedTimeEquals(
                Convert.FromHexString(expectedHash),
                Convert.FromHexString(actualHash)))
        {
            throw new CryptographicException("Downloaded MSI SHA-256 does not match the published release.");
        }

        using var rsa = RSA.Create();
        rsa.ImportFromPem(configuration.GetReleasePublicKey());
        if (!rsa.VerifyData(packageBytes, signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))
        {
            throw new CryptographicException("Downloaded MSI failed RSA signature verification.");
        }

        var directory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            @"ITAM\WindowsAgent\updates");
        Directory.CreateDirectory(directory);
        var packagePath = Path.Combine(directory, $"ITAM-WindowsAgent-{version}.msi");
        await File.WriteAllBytesAsync(packagePath, packageBytes, cancellationToken);

        var installer = new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "msiexec.exe"),
            UseShellExecute = false,
            CreateNoWindow = true,
        };
        installer.ArgumentList.Add("/i");
        installer.ArgumentList.Add(packagePath);
        installer.ArgumentList.Add("/qn");
        installer.ArgumentList.Add("/norestart");
        installer.ArgumentList.Add("/l*v");
        installer.ArgumentList.Add(Path.Combine(directory, $"install-{version}.log"));

        await ReportUpdateStatusAsync("INSTALLING", version, "Verified package; Windows Installer is starting.", cancellationToken);
        if (Process.Start(installer) is null)
        {
            throw new InvalidOperationException("Windows Installer could not be started.");
        }
        logger.LogInformation("Verified update {Version}; Windows Installer was started.", version);
        Environment.Exit(0);
    }

    private async Task ReportUpdateStatusAsync(
        string status,
        string? targetVersion,
        string? message,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(_secret)) return;
        try
        {
            using var client = CreateClient(_secret);
            using var response = await client.PostAsJsonAsync(
                Endpoint("update-status"),
                new { status, targetVersion, message },
                JsonOptions,
                cancellationToken);
            response.EnsureSuccessStatusCode();
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not report Agent update status {Status}.", status);
        }
    }

    private HttpClient CreateClient(string secret)
    {
        var client = httpClientFactory.CreateClient("itam-agent");
        client.Timeout = TimeSpan.FromSeconds(30);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        return client;
    }

    private Uri Endpoint(string path) =>
        new(configuration.ServerBaseUri, $"api/v1/windows-agent/{path}");

    private static bool IsNewerVersion(string candidate, string current)
    {
        var candidateCore = candidate.Split('-', 2)[0];
        var currentCore = current.Split('-', 2)[0];
        return Version.TryParse(candidateCore, out var candidateVersion) &&
            Version.TryParse(currentCore, out var currentVersion) &&
            candidateVersion > currentVersion;
    }

    private static string AgentVersion =>
        typeof(AgentWorker).Assembly.GetName().Version?.ToString(3) ?? "1.0.0";

    private sealed record EnrollmentResponse(string AgentId, string Secret);
    private sealed record HeartbeatResponse(UpdateRequest? UpdateRequest, bool ScanRequest);
    private sealed record UpdateRequest(string Version);
    private sealed record ReleaseResponse(string? Version, string? UpdateStatus, string? TargetVersion);
}
