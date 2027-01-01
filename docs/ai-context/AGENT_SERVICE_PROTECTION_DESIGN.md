# Agent Service Protection — Design

> Status: **implemented in the working tree** (uncommitted). Compiles for
> `net10.0-windows`, but **no Windows host was available**, so every runtime claim
> in this document is **Not verified**. The exact verification procedure that must
> be executed on a real machine is in
> [`AGENT_SERVICE_PROTECTION_TEST_REPORT.md`](./AGENT_SERVICE_PROTECTION_TEST_REPORT.md).
>
> **2027-01-01 re-review (code + docs re-checked):** two corrections were applied to
> `AgentServiceProtection.cs` — the `SY` ACE now carries the full mask (the previous
> default mask would have blocked the Agent's own SYSTEM-run `msiexec` major upgrade
> from reconfiguring/deleting the service), and
> `SERVICE_CONFIG_FAILURE_ACTIONS_FLAG` was added so non-crash non-zero exits are
> recovered too. Both changes are compile-verified only.

## 1. Objective and honest scope

Business requirement: an ordinary user must not be able to stop, disable,
reconfigure, delete or uninstall the Windows Agent, nor tamper with its binaries,
configuration or credential — while an authorised administrator must still be
able to perform maintenance.

Three distinct levels must never be conflated:

| Level | Guarantee | Defeatable by |
|---|---|---|
| 1. Ordinary user | **Blocked** by the Windows security model (service DACL, NTFS/registry ACLs, perMachine MSI). | — |
| 2. Authorised maintenance | Allowed only through a server-verified, rate-limited, audited password flow, or by an administrator using Windows tools. | — |
| 3. Local Administrator / SYSTEM | **Cannot be prevented.** A local admin can take ownership, rewrite the DACL, `sc.exe stop/delete`, kill the process or uninstall the MSI. | Local admin / SYSTEM |

Nothing in this design claims level 3 protection. What level 3 tampering does is
leave evidence (audit log, service event log) and the Agent re-applies its ACLs on
the next start.

## 2. Threat model (level 1)

| Threat | Control |
|---|---|
| `sc.exe stop "ITAM Windows Agent"`, `net stop`, services.msc | Service DACL: users have no `SERVICE_STOP` |
| Pause/continue, "disable" from services.msc | No `SERVICE_PAUSE_CONTINUE`, no `SERVICE_CHANGE_CONFIG` |
| `sc.exe delete` | No `SERVICE_DELETE` |
| `sc.exe sdset` by a non-admin | No `WRITE_DAC` / `WRITE_OWNER` |
| Replacing `ITAM.WindowsAgent.exe` / DLLs | Install directory ACL: users get read+execute only; `%ProgramData%` is SYSTEM+Administrators only |
| Editing `ServerUrl` in the registry | HKLM key ACL: users read-only (needed by the tray app) |
| Reading `credential.bin` | DPAPI `CurrentUser` in the SYSTEM profile **and** directory ACL SYSTEM+Administrators |
| Stopping the service through the tray "Exit" | Named pipe requires a password verified server-side (rate limited, audited) |
| MSI uninstall by a user | perMachine install → Windows Installer requires elevation |

## 3. Service DACL (exact)

Applied by `agent/ITAM.WindowsAgent/AgentServiceProtection.cs` on **every service
start** with `SetServiceObjectSecurity(hService, DACL_SECURITY_INFORMATION, sd)`
(opened with `WRITE_DAC | SERVICE_CHANGE_CONFIG`). Running as `LocalSystem`, the
service owns its own descriptor, so this is self-healing.

```text
D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)
  (A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)
  (A;;CCLCSWLOCRRC;;;IU)
  (A;;CCLCSWLOCRRC;;;SU)
```

Service object access-right decoding (SC_* bits):

| SDDL | Right | Meaning |
|---|---|---|
| CC | SERVICE_QUERY_CONFIG | read configuration |
| DC | SERVICE_CHANGE_CONFIG | change configuration / disable |
| LC | SERVICE_QUERY_STATUS | read status |
| SW | SERVICE_ENUMERATE_DEPENDENTS | list dependents |
| RP | SERVICE_START | start |
| WP | SERVICE_STOP | **stop** |
| DT | SERVICE_PAUSE_CONTINUE | **pause/continue** |
| LO | SERVICE_INTERROGATE | interrogate |
| CR | SERVICE_USER_DEFINED_CONTROL | user control |
| SD | DELETE | **delete the service** |
| RC | READ_CONTROL | read the DACL |
| WD | WRITE_DAC | **change permissions** |
| WO | WRITE_OWNER | **change owner** |

