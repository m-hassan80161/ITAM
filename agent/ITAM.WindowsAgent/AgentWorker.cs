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
    private static readonly TimeSpan MaxHeartbeatBackoff = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan UpdateCheckInterval = TimeSpan.FromHours(1);
    private static readonly TimeSpan UpdateRolloutWindow = TimeSpan.FromHours(1);
    private static readonly TimeSpan EnrollmentFailureBackoff = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan FailedUpdateRetryWindow = TimeSpan.FromHours(24);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    /// <summary>Rejections required before a credential is treated as unknown (never on the first 401).</summary>
    private const int CredentialRejectionThreshold = 3;
    /// <summary>Minimum time that must pass before the same credential is considered unknown.</summary>
    private static readonly TimeSpan CredentialRejectionWindow = TimeSpan.FromMinutes(10);
    /// <summary>Consecutive transport failures after which a migrated server address is reverted.</summary>
    private const int ServerUrlRevertThreshold = 5;

    private string? _secret;
    private DateTime _enrollmentRetryAfterUtc = DateTime.MinValue;
    private DateTime _nextHeartbeatAllowedUtc = DateTime.MinValue;
    private int _transportFailures;
    private int _credentialRejections;
    private DateTime _firstCredentialRejectionUtc = DateTime.MinValue;
    private bool _clearRejectedServerUrlAfterSuccess;
    private bool _stagedRotationChecked;
    private DateTime _nextUpdateCheck = DateTime.MinValue;
    private string? _updateTargetVersion;
    private string? _scheduledUpdateVersion;
    private DateTime? _scheduledUpdateAtUtc;
    private readonly SemaphoreSlim _updateCheckLock = new(1, 1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("ITAM Windows Agent service started.");
        configuration.HardenStorage();
        // Service DACL, recovery actions and binary/state ACLs are (re)applied by
        // the service itself on every start, so tampering does not persist.
        logger.LogInformation(
            "Local protection applied: {Protection}.",
            AgentServiceProtection.Apply(logger));

        try
        {
            await SendHeartbeatAsync(stoppingToken);
            await RecoverInterruptedUpdateAsync(stoppingToken);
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
                : AgentUpdateScheduleRules.NextCheckUtc(
                    DateTime.UtcNow,
                    Environment.MachineName,
                    UpdateCheckInterval);
        }

        using var timer = new PeriodicTimer(HeartbeatInterval);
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
                if (!requestedManually && DateTime.UtcNow >= _nextHeartbeatAllowedUtc)
                {
                    await SendHeartbeatAsync(stoppingToken);
                }
                await ProcessScheduledUpdateSafelyAsync(stoppingToken);
                if (requestedManually || DateTime.UtcNow >= _nextUpdateCheck)
                {
                    await CheckForUpdateSafelyAsync(stoppingToken);
                    _nextUpdateCheck = string.IsNullOrEmpty(_secret)
                        ? DateTime.MinValue
                        : AgentUpdateScheduleRules.NextCheckUtc(
                            DateTime.UtcNow,
                            Environment.MachineName,
                            UpdateCheckInterval);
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

    /// <summary>
    /// Sends one heartbeat and classifies the outcome:
    /// * success – counters reset, pending directives applied;
    /// * HTTP 401 – an authorization decision (revoked/disabled/invalid), handled
    ///   without destroying the local credential on the first rejection;
    /// * anything else – transient transport failure with exponential backoff.
    /// </summary>
    private async Task SendHeartbeatAsync(CancellationToken cancellationToken)
    {
        _secret ??= configuration.ReadSecret();
        if (string.IsNullOrEmpty(_secret))
        {
            await EnrollAsync(cancellationToken);
            return;
        }

        await TryFinishStagedRotationAsync(cancellationToken);

        var identity = inventoryCollector.CollectIdentity(AgentVersion);
        try
        {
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
                    physicalMacAddresses = identity.PhysicalMacAddresses,
                    biosSerial = identity.BiosSerial,
                    ipAddresses = identity.IpAddresses,
                    serverUrl = SafeServerOrigin(),
                    rejectedServerUrl = configuration.ReadRejectedServerUrl(),
                },
                JsonOptions,
                cancellationToken);

            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                await HandleCredentialRejectionAsync(response, cancellationToken);
                return;
            }
            response.EnsureSuccessStatusCode();

            var heartbeatResult = await response.Content.ReadFromJsonAsync<HeartbeatResponse>(
                JsonOptions,
                cancellationToken);
            OnHeartbeatSucceeded();
            ApplyConfigurationDirectives(heartbeatResult);
            await ProcessCredentialRotationAsync(heartbeatResult, cancellationToken);

            if (heartbeatResult?.UpdateRequest?.Version is { } approvedVersion &&
                IsNewerVersion(approvedVersion, AgentVersion))
            {
                _updateTargetVersion = approvedVersion;
                _scheduledUpdateVersion = approvedVersion;
                _scheduledUpdateAtUtc = DateTime.UtcNow;
            }
            if (heartbeatResult?.UpdateCheckRequested == true)
            {
                logger.LogInformation("An administrator requested an immediate update check.");
                _nextUpdateCheck = DateTime.MinValue;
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
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception) when (IsTransientFailure(exception))
        {
            await OnTransientFailureAsync(exception);
        }
    }

    private async Task OnTransientFailureAsync(Exception exception)
    {
        _transportFailures++;
        var backoffMinutes = Math.Min(
            MaxHeartbeatBackoff.TotalMinutes,
            Math.Pow(2, Math.Min(_transportFailures, 4)));
        _nextHeartbeatAllowedUtc = DateTime.UtcNow + TimeSpan.FromMinutes(backoffMinutes);
        logger.LogWarning(
            "The ITAM server could not be reached ({Reason}). This is a connectivity failure, not a credential problem; retrying in {Minutes:0} minute(s).",
            exception.Message,
            backoffMinutes);

        if (_transportFailures >= ServerUrlRevertThreshold)
        {
            var previous = configuration.RevertServerUrl();
            if (!string.IsNullOrEmpty(previous))
            {
                logger.LogError(
                    "The configured server address was unreachable {Attempts} times; reverting to {ServerUrl} and reporting the rejected address.",
                    _transportFailures,
                    previous);
                _clearRejectedServerUrlAfterSuccess = true;
                _transportFailures = 0;
                _nextHeartbeatAllowedUtc = DateTime.MinValue;
            }
        }
    }

    private void OnHeartbeatSucceeded()
    {
        _transportFailures = 0;
        _credentialRejections = 0;
        _firstCredentialRejectionUtc = DateTime.MinValue;
        _nextHeartbeatAllowedUtc = DateTime.MinValue;
        if (_clearRejectedServerUrlAfterSuccess)
        {
            _clearRejectedServerUrlAfterSuccess = false;
            configuration.ClearRejectedServerUrl();
        }
    }

    private static bool IsTransientFailure(Exception exception) =>
        exception is HttpRequestException or TaskCanceledException or IOException or TimeoutException;

    private string? SafeServerOrigin()
    {
        try
        {
            return configuration.ServerOrigin;
        }
        catch (InvalidOperationException)
        {
            return null;
        }
    }

    /// <summary>
    /// Applies administrator-requested configuration delivered by the heartbeat so
    /// a server-address change never requires reinstalling the Agent. Only a bare
    /// HTTPS origin is accepted; the previous origin is kept for automatic revert.
    /// </summary>
    private void ApplyConfigurationDirectives(HeartbeatResponse? heartbeat)
    {
        var pendingServerUrl = heartbeat?.PendingServerUrl?.Trim();
        if (string.IsNullOrEmpty(pendingServerUrl)) return;
        if (!Uri.TryCreate(pendingServerUrl, UriKind.Absolute, out var uri) ||
            uri.Scheme != Uri.UriSchemeHttps ||
            !string.IsNullOrEmpty(uri.AbsolutePath.Trim('/')) ||
            !string.IsNullOrEmpty(uri.Query) ||
            !string.IsNullOrEmpty(uri.Fragment))
        {
            logger.LogError("Ignoring an unsafe server address pushed by the ITAM server.");
            return;
        }

        var normalized = pendingServerUrl.TrimEnd('/');
        if (string.Equals(normalized, SafeServerOrigin(), StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            configuration.ApplyServerUrl(normalized);
            _transportFailures = 0;
            logger.LogInformation("Applied the administrator-configured server address {ServerUrl}.", normalized);
        }
        catch (Exception exception) when (exception is UnauthorizedAccessException or IOException or InvalidOperationException)
        {
            logger.LogError(exception, "The new server address could not be stored in the Agent configuration.");
        }
    }

    /// <summary>
    /// Reacts to a rejected credential without destroying it on the first failure.
    ///
    /// * revoked/disabled/deleted → an administrative decision: keep the credential,
    ///   back off, and never re-enroll automatically. A revoked credential must not
    ///   be recoverable by the device itself, otherwise revocation would be
    ///   meaningless now that enrollment needs no token. Recovery is an explicit
    ///   administrator action (re-enable, or delete + reinstall the Agent).
    /// * unknown/invalid → only after repeated rejections over a minimum window is
    ///   the credential replaced by a new automatic enrollment. A transient
    ///   server-side problem (restore, replica lag) therefore never destroys a
    ///   working credential.
    /// </summary>
    private async Task HandleCredentialRejectionAsync(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        var code = await ReadErrorCodeAsync(response, cancellationToken);
        switch (code)
        {
            case "AGENT_CREDENTIAL_REVOKED":
                _credentialRejections = 0;
                logger.LogError(
                    "This Agent credential was revoked by an administrator. The Agent keeps its stored credential and does not re-enroll on its own, because automatic enrollment must never bypass a revocation. An ITAM administrator must restore this device (re-enable it, or delete it and reinstall the Agent); retrying every {Minutes} minutes.",
                    EnrollmentFailureBackoff.TotalMinutes);
                _nextHeartbeatAllowedUtc = DateTime.UtcNow + EnrollmentFailureBackoff;
                return;

            case "AGENT_DISABLED":
                _credentialRejections = 0;
                logger.LogWarning(
                    "This Agent is disabled in ITAM. Heartbeats are paused and will resume automatically when an administrator re-enables the device.");
                _nextHeartbeatAllowedUtc = DateTime.UtcNow + EnrollmentFailureBackoff;
                return;

            case "AGENT_DELETED":
                _credentialRejections = 0;
                logger.LogError(
                    "This Agent record was deleted in ITAM. The stored credential is kept on purpose and will never re-enroll by itself, because automatic enrollment must not undo an administrator's deletion. To reconnect this device: (1) as an administrator run 'Stop-Service \"ITAM Windows Agent\"', (2) delete %ProgramData%\\ITAM\\WindowsAgent\\credential.bin, credential.bin.next and install-id, (3) start the service again so it enrolls automatically as a new Agent — a plain reinstall or repair is NOT enough because the MSI preserves those files. Alternatively an ITAM administrator can restore the deleted Agent record instead of re-enrolling the device. Heartbeats are paused until then.");
                _nextHeartbeatAllowedUtc = DateTime.UtcNow + EnrollmentFailureBackoff;
                return;
        }

        if (_credentialRejections == 0) _firstCredentialRejectionUtc = DateTime.UtcNow;
        _credentialRejections++;
        var pending = DateTime.UtcNow - _firstCredentialRejectionUtc;
        if (_credentialRejections < CredentialRejectionThreshold || pending < CredentialRejectionWindow)
        {
            logger.LogWarning(
                "The server rejected the Agent credential ({Code}). Attempt {Attempt}/{Required} within {Elapsed:0} minute(s); the stored credential is unchanged.",
                code ?? "unknown",
                _credentialRejections,
                CredentialRejectionThreshold,
                pending.TotalMinutes);
            _nextHeartbeatAllowedUtc = DateTime.UtcNow + HeartbeatInterval;
            return;
        }

        logger.LogWarning(
            "The server no longer recognizes this Agent credential after {Attempts} rejections over {Elapsed:0} minutes; requesting a new automatic enrollment for this installation.",
            _credentialRejections,
            pending.TotalMinutes);
        configuration.DeleteSecret();
        configuration.DeletePendingSecret();
        _secret = null;
        _credentialRejections = 0;
        await EnrollAsync(cancellationToken);
    }

    private static async Task<string?> ReadErrorCodeAsync(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        try
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (string.IsNullOrWhiteSpace(body)) return null;
            using var document = JsonDocument.Parse(body);
            return document.RootElement.TryGetProperty("code", out var code) ? code.GetString() : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>
    /// Two-phase credential rotation (agent side).
    ///
    /// The server only opens a window; the new secret is generated here and staged
    /// on disk before it is submitted over the authenticated channel. The old
    /// credential keeps working until the server confirms the swap, so a crash,
    /// timeout or lost response can never lock the device out.
    /// </summary>
    private async Task ProcessCredentialRotationAsync(
        HeartbeatResponse? heartbeat,
        CancellationToken cancellationToken)
    {
        if (heartbeat?.CredentialRotation is null || string.IsNullOrEmpty(_secret)) return;
        var newSecret = configuration.ReadPendingSecret() ?? GenerateSecret();
        configuration.SavePendingSecret(newSecret);
        logger.LogInformation("An administrator requested credential rotation; submitting a new credential.");
        await CompleteRotationAsync(_secret, newSecret, cancellationToken);
    }

    /// <summary>Finishes a rotation that was interrupted before it could be confirmed.</summary>
    private async Task TryFinishStagedRotationAsync(CancellationToken cancellationToken)
    {
        if (_stagedRotationChecked || string.IsNullOrEmpty(_secret)) return;
        _stagedRotationChecked = true;
        var staged = configuration.ReadPendingSecret();
        if (staged is null) return;
        logger.LogInformation("Found a staged Agent credential from an interrupted rotation; completing it.");
        await CompleteRotationAsync(_secret, staged, cancellationToken);
    }

    private async Task<bool> CompleteRotationAsync(
        string currentSecret,
        string newSecret,
        CancellationToken cancellationToken)
    {
        try
        {
            using var client = CreateClient(currentSecret);
            using var response = await client.PostAsJsonAsync(
                Endpoint("credential/rotate"),
                new { newSecret },
                JsonOptions,
                cancellationToken);
            if (response.IsSuccessStatusCode)
            {
                configuration.CommitPendingSecret();
                _secret = newSecret;
                logger.LogInformation("The Agent credential was rotated successfully without reinstalling the MSI.");
                return true;
            }

            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized &&
                await VerifyCredentialAsync(newSecret, cancellationToken))
            {
                // An earlier attempt already swapped the credential but its response
                // was lost; the staged secret is therefore the active one.
                configuration.CommitPendingSecret();
                _secret = newSecret;
                logger.LogInformation("The staged Agent credential was confirmed and activated after an interrupted rotation.");
                return true;
            }

            var code = await ReadErrorCodeAsync(response, cancellationToken);
            if (response.StatusCode is System.Net.HttpStatusCode.BadRequest or System.Net.HttpStatusCode.Conflict)
            {
                // The rotation window is closed; keep the current credential.
                configuration.DeletePendingSecret();
            }
            logger.LogWarning(
                "Credential rotation did not complete ({Status} {Code}); the current credential stays active.",
                (int)response.StatusCode,
                code ?? "unknown");
            return false;
        }
        catch (Exception exception) when (IsTransientFailure(exception))
        {
            logger.LogWarning(
                exception,
                "Credential rotation could not reach the server; the current credential stays active and rotation will be retried.");
            return false;
        }
    }

    private async Task<bool> VerifyCredentialAsync(string secret, CancellationToken cancellationToken)
    {
        try
        {
            using var client = CreateClient(secret);
            using var response = await client.GetAsync(Endpoint("credential/status"), cancellationToken);
            return response.IsSuccessStatusCode;
        }
        catch (Exception exception) when (IsTransientFailure(exception))
        {
            return false;
        }
    }

    private static string GenerateSecret() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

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
                physicalMacAddresses = identity.PhysicalMacAddresses,
                biosSerial = identity.BiosSerial,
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

    /// <summary>
    /// Automatic enrollment (no enrollment token).
    ///
    /// A freshly installed Agent has no credential, so it presents its install id
    /// and hardware identity and receives a unique credential for this device. The
    /// server enforces the actual security controls (rate limiting, kill switch,
    /// identity resolution, audit) — see AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md.
    /// </summary>
    private async Task EnrollAsync(CancellationToken cancellationToken)
    {
        if (DateTime.UtcNow < _enrollmentRetryAfterUtc)
        {
            logger.LogDebug(
                "Skipping Agent enrollment until {RetryAfter} after a previous failure.",
                _enrollmentRetryAfterUtc);
            return;
        }

        var inventory = inventoryCollector.CollectInventory(AgentVersion);
        var identity = inventory.Identity;
        using var client = httpClientFactory.CreateClient("itam-agent");
        client.Timeout = TimeSpan.FromSeconds(60);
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
                physicalMacAddresses = identity.PhysicalMacAddresses,
                biosSerial = identity.BiosSerial,
                ipAddresses = identity.IpAddresses,
                snapshot = inventory.Snapshot,
            },
            JsonOptions,
            cancellationToken);

        if (response.StatusCode == System.Net.HttpStatusCode.TooManyRequests)
        {
            _enrollmentRetryAfterUtc = DateTime.UtcNow + EnrollmentFailureBackoff;
            logger.LogError(
                "The ITAM server rate limited automatic enrollment for this device's network address; retrying in {Minutes} minutes.",
                EnrollmentFailureBackoff.TotalMinutes);
            return;
        }
        if (response.StatusCode == System.Net.HttpStatusCode.Forbidden)
        {
            _enrollmentRetryAfterUtc = DateTime.UtcNow + EnrollmentFailureBackoff;
            var forbiddenCode = await ReadErrorCodeAsync(response, cancellationToken);
            if (forbiddenCode == "AGENT_ENROLLMENT_DISABLED")
            {
                logger.LogError(
                    "Automatic Agent enrollment is disabled by an ITAM administrator; this device keeps retrying every {Minutes} minutes.",
                    EnrollmentFailureBackoff.TotalMinutes);
            }
            else
            {
                logger.LogError(
                    "Automatic Agent enrollment was refused ({Code}); retrying in {Minutes} minutes.",
                    forbiddenCode ?? "unknown",
                    EnrollmentFailureBackoff.TotalMinutes);
            }
            return;
        }
        if (response.StatusCode is System.Net.HttpStatusCode.Unauthorized or System.Net.HttpStatusCode.BadRequest)
        {
            _enrollmentRetryAfterUtc = DateTime.UtcNow + EnrollmentFailureBackoff;
            logger.LogError(
                "The enrollment request was rejected ({StatusCode}). Verify the device identity payload and the configured server address; retrying in {Minutes} minutes.",
                (int)response.StatusCode,
                EnrollmentFailureBackoff.TotalMinutes);
            return;
        }
        if (response.StatusCode == System.Net.HttpStatusCode.Conflict)
        {
            _enrollmentRetryAfterUtc = DateTime.UtcNow + EnrollmentFailureBackoff;
            var conflictCode = await ReadErrorCodeAsync(response, cancellationToken);
            if (conflictCode == "AGENT_INSTALLATION_DELETED")
            {
                logger.LogError(
                    "This Agent record was deleted in ITAM. An administrator must stop the service, delete %ProgramData%\\ITAM\\WindowsAgent\\install-id and credential.bin, and start the service again so the device enrolls as a new Agent; retrying in {Minutes} minutes.",
                    EnrollmentFailureBackoff.TotalMinutes);
            }
            else
            {
                logger.LogError(
                    "This installation is already enrolled in ITAM but no local credential is present. An administrator must revoke the existing credential in ITAM before this device can enroll again; retrying in {Minutes} minutes.",
                    EnrollmentFailureBackoff.TotalMinutes);
            }
            return;
        }
        response.EnsureSuccessStatusCode();
        var enrollment = await response.Content.ReadFromJsonAsync<EnrollmentResponse>(JsonOptions, cancellationToken)
            ?? throw new InvalidOperationException("Enrollment response was empty.");
        configuration.SaveSecret(enrollment.Secret);
        configuration.ClearUpdateFailure();
        _enrollmentRetryAfterUtc = DateTime.MinValue;
        _credentialRejections = 0;
        _transportFailures = 0;
        _secret = enrollment.Secret;
        if (enrollment.IdentityStatus == "PENDING_IDENTITY_RESOLUTION")
        {
            logger.LogWarning(
                "Agent enrollment completed for {ComputerName} but device identity requires administrator resolution ({Reason}). Heartbeats will continue while pending.",
                identity.ComputerName,
                enrollment.IdentityConflictReason ?? "unknown");
        }
        else
        {
            logger.LogInformation("Agent enrollment completed for {ComputerName}.", identity.ComputerName);
        }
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
            // A failed update *check* must not mark the release as bad; only a
            // failed download/install attempt does (see ProcessScheduledUpdateSafelyAsync).
            await ReportUpdateStatusAsync("FAILED", _updateTargetVersion, exception.Message, cancellationToken);
            _updateTargetVersion = null;
            throw;
        }
        finally
        {
            _updateCheckLock.Release();
        }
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
        // Rollout is paused for this Agent or the release is not yet approved for it.
        if (release?.UpdateStatus is "WAITING" or "PAUSED") return;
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

        var previousFailure = configuration.ReadUpdateFailure();
        if (previousFailure is not null &&
            string.Equals(previousFailure.Version, release.Version, StringComparison.OrdinalIgnoreCase) &&
            DateTime.UtcNow - previousFailure.FailedAtUtc < FailedUpdateRetryWindow)
        {
            logger.LogWarning(
                "Update {Version} failed at {FailedAt} and will not be retried automatically for {Hours} hours. Investigate the installation log on this device or publish a fixed version.",
                release.Version,
                previousFailure.FailedAtUtc,
                FailedUpdateRetryWindow.TotalHours);
            return;
        }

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
            configuration.RecordUpdateFailure(version);
            await ReportUpdateStatusAsync("FAILED", version, exception.Message, cancellationToken);
            _updateTargetVersion = null;
            throw;
        }
        finally
        {
            _updateCheckLock.Release();
        }
    }

    /// <summary>
    /// Downloads, verifies and installs a signed release, then reports the outcome.
    ///
    /// Protections:
    /// * the version must be strictly newer than the running build (no downgrades);
    /// * nothing is executed before the SHA-256 hash and the RSA/SHA-256 signature
    ///   have been verified with the public key embedded in the MSI;
    /// * an update marker is written before Windows Installer starts, so an
    ///   interrupted or rolled-back installation is reported on the next start
    ///   instead of being retried blindly;
    /// * a failed attempt is remembered so the same package is not retried hourly.
    /// </summary>
    private async Task InstallUpdateAsync(string version, CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(_secret)) return;
        if (!IsNewerVersion(version, AgentVersion))
        {
            throw new InvalidOperationException(
                $"Refusing to install Agent {version}: it is not newer than the running version {AgentVersion}. Agent downgrades require an explicitly authorized procedure.");
        }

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
        configuration.WriteUpdateMarker(version);
        try
        {
            if (Process.Start(installer) is null)
            {
                throw new InvalidOperationException("Windows Installer could not be started.");
            }
        }
        catch
        {
            configuration.DeleteUpdateMarker();
            throw;
        }

        // Windows Installer has to be able to stop this service, so the Agent exits
        // right away and lets the MSI finish (or roll back) the upgrade. After a
        // rollback the restored build reports the interrupted update from the marker.
        logger.LogInformation("Verified update {Version}; Windows Installer was started.", version);
        Environment.Exit(0);
    }

    /// <summary>
    /// Detects an update that was interrupted (crash, reboot, MSI rollback) by
    /// comparing the marker written before install with the running build, reports
    /// the real outcome and clears the marker.
    /// </summary>
    private async Task RecoverInterruptedUpdateAsync(CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(_secret)) return;
        var marker = configuration.ReadUpdateMarker();
        if (marker is null) return;
        if (string.Equals(marker.Version, AgentVersion, StringComparison.OrdinalIgnoreCase))
        {
            configuration.DeleteUpdateMarker();
            configuration.ClearUpdateFailure();
            logger.LogInformation("Agent update to {Version} completed.", marker.Version);
            await ReportUpdateStatusAsync(
                "CURRENT",
                marker.Version,
                $"Update to {marker.Version} completed.",
                cancellationToken);
            return;
        }

        var message =
            $"The update to {marker.Version} did not complete; this Agent is still running {AgentVersion}. " +
            "Windows Installer rolled the installation back.";
        configuration.RecordUpdateFailure(marker.Version);
        configuration.DeleteUpdateMarker();
        logger.LogError(
            "{Message} See C:\\ProgramData\\ITAM\\WindowsAgent\\updates\\install-{Version}.log.",
            message,
            marker.Version);
        await ReportUpdateStatusAsync("FAILED", marker.Version, message, cancellationToken);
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

    private sealed record EnrollmentResponse(
        string AgentId,
        string Secret,
        string? IdentityStatus = null,
        string? IdentityConflictReason = null);
    private sealed record CredentialRotationDirective(DateTime? ExpiresAt);
    private sealed record HeartbeatResponse(
        UpdateRequest? UpdateRequest,
        bool ScanRequest,
        CredentialRotationDirective? CredentialRotation = null,
        bool? UpdateCheckRequested = null,
        string? PendingServerUrl = null);
    private sealed record UpdateRequest(string Version);
    private sealed record ReleaseResponse(string? Version, string? UpdateStatus, string? TargetVersion);
}
