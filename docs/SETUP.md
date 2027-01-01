# Setup and Operations

## What is active

The platform currently provides IT inventory, employee/admin accounts,
branch-based tickets, and application logs. Registration verifies an email
address using a one-time code sent through SMTP.

Support admins can create tickets for callers, including employee name,
optional email, location, branch and department-based ticket titles, and an
editable opening date. Ticket contact phone numbers may contain a single
digit. Admins, managers, and super admins can browse the unassigned open-ticket queue
across branches and filter it by branch. An admin claiming a ticket moves it to
their assigned branch. Managers and super admins can assign tickets to an
admin in another branch; the receiving admin must confirm acceptance before
the assignment and current branch change. The original branch is retained.
Private solution-progress updates are visible only to admin, manager, and super
admin accounts; employee comments remain separate. The staff-only knowledge
base supports search and PDF, PNG/JPEG, MP4, and WebM attachments up to 25 MB
per file.

Ticket creation is available on its own page, separate from the ticket
register. Tickets receive a chronological display code such as `000001A` while
their UUID remains the internal database identifier. Manager reports can be
filtered by date range, branch, and assigned admin; the closed archive combines
resolved and closed tickets, while monthly totals and repeated problem titles
use the selected report filters.

The tracked-asset registry is separate from automatically collected computer
inventory. It assigns unique type-based IDs such as `PRN-000001` and
`PC-000001`; this generated code is also the asset serial and printable
Code 128 barcode. Assets are linked to registered branches and can optionally
be linked to an administration and an employee. Employee name/email records
are reused by email or registered when first entered. The overview keeps
maintenance and location history concise; full history, maintenance invoices,
and condition photos are available on the asset detail page. Each photo
records its upload time and a snapshot of the asset's branch, administration,
and linked employee.
Administrators manage assignment, branch movement, and maintenance from the
tracked-asset detail page. Managed inventory keeps the assignment state
read-only and links each device to its asset once a manufacturer serial is
available. Employees can view their assigned computers and tracked assets
linked to the same login email on **My Devices & Equipment**; installed-software
records stay available only in the administrative inventory.
Search accepts keyboard-wedge USB scanners and includes an in-browser camera
scanner for Code 128 labels. Camera access requires browser permission and a
secure context (HTTPS, or localhost during local development).

Active Directory synchronization, LDAP connectivity, and AD-based onboarding
are removed. cPanel synchronization, mailbox-password login, and account
linking/provisioning are also removed. Previously imported cPanel records
remain in PostgreSQL and can be viewed by a super administrator; the app does
not make live cPanel calls. Legacy AD and onboarding tables are retained and
are not dropped by the new migration.

## Prerequisites

- Docker and Docker Compose
- Node.js 20+ if running the frontend/backend outside Docker
- PostgreSQL (provided by Compose for local development)
- An SMTP server that can send registration messages
- A configured branch and initial administrator account

## Configure and run locally

1. Copy the example environment file:

   ```bash
   cp .env.example .env
   ```

2. Set secure values in `.env`, including:

   ```env
   POSTGRES_PASSWORD=use_a_unique_database_password
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=use_a_unique_password_at_least_6_characters
   EMAIL_VERIFICATION_SECRET=use_a_random_secret_at_least_32_characters
   MAIL_HOST=smtp.example.com
   MAIL_PORT=587
   MAIL_SECURE=false
   MAIL_USER=itam@example.com
   MAIL_PASSWORD=your_smtp_password
   MAIL_FROM=IT Asset Platform <itam@example.com>
   ```

   `MAIL_USER` and `MAIL_PASSWORD` can both be empty when the SMTP relay does
   not require authentication. Do not commit `.env` or paste secrets into the
   frontend configuration.

3. Start the development stack:

   ```bash
   ./scripts/setup-local-https.sh
   docker compose up -d --build
   ```

For an Agent connecting by the server's IPv4 address, generate a certificate
whose SAN includes that address and restart Nginx:

