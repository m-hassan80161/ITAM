using System.IO.Pipes;

namespace ITAM.WindowsAgent.Tray;

internal static class AgentUpdateClient
{
    public static async Task<string> RequestUpdateCheckAsync()
    {
        await using var pipe = new NamedPipeClientStream(
            ".",
            "ITAM.WindowsAgent.UpdateCheck",
            PipeDirection.InOut,
            PipeOptions.Asynchronous);
        await pipe.ConnectAsync(5000);
        using var writer = new StreamWriter(pipe, leaveOpen: true) { AutoFlush = true };
        using var reader = new StreamReader(pipe, leaveOpen: true);
        await writer.WriteLineAsync("CHECK_UPDATE");
        return await reader.ReadLineAsync() ?? throw new IOException("Agent update service returned no response.");
    }
}