Effective permissions:

| Principal | Effective service rights |
|---|---|
| `SY` LocalSystem | full (CCDCLCSWRPWPDTLOCRSDRCWDWO) |
| `BA` Administrators | full (CCDCLCSWRPWPDTLOCRSDRCWDWO) |
| `IU` INTERACTIVE (logged-on user) | CC, LC, SW, LO, CR, RC — **no stop, no pause, no config, no delete, no WRITE_DAC/WRITE_OWNER, no start** |
| `SU` SERVICE (service accounts) | same read-only set as IU |
| Everyone else | nothing |

`SY` deliberately keeps the **full** mask instead of the Windows default
`CCLCSWRPWPDTLOCRRC`. The Agent installs its own updates by launching
`msiexec /i` from the LocalSystem service, and a major upgrade has to stop,
reconfigure **and delete** this service object; without
`SERVICE_CHANGE_CONFIG`/`DELETE` for SYSTEM that self-update path would fail with
access denied. Granting SYSTEM the full mask is not an escalation — LocalSystem
can already take ownership of any local object. Interactive users (the population
this protection targets) are unaffected by that difference.

The same mask also makes the hardening itself reliable: re-applying the descriptor
on the next start needs `WRITE_DAC` **and** `SERVICE_CHANGE_CONFIG` on the object
(`AgentServiceProtection.Apply` → `OpenServiceW`). With the default mask that only
worked because LocalSystem happened to be the object owner — an administrator-run
MSI install (owner = Administrators) would have made every later start log "service
DACL could not be applied" and skip the hardening. The full mask removes that
dependency.

The default Windows descriptor for a service object is
`D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)`.
Versions of Windows and third-party installers that relax it (for example by
adding `(A;;RPWP;;;AU)` so a logged-on user can start/stop) are exactly what this
explicit descriptor overrides and re-applies on every start.

Verification on a device:

```powershell
sc.exe sdshow "ITAM Windows Agent"
# as a standard user:
sc.exe stop "ITAM Windows Agent"                     # → OpenService FAILED 5: Access is denied
sc.exe config "ITAM Windows Agent" start= disabled    # → Access is denied
sc.exe delete "ITAM Windows Agent"                   # → Access is denied
```

## 4. Recovery actions

Configured by the same class via `ChangeServiceConfig2(SERVICE_CONFIG_FAILURE_ACTIONS)`:

| Field | Value |
|---|---|
| Reset period | 3600 s (failure counter resets after an hour of healthy running) |
| Action 1 | restart after 60 000 ms |
| Action 2 | restart after 300 000 ms |
| Action 3 | none |
| `SERVICE_CONFIG_FAILURE_ACTIONS_FLAG` | enabled (`FailureActionsOnNonCrashFailures`) — a non-zero service exit counts as a failure, not only a hard crash |

Rationale: a crashed agent comes back on its own, but the minimum 60 s delay plus
the reset period means there is no tight restart loop. After the two restarts the
service stays stopped until an administrator intervenes, which prevents an
endless failure loop (e.g. a corrupted install) from hammering the endpoint.
A deliberate `Stop-Service` (or the authorized maintenance exit, which stops the
host cleanly with exit code 0) is **not** treated as a failure by Windows, so
maintenance is unaffected.

Failures are recorded by Windows (System event log, Service Control Manager) and
by the Agent's own logging; no credential, password or token is written to the
event log or to the application log.

## 5. File, registry and directory ACLs

| Location | ACL | Applied by |
|---|---|---|
| `%ProgramFiles%\ITAM\WindowsAgent` (exe + DLLs + public key + `.ps1`) | SYSTEM: full, Administrators: full, Users: read+execute, inheritance disabled | `AgentServiceProtection.TryHardenInstallDirectory` (every start); MSI installs into the perMachine Program Files tree |
| `%ProgramData%\ITAM\WindowsAgent` (credential, install-id, staged updates, update markers, deployment log) | SYSTEM: full, Administrators: full, **no user access** | `AgentConfiguration.HardenDirectory` + `AgentServiceProtection.TryHardenProgramData` |
| `HKLM\SOFTWARE\ITAM\WindowsAgent` | SYSTEM/Administrators: full, Users: read only (tray app shows `ServerUrl`) | `AgentConfiguration.HardenRegistryKey` (every start) |
| `credential.bin` / `credential.bin.next` | file inside a SYSTEM-only directory; content DPAPI-encrypted; hidden; atomic write via `.tmp` + `File.Move(overwrite)` | `AgentConfiguration.WriteProtected` / `WriteAtomic` |
| Update staging (`updates\*.msi`, `install-*.log`) | inside the SYSTEM-only state directory; MSI verified by SHA-256 + RSA/SHA-256 before execution | `AgentWorker.InstallUpdateAsync` |

