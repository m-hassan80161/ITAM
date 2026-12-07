using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using Microsoft.Win32;

namespace ITAM.WindowsAgent.Tray;

internal sealed class AgentTrayContext : ApplicationContext
{
    private const string RegistryPath = @"SOFTWARE\ITAM\WindowsAgent";
    private readonly NotifyIcon _trayIcon;
    private readonly AgentStatusForm _statusForm;
    private readonly System.Windows.Forms.Timer _refreshTimer;
    private readonly Icon _workingIcon = CreateStatusIcon(Color.SeaGreen);
    private readonly Icon _problemIcon = CreateStatusIcon(Color.Firebrick);

    public AgentTrayContext()
    {
        _statusForm = new AgentStatusForm(RefreshStatus, SearchForUpdates);
        var menu = new ContextMenuStrip();
        menu.Items.Add("Agent status", null, (_, _) => ShowStatus());
        menu.Items.Add("Refresh status", null, async (_, _) => await RefreshStatus());
        menu.Items.Add("Search for updates", null, async (_, _) => await SearchForUpdates());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Hide window", null, (_, _) => _statusForm.Hide());
        menu.Items.Add("Exit", null, async (_, _) => await RequestExit());

        _trayIcon = new NotifyIcon
        {
            Icon = _workingIcon,
            Text = "ITAM Agent",
            ContextMenuStrip = menu,
            Visible = true,
        };
        _trayIcon.DoubleClick += (_, _) => ShowStatus();
        _refreshTimer = new System.Windows.Forms.Timer { Interval = 30_000 };
        _refreshTimer.Tick += async (_, _) => await RefreshStatus();
        _refreshTimer.Start();
        _ = RefreshStatus();
    }

    private void ShowStatus()
    {
        _statusForm.Show();
        _statusForm.WindowState = FormWindowState.Normal;
        _statusForm.Activate();
    }

    private async Task RefreshStatus()
    {
        var serviceState = "Unknown";
        try
        {
            using var service = new ServiceController("ITAM Windows Agent");
            serviceState = service.Status.ToString();
        }
        catch (InvalidOperationException)
        {
            serviceState = "Service is not installed";
        }
        catch (System.ComponentModel.Win32Exception exception)
        {
            serviceState = $"Could not read service: {exception.Message}";
        }

        var serverUrl = ReadServerUrl();
        var connection = await AgentDiagnostics.CheckServerAsync(serverUrl);
        var lastError = AgentDiagnostics.ReadLastError();
        var healthy = serviceState == "Running" && connection.IsReachable;
        var serviceSummary = serviceState == "Running"
            ? healthy
                ? "Agent is healthy — server is reachable"
                : "Service is running, but the server is unreachable"
            : $"{serviceState} — {connection.Message}";
        _trayIcon.Text = healthy ? "ITAM Agent: running" : "ITAM Agent: attention required";
        _trayIcon.Icon = healthy ? _workingIcon : _problemIcon;
        _statusForm.UpdateStatus(serviceSummary, serverUrl, lastError, AgentDiagnostics.ReadInstalledAgentVersion());
    }

    private async Task SearchForUpdates()
    {
        try
        {
            var result = await AgentUpdateClient.RequestUpdateCheckAsync();
            _statusForm.ShowMessage(result switch
            {
                "ACCEPTED" => "Update check started. Check the release status in the admin console.",
                "RATE_LIMITED" => "An update check was requested recently. Wait a moment and try again.",
                _ => "The Agent service rejected the update check request.",
            });
        }
        catch (Exception exception) when (
            exception is IOException or System.TimeoutException or UnauthorizedAccessException)
        {
            _statusForm.ShowMessage("Could not start the update check. Make sure the Agent service is running.");
        }
    }

    private async Task RequestExit()
    {
        using var dialog = new AgentExitPasswordForm(AgentExitClient.RequestExitAsync);
        if (dialog.ShowDialog() == DialogResult.OK)
        {
            ExitThread();
        }
    }

    private static string ReadServerUrl()
    {
        using var key = Registry.LocalMachine.OpenSubKey(RegistryPath);
        return key?.GetValue("ServerUrl") as string ?? "Not configured";
    }

    private static Icon CreateStatusIcon(Color statusColor)
    {
        using var bitmap = new Bitmap(32, 32, PixelFormat.Format32bppArgb);
        using (var graphics = Graphics.FromImage(bitmap))
        using (var brush = new SolidBrush(statusColor))
        using (var outline = new Pen(Color.White, 2))
        {
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            graphics.Clear(Color.Transparent);
            graphics.FillEllipse(brush, 3, 3, 26, 26);
            graphics.DrawEllipse(outline, 3, 3, 26, 26);
            using var mark = new Pen(Color.White, 3);
            mark.StartCap = LineCap.Round;
            mark.EndCap = LineCap.Round;
            if (statusColor == Color.SeaGreen)
            {
                graphics.DrawLines(mark, [new Point(9, 16), new Point(14, 21), new Point(23, 11)]);
            }
            else
            {
                graphics.DrawLine(mark, 11, 11, 21, 21);
                graphics.DrawLine(mark, 21, 11, 11, 21);
            }
        }

        var iconHandle = bitmap.GetHicon();
        try
        {
            using var temporaryIcon = Icon.FromHandle(iconHandle);
            return (Icon)temporaryIcon.Clone();
        }
        finally
        {
            DestroyIcon(iconHandle);
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyIcon(IntPtr handle);

    protected override void ExitThreadCore()
    {
        _refreshTimer.Stop();
        _refreshTimer.Dispose();
        _trayIcon.Visible = false;
        _trayIcon.Dispose();
        _workingIcon.Dispose();
        _problemIcon.Dispose();
        _statusForm.Dispose();
        base.ExitThreadCore();
    }
}
