# Project Overview

## What the system does

ITAM is an internal IT asset-management platform for Windows device inventory, installed software, manually registered tracked assets, maintenance records and costs, branch-based support tickets, user accounts, a staff knowledge base, application/audit logs, and Windows endpoint collection through an installed Agent.

**Confidence:** Verified from source structure, Prisma models, controllers, Agent code, and existing documentation.

## Business purpose

- Central inventory of PCs/laptops, components, software, employees, branches, and device movement history.
- Separate tracked-asset registry (PCs, laptops, printers, scanners, monitors, other equipment) with maintenance/cost history.
- Branch-aware tickets: assignment, acceptance, transfers, comments, internal progress, attachments, SLA, analytics, resolution history.
- Support knowledge base for recurring problems and solutions.
- Account administration and email-code self-registration.
- Agent administration, signed update publication, and on-demand inventory scans.

## Main users and roles

Role enum: `UserRole` in `backend/prisma/schema.prisma`.

| Role | Purpose | Verified characteristics |
|---|---|---|
| `EMPLOYEE` | Ticket requester; views own assigned equipment | Self-registration creates only this role; no general inventory/software administration. |
| `ADMIN` | Branch/support administrator | Manages assets, devices, tickets, users, lookups and Agent operations within service-level scope checks. |
| `MANAGER` | Manager/monitor for managed branches | Reporting, ticket management, SLA/analytics and scoped logs; branch scope matters. |
| `SUPER_ADMIN` | Full administrator | Highest role; initial account bootstrapped from environment on first startup. |

Exact permissions: see [`AUTHORIZATION_AND_RBAC.md`](./AUTHORIZATION_AND_RBAC.md). Several checks are service-level, not only route-level.

## Main features (part 1: inventory, assets, tickets)

### Device inventory
- Agent enrollment/heartbeat; on-demand full scans. CPU, motherboard, RAM, disks, OS, form factor, IP/MAC, logged-in user, installed software.
- Manual components + change history; device ↔ tracked-asset linking; barcode lookup and Code 128 labels; assigned email/owner; movement history.
- Source: `backend/src/modules/inventory/`, `agent/ITAM.WindowsAgent/DeviceInventoryCollector.cs`.

### Tracked assets and maintenance
- Registry separate from collected inventory; dynamic asset types; generated asset codes/labels; employee/branch/location/photos; maintenance catalog, records, items, invoices, costs, logs, reports, analytics; retirement.
- Source: `backend/src/modules/assets/`.

### Tickets
- Employee tickets and assisted tickets; branch queues, assignment/acceptance, transfers, comments, attachments, private progress, SLA policies/targets, status history, sequential display numbers.
- Source: `backend/src/modules/tickets/`.

## Main features (part 2: knowledge, accounts, Agent, logs)

### Knowledge base
- Staff searchable articles; PDF/PNG/JPEG/MP4/WebM attachments up to 25 MB.
- Attachments are currently stored as Base64 data URLs in PostgreSQL.
- Source: `backend/src/modules/tickets/knowledge-base.controller.ts`.

### Accounts and cPanel registry
- Local password login, email-code registration/password reset via SMTP, session cookies.
- cPanel mail/display-name registry for assignments and assisted tickets. It is **not** live mailbox provisioning/sync and does not enable cPanel password login.
- Source: `backend/src/modules/auth/`.

### Windows Agent
- .NET Worker Service + Windows Forms tray app; signed MSI updates verified by hash + RSA signature on the Agent.
- Source: `agent/`, `backend/src/modules/windows-agent/`. Details: [`WINDOWS_AGENT.md`](./WINDOWS_AGENT.md).

### Logs, lookups, analytics
- Backend/frontend logs with retention pruning; dynamic lookup options; ticket/asset/maintenance analytics and dashboards.

## Overall project status

**Verified from source:**
- Multi-tier system (React + NestJS + PostgreSQL/Prisma + Windows Agent + Docker/Nginx + GitHub Actions).
- Backend feature modules are wired through the application module; consult [`MODULES.md`](./MODULES.md) for responsibilities rather than relying on a volatile controller count.
- Existing backend validation results in older sections are historical and are not new test results from this documentation remediation.
- System is still stabilizing. C-01 signing-key rotation/containment is **Not Verified**; C-02 public tokenless enrollment is an approved design with residual abuse risks, not a Critical finding solely because it is public. M-14 anti-takeover fix is source/test verified; see [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md).

## Retired / inactive areas (do not delete without approval)

- AD sync/LDAP/AD onboarding: inactive; tables retained to preserve history.
- cPanel sync/mailbox-password auth/provisioning: removed; `CpanelAccount` history retained.
- Legacy public PowerShell inventory ingestion: retired; Agent ingestion is active.

## Not verified (do not assume)

- Production data volume, user/endpoint counts, response times, or firewall posture.
- Whether all deployed Agents run the latest build.
- Whether the historically exposed signing key was copied outside local Git history.
- Whether signing-key rotation, active server/Agent key alignment, or old-key rejection has been verified.
- Production backup/restore success beyond workflow configuration reviewed.