```bash
./scripts/setup-local-https.sh 10.22.28.82 --replace
docker compose restart nginx
```

The Agent MSI can install the public server certificate automatically. For
already-installed older MSIs, or for a manual installation, copy only
`nginx/certs/server.crt` to each Windows computer through a trusted
administrative channel; never copy `server.key`. In elevated PowerShell, trust
the self-signed certificate and restart the Agent:

```powershell
Import-Certificate -FilePath C:\secure\server.crt `
  -CertStoreLocation Cert:\LocalMachine\Root
Restart-Service -Name "ITAM Windows Agent"
```

The certificate must cover the exact DNS name or IP used by `ServerUrl`.
The Agent keeps normal certificate-chain and hostname validation enabled, so a
self-signed certificate can work only when the exact public certificate is
trusted on the device and its SAN matches `ServerUrl`. The current deployed
certificate/MSI match and Windows trust behavior are **not verified** by this
guide. For production, prefer a certificate issued by the organization's
trusted certificate authority.

**Signing-key warning (C-01):** a release-signing private-key path is present in
Git history. Rotation and the active trust state are **not verified**. The
commands below describe key-generation/build mechanics only; do not assume a
newly generated public key is trusted by the server or already-installed
Agents, and do not continue using a historically exposed private key for
production. Follow an owner-approved staged rotation and verify the public-key
fingerprints and old-key rejection before describing rotation as complete.

The local development Compose stack applies checked-in Prisma migrations
before starting the backend. A migration failure prevents the backend from
starting, rather than leaving the frontend connected to an incompatible
schema. For a one-time manual application, run
`docker compose run --rm --no-deps backend npx prisma migrate deploy`.
Do not use `prisma db push` or `--accept-data-loss` for this database; the
ticket display number migration backfills existing rows before adding its
unique constraint. The tracked-asset migrations add the asset registry,
per-type ID counters, location history, maintenance records, employee links,
maintenance invoices, condition photos, and a database-managed asset-type
catalog. The catalog migration preserves the existing asset types and their
records; these migrations do not reset existing inventory or tickets.

### Baseline a database previously managed with `db push`

If an existing database was created or updated with `prisma db push`, it has
no migration history, and `prisma migrate deploy` stops with `P3005`. Stop the
backend to prevent restart attempts, take a database backup, then compare the
live schema with the Prisma schema:

```bash
docker compose stop backend
docker compose exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > itam-platform-before-baseline.sql
docker compose run --rm --no-deps backend sh -c \
  'npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script'
```

Only continue if the diff contains no unexpected differences and the existing
schema does not already contain `Ticket.ticketNumber`. This one-time baseline
records the migrations already represented by the existing schema without
running their SQL. It intentionally leaves the ticket-number migration
unapplied so that `migrate deploy` can backfill existing tickets:

```bash
docker compose run --rm --no-deps backend sh -c '
  set -eu
  for migration in \
    0_init \
    20261005120000_add_admin_auth \
    20261005221500_add_device_components \
    20261005230000_add_component_specifications \
    20261007110000_add_component_source \
    20261009000000_add_tickets_logs \
    20261009010000_account_lifecycle_remote_support \
    20261009020000_branch_inventory_ticket_transfers \
    20261009030000_cpanel_identity_sync \
    20261009040000_cpanel_hosting_account_owner \
    20261009160000_branch_registry \
    20261009190000_ticket_resolution_owner \
    20261013120000_ticket_metrics_contact \
    20261013130000_dashboard_preferences \
    20261121150000_email_registration_verification \
    20261123100000_assisted_tickets_knowledge_base \
    20261123110000_optional_motherboard_serial_number
  do
    npx prisma migrate resolve --applied "$migration"
  done
