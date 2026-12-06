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
        _statusForm = new AgentStatusForm(RefreshStatus, ChangeServer, SearchForUpdates);
        var menu = new ContextMenuStrip();
        menu.Items.Add("حالة Agent", null, (_, _) => ShowStatus());
        menu.Items.Add("تحديث الحالة", null, async (_, _) => await RefreshStatus());
        menu.Items.Add("Search for updates", null, async (_, _) => await SearchForUpdates());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("إغلاق النافذة", null, (_, _) => _statusForm.Hide());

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
        var serviceState = "غير معروف";
        try
        {
            using var service = new ServiceController("ITAM Windows Agent");
            serviceState = service.Status.ToString();
        }
        catch (InvalidOperationException)
        {
            serviceState = "الخدمة غير مثبتة";
        }
        catch (System.ComponentModel.Win32Exception exception)
        {
            serviceState = $"تعذر قراءة الخدمة: {exception.Message}";
        }

        var serverUrl = ReadServerUrl();
        var connection = await AgentDiagnostics.CheckServerAsync(serverUrl);
        var lastError = AgentDiagnostics.ReadLastError();
        var healthy = serviceState == "Running" && connection.IsReachable;
        var serviceSummary = serviceState == "Running"
            ? healthy
                ? "تعمل بشكل سليم — السيرفر متاح"
                : "الخدمة تعمل، لكن الاتصال بالسيرفر متعذر"
            : $"{serviceState} — {connection.Message}";
        _trayIcon.Text = healthy ? "ITAM Agent: الخدمة تعمل" : "ITAM Agent: يوجد تنبيه";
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
                "ACCEPTED" => "تم بدء البحث عن تحديث. راجع حالة الإصدار في لوحة الإدارة.",
                "RATE_LIMITED" => "تم طلب فحص تحديث مؤخرًا؛ انتظر قليلًا ثم حاول مرة أخرى.",
                _ => "رفضت خدمة Agent طلب البحث عن تحديث.",
            });
        }
        catch (Exception exception) when (
            exception is IOException or System.TimeoutException or UnauthorizedAccessException)
        {
            _statusForm.ShowMessage("تعذر بدء فحص التحديث. تحقق من أن خدمة Agent تعمل.");
        }
    }

    private static string ReadServerUrl()
    {
        using var key = Registry.LocalMachine.OpenSubKey(RegistryPath);
        return key?.GetValue("ServerUrl") as string ?? "غير مضبوط";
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

    private void ChangeServer(string serverUrl)
    {
        var helperPath = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "Change-ITAMAgentServer.ps1"));
        if (!File.Exists(helperPath))
        {
            MessageBox.Show(
                $"ملف تغيير السيرفر غير موجود:\n{helperPath}",
                "ITAM Windows Agent",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return;
        }

        try
        {
            var startInfo = new System.Diagnostics.ProcessStartInfo
            {
                FileName = "powershell.exe",
                Verb = "runas",
                UseShellExecute = true,
            };
            startInfo.ArgumentList.Add("-NoProfile");
            startInfo.ArgumentList.Add("-ExecutionPolicy");
            startInfo.ArgumentList.Add("Bypass");
            startInfo.ArgumentList.Add("-File");
            startInfo.ArgumentList.Add(helperPath);
            startInfo.ArgumentList.Add("-ServerUrl");
            startInfo.ArgumentList.Add(serverUrl);
            System.Diagnostics.Process.Start(startInfo);
        }
        catch (System.ComponentModel.Win32Exception exception) when (exception.NativeErrorCode == 1223)
        {
            _statusForm.ShowMessage("تم إلغاء طلب صلاحيات المسؤول؛ لم يتغير عنوان السيرفر.");
        }
        catch (Exception exception)
        {
            _statusForm.ShowMessage($"تعذر تشغيل أداة تغيير السيرفر: {exception.Message}");
        }
    }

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
