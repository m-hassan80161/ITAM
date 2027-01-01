# Agent Service Protection — Test Report

> **Verdict: no Windows runtime test was executed.** No Windows host, VM or CI
> runner with the Agent installed was available in this task, so every runtime
> item below is **Not executed / Not verified**. Only build/static checks were
> performed. Do not treat this document as evidence that the protection works on a
> real device.

## 1. What was actually executed (2026-12-31 and re-run 2027-01-01)

| Check | Command | Result |
|---|---|---|
| Agent compiles with the new protection code | `dotnet build agent/ITAM.WindowsAgent/ITAM.WindowsAgent.csproj -p:EnableWindowsTargeting=true -t:Rebuild` | **Build succeeded**, 0 warnings / 0 errors (2027-01-01 re-run after the `SY` ACE and failure-flag corrections; cross-target compile only — P/Invoke and ACL code is not exercised at compile time) |
| Backend enrollment/guard tests | `npx jest --runInBand` (backend) | **35 suites passed, 2 skipped; 304 tests passed, 2 skipped** (re-run 2027-01-01 with the same result) |
| Backend type-check | `npx tsc --noEmit -p tsconfig.json` | exit 0 (re-run 2027-01-01) |
| Backend production build | `npm run build` | exit 0 |
| Frontend type-check (incl. unused locals) | `npx tsc --noEmit --noUnusedLocals` | exit 0 |
| Frontend helper tests | `node --test tests/*.test.ts` | 8 passed (re-run 2027-01-01) |
| Agent MSI build (`Package.wxs`) | — | **Not run** (requires Windows + WiX SDK; `build-agent.ps1` refuses to run on non-Windows) |

Nothing in this code set was executed on Windows, therefore:

- the SDDL string was **not** validated by `sc.exe sdshow`;
- `SetServiceObjectSecurity` / `ChangeServiceConfig2` were **not** executed;
- the NTFS/registry ACLs were **not** inspected;
- service recovery was **not** observed.

## 2. Required real-Windows test matrix (must be executed before release)

Run on a clean Windows 10/11 x64 host, then repeat on a domain-joined host.

### 2.1 Service permissions (ordinary user — non-admin)

```powershell
# 1. install
msiexec /i ITAM.WindowsAgent.msi SERVER_URL=https://<approved-host>:8443 /qn
sc.exe qc "ITAM Windows Agent"        # START_TYPE = AUTO_START
sc.exe sdshow "ITAM Windows Agent"    # must equal the SDDL in AGENT_SERVICE_PROTECTION_DESIGN.md

# 2. as a standard user (runas /user:<standard>)
sc.exe stop   "ITAM Windows Agent"                        # expect Access denied (5)
sc.exe pause  "ITAM Windows Agent"                        # expect Access denied (5)
sc.exe config "ITAM Windows Agent" start= disabled        # expect Access denied (5)
sc.exe delete "ITAM Windows Agent"                        # expect Access denied (5)
sc.exe sdset  "ITAM Windows Agent" "D:(A;;GA;;;WD)"       # expect Access denied (5)
net stop      "ITAM Windows Agent"                        # expect System error 5
```

| Test | Expected | Actual |
|---|---|---|
| ordinary user cannot stop | Access denied | **Not executed** |
| ordinary user cannot pause/continue | Access denied | **Not executed** |
| ordinary user cannot change config (disable) | Access denied | **Not executed** |
| ordinary user cannot delete the service | Access denied | **Not executed** |
| ordinary user cannot rewrite the DACL/owner | Access denied | **Not executed** |
| ordinary user cannot start it either (by design) | Access denied | **Not executed** |
| service state is still readable by the tray | status readable | **Not executed** |

### 2.2 Files, credential and registry

```powershell
icacls "C:\Program Files\ITAM\WindowsAgent"
icacls "C:\ProgramData\ITAM\WindowsAgent"
reg query "HKLM\SOFTWARE\ITAM\WindowsAgent" /s
# as a standard user:
echo x >> "C:\Program Files\ITAM\WindowsAgent\ITAM.WindowsAgent.dll"              # expect denied
type "C:\ProgramData\ITAM\WindowsAgent\credential.bin"                            # expect denied
reg add "HKLM\SOFTWARE\ITAM\WindowsAgent" /v ServerUrl /d http://evil             # expect denied
```

