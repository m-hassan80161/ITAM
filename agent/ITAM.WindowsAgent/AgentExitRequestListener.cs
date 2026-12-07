using System.ComponentModel;
using System.IO.Pipes;
using System.Net.Http.Json;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Hosting;
using Microsoft.Win32.SafeHandles;

namespace ITAM.WindowsAgent;

internal sealed class AgentExitRequestListener(
    ILogger<AgentExitRequestListener> logger,
    IHttpClientFactory httpClientFactory,
    AgentConfiguration configuration,
    IHostApplicationLifetime applicationLifetime) : BackgroundService
{
    private const string PipeName = "ITAM.WindowsAgent.Exit";
    private const int MaximumRequestBytes = 1024;
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan MinimumRequestInterval = TimeSpan.FromSeconds(5);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private DateTime _lastAttemptAt = DateTime.MinValue;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var pipe = CreatePipe();
                await pipe.WaitForConnectionAsync(stoppingToken);
                using var requestTimeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                requestTimeout.CancelAfter(RequestTimeout);

                using var request = await ReadRequestAsync(pipe, requestTimeout.Token);
                if (request is null || !request.RootElement.TryGetProperty("password", out var passwordValue) ||
                    passwordValue.ValueKind != JsonValueKind.String ||
                    string.IsNullOrEmpty(passwordValue.GetString()))
                {
                    await WriteResponseAsync(pipe, "INVALID_REQUEST", stoppingToken);
                    continue;
                }

                var password = passwordValue.GetString()!;
                if (DateTime.UtcNow - _lastAttemptAt < MinimumRequestInterval)
                {
                    await WriteResponseAsync(pipe, "RATE_LIMITED", stoppingToken);
                    continue;
                }

                _lastAttemptAt = DateTime.UtcNow;
                var status = await AuthorizeExitAsync(password, requestTimeout.Token);
                await WriteResponseAsync(pipe, status, stoppingToken);
                if (status == "ACCEPTED")
                {
                    applicationLifetime.StopApplication();
                    break;
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (OperationCanceledException)
            {
                logger.LogWarning("An Agent exit request timed out.");
            }
            catch (Exception exception) when (exception is IOException or Win32Exception or JsonException)
            {
                logger.LogWarning(exception, "Agent exit request pipe failed; it will be recreated.");
                await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
            }
            catch (Exception exception)
            {
                logger.LogWarning(exception, "Agent exit authorization failed; the service will remain running.");
            }
        }
    }

    private async Task<string> AuthorizeExitAsync(string password, CancellationToken cancellationToken)
    {
        try
        {
            using var client = httpClientFactory.CreateClient("itam-agent");
            using var request = new HttpRequestMessage(
                HttpMethod.Post,
                new Uri(configuration.ServerBaseUri, "api/v1/windows-agent/configuration/authorize-exit"))
            {
                Content = JsonContent.Create(
                    new ExitAuthorizationRequest(configuration.InstallId, password),
                    options: JsonOptions),
            };
            using var response = await client.SendAsync(request, cancellationToken);

            if (response.StatusCode == System.Net.HttpStatusCode.ServiceUnavailable)
                return "PASSWORD_NOT_CONFIGURED";
            if (response.StatusCode == System.Net.HttpStatusCode.TooManyRequests)
                return "RATE_LIMITED";
            if (response.StatusCode is System.Net.HttpStatusCode.Unauthorized or System.Net.HttpStatusCode.Forbidden or
                System.Net.HttpStatusCode.BadRequest)
                return "PASSWORD_REJECTED";
            if (!response.IsSuccessStatusCode)
                return "SERVER_ERROR";

            using var body = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var result = await JsonDocument.ParseAsync(body, cancellationToken: cancellationToken);
            return result.RootElement.TryGetProperty("authorized", out var authorized) &&
                   authorized.ValueKind == JsonValueKind.True
                ? "ACCEPTED"
                : "PASSWORD_REJECTED";
        }
        catch (OperationCanceledException)
        {
            return "SERVER_UNAVAILABLE";
        }
        catch (HttpRequestException)
        {
            return "SERVER_UNAVAILABLE";
        }
        catch (InvalidOperationException)
        {
            return "SERVER_ERROR";
        }
        catch (JsonException)
        {
            return "SERVER_ERROR";
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Unexpected error while authorizing Agent exit.");
            return "SERVER_ERROR";
        }
    }

    private static async Task<JsonDocument?> ReadRequestAsync(
        NamedPipeServerStream pipe,
        CancellationToken cancellationToken)
    {
        var buffer = new byte[MaximumRequestBytes];
        var length = 0;
        var value = new byte[1];
        try
        {
            while (true)
            {
                var bytesRead = await pipe.ReadAsync(value.AsMemory(), cancellationToken);
                if (bytesRead == 0) return null;
                if (value[0] == (byte)'\n') break;
                if (length == MaximumRequestBytes) return null;
                buffer[length++] = value[0];
            }

            try
            {
                return JsonDocument.Parse(buffer.AsMemory(0, length));
            }
            catch (JsonException)
            {
                return null;
            }
        }
        finally
        {
            CryptographicOperations.ZeroMemory(buffer);
            CryptographicOperations.ZeroMemory(value);
        }
    }

    private static async Task WriteResponseAsync(
        NamedPipeServerStream pipe,
        string response,
        CancellationToken cancellationToken)
    {
        await using var writer = new StreamWriter(pipe, new UTF8Encoding(false), leaveOpen: true);
        await writer.WriteLineAsync(response.AsMemory(), cancellationToken);
        await writer.FlushAsync(cancellationToken);
    }

    private static NamedPipeServerStream CreatePipe()
    {
        const string securityDescriptor = "D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;AU)";
        if (!ConvertStringSecurityDescriptorToSecurityDescriptor(
                securityDescriptor,
                1,
                out var descriptor,
                out _))
        {
            throw new Win32Exception(Marshal.GetLastWin32Error());
        }

        try
        {
            var attributes = new SecurityAttributes
            {
                Length = Marshal.SizeOf<SecurityAttributes>(),
                SecurityDescriptor = descriptor,
            };
            var handle = CreateNamedPipe(
                $@"\\.\pipe\{PipeName}",
                0x00000003 | 0x40000000 | 0x00080000,
                0x00000008,
                1,
                MaximumRequestBytes,
                MaximumRequestBytes,
                0,
                ref attributes);
            if (handle.IsInvalid)
            {
                var error = Marshal.GetLastWin32Error();
                handle.Dispose();
                throw new Win32Exception(error);
            }

            try
            {
                return new NamedPipeServerStream(PipeDirection.InOut, true, false, handle);
            }
            catch
            {
                handle.Dispose();
                throw;
            }
        }
        finally
        {
            _ = LocalFree(descriptor);
        }
    }

    private sealed record ExitAuthorizationRequest(string InstallId, string Password);

    [StructLayout(LayoutKind.Sequential)]
    private struct SecurityAttributes
    {
        public int Length;
        public IntPtr SecurityDescriptor;
        [MarshalAs(UnmanagedType.Bool)]
        public bool InheritHandle;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(
        string stringSecurityDescriptor,
        uint stringSDRevision,
        out IntPtr securityDescriptor,
        out uint securityDescriptorSize);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafePipeHandle CreateNamedPipe(
        string name,
        uint openMode,
        uint pipeMode,
        uint maxInstances,
        uint outBufferSize,
        uint inBufferSize,
        uint defaultTimeout,
        ref SecurityAttributes securityAttributes);

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);
}