'
docker compose run --rm --no-deps backend npx prisma migrate deploy
docker compose up -d backend
```

Do not mark `20261123120000_ticket_display_number` as applied: that migration
must run to assign unique display numbers to existing tickets when that
column is absent. If the schema diff shows unrelated changes, stop before
baselining and reconcile that database state. If `ticketNumber` already exists,
use the specific procedure below only when its schema-diff conditions match.

### Baseline when ticket numbers already exist

Some databases were updated with `db push` and already contain the
`Ticket.ticketNumber` column and its data, but do not have Prisma migration
history. If the read-only schema diff against the current Prisma schema shows
only the asset enum, tables, indexes, and foreign keys as missing, back up the
database, stop the backend, then mark the migrations already represented by
that schema as applied. In this case, include the ticket display-number
migration; do not mark the asset-registry migration as applied:

```bash
docker compose stop backend
docker compose run --rm --no-deps backend sh -c '
  set -eu
  for migration in \
    0_init \
    20261005120000_add_admin_auth \
    20261005221500_add_device_components \
    20261005230000_add_component_specifications \
    20261007110000_add_component_source \
    20261009000000_add_tickets_logs \
    20261009010000_account_lifecycle_remote_support \
    20261009020000_branch_inventory_ticket_transfers \
    20261009030000_cpanel_identity_sync \
    20261009040000_cpanel_hosting_account_owner \
    20261009160000_branch_registry \
    20261009190000_ticket_resolution_owner \
    20261013120000_ticket_metrics_contact \
    20261013130000_dashboard_preferences \
    20261121150000_email_registration_verification \
    20261123100000_assisted_tickets_knowledge_base \
    20261123110000_optional_motherboard_serial_number \
    20261123120000_ticket_display_number
  do
    npx prisma migrate resolve --applied "$migration"
  done
'
docker compose run --rm --no-deps backend npx prisma migrate deploy
docker compose up -d backend
```

This records the existing schema as the migration baseline. `migrate deploy`
then runs the asset-registry migration normally, creating its tables without
dropping or resetting existing application data. Do not use this procedure if
the schema diff contains anything beyond the asset-registry objects described
above.

   Development Compose starts PostgreSQL and applies Prisma migrations before
   starting the backend/frontend containers. Open
   `https://localhost:8443`; the local self-signed certificate will show a
   browser warning until you explicitly trust it. Plain HTTP on port 8080
   redirects to HTTPS.

   Nginx publishes 8080/8443 on every interface (`NGINX_BIND_IP`, default
   `0.0.0.0`), so other devices on the same network can open
   `https://<this-machine-ip>:8443` and the stack keeps working when the machine
   moves to another network or gets a different address. The certificate must
   cover the address you browse to (`./scripts/setup-local-https.sh <ip>
   --replace`). Set `NGINX_BIND_IP=127.0.0.1` in `.env` to keep the proxy
   local-only.

   If the existing backend container reports a missing package after updating
   dependencies, refresh its anonymous dependency volume:

   ```bash
   docker compose up -d --build --renew-anon-volumes backend nginx
   ```

4. Open the frontend at `http://localhost:5173` or the configured Nginx
   endpoint at `http://localhost:8080`. The API is available at
   `http://localhost:3000/api/v1`; Swagger
   documentation is at `http://localhost:3000/api/docs`.