| Test | Expected | Actual |
|---|---|---|
| ordinary user cannot modify/replace the exe or DLLs | denied | **Not executed** |
| ordinary user cannot read `credential.bin` | denied | **Not executed** |
| ordinary user cannot write `ServerUrl`/any value in the key | denied | **Not executed** |
| credential survives service restart and reboot | Agent keeps authenticating | **Not executed** |
| credential decrypts only as SYSTEM | user-context `Unprotect` fails | **Not executed** |

### 2.3 Recovery and maintenance

| Test | Expected | Actual |
|---|---|---|
| kill `ITAM.WindowsAgent.exe` → service restarts after ~60 s | auto restart | **Not executed** |
| kill twice → restarts again after ~300 s | auto restart | **Not executed** |
| crash loop does not spin (≥60 s between attempts) | no tight loop | **Not executed** |
| administrator `Stop-Service` stays stopped (no recovery) | clean stop respected | **Not executed** |
| tray "Exit" with the correct password stops the service | `ACCEPTED` | **Not executed** |
| tray "Exit" with a wrong password | `PASSWORD_REJECTED`, service keeps running | **Not executed** |
| 6 rapid wrong passwords | `RATE_LIMITED` | **Not executed** |
| tray exit with the backend offline | `SERVER_UNAVAILABLE`, service keeps running | **Not executed** |
| a non-admin cannot stop the service through the pipe without the password | rejected | **Not executed** |

### 2.4 MSI / GPO / upgrade

| Test | Expected | Actual |
|---|---|---|
| one MSI installs on ≥3 clean machines, no token | all enroll automatically | **Not executed** |
| silent install (`/qn`) | succeeds, service starts | **Not executed** |
| GPO startup script (`Install-ITAMAgent-Gpo.ps1 -ServerUrl …`) | installs and enrolls without a token | **Not executed** |
| service starts after reboot | automatic | **Not executed** |
| major upgrade keeps `install-id` + `credential.bin` | no re-enrollment | **Not executed** |
| MSI repair | no re-enrollment | **Not executed** |
| uninstall as a standard user | blocked by Windows Installer elevation | **Not executed** |

### 2.5 TLS (Agent side, needs a real certificate)

| Test | Expected | Actual |
|---|---|---|
| approved CA certificate + matching hostname | enrollment succeeds | **Not executed** |
| wrong hostname (SAN mismatch) | TLS failure, no enrollment | **Not executed** |
| expired certificate | TLS failure | **Not executed** |
| untrusted/self-signed CA | TLS failure (current lab cert is `CN=10.22.28.82`, see SA-03) | **Not executed** |
| `http://` server URL | Agent refuses (`InvalidOperationException`) | **Not executed** |
| HTTP → HTTPS redirect / 30x on an API call | not followed (`AllowAutoRedirect=false`) | **Not executed** |

## 3. Why these are not "passed"

The protection logic is Windows-specific (`advapi32` P/Invoke, DACL semantics,
service control manager). A successful cross-target compile proves only that the
code is syntactically and type-correct. Claiming a pass would violate the
repository rule *"Do not claim a real Windows test passed unless it was actually
performed on Windows."*

## 4. Known uncertainty to watch during the first real run

1. `SetServiceObjectSecurity` on the service's own handle is expected to succeed as
   SYSTEM; if the platform returns `ERROR_ACCESS_DENIED` (5) the code logs a
   warning and continues **without protection** — check the
   `AgentServiceProtection` skip messages in the Agent log / Event Log.
2. Removing inherited ACLs on `%ProgramFiles%\ITAM\WindowsAgent` could interfere
   with a later MSI patch if Windows Installer does not run as SYSTEM. Verify an
   upgrade after the ACL is in place; if it fails, re-add `TrustedInstaller` with
   full control in `TryTightenDirectory`.
3. The tray app reads the registry key as an ordinary user; it must keep working
   after `HardenRegistryKey`. Re-check the tray status window.
4. The service DACL intentionally denies `SERVICE_START` to users. If support
   needs users to start the service, add `(A;;RP;;;IU)` — do not remove the
   descriptor.