Notes:
- DLL search order is not modified by the Agent; .NET resolves its own assemblies
  from the application directory, which is not user-writable after hardening.
- MSI repair/upgrade runs as SYSTEM and therefore still works with these ACLs.
- Legacy `EnrollmentToken` registry values are deleted at startup
  (`AgentConfiguration.RemoveLegacyEnrollmentToken`) because the key is readable
  by users.

## 6. Named pipes (local IPC)

| Pipe | ACL | Authorisation |
|---|---|---|
| `\\.\pipe\ITAM.WindowsAgent.Exit` | SYSTEM: full, Administrators: full, Authenticated Users: read+write | JSON `{password}`; 1 024-byte cap; 10 s timeout; one request per 5 s; password verified **server-side** (scrypt, per-installId + per-IP rate limit); the only possible effect is "stop the service" |
| `\\.\pipe\ITAM.WindowsAgent.UpdateCheck` | same | literal `CHECK_UPDATE` command only; 30 s throttle; triggers a local update check |

Deliberate decisions:
- Authenticated Users keep read/write on the pipes so a standard user can *ask*
  for maintenance; the secret is verified by the server, never locally, so
  patching the tray cannot authorise anything (and patching the service needs
  admin anyway).
- The pipe never accepts a command name from the caller and never executes a
  server-supplied command, so a malicious server response cannot cause code
  execution.
- `M-10` remains **partially** open: the pipe ACL is intentionally wider than
  Administrators+SYSTEM (also recorded in `SECURITY_AUDIT.md` /
  `KNOWN_ISSUES.md`). Narrowing it further would remove standard-user maintenance
  entirely.

## 7. Maintenance-password authorisation

**What exists:** one fleet-wide maintenance password stored **only** as a
`scrypt` hash + salt in `WindowsAgentConfigurationPassword` (singleton `global`),
set by an administrator with `agents.config_password.manage`. It is never in the
MSI, never in source, never in the Agent, never in logs, and never returned by any
API.

Flow for an ordinary user:

```text
tray "Exit" ─► password dialog ─► named pipe ─► service
   service ── POST /windows-agent/configuration/authorize-exit {installId,password} (HTTPS)
   server: agent must exist + be enabled; scrypt verify; 5 failures / 15 min per
           installId; Nginx limit_req (5 r/m); audit on success and failure
   → 200 {authorized:true} → the service stops itself (200 only)
```

**What this protects:** an ordinary user cannot stop the service without the
password: the service DACL blocks `sc stop`, and the only remaining path
(tray/pipe) needs the server-verified password.

**What it does NOT protect (explicit):**

1. A local Administrator or SYSTEM can always stop or delete the service with
   `sc.exe`, services.msc, `taskkill`, or by uninstalling the MSI. No password can
   change that.
2. The password is shared across the whole fleet — it is **not** per device. It is
   rotatable (an administrator sets a new one; only the hash changes) and each use
   is scoped to a registered, enabled Agent, but one leaked password unlocks
   maintenance on every device.
3. With the password an attacker can stop the Agent (they still cannot read the
   credential: DPAPI-protected in the SYSTEM profile).
4. If the backend is unreachable the request is refused (`SERVER_UNAVAILABLE`), so
   password-based maintenance does not work while the server is down; an
   administrator must use Windows tools.

**Why not a per-device password:** a human-typed per-device secret must be
*issued* per device — reintroducing exactly the per-device provisioning and
distribution this redesign removes — and it would have to be stored recoverably on
the endpoint for support staff. The implemented compromise is per-device
*scoping* (bound to `installId` + enabled state), rate limiting and full auditing.
Per-device maintenance credentials remain a documented follow-up in
`KNOWN_ISSUES.md`.

**Why not a local-only password check:** a password compared inside the service
binary can be bypassed by `sc.exe stop` or by patching the binary, so it would be
security theatre. The implemented check is server-side, and the service DACL is
what actually stops ordinary users.