5. Sign in with the initial super administrator configured by
   `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Create at least one branch from the
   branch settings page before employee registration. New self-registered
   accounts always receive the `EMPLOYEE` role; administrators assign any
   elevated role later.

## Email verification and registration

The registration page first requests an email code, then collects the code,
full name, branch, department, and password. Codes expire after 10 minutes. A
code can be resent after 60 seconds, up to three requests per email per hour;
verification is limited to five attempts. The backend stores an HMAC of the
code, never the plain code.

If registration fails, check:

- SMTP host/from and port are configured.
- SMTP credentials are either both configured or both empty.
- `EMAIL_VERIFICATION_SECRET` is a private value of at least 32 characters and
  is the same across all backend instances.
- Outbound SMTP traffic is allowed from the backend.
- At least one branch has been created.

In production, add `EMAIL_VERIFICATION_SECRET`, `MAIL_HOST`, `MAIL_PORT`,
`MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM`, and (when enabling
Windows Agent updates) `AGENT_UPDATE_PUBLIC_KEY` to the GitHub Actions secrets
used by the deploy workflow. The deploy workflow writes them to the
server-side `.env`; keep this file restricted and do not publish SMTP
credentials or signing keys.

## Windows Agent inventory collection

The .NET 10 Worker Service registers a stable installation ID, records active
MAC addresses as the device lookup identity, and sends a lightweight heartbeat
every minute. The
full hardware/software snapshot is sent at enrollment and only again when an
administrator requests an on-demand scan. The dashboard considers a device
online when its last heartbeat was within five minutes. Hardware/software
snapshots include CPU, motherboard, memory, logical disks, and machine-wide
installed software; the signed-in user and Windows domain are also reported.

Apply the additive `20261123150000_windows_agent_platform` Prisma migration
before enabling the Agent endpoints. Back up PostgreSQL first and use
`prisma migrate deploy`; do not use `db push` or reset the database. Agent
enrollment and status records are stored in dedicated tables. Its inventory
snapshots are written through the shared inventory service to the existing
device and hardware tables. Historical inventory is retained; no migration
deletes or rewrites existing device records.

For an initial deployment or an explicitly approved rotation, generate a
dedicated RSA release-signing key pair outside the repository. Keep the private
key offline or in a restricted release system; configure the server with the
base64-encoded public PEM in `AGENT_UPDATE_PUBLIC_KEY`. Mount the persistent
`agent_release_data` volume for MSI packages. The public key configured on the
server must match the key embedded in the MSI; already-installed Agents keep
the public key embedded in their own build and do not gain trust in a new key
automatically:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out agent-release-private.pem
openssl pkey -in agent-release-private.pem -pubout -out agent-update-public.pem
base64 -w0 agent-update-public.pem
```

Set the printed base64 value as `AGENT_UPDATE_PUBLIC_KEY` only as part of the
approved deployment/rotation plan, then restart the backend. Build the MSI on
Windows with .NET 10 SDK, the matching public PEM, and the default server URL:

```powershell
.\agent\build-agent.ps1 `
  -AgentUpdatePublicKeyFile C:\secure\agent-update-public.pem `
  -ServerCertificateFile C:\secure\server.crt `
  -ServerUrl https://itam.example.com:8443 `
  -Version 1.0.5
