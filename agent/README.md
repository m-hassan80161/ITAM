# Building the Windows Agent locally

## Requirements

- Windows x64
- .NET 10 SDK
- PowerShell 5.1 or later
- Internet access for the first NuGet restore

The WiX SDK and extensions are restored by the installer project; no separate WiX
installation is normally needed.

## Build from PowerShell

Open PowerShell in the repository root and run:

```powershell
.\agent\build-agent.ps1
```

The script prompts for:

1. `agent-update-public.pem` — the Agent update **public** key. Never use or copy
   `agent-release-private.pem`.
2. `server.crt` — the public TLS certificate for the server selected below.
   Do not use `server.key`.
3. The server HTTPS origin, for example `https://10.22.28.13:8443`.

The Agent version is read from
[`ITAM.WindowsAgent/ITAM.WindowsAgent.csproj`](./ITAM.WindowsAgent/ITAM.WindowsAgent.csproj).
Change the `AgentVersion` value there before building. You can optionally
override it by passing `-Version "x.y.z"` to the script.

To supply the values without prompts:

```powershell
.\agent\build-agent.ps1 `
  -AgentUpdatePublicKeyFile "C:\path\to\agent-update-public.pem" `
  -ServerCertificateFile "C:\path\to\server.crt" `
  -ServerUrl "https://10.22.28.13:8443"
```

The MSI is written to `agent\dist\ITAM.WindowsAgent.msi`.
The script also regenerates files under `agent\ITAM.WindowsAgent.Installer\publish`
as intermediate build inputs. Do not edit files in that `publish` folder manually.

Use the certificate and URL for the same environment. For production, the
certificate must be the production server's public certificate and must be valid
for the production IP or hostname.
