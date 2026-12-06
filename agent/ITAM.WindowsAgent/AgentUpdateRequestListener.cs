using System.IO.Pipes;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace ITAM.WindowsAgent;

internal sealed class AgentUpdateRequestListener(
    ILogger<AgentUpdateRequestListener> logger,
    SemaphoreSlim updateCheckRequested) : BackgroundService
{
    private const string PipeName = "ITAM.WindowsAgent.UpdateCheck";
    private static readonly TimeSpan MinimumRequestInterval = TimeSpan.FromSeconds(30);
    private DateTime _lastRequestAt = DateTime.MinValue;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var pipe = CreatePipe();
                await pipe.WaitForConnectionAsync(stoppingToken);
                using var reader = new StreamReader(pipe, leaveOpen: true);
                using var writer = new StreamWriter(pipe, leaveOpen: true) { AutoFlush = true };
                using var requestTimeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                requestTimeout.CancelAfter(TimeSpan.FromSeconds(5));
                var command = await reader.ReadLineAsync(requestTimeout.Token);
                if (!string.Equals(command, "CHECK_UPDATE", StringComparison.Ordinal))
                {
                    await writer.WriteLineAsync("INVALID_REQUEST");
                    continue;
                }

                if (DateTime.UtcNow - _lastRequestAt < MinimumRequestInterval)
                {
                    await writer.WriteLineAsync("RATE_LIMITED");
                    continue;
                }

                _lastRequestAt = DateTime.UtcNow;
                await writer.WriteLineAsync("ACCEPTED");
                if (updateCheckRequested.CurrentCount == 0) updateCheckRequested.Release();
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (OperationCanceledException)
            {
                logger.LogWarning("An Agent update request timed out.");
            }
            catch (Exception exception) when (exception is IOException or Win32Exception)
            {
                logger.LogWarning(exception, "Agent update request pipe failed; it will be recreated.");
                await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
            }
        }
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
                0x00000003 | 0x40000000,
                0,
                1,
                4096,
                4096,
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
