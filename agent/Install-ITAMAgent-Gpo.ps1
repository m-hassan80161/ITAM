param(
    [string]$MsiPath = (Join-Path $PSScriptRoot "ITAM.WindowsAgent.msi"),
    [string]$ServerUrl = ""
)

$ErrorActionPreference = "Stop"

$LogDirectory = Join-Path $env:ProgramData "ITAM\WindowsAgent\deployment"
$LogPath = Join-Path $LogDirectory "gpo-install.log"
$InstallDirectory = Join-Path $env:ProgramFiles "ITAM\WindowsAgent"
$CredentialPath = Join-Path $env:ProgramData "ITAM\WindowsAgent\credential.bin"
$ServiceName = "ITAM Windows Agent"

New-Item -ItemType Directory -Force -Path $LogDirectory | Out-Null

function Write-DeploymentLog {
    param([string]$Message)
    # No credential, token or password is ever written to this log.
    Add-Content -LiteralPath $LogPath -Value "[$(Get-Date -Format s)] $Message"
}

try {
    if ($ServerUrl -and $ServerUrl -notmatch "^https://[^/]+(?::\d+)?/?$") {
        throw "ServerUrl must be an HTTPS origin without an API path."
    }

    $installedExecutable = Join-Path $InstallDirectory "ITAM.WindowsAgent.exe"
    $isInstalled = (Test-Path -LiteralPath $installedExecutable) -and
        [bool](Get-Service -Name $ServiceName -ErrorAction SilentlyContinue)

    if ($isInstalled) {
        # Idempotent: an installed Agent is never reinstalled by GPO. Software updates
        # are delivered by the ITAM backend, not by redistributing the MSI. Enrollment
        # is automatic and needs no per-device secret, so an installed-but-unenrolled
        # host only needs its service running (and the correct server address).
        if (-not (Test-Path -LiteralPath $CredentialPath)) {
            Write-DeploymentLog "Agent is installed but has no credential yet; automatic enrollment runs on the next service start."
            $service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
            if ($service -and $service.Status -ne "Running") {
                Start-Service -Name $ServiceName -ErrorAction Stop
                Write-DeploymentLog "Started the Agent service so it can enroll automatically."
            }
        }
        else {
            Write-DeploymentLog "Agent is installed and enrolled; no action taken."
        }
        exit 0
    }

    if (-not (Test-Path -LiteralPath $MsiPath -PathType Leaf)) {
        throw "The MSI is unavailable at the deployment share."
    }

    Write-DeploymentLog "Starting silent MSI installation (automatic enrollment, no token)."
    $arguments = @("/i", "`"$MsiPath`"", "/qn", "/norestart")
    if ($ServerUrl) {
        $arguments = @("/i", "`"$MsiPath`"", "SERVER_URL=`"$ServerUrl`"", "/qn", "/norestart")
    }
    $process = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" `
        -ArgumentList $arguments -Wait -PassThru -WindowStyle Hidden

    if ($process.ExitCode -notin @(0, 3010)) {
        throw "MSI installation failed with exit code $($process.ExitCode)."
    }

    Write-DeploymentLog "MSI installation completed with exit code $($process.ExitCode). The Agent enrolls automatically."
    exit 0
}
catch {
    Write-DeploymentLog "Deployment failed: $($_.Exception.Message)"
    exit 1
}

