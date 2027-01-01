# Architecture

## Current runtime

The source-defined application is a React/TypeScript frontend, a NestJS API,
and PostgreSQL accessed through Prisma. Docker Compose provides the local
development stack; production uses prebuilt images and applies Prisma
migrations during deployment. A source description does not establish which
version or migration state is active in a particular environment.

The active backend modules are:

- **Authentication and users** — local password authentication, cookie
  sessions, email-code registration, account management, role/permission data,
  and a read-only view of historical cPanel mailbox imports.
- **Inventory** — Windows Agent ingestion through a shared inventory service,
  device and component management, employee ownership for PCs and laptops, and
  inventory queries. Employees can view their assigned computers and tracked
  assets without access to installed-software inventory. The legacy public
  PowerShell ingestion endpoint has been retired; existing device records are
  retained.
- **Tickets** — employee ticket creation, branch-aware administration,
  comments, attachments, assignment, transfers, and private progress history.
  Admins, managers, and super admins can browse the unassigned open-ticket
  queue across branches and filter it by branch. When an admin claims a ticket
  or accepts an assignment, its current branch follows that admin while its
  origin branch remains recorded. Internal progress updates have a separate
  role-protected API and are not included in employee ticket responses.
  A sequential six-digit display number is separate from the UUID primary
  key. Manager reporting aggregates monthly volume, repeated problem titles,
  branches, and assignees using report filters.
- **Assets** — tracked asset register, assignment, maintenance, and analytics.
- **Windows Agent** — public automatic enrollment, per-Agent credential
  authentication, inventory collection, device identity resolution, and signed
  update distribution.
- **Permissions** — global permission enforcement in addition to selective
  role guards and service-level scope checks.
- **Notifications** — user-scoped notification delivery and read state.
- **Software Compliance** — software policy management and on-demand evaluation
  against inventory; migration application is environment-specific.
- **Lookups** — shared branch and catalog options.
- **Logs** — backend and frontend operational/audit logs.

The root `AppModule` also imports shared Prisma, security, and health modules;
the module list above is the feature-module inventory.

The frontend includes the ticket dashboards, user/account management,
inventory, settings, and the historical cPanel archive. Account registration
creates `EMPLOYEE` accounts only; role elevation remains an administrator
operation. The initial system administrator is bootstrapped separately from
`ADMIN_USERNAME` and `ADMIN_PASSWORD`.

## Email registration

1. The unauthenticated registration page loads the configured branch list.
2. The applicant requests a code for an email address.
3. The backend stores only an HMAC of the code, expires it after 10 minutes,
   and sends the code through the configured SMTP server.
4. The applicant submits the code, name, branch, and password.
5. The backend validates and consumes the code atomically, then creates an
   `EMPLOYEE` account with a scrypt password hash.

Codes are limited to three sends per email in an hour, with a 60-second
resend delay and five verification attempts. Existing local accounts are not
re-registered. An active legacy cPanel-imported employee without a local
password can claim that existing account after verifying its email; its
employee role and any administrator-assigned branch are preserved.

## Authentication and authorization

User authentication is session-cookie based. The global `AuthGuard` validates
the session; the global `PermissionsGuard` is registered after it and enforces
declared permission keys. `RolesGuard` remains selectively applied and permits
routes without role metadata, so role and branch/ownership checks in services
remain important. `SUPER_ADMIN` receives the source permission catalog
synthetically; effective role/user grants are database- and environment-specific.

The Windows Agent uses a separate per-Agent credential. Agent controller routes
are `@Public()` relative to the user-session guard; routes requiring an Agent
credential use `WindowsAgentGuard`, which hashes the presented credential and
rejects disabled, deleted, or revoked rows. Administrative Agent-management
routes use the user auth/permission/role/password controls.

## Agent enrollment and TLS boundary

The product design is one common MSI with automatic enrollment over HTTPS and
no per-MSI or shared enrollment token. The public enrollment endpoint validates
the request, applies source-defined Nginx/backend limits and checks the global
policy. If the policy table is unavailable, the current source defaults
enrollment to enabled and logs a warning, so this kill switch is not fail-closed
in that condition. It resolves device identity and issues a unique credential
whose hash is stored server-side.
Hardware identifiers are client claims, not secrets. A fresh installation
matching a Device that has any associated Agent row is routed to administrator
identity resolution. Public enrollment still has fake-registration and
resource-exhaustion residual risks; source controls do not establish deployment
behavior.

The Agent rejects non-HTTPS server URLs except loopback HTTP, uses default
certificate validation, and disables redirects. The MSI installs a public
server certificate into the Local Machine Root store. The deployed endpoint
certificate, SAN match, MSI certificate match, and Windows trust behavior must
be verified in the target environment.

## Retired integrations and retained data

Active Directory synchronization, LDAP access, and AD-based onboarding are no
longer registered or exposed by the application. cPanel UAPI synchronization,
IMAP password authentication, and account link/provision actions have also
been removed. The `CpanelAccount` records and legacy AD/onboarding tables stay
in the Prisma schema and database to avoid deleting existing data. The
super-administrator cPanel page is read-only and displays the saved cPanel
history; no live cPanel calls are made.

## Persistence and deployment

Prisma models and ordered SQL migrations define the database. The email
registration migration adds only `EmailVerificationChallenge`; it does not
drop or rewrite historical cPanel, AD, or onboarding records. Production
deployment backs up PostgreSQL before applying migrations. Do not remove the
legacy models or create destructive migrations unless historical-data removal
is explicitly intended.

## Configuration boundaries

- `EMAIL_VERIFICATION_SECRET` is a private random secret of at least 32
  characters used to HMAC verification codes.
- `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, and
  `MAIL_FROM` configure SMTP. User/password may both be empty for a trusted
  relay that does not require SMTP authentication.
- `.env` is ignored by Git. Production values belong in the deployment
  environment/secrets, not source control.
- Production is served behind Nginx HTTPS. Session cookies are HttpOnly and
  Secure in production.
