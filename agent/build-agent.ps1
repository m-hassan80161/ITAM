param(
    [string]$AgentUpdatePublicKeyFile,
    [string]$ServerCertificateFile,
    [string]$ServerUrl,
    [string]$Version = "3.0.5",
    [switch]$NoPause
)

$ErrorActionPreference = "Stop"
$exitCode = 1
$OutputDirectory = Join-Path $PSScriptRoot "dist"

try {
    Write-Host ""
    Write-Host "ITAM Windows Agent MSI build" -ForegroundColor Cyan
    Write-Host "Project folder: $PSScriptRoot"
    Write-Host "Use the path to the RSA public PEM file, not the private signing key."
    Write-Host ""

    if ([string]::IsNullOrWhiteSpace($AgentUpdatePublicKeyFile)) {
        $AgentUpdatePublicKeyFile = Read-Host "Path to agent-update-public.pem"
    }
    if ([string]::IsNullOrWhiteSpace($ServerCertificateFile)) {
        $ServerCertificateFile = Read-Host "Path to the server public certificate PEM (server.crt)"
    }
    if ([string]::IsNullOrWhiteSpace($ServerUrl)) {
        $ServerUrl = Read-Host "Default server URL (for example https://itam.example.com:8443)"
    }

    $AgentProject = Join-Path $PSScriptRoot "ITAM.WindowsAgent/ITAM.WindowsAgent.csproj"
    $TrayProject = Join-Path $PSScriptRoot "ITAM.WindowsAgent.Tray/ITAM.WindowsAgent.Tray.csproj"
    $InstallerProject = Join-Path $PSScriptRoot "ITAM.WindowsAgent.Installer/ITAM.WindowsAgent.Installer.wixproj"
    $PublishDirectory = Join-Path $PSScriptRoot "ITAM.WindowsAgent.Installer/publish"

    foreach ($project in @($AgentProject, $TrayProject, $InstallerProject)) {
        if (-not (Test-Path -LiteralPath $project -PathType Leaf)) {
            throw "Required project file was not found: $project"
        }
    }
    if (-not (Test-Path -LiteralPath $AgentUpdatePublicKeyFile -PathType Leaf)) {
        throw "Public key file was not found: $AgentUpdatePublicKeyFile"
    }
    if (-not (Test-Path -LiteralPath $ServerCertificateFile -PathType Leaf)) {
        throw "Server certificate file was not found: $ServerCertificateFile"
    }
    if ($Version -notmatch "^\d+\.\d+\.\d+$") {
        throw "Version must use x.y.z format for MSI upgrades."
    }
    if ($ServerUrl -notmatch "^https://[^/]+(?::\d+)?/?$") {
        throw "ServerUrl must be an HTTPS origin without an API path."
    }

    $dotnetCommand = Get-Command dotnet -ErrorAction SilentlyContinue
    if (-not $dotnetCommand) {
        throw ".NET SDK was not found in PATH. Install .NET 10 SDK and reopen PowerShell."
    }
    if ($env:OS -ne "Windows_NT") {
        throw "Build the Windows MSI on a Windows computer with the .NET 10 SDK installed."
    }

    $publicKeyPath = (Resolve-Path -LiteralPath $AgentUpdatePublicKeyFile).Path
    $publicKeyText = [System.IO.File]::ReadAllText($publicKeyPath)
    if ($publicKeyText -notmatch "-----BEGIN PUBLIC KEY-----" -or
        $publicKeyText -match "-----BEGIN [^-]*PRIVATE KEY-----") {
        throw "AgentUpdatePublicKeyFile must contain the RSA public PEM only. Never provide the private signing key."
    }

    $serverCertificatePath = (Resolve-Path -LiteralPath $ServerCertificateFile).Path
    $certificateText = [System.IO.File]::ReadAllText($serverCertificatePath)
    if ($certificateText -match "-----BEGIN [^-]*PRIVATE KEY-----" -or
        $certificateText -notmatch "-----BEGIN CERTIFICATE-----") {
        throw "ServerCertificateFile must contain a public PEM certificate only; never bundle server.key."
    }
    $certificateMatches = [regex]::Matches(
        $certificateText,
        "-----BEGIN CERTIFICATE-----(?<data>.*?)-----END CERTIFICATE-----",
        [System.Text.RegularExpressions.RegexOptions]::Singleline
    )
    if ($certificateMatches.Count -ne 1) {
        throw "ServerCertificateFile must contain exactly one PEM certificate."
    }
    $certificateBase64 = $certificateMatches[0].Groups["data"].Value -replace "\s", ""
    try {
        $certificateBytes = [Convert]::FromBase64String($certificateBase64)
        $serverCertificate = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($certificateBytes)
    }
    catch {
        throw "ServerCertificateFile is not a valid PEM X.509 certificate: $($_.Exception.Message)"
    }
    if ($serverCertificate.HasPrivateKey) {
        throw "ServerCertificateFile unexpectedly contains private key material."
    }
    if ((Get-Date) -lt $serverCertificate.NotBefore -or (Get-Date) -gt $serverCertificate.NotAfter) {
        throw "ServerCertificateFile is not currently valid."
    }

    Write-Host "Public key: $publicKeyPath"
    Write-Host "TLS certificate: $serverCertificatePath"
    Write-Host "Version: $Version"
    Write-Host "Default server: $ServerUrl"

    New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
    Write-Host "Publishing Windows x64 agent..." -ForegroundColor Yellow
    & dotnet publish $AgentProject -c Release -r win-x64 --self-contained true `
        -p:PublishSingleFile=false `
        -p:AgentVersion=$Version `
        "-p:AgentUpdatePublicKeyFile=$publicKeyPath"
    if ($LASTEXITCODE -ne 0) {
        throw "Windows agent publish failed. Read the error above."
    }

    $AgentOutput = Join-Path $PSScriptRoot "ITAM.WindowsAgent/bin/Release/net10.0-windows/win-x64/publish"
    if (-not (Test-Path -LiteralPath $AgentOutput -PathType Container)) {
        throw "Published agent output was not found: $AgentOutput"
    }
    if (Test-Path -LiteralPath $PublishDirectory) {
        Remove-Item -LiteralPath $PublishDirectory -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $PublishDirectory | Out-Null
    Copy-Item -Path (Join-Path $AgentOutput "*") -Destination $PublishDirectory -Recurse -Force
    [System.IO.File]::WriteAllBytes((Join-Path $PublishDirectory "server.cer"), $certificateBytes)

    $TrayPublishDirectory = Join-Path $PublishDirectory "Tray"
    New-Item -ItemType Directory -Force -Path $TrayPublishDirectory | Out-Null
    Write-Host "Publishing Windows tray application..." -ForegroundColor Yellow
    & dotnet publish $TrayProject -c Release -r win-x64 --self-contained true `
        "-p:PublishDir=$TrayPublishDirectory/"
    if ($LASTEXITCODE -ne 0) {
        throw "Windows tray application publish failed. Read the error above."
    }
    if (-not (Test-Path -LiteralPath (Join-Path $TrayPublishDirectory "ITAM.WindowsAgent.Tray.exe") -PathType Leaf)) {
        throw "The published tray application was not found: $TrayPublishDirectory"
    }

    Write-Host "Building the MSI installer..." -ForegroundColor Yellow
    & dotnet build $InstallerProject -c Release `
        -p:AgentVersion=$Version `
        "-p:ServerUrl=$ServerUrl" `
        "-p:OutputPath=$OutputDirectory/"
    if ($LASTEXITCODE -ne 0) {
        throw "Windows MSI build failed. Read the error above."
    }

    $MsiPath = Join-Path $OutputDirectory "ITAM.WindowsAgent.msi"
    if (-not (Test-Path -LiteralPath $MsiPath -PathType Leaf)) {
        throw "MSI was not created in: $OutputDirectory"
    }

    Write-Host ""
    Write-Host "Build completed successfully." -ForegroundColor Green
    Write-Host "MSI: $MsiPath"
    Write-Host "Size: $((Get-Item -LiteralPath $MsiPath).Length) bytes"
    Write-Host "Default server: $ServerUrl (can be overridden during installation)."
    Write-Host "The MSI installs the bundled public certificate into the Local Computer Trusted Root store."
    Write-Host "Enrollment happens automatically after installation."
    $exitCode = 0
}
catch {
    Write-Host ""
    Write-Host "BUILD FAILED" -ForegroundColor Red
    Write-Host $_.Exception.Message -ForegroundColor Red
    if ($_.ScriptStackTrace) {
        Write-Host $_.ScriptStackTrace
    }
}
finally {
    Write-Host ""
    Write-Host "Output folder: $OutputDirectory"
    if (-not $NoPause) {
        Read-Host "Press Enter to close this window..." | Out-Null
    }
}

exit $exitCode
