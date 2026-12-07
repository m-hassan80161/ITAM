namespace ITAM.WindowsAgent.Tray;

internal sealed class AgentStatusForm : Form
{
    private readonly Func<Task> _refresh;
    private readonly Func<Task> _searchForUpdates;
    private readonly Label _serviceValue = new();
    private readonly Label _serverValue = new();
    private readonly Label _versionValue = new();
    private readonly TextBox _errorValue = new();
    private readonly Button _searchButton = new();
    private readonly Label _message = new();

    public AgentStatusForm(Func<Task> refresh, Func<Task> searchForUpdates)
    {
        _refresh = refresh;
        _searchForUpdates = searchForUpdates;
        Text = "ITAM Windows Agent";
        Width = 660;
        Height = 560;
        MinimumSize = new Size(580, 510);
        StartPosition = FormStartPosition.CenterScreen;
        ShowInTaskbar = true;
        BackColor = Color.FromArgb(241, 245, 249);
        Font = new Font("Segoe UI", 9.5f);
        RightToLeft = RightToLeft.No;
        RightToLeftLayout = false;

        var layout = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            Padding = new Padding(20),
            ColumnCount = 1,
            RowCount = 6,
        };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 58));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 48));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 130));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 120));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

        var header = new Panel
        {
            Dock = DockStyle.Fill,
            BackColor = Color.FromArgb(15, 23, 42),
            Padding = new Padding(14, 8, 14, 8),
        };
        header.Controls.Add(new Label
        {
            Text = "ITAM Windows Agent",
            ForeColor = Color.White,
            Font = new Font("Segoe UI Semibold", 14),
            Dock = DockStyle.Top,
            Height = 25,
            TextAlign = ContentAlignment.MiddleLeft,
        });
        header.Controls.Add(new Label
        {
            Text = "Device protection and monitoring",
            ForeColor = Color.FromArgb(203, 213, 225),
            Dock = DockStyle.Bottom,
            Height = 20,
            TextAlign = ContentAlignment.MiddleLeft,
        });
        layout.Controls.Add(header, 0, 0);

        var serviceCard = new Panel
        {
            Dock = DockStyle.Fill,
            BackColor = Color.White,
            Padding = new Padding(14, 8, 14, 8),
            Margin = new Padding(0, 10, 0, 0),
        };
        serviceCard.Controls.Add(new Label
        {
            Text = "Service status",
            Dock = DockStyle.Left,
            Width = 115,
            TextAlign = ContentAlignment.MiddleLeft,
            ForeColor = Color.FromArgb(71, 85, 105),
        });
        _serviceValue.Dock = DockStyle.Fill;
        _serviceValue.TextAlign = ContentAlignment.MiddleLeft;
        _serviceValue.Font = new Font("Segoe UI Semibold", 10);
        serviceCard.Controls.Add(_serviceValue);
        layout.Controls.Add(serviceCard, 0, 1);

        var serverPanel = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 2,
            RowCount = 1,
            Padding = new Padding(4, 4, 4, 0),
        };
        serverPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 115));
        serverPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        serverPanel.Controls.Add(new Label
        {
            Text = "Server URL",
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleLeft,
            ForeColor = Color.FromArgb(71, 85, 105),
        }, 0, 0);
        _serverValue.Dock = DockStyle.Fill;
        _serverValue.TextAlign = ContentAlignment.MiddleLeft;
        _serverValue.RightToLeft = RightToLeft.No;
        serverPanel.Controls.Add(_serverValue, 1, 0);
        layout.Controls.Add(serverPanel, 0, 2);

        var errorsGroup = new GroupBox
        {
            Text = "Latest error or warning",
            Dock = DockStyle.Fill,
            BackColor = Color.White,
            Padding = new Padding(10),
            ForeColor = Color.FromArgb(51, 65, 85),
        };
        _errorValue.Multiline = true;
        _errorValue.ReadOnly = true;
        _errorValue.ScrollBars = ScrollBars.Vertical;
        _errorValue.Dock = DockStyle.Fill;
        _errorValue.BorderStyle = BorderStyle.None;
        _errorValue.BackColor = Color.White;
        _errorValue.RightToLeft = RightToLeft.No;
        errorsGroup.Controls.Add(_errorValue);
        layout.Controls.Add(errorsGroup, 0, 3);

        var aboutGroup = new GroupBox
        {
            Text = "About",
            Dock = DockStyle.Fill,
            BackColor = Color.White,
            Padding = new Padding(12),
            ForeColor = Color.FromArgb(51, 65, 85),
        };
        var aboutLayout = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 2,
            RowCount = 2,
        };
        aboutLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        aboutLayout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 175));
        aboutLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        aboutLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38));
        aboutLayout.Controls.Add(new Label
        {
            Text = "Installed version",
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleLeft,
            ForeColor = Color.FromArgb(71, 85, 105),
        }, 0, 0);
        _versionValue.Dock = DockStyle.Fill;
        _versionValue.TextAlign = ContentAlignment.MiddleLeft;
        _versionValue.RightToLeft = RightToLeft.No;
        _versionValue.Font = new Font("Segoe UI Semibold", 10);
        aboutLayout.Controls.Add(_versionValue, 1, 0);
        _searchButton.Text = "Search for updates";
        _searchButton.Dock = DockStyle.Fill;
        _searchButton.FlatStyle = FlatStyle.Flat;
        _searchButton.FlatAppearance.BorderSize = 0;
        _searchButton.BackColor = Color.FromArgb(37, 99, 235);
        _searchButton.ForeColor = Color.White;
        _searchButton.Cursor = Cursors.Hand;
        _searchButton.Click += async (_, _) => await SearchForUpdates();
        aboutLayout.Controls.Add(_searchButton, 0, 1);
        aboutLayout.SetColumnSpan(_searchButton, 2);
        aboutGroup.Controls.Add(aboutLayout);
        layout.Controls.Add(aboutGroup, 0, 4);

        var footerLayout = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            RowCount = 1,
            Padding = new Padding(0, 8, 0, 0),
        };
        footerLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        _message.Dock = DockStyle.Fill;
        _message.TextAlign = ContentAlignment.MiddleLeft;
        _message.ForeColor = Color.FromArgb(30, 64, 175);
        footerLayout.Controls.Add(_message, 0, 0);
        layout.Controls.Add(footerLayout, 0, 5);

        var refreshButton = new Button
        {
            Text = "Refresh status",
            AutoSize = true,
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.White,
        };
        refreshButton.Click += async (_, _) => await _refresh();
        var footer = new FlowLayoutPanel
        {
            Dock = DockStyle.Bottom,
            Height = 48,
            Padding = new Padding(20, 4, 0, 4),
            FlowDirection = FlowDirection.LeftToRight,
            BackColor = BackColor,
        };
        footer.Controls.Add(refreshButton);
        Controls.Add(layout);
        Controls.Add(footer);
    }

    public void UpdateStatus(string serviceSummary, string serverUrl, string lastError, string installedVersion)
    {
        if (InvokeRequired)
        {
            BeginInvoke(new Action(() => UpdateStatus(serviceSummary, serverUrl, lastError, installedVersion)));
            return;
        }

        _serviceValue.Text = serviceSummary;
        _serviceValue.ForeColor = serviceSummary.StartsWith("Agent is healthy", StringComparison.Ordinal)
            ? Color.FromArgb(21, 128, 61)
            : Color.FromArgb(185, 28, 28);
        _serverValue.Text = serverUrl;
        _errorValue.Text = lastError;
        _versionValue.Text = installedVersion;
    }

    public void ShowMessage(string text) => _message.Text = text;

    private async Task SearchForUpdates()
    {
        _searchButton.Enabled = false;
        _searchButton.Text = "Searching...";
        try
        {
            await _searchForUpdates();
        }
        finally
        {
            _searchButton.Enabled = true;
            _searchButton.Text = "Search for updates";
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            return;
        }

        base.OnFormClosing(e);
    }
}
