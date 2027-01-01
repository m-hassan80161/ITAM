using System.Security.Cryptography;
using System.Text;

namespace ITAM.WindowsAgent;

public static class AgentUpdateScheduleRules
{
    public static DateTime NextCheckUtc(DateTime nowUtc, string? stableDeviceKey, TimeSpan interval)
    {
        if (interval <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(interval));
        if (nowUtc.Kind != DateTimeKind.Utc) nowUtc = nowUtc.ToUniversalTime();

        var key = string.IsNullOrWhiteSpace(stableDeviceKey) ? "unknown-device" : stableDeviceKey.Trim();
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(key));
        var phaseTicks = (long)(BitConverter.ToUInt64(hash, 0) % (ulong)interval.Ticks);
        var intervalStart = nowUtc.Ticks - nowUtc.Ticks % interval.Ticks;
        var scheduledTicks = intervalStart + phaseTicks;
        if (scheduledTicks <= nowUtc.Ticks) scheduledTicks += interval.Ticks;
        return new DateTime(scheduledTicks, DateTimeKind.Utc);
    }
}