```

You can also run `build-agent.ps1` without parameters and enter the paths when
prompted. Provide the **public** `agent-update-public.pem` file path, not the
private release-signing key. The script displays build errors and waits for
Enter before closing; pass `-NoPause` when running it from automation.

`ServerCertificateFile` must be a single public PEM X.509 certificate whose
SAN covers the build-time server URL. The build rejects private-key material,
converts the certificate to DER for the MSI, and WiX installs it to
`Local Computer\Trusted Root Certification Authorities` during installation.
Do not pass or distribute `server.key`. When the server certificate changes,
rebuild and redeploy the MSI (or install the new public certificate through
your organization's device-management process).

Copy the `agent` source folder and the public PEM to the Windows build
computer, along with the server's public `server.crt`; these paths are on that
computer. Do not copy generated
`bin` or `obj` folders as build inputs. If they are present, the build script
removes the Agent and installer caches before building, so NuGet/MSBuild
regenerates files such as `project.assets.json` with paths for the current
computer. Restore/build outputs and the MSI remain under the copied `agent`
folder; no source file depends on the original developer's workspace path.

The installer is x64 and targets Windows 10/11 and Windows Server. Install it
directly from the generated MSI, or override the build-time server for a
specific installation. The chosen server URL must match the bundled
certificate, unless that server already chains to a certificate trusted by
Windows. Enrollment happens automatically after installation:

```powershell
msiexec /i .\agent\dist\ITAM.WindowsAgent.msi /qn
msiexec /i .\agent\dist\ITAM.WindowsAgent.msi SERVER_URL="https://other.example.com" /qn
```

The MSI also installs a separate Windows tray app and starts it at the next
interactive Windows sign-in. Its icon appears in the notification area beside
the clock/network icons (it may be under the hidden-icons arrow). Double-click
the icon to see the service state, configured server, HTTPS reachability, and
the latest Agent warning/error from Windows Application events. The tray app
does not replace the background Windows service.

The tray status window displays the configured server URL as read-only; it
cannot be changed from the Agent UI. The URL is set during build/installation.
Closing the status window hides it while leaving the tray icon and Windows
service active. To exit the Agent, right-click its tray icon and choose
**Exit**, then enter the **Protect Password** configured in the web console.
The service validates the password with the configured server over HTTPS and
stops only after the server authorizes the request. If the password is wrong,
not configured, or the server cannot be reached, the Agent remains running.
The tray app starts automatically at the next interactive sign-in; launch
`Tray\ITAM.WindowsAgent.Tray.exe` from the install folder to open it sooner.
The tray status combines service health and server reachability. Its **About**
section reads the installed service assembly version from the service's
registered executable, and **Search for updates** asks the running service to
check the configured release immediately. The web console confirms installation
only after the new version reports its first heartbeat.
System logs are retained for 90 days. The backend prunes older records in
batches at startup and once per day to keep the database from accumulating
unbounded request and error history.

The server URL must be HTTPS with a certificate trusted by Windows. HTTP is
allowed only for loopback development. The current production workflow
generates a self-signed TLS certificate; the MSI can add its public certificate
to the Local Computer Trusted Root Certification Authorities store. Prefer a
certificate issued by the organization's trusted CA for production. Never
disable certificate checks. The server URL is not a secret and can be read by a local
administrator from the MSI command line or Windows registry. Enrollment
creates a unique random credential for that installation; the server stores
only its hash, and the agent protects the credential with Windows DPAPI for
the service account. A fresh installation cannot silently replace an existing
Agent association: if its claimed hardware matches a Device already associated
with any Agent row, the enrollment is routed to administrator identity
resolution. Same-install recovery behavior is handled by the existing Agent
credential lifecycle. The admin console can disable an Agent and reject its
credential. Enrollment remains public by design, so reachable callers can
attempt fake registration and consume resources; hardware identifiers are not
proof of ownership.

On enrollment and when an administrator requests a scan, the Agent writes its
complete inventory to the device, hardware, disk, and installed-software
tables. The inventory page provides **Scan for
all** and **Scan selected** controls for enabled Agents. Offline Agents keep the
request until they reconnect; batch scans are staggered over up to 15 minutes
to reduce network load. Apply the checked-in Prisma migrations before deploying
the backend update. New builds identify laptop/PC form factor and report
physical disk model type, serial number, capacity, and free space.

If an update remains in **Installing** for more than 15 minutes without the
Agent reporting its new version, the device status changes to **Failed**.
Inspect `C:\ProgramData\ITAM\WindowsAgent\updates\install-<version>.log` on
that device to find the Windows Installer error.

Set an Agent management password in the web console before changing the
installed server URL. The password is stored as a salted scrypt hash and is
required to change the server URL, enable/disable or remove an Agent, and publish
an update. On the target device, open an elevated PowerShell window and run:

```powershell
.\Change-ITAMAgentServer.ps1 -ServerUrl https://new-itam.example.com:8443
```

The helper prompts for the management password without echoing it, validates it
with the current server over HTTPS, and only then updates the URL and restarts
the service. If the new URL points to a different database, the Agent automatically
enrolls there and receives a new per-agent credential; if it is the same
database, its existing credential continues to work. The new server URL must be
an HTTPS origin trusted by Windows. Updates can be published to all enabled
Agents or to a selected set; a targeted release is only offered to and
downloadable by those selected Agents. Targeted releases are held until an
administrator clicks **ابدأ التحديث** beside an individual device in the
Agent update table. The Agent receives that approval on its next heartbeat
(normally within one minute); offline devices keep the authorization until
they reconnect. Approve the next device after the previous one reports the
new version installed to run a controlled sequential rollout.

Agent update progress is reported to the server as the package becomes
available, downloads, passes hash/signature verification, and enters
installation. The System Logs page shows the current status for recent Agents
and records failed updates as system errors. An installation is marked
successful only after the new Agent version checks in; a device that stops
reporting during installation is shown with a potentially stale status.
Deployment applies the additive
`20261124140000_agent_update_status` migration before starting the backend.

#### Deploying through Group Policy

1. Put the MSI beside the startup script in SYSVOL, or on another read-only
   share accessible to target computer accounts. The default script path looks
   for the MSI beside the script; pass `-MsiPath` to use another location.
2. The MSI uses its build-time server URL by default. Pass `-ServerUrl` to the
   script only if this GPO should override that value.
3. Store the startup script in the GPO's `Computer Configuration → Policies →
   Windows Settings → Scripts (Startup/Shutdown) → Startup` section. Configure
   PowerShell startup scripts to run, link the GPO to the intended computer
   OU, and test with a small pilot OU first.
4. Ensure the MSI is reachable by target computers and contains the public
   certificate matching the selected server URL before applying the GPO.

The startup script needs only the server URL and MSI path. A computer that
can reach the enrollment endpoint can register a new installation; it receives
only its own credential and inventory access. Keep the enrollment endpoint
reachable only on networks where you intend to install agents, since machines
outside that trust boundary can also attempt to register themselves.

The Windows Agent reports usable IPv4 and IPv6 addresses from active network
interfaces. The console shows them on both the connected-Agent list and device
inventory; loopback, link-local IPv6, and IPv4 auto-configuration addresses are
excluded.

To publish an update, increment the MSI version, rebuild it, and sign the
exact MSI bytes with the offline private key:

```bash
openssl dgst -sha256 -sign agent-release-private.pem -out agent.msi.sig agent.msi
openssl base64 -A -in agent.msi.sig -out agent.msi.sig.txt
```

Open **Agent update**, then upload the MSI and `.sig.txt`. The server verifies the
detached RSA/SHA-256 signature before saving the package. Preserve this release
contract when changing the Agent or server: use the same release-signing key
pair, embed its public key in the Agent, sign the exact MSI bytes with the
matching private key, and upload the MSI with its matching Base64 `.sig.txt`.
The server validates the signature at upload; each Agent verifies both SHA-256
and the signature against its embedded public key before running the installer.
Do not replace this flow with an unsigned upload or change the signature format
without coordinating the server and every Agent release.

Agents check for a release immediately when the service starts and then hourly.
When an Agent detects a newer release, it waits a random interval of up to one
hour before downloading, spreading package traffic across the rollout window.
The hourly check is lightweight; heartbeats continue every minute. A powered-off
Agent checks immediately after its service starts again, regardless of how long
it was offline. The tray UI may require the next user sign-in to show the
updated interface; Windows itself does not need to restart.

Do not publish private signing keys or MSI files containing secrets in source
control. Authenticode-signing the MSI
with your organization’s Windows code-signing certificate is also recommended.

The MSI installer itself is a Windows artifact and must be built and tested on
a Windows machine before rollout. Verify Agent inventory and update reporting
on the production device list after deployment. The Agent does not execute
remote commands.

## cPanel Mails

The admin navigation contains **cPanel Mails**, an internal email and display
name registry used for asset/device assignments and support tickets. Admins can
search the registry by email prefix, add an email with its display name, import
addresses, and delete saved entries. Device and asset assignments can be saved
by email even before a verified active employee account exists. Deleting a
registry entry does not delete the real mailbox or the related internal user
account. The
registry does not connect to cPanel or change mailbox credentials.
The existing `CpanelAccount` data and its historical relation to any internal
account are retained; the `displayName` column is populated from linked
internal-account names where available. Historical cPanel accounts no longer
authenticate with mailbox passwords. An active legacy employee account
without a local password can be claimed through email verification; its
employee role and an existing assigned branch are preserved.

## Database migrations and production deployment

The registration migration creates the email verification challenge table.
The dynamic asset-type migration preserves existing asset types and records
while moving the type list into a database table. These migrations do not
delete existing accounts, cPanel records, AD cache data, onboarding history,
or inventory.

Production deployment:

- Runs on a self-hosted Linux x64 GitHub Actions runner with access to the
  production Docker Compose stack and its persistent PostgreSQL volume.
- Builds and publishes backend, frontend, and Nginx images from the same
  checked-out commit, then deploys those immutable commit-tagged images.
- Backs up PostgreSQL before applying Prisma migrations.
- Applies migrations before starting the application and verifies that the
  ticket-number, tracked-asset, dynamic asset-type, Agent form-factor, and
  Agent update-status schema is present.
- Fails before starting the backend if the migrations are missing or the
  database schema does not match the application release.
- Does not run `prisma db push` against the production database.
- Runs only for pushes to `main` or an explicit manual workflow dispatch; pull
  requests do not deploy production.

The `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` deployment secrets
must match the existing production database. Changing `POSTGRES_DB` does not
rename or create a database in an already initialized PostgreSQL data volume.
Do not use `prisma db push --force-reset` to address a connection or migration
error.

Do not delete the legacy Prisma models or tables if the historical records
must remain available. Take a verified backup before applying future schema
changes.

## API endpoints

### Public

- `POST /api/v1/auth/login` — Local username/email and password login.
- `GET /api/v1/auth/registration/branches` — Branch options for signup.
- `POST /api/v1/auth/registration/code` — Request an email verification code.
- `POST /api/v1/auth/registration/complete` — Verify the code and create an
  `EMPLOYEE` account.
- `POST /api/v1/windows-agent/enroll` — Public HTTPS automatic enrollment by
  design; accepts no enrollment token. The server validates the payload and
  hardware identity, applies enrollment limits/policy, and issues a unique
  per-Agent credential. A fresh installation matching a Device already linked
  to any Agent row is routed to administrator identity resolution; the conflict
  code `DEVICE_ALREADY_HAS_ACTIVE_AGENT` is retained for compatibility.
- `/api/v1/windows-agent/heartbeat` — Per-agent authenticated heartbeat and
  lightweight identity/status update; it returns a pending scan command when
  requested.
- `POST /api/v1/windows-agent/inventory-scan` — Per-agent authenticated
  full-inventory response to an outstanding scan request.
- `POST /api/v1/windows-agent/inventory-scan/failure` — Per-agent authenticated
  report of a failed requested scan.
- `POST /api/v1/agent-management/scans` — Admin-only request to scan all enabled
  Agents or the selected Agent IDs.

Example request sequence:

```bash
curl -X POST http://localhost:3000/api/v1/auth/registration/code \
  -H 'Content-Type: application/json' \
  -d '{"email":"employee@example.com"}'

