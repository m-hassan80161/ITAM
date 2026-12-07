namespace ITAM.WindowsAgent.Tray;

internal sealed class AgentExitPasswordForm : Form
{
    private readonly Func<string, Task<string>> _authorizeExit;
    private readonly TextBox _password = new();
    private readonly CheckBox _showPassword = new();
    private readonly Label _error = new();
    private readonly Button _okButton = new();

    public AgentExitPasswordForm(Func<string, Task<string>> authorizeExit)
    {
        _authorizeExit = authorizeExit;
        Text = "Enter Protect Password";
        Width = 430;
        Height = 250;
        MinimumSize = new Size(430, 250);
        MaximumSize = new Size(430, 250);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = false;
        RightToLeft = RightToLeft.No;
        RightToLeftLayout = false;
        Font = new Font("Segoe UI", 9.5f);

        var layout = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            Padding = new Padding(20),
            ColumnCount = 1,
            RowCount = 5,
        };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 32));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 34));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 30));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38));

        layout.Controls.Add(new Label
        {
            Text = "Enter Protect Password",
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleLeft,
            Font = new Font("Segoe UI Semibold", 12),
        }, 0, 0);

        _password.Dock = DockStyle.Fill;
        _password.UseSystemPasswordChar = true;
        _password.MaxLength = 128;
        _password.AccessibleName = "Enter Protect Password";
        layout.Controls.Add(_password, 0, 1);

        _showPassword.Text = "Show password";
        _showPassword.AutoSize = true;
        _showPassword.CheckedChanged += (_, _) => _password.UseSystemPasswordChar = !_showPassword.Checked;
        layout.Controls.Add(_showPassword, 0, 2);

        _error.Dock = DockStyle.Fill;
        _error.ForeColor = Color.FromArgb(185, 28, 28);
        _error.TextAlign = ContentAlignment.MiddleLeft;
        layout.Controls.Add(_error, 0, 3);

        var buttons = new FlowLayoutPanel
        {
            Dock = DockStyle.Fill,
            FlowDirection = FlowDirection.RightToLeft,
            WrapContents = false,
        };
        _okButton.Text = "OK";
        _okButton.AutoSize = true;
        _okButton.Click += async (_, _) => await AuthorizeExit();
        var cancelButton = new Button { Text = "Cancel", AutoSize = true, DialogResult = DialogResult.Cancel };
        buttons.Controls.Add(_okButton);
        buttons.Controls.Add(cancelButton);
        layout.Controls.Add(buttons, 0, 4);

        Controls.Add(layout);
        AcceptButton = _okButton;
        CancelButton = cancelButton;
        Shown += (_, _) => _password.Focus();
    }

    private async Task AuthorizeExit()
    {
        if (string.IsNullOrWhiteSpace(_password.Text))
        {
            _error.Text = "Enter the protect password to continue.";
            _password.Focus();
            return;
        }

        _okButton.Enabled = false;
        _error.Text = "Checking password…";
        _error.ForeColor = Color.FromArgb(30, 64, 175);
        try
        {
            var result = await _authorizeExit(_password.Text);
            if (result == "ACCEPTED")
            {
                _password.Clear();
                DialogResult = DialogResult.OK;
                Close();
                return;
            }

            _error.ForeColor = Color.FromArgb(185, 28, 28);
            _error.Text = result switch
            {
                "PASSWORD_REJECTED" => "The password is incorrect.",
                "PASSWORD_NOT_CONFIGURED" => "An exit-protection password has not been configured.",
                "RATE_LIMITED" => "Too many attempts. Wait before trying again.",
                "INVALID_REQUEST" => "The request could not be processed. Check the password and try again.",
                "SERVICE_UNAVAILABLE" => "The ITAM Agent service is unavailable. The Agent is still running.",
                "SERVER_UNAVAILABLE" => "The server is unavailable. The Agent is still running.",
                _ => "Exit authorization failed. The Agent is still running.",
            };
        }
        catch (Exception)
        {
            _error.ForeColor = Color.FromArgb(185, 28, 28);
            _error.Text = "Exit authorization failed. The Agent is still running.";
        }
        finally
        {
            _okButton.Enabled = true;
        }
    }
}
