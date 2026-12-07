using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text.Json;

namespace ITAM.WindowsAgent.Tray;

internal static class AgentExitClient
{
    private const int MaximumRequestBytes = 1024;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static async Task<string> RequestExitAsync(string password)
    {
        var request = JsonSerializer.SerializeToUtf8Bytes(new ExitRequest(password), JsonOptions);
        if (request.Length > MaximumRequestBytes)
        {
            CryptographicOperations.ZeroMemory(request);
            return "INVALID_REQUEST";
        }

        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await using var pipe = new NamedPipeClientStream(
                ".",
                "ITAM.WindowsAgent.Exit",
                PipeDirection.InOut,
                PipeOptions.Asynchronous);
            await pipe.ConnectAsync(5000, timeout.Token);

            using var reader = new StreamReader(pipe, leaveOpen: true);
            await pipe.WriteAsync(request.AsMemory(), timeout.Token);
            await pipe.WriteAsync(new byte[] { (byte)'\n' }.AsMemory(), timeout.Token);
            return await reader.ReadLineAsync(timeout.Token) ?? "SERVER_UNAVAILABLE";
        }
        catch (OperationCanceledException)
        {
            return "SERVER_UNAVAILABLE";
        }
        catch (IOException)
        {
            return "SERVICE_UNAVAILABLE";
        }
        catch (TimeoutException)
        {
            return "SERVICE_UNAVAILABLE";
        }
        catch (UnauthorizedAccessException)
        {
            return "SERVICE_UNAVAILABLE";
        }
        finally
        {
            CryptographicOperations.ZeroMemory(request);
        }
    }

    private sealed record ExitRequest(string Password);
}