curl -X POST http://localhost:3000/api/v1/auth/registration/complete \
  -H 'Content-Type: application/json' \
  -d '{
    "email":"employee@example.com",
    "code":"123456",
    "fullName":"Example Employee",
    "password":"replace_with_a_long_password",
    "branch":"Configured Branch"
  }'
```

### Authenticated

- `/api/v1/auth/users` — Account management according to the caller's role.
- `/api/v1/auth/settings` — Current account settings.
- `/api/v1/tickets` — Ticket creation and role-scoped listing/actions.
- `/api/v1/knowledge-base` — Search and manage support knowledge articles
  (authenticated support staff only).
- `/api/v1/inventory` — Device listing and management.
- `/api/v1/agent-management` — Admin-only Windows Agent status, enrollment,
  enable/disable, and signed MSI publishing.
- `GET /api/v1/auth/cpanel/accounts` — cPanel records for administrators.
- `POST /api/v1/auth/cpanel/accounts/import-csv` — administrators can upload a
  UTF-8 CSV using multipart field `file` (maximum 2 MB and 500 rows). An `email`
  or `البريد الإلكتروني` header is accepted, with optional `display name` or
  `اسم العرض`; without a header the first column contains emails. Existing
  records are updated without changing their cPanel status, and missing names
  do not overwrite existing names. The internal activity flag reflects whether
  a matching active employee account exists at import time; it is not a live
  sync and does not verify email ownership.
- Verified employee registration links devices with a matching normalized
  `assignedEmail` only when `ownerId` is empty. Reactivation repeats that
  linking only for an account whose current username still matches its stored
  verified email; administrator-created and older accounts are not treated as
  verified automatically. Changing the username clears that verification.
- `PUT /api/v1/inventory/:id/assignment-email` assigns a registered cPanel
  email with `{ "assignedEmail": "employee@example.com" }`. Both admins and
  super admins can assign devices in any branch; the email can
  have any domain.
  A matching active employee is linked immediately if their email is verified,
  even when the employee belongs to a different branch. Otherwise the assignment
  remains pending. Changes are recorded in the application log.
- Device movement history records changed assignees and inferred branch changes
  for PCs and laptops. Branch movements are detected on inventory reports, using
  the branch rules in effect at that time; a changed rule alone is not a
  movement, and the inferred branch does not prove a physical relocation.
  Existing movements are not reconstructed. History is retained when a device
  is deleted. `GET /api/v1/inventory/:id/movements` is available to admins and
  super admins, with optional `take` (1–100) and `cursor`; it returns `data` and
  `nextCursor`. The device detail screen displays loaded movements in pages of
  ten by default and can request older entries.
- Managed device details offer a CODE128 label using the existing 70 × 45 mm
  asset-label print layout. During transition, each device keeps its inventory
  code such as `DEV-000001`; previously printed compact `DV` codes remain
  scannable. After a hardware report includes a manufacturer computer serial,
  the backend links the managed device to an asset record (or creates one) and
  the printed/scanned barcode becomes the linked asset code (for example
  `PC-000001`). Existing inventory devices without a manufacturer serial are not
  auto-added to assets until a newer Agent report provides that serial.
  Assignment actions are intentionally removed from managed inventory details;
  operators continue assignment and movement workflow from the linked asset.
  In Managed Devices, scan either the inventory code or the linked asset code
  with the camera or a keyboard barcode reader to open the existing
  authenticated device page.
  Camera scanning requires HTTPS (or localhost), permission, and a compatible
  camera. Confirm actual label readability with the intended printer and scanner.

Active Directory and onboarding endpoints are not registered.

## Troubleshooting

| Symptom | Check |
|---|---|
| Registration does not send a code | SMTP settings, relay connectivity, backend logs, and `EMAIL_VERIFICATION_SECRET`. |
| No branch is available in signup | Sign in as super administrator and create a branch. |
| A code is rejected | Confirm it is for the same email, not expired, and entered within the five-attempt limit. Request a replacement after the resend delay. |
| Windows Agent inventory receives an error | Check the Agent update/scan status and inspect `docker logs itam_backend`. |
| API cannot reach PostgreSQL | Check Compose health and `DATABASE_URL`. |
| Existing cPanel account cannot log in | cPanel passwords are no longer used. Claim eligible legacy employee accounts with email verification. |

Useful commands:

```bash
docker compose ps
docker logs itam_backend --tail 200
docker exec -it itam_postgres psql -U itam_admin -d itam_platform
```

## Backups

```bash
docker exec itam_postgres pg_dump -U itam_admin itam_platform > backup.sql
docker exec -i itam_postgres psql -U itam_admin -d itam_platform < backup.sql
```
