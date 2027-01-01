# ITAM — Current System State Analysis

> **Investigation-only report.** No application code, schema, migrations, Docker config, or services were changed.
>
> - Investigation date: 2026-12-31
> - Branch: `devolp` (verified via `git branch --show-current`)
> - Working tree: contains uncommitted changes (verified via `git status --short`); this analysis reflects the **current working tree**, not a committed snapshot.
> - Evidence labels used throughout: **Verified** (read directly in source/config/DB schema), **Documented** (stated in repo docs, not re-tested live), **Not verified** (requires live DB/runtime/credentials to confirm).

---

## 1. Executive Summary

ITAM is a multi-tier internal IT asset-management platform composed of:

- **Frontend:** React 18 + TypeScript + Vite 7 SPA (Arabic RTL), React Router 7, TailwindCSS, Axios.
- **Backend:** NestJS 10 on Express, global prefix `/api/v1`, Prisma 5, PostgreSQL 16.
- **Windows Agent:** .NET 10 Worker Service + WinForms tray + WiX MSI (source under `agent/`).
- **Infrastructure:** Docker Compose (dev + prod), Nginx reverse proxy, GitHub Actions CI/CD.

**Key verified findings**

1. **Authentication** is cookie-session based (no user JWT). `AuthGuard` is a global `APP_GUARD`; sessions are random 32-byte tokens stored as SHA-256 hashes in `AdminSession`.
2. **Authorization** is layered:
   - Global `AuthGuard` (session + active account).
   - Global `PermissionsGuard` reading `@Permissions(...)` metadata against a 70-key catalog (dynamic, DB-backed; SUPER_ADMIN synthetic full access).
   - Extensive **service-level** checks (branch scope, ownership, assignment) in `TicketsService` and `TicketAccessService`.
   - **Important:** `RolesGuard`/`@Roles(...)` are defined and `RolesGuard` is registered as a provider, but **no controller carries `@Roles(...)` and `RolesGuard` is never applied** (0 usages verified). Existing docs that describe `@Roles` on assets/inventory/etc. are **stale**.
3. **Tickets** use a normalized 3-status model: `OPEN`, `IN_PROGRESS`, `CLOSED`. Legacy enum values `WAITING_USER`/`RESOLVED` remain in Postgres and are normalized on input/read.
4. **Assignment** is not automatic except for staff-created "support call" tickets (auto-assigned to the creating staff member). Otherwise: ADMIN self-claims unassigned employee-created tickets; MANAGER/SUPER_ADMIN assign; ADMINs can request transfers.
5. **Background jobs:** there is no external scheduler/queue. Only three in-process `setInterval` timers exist (session/account purge, log retention purge, rate-limiter pruning).

---

## 2. Project Architecture

### 2.1 Runtime topology

```mermaid
flowchart LR
  B[Browser SPA - React 18] -- HTTPS --> N[Nginx]
  N -- "/" --> F[Frontend - Vite preview :5173]
  N -- "/api/" --> K[NestJS backend :3000]
  K -- Prisma --> P[(PostgreSQL 16)]
  A[Windows Agent .NET] -- "HTTPS + Bearer secret /api/v1/windows-agent/*" --> K
  K -- volume --> R[/agent_release_data/]
```

- **Verified:** `nginx/default.conf`, `nginx/production.conf`, `docker-compose.yml`, `docker-compose.prod.yml`, `backend/src/main.ts`.

### 2.2 Frontend

- Entry: `frontend/src/main.tsx` → router/session bootstrap in `frontend/src/App.tsx`.
- `App.tsx`: calls `authApi.me()` on mount; renders `PermissionProvider` and wraps routes in `PermissionGuard`; route→permission map in `frontend/src/lib/route-permissions.ts`.
- Pages under `frontend/src/pages/` (34 files, verified by `ls`).
- API clients: `frontend/src/lib/api.ts` (Axios, `withCredentials: true`), `frontend/src/lib/ticketsApi.ts`, `frontend/src/lib/logsApi.ts`.
- Ticket UI components: `components/TicketCard.tsx`, `components/TicketForm.tsx`, `components/AdminTicketIntakeForm.tsx`, `components/tickets/{TicketList,TicketRow,TicketDetails,TicketProgressPanel}.tsx`, `EmployeePicker.tsx`, `EmployeeCreateDialog.tsx`.
- Permission context: `frontend/src/lib/permissions.tsx` (`hasPermission`, `canAccessRoute`, `isSuperAdmin`). Fed by `GET /auth/me` `permissions[]`; auto-refreshes on window focus/visibility.

### 2.3 Backend

- Bootstrap (`backend/src/main.ts`): `NestFactory.create(..., { bodyParser:false })`, disables `x-powered-by`, express JSON/urlencoded 2 MB, CORS allowlist from `FRONTEND_ORIGIN` with credentials, global prefix `api/v1`, global `ValidationPipe({ whitelist:true, transform:true })`, Swagger at `/api/docs` only when `NODE_ENV !== 'production'` or `SWAGGER_ENABLED=true`, listens on `0.0.0.0:PORT`.
- Root module (`backend/src/app.module.ts`): `ConfigModule` (global) + `PrismaModule`, `SecurityModule`, `HealthModule`, `AuthModule`, `InventoryModule`, `TicketsModule`, `AssetsModule`, `WindowsAgentModule`, `PermissionsModule`, `NotificationsModule`, `LogsModule`, `LookupsModule`.
- 14 controllers (verified list under `backend/src/modules/**/*.controller.ts`):
  `auth`, `inventory`, `assets`, `assets/analytics`, `tickets`, `tickets/analytics`, `tickets/sla`, `knowledge-base`, `windows-agent`, `agent-management`, `logs`, `lookups`, `notifications`, `roles/permissions` (permissions.controller). Plus `common/health`.
- Pattern: `*.controller.ts` (HTTP + decorators) → `*.service.ts` (business logic + Prisma) → `dto/` (class-validator).

### 2.4 Database

- PostgreSQL 16 via Prisma 5 (`backend/prisma/schema.prisma`, 1202 lines).
- 62 migration directories under `backend/prisma/migrations/` (verified via `ls | wc -l`). This is **more** than the "56/57" quoted in older docs — recent ticket-workflow and permission migrations were added.

### 2.5 Cross-component communication

- SPA → Nginx `/api/` → backend `/api/v1/*` → Prisma → PostgreSQL.
- SPA serves static assets; in the current images the frontend is served by `vite preview` (known limitation).
- Agent → `/api/v1/windows-agent/*` with `Authorization: Bearer <secret>` (except the public enroll/authorize routes).
- No service-to-service message bus, queue, or websocket; notifications are stored rows polled by the UI.

---

## 3. Current Operating and Deployment Process

### 3.1 How the application starts

```mermaid
sequenceDiagram
  participant DC as docker compose
  participant PG as postgres
  participant BE as backend
  participant FE as frontend
  participant NG as nginx
  DC->>PG: start (healthcheck pg_isready)
  PG-->>BE: service_healthy
  BE->>BE: "prisma migrate deploy && npm run start:dev" (dev) / "node dist/main.js" (prod)
  BE->>PG: connect (DATABASE_URL)
  BE->>BE: Nest bootstrap; AuthService.onModuleInit bootstraps initial SUPER_ADMIN from ADMIN_PASSWORD if missing
  DC->>FE: start Vite preview :5173
  DC->>NG: start (depends_on frontend, backend)
```

### 3.2 Docker Compose services and dependencies (verified)

**Development (`docker-compose.yml`):**
- `postgres`: `postgres:16-alpine`, healthcheck `pg_isready`, volume `postgres_data`, port `127.0.0.1:5432`.
- `backend`: build `./backend/Dockerfile`; `depends_on postgres (service_healthy)`; `command: sh -c "npx prisma migrate deploy && exec npm run start:dev"`; bind-mounts `./backend:/app`; port `127.0.0.1:3000`; volume `agent_release_data:/data/agent-releases`.
- `frontend`: build `./frontend/Dockerfile` with `VITE_API_BASE_URL=/api/v1`; `depends_on backend`; port `127.0.0.1:5173`; `API_PROXY_TARGET=http://backend:3000`.
- `pgadmin`: `dpage/pgadmin4:latest`, only under `profiles: [tools]`, port `127.0.0.1:5050`.
- `nginx`: `nginx:alpine`; mounts `nginx/default.conf` and `nginx/certs`; ports `127.0.0.1:8080` and `127.0.0.1:8443`; depends on frontend + backend.

**Production (`docker-compose.prod.yml`):**
- `postgres:16` with fixed named volumes (`itam_postgres_data`, `itam_agent_release_data`).
- `backend` / `frontend` / `nginx` use prebuilt images `${DOCKERHUB_USERNAME}/itam-{backend,frontend,nginx}:${IMAGE_TAG}`.
- backend/frontend bound to `127.0.0.1`; nginx public on `8080`/`8443`; mounts `nginx/production.conf` and TLS certs dir.

### 3.3 Frontend build and runtime

- Build (`frontend/package.json`): `tsc && vite build`; dev via Vite; production Docker image serves the built app through `vite preview :5173` (known limitation M-11; static-file serving not implemented).
- No user-facing SSR; SPA fetches `/api/v1` (relative, resolved by Nginx).

### 3.4 Backend startup

- `backend/package.json`: `build` = `nest build`, `start` = `node dist/main.js`, `start:dev` = `prisma generate && nest start --watch`.
- `AuthService.onModuleInit` (verified `auth.service.ts:74-114`):
  - If no `AdminAccount` with fixed `ACCOUNT_ID` exists, requires `ADMIN_PASSWORD` (≥6 chars) and `ADMIN_USERNAME` (regex-validated) from env; creates the initial `SUPER_ADMIN`.
  - Runs `purgeExpiredAccounts()` + `purgeExpiredSessions()` immediately and every 60 min via `setInterval` (interval `.unref()`'d; cleared on destroy).

### 3.5 Database initialization and migrations

- Migrations are applied by `prisma migrate deploy` (dev: container command; prod: CD workflow before starting containers).
- There is **no** `prisma db push` in compose or CD. `prisma generate` runs as part of `start:dev` and image build.
- 62 migrations present; the latest relevant additions:
  - `20261215130000_dynamic_role_permissions`
  - `20261215190000_granular_user_permissions`
  - `20261218100000_add_ticket_affected_reported_fields`
  - `20261218110000_ticket_workflow_schema`
  - `20261218120000_ticket_workflow_data`
- **Not verified:** whether the latest migrations are applied in production. `LATEST_HANDOVER.md` states the ticket-workflow and permissions migrations are applied to the **local dev DB only** and production apply is **not verified**. `DATABASE.md` also records pre-existing schema drift (extra raw-SQL indexes) between the dev DB and `schema.prisma`.

### 3.6 Nginx routing and reverse proxy (verified)

- `production.conf` (mirrored in `default.conf`):
  - `listen 80` → `return 308 https://$host:8443$request_uri`.
  - `listen 443 ssl`, TLS 1.2/1.3, self-signed certs under `/etc/nginx/certs`.
  - Global `client_max_body_size 1m`.
  - Security headers: HSTS, `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, CSP **Report-Only**; `server_tokens off`.
  - `location /` → gzip + `proxy_pass http://frontend:5173`.
  - `location ~ ^/api/v1/auth/(login|registration/...|password-reset/...)$` → backend, body 1 MB, `limit_req zone=auth_ip_limit burst=5 nodelay` (5 req/min).
  - Exact `windows-agent/configuration/authorize-exit` and `.../authorize` → backend with dedicated 5r/m zones, 1 MB body, `no-store`.
  - Exact `agent-management/releases` → backend, 210 MB, buffering off, long timeouts.
  - `location ~ ^/api/v1/(tickets|knowledge-base)/` → backend, 30 MB.
  - `location ~ ^/api/v1/assets/` → backend, 12 MB.
  - `location /api/` → backend, 5 MB.
- Note: `windows-agent/enroll` has **no** Nginx rate limit (part of C-02).

### 3.7 Authentication and session lifecycle

```mermaid
sequenceDiagram
  participant U as User
  participant FE as SPA
  participant BE as AuthController/AuthService
  participant DB as PostgreSQL
  U->>FE: submit username/password
  FE->>BE: POST /api/v1/auth/login
  BE->>BE: rate-limit check (username+IP); verify scrypt hash with timingSafeEqual
  BE->>DB: create AdminSession (SHA-256 tokenHash, expiresAt)
  BE-->>FE: Set-Cookie itam_session (HttpOnly; SameSite=Strict; Path=/api/v1; Secure in prod)
  FE->>BE: subsequent requests carry cookie
  BE->>DB: AuthGuard hashes cookie, loads session+admin; reject expired/disabled (delete expired session on use)
  BE->>DB: load RolePermission + UserPermissionOverride; compute effective permissions
```

- Session cookie: `itam_session`, `HttpOnly; SameSite=Strict; Path=/api/v1`, `Secure` when `NODE_ENV=production`; 24h default or 30d with `rememberMe` (`auth.constants.ts`).
- No refresh token; no user JWT. `JWT_SECRET` may exist in env but is not used in the audited auth path (**not verified** beyond the auth module).
- Logout deletes the `AdminSession` row and clears the cookie.
- Registration / password reset use 6-digit email codes (HMAC-stored, 10-min TTL). Registration always creates `EMPLOYEE`.
- Failed login limiter: in-app sliding window (per username+IP) → 429; Nginx adds a 5r/m IP limit on auth paths.

### 3.8 How API requests reach the backend

`Browser → Nginx /api/ → backend:3000 /api/v1/<route>`. All Nest controllers use the global `api/v1` prefix. The SPA uses a relative `/api/v1` base. CORS allows the configured `FRONTEND_ORIGIN` allowlist with credentials.

### 3.9 Background processes and scheduled jobs (verified)

There is **no** external job runner, cron, or queue. Three in-process timers:

| Timer | File | Cadence | Purpose |
|---|---|---|---|
| Session + expired-account purge | `auth/auth.service.ts` (`onModuleInit` + `setInterval`) | 60 min | Delete expired `AdminSession`; delete disabled accounts past `deleteAfter` |
| Log retention | `logs/log-retention.service.ts` | 24 h (plus run-on-init) | Delete `ApplicationLog` rows older than 90 days in 5000-row batches |
| Rate-limiter prune | `common/security/sliding-window-rate-limiter.service.ts` | 60 s | Prune in-memory failure windows |

### 3.10 Windows Agent communication (verified routes)

- `windows-agent.controller.ts` (`@Controller("windows-agent")`):
  - **Public (no session, no agent secret):** `POST enroll`, `POST configuration/authorize`, `POST configuration/authorize-exit`.
  - **Public + `@UseGuards(WindowsAgentGuard)` (Bearer secret → SHA-256 `secretHash`):** `POST heartbeat`, `POST inventory-scan`, `POST inventory-scan/failure`, `POST update-status`, `GET releases/latest`, `GET releases/:version/package`.
- `windows-agent-management.controller.ts` (`@Controller("agent-management")`): all `@Permissions(...)` gated (`agents.view`, `agents.manage`, `agents.releases.manage`, `agents.config_password.manage`, plus analytics/report keys).
- **Security note:** enrollment is unauthenticated by design of current code (C-02). See §11.

---

## 4. Database Architecture

Tech: PostgreSQL 16, Prisma 5 (`backend/prisma/schema.prisma`, 1202 lines), extension `pg_trgm`. 62 migrations.

### 4.1 Ticket-related models (verified)

> Note: the investigation brief asked about `TicketHistory` and `TicketAssignment` models. **Those model names do not exist.** History is split across `TicketStatusHistory` (status transitions) and `TicketAssignmentHistory` (assignment/transfer/close actions). There is no single unified "TicketHistory" table; user activity is additionally in `ApplicationLog`.

#### `Ticket`
- Purpose: central ticket record.
- Key fields: `id (uuid PK)`, `ticketNumber Int @unique @default(autoincrement())` (DB sequence — **not** app-generated), `title`, `description`, `category (TicketCategory)`, `priority (TicketPriority, default MEDIUM)`, `status (TicketStatus, default OPEN)`, `branch`, `originBranch`.
- Requester/identity: `requesterId → AdminAccount? (SetNull)`, denormalized `requesterUsername/Name/Email/Phone/Location`, `affectedEmployeeId?`, `reportedBy?`, `reportedVia?`, `departmentId?`.
- Assignment/ownership: `createdById → AdminAccount?`, `assignedAdminId → AdminAccount?`, denormalized `assignedAdminName/Username`, `assignedById`, `resolvedById`, `managerId`.
- Remote support: `remoteSupportType?`, `remoteSupportId?`, `remoteSupportMethods RemoteSupportType[]`, `vncId?`, `anydeskId?`.
- Lifecycle timestamps: `createdAt`, `updatedAt`, `assignedAt?`, `resolvedAt?`, `closedAt?`, `waitingUserStartedAt?`, `waitingUserDurationMs (Float default 0)`, `firstRespondedAt?`, `reopenCount (Int default 0)`, `lastReopenedAt?`.
- SLA: `slaPolicyId? → SlaPolicy? (SetNull)`, `responseDueAt?`, `resolutionDueAt?`.
- Relations: `attachments`, `comments`, `transferRequests`, `progressUpdates`, `assignmentHistory`, `notifications`, `statusHistory`.
- Indexes: `createdAt`, `resolutionDueAt`, `[status, resolutionDueAt]`, `firstRespondedAt`, `requesterId`, `createdById`, `assignedAdminId`, `assignedById`, `resolvedById`, `managerId`, `status`, `branch`, `[status, assignedAdminId, branch, ticketNumber]`. (The dev DB also has pre-existing DB-only indexes `Ticket_affectedEmployeeId_idx`, `Ticket_reportedBy_idx`, `Ticket_status_resolvedAt_idx` per `DATABASE.md` drift note — **not declared** in schema.)

#### `TicketStatusHistory`
- Fields: `ticketId → Ticket (Cascade)`, `fromStatus?`, `toStatus`, `changedById?`, `changedByName`, `changedAt`, `isReopen (default false)`, `isBackfill (default false)`.
- Indexes: `[ticketId, changedAt]`, `[isReopen, changedAt]`.

#### `TicketAssignmentHistory`
- Enum `TicketAssignmentAction`: `CLAIMED, ASSIGNED, TRANSFER_REQUESTED, TRANSFER_ACCEPTED, TRANSFER_REJECTED, TRANSFER_CANCELLED, REASSIGNED, TAKEOVER, STATUS_CHANGED, CLOSED, REOPENED`.
- Fields: `ticketId`, `action`, `actorId?/actorName`, `previousOwnerId?/Name`, `newOwnerId?/Name`, `previousStatus?`, `newStatus?`, `reason?`, `createdAt`.
- Indexes: `[ticketId, createdAt]`, `actorId`, `previousOwnerId`, `newOwnerId`.

#### `TicketTransferRequest`
- Enum `TicketTransferRequestStatus`: `PENDING, APPROVED, ACCEPTED, REJECTED, CANCELLED`.
- Fields: `ticketId (Cascade)`, `requestedByAdminId?`, denormalized requester name/username, `targetAdminId?`, denormalized target name/username, `status (default PENDING)`, `message?`, `createdAt`, `respondedAt?`.
- Indexes: `[ticketId, status]`, `[targetAdminId, status]`.

#### `TicketComment`
- Fields: `ticketId (Cascade)`, `authorId? → AdminAccount (SetNull)`, denormalized `authorUsername/authorName`, `content`, `createdAt`. Indexes `ticketId`, `authorId`.

#### `TicketProgressUpdate` (internal/staff-only notes)
- Fields: `ticketId (Cascade)`, `authorId?`, `authorUsername/Name`, `content`, `createdAt`. Indexes `[ticketId, createdAt, id]`, `authorId`.
- Not included in standard ticket serialization (`ticketInclude` does not select it); fetched only via the staff-guarded `GET /tickets/:id/progress`.

#### `TicketAttachment`
- Fields: `ticketId (Cascade)`, `fileName`, `fileUrl` (Base64 data URL stored in PostgreSQL), `fileSize`, `createdAt`.
- **No index on `ticketId`** (verified) — known gap M-07.

#### `Notification` + enum `NotificationType`
- `NotificationType`: `TICKET_ASSIGNED, TRANSFER_REQUESTED, TRANSFER_ACCEPTED, TRANSFER_REJECTED, TRANSFER_CANCELLED, TICKET_REASSIGNED, TICKET_CLOSED, TICKET_REOPENED, TICKET_STATUS_CHANGED`.
- Fields: `userId → AdminAccount (Cascade)`, `ticketId? → Ticket (SetNull)`, `type`, `title`, `message`, `metadata Json?`, `isRead (default false)`, `readAt?`, `createdAt`.
- Indexes: `[userId, isRead, createdAt]`, `ticketId`, `createdAt`.

#### `SlaPolicy` / `SlaPolicyTarget`
- `SlaPolicy`: `name`, `isDefault`, `isActive`, `targets[]`, `tickets[]`.
- `SlaPolicyTarget`: `policyId (Cascade)`, `priority`, `responseMinutes`, `resolutionMinutes`, unique `[policyId, priority]`.

### 4.2 Supporting models referenced by tickets
- `AdminAccount` (PK `id`, unique `username`, `role UserRole`, `branch`, `managedBranches String[]`, `isActive`, `department`, relations to tickets/sessions/notifications/etc.).
- `AdminSession` (unique `tokenHash`, `adminId`, `expiresAt`; indexes `adminId`, `expiresAt`).
- `ApplicationLog` (audit/event store; `level`, `source`, `userId`, `message`, `details Json`, `timestamp`).
- `LookupOption` (`kind LookupKind {DEPARTMENT, RECURRING_ISSUE, MAINTENANCE_ACTION}`, `name`, `normalizedName`, `isActive`; unique `[kind, name]`, `[kind, normalizedName]`).
- Dynamic permissions: `Permission` (unique `key`), `RolePermission` (composite PK `[role, permissionId]`), `UserPermissionOverride` (composite PK `[userId, permissionId]`, `effect ALLOW|DENY`). SUPER_ADMIN has no rows (synthetic in code).

### 4.3 Enums relevant to tickets
- `TicketStatus`: `OPEN, IN_PROGRESS, WAITING_USER, RESOLVED, CLOSED` (5 values in DB; only 3 exposed — see §6).
- `TicketCategory`: `HARDWARE, SOFTWARE, NETWORK, PRINTER, OTHER`.
- `TicketPriority`: `LOW, MEDIUM, HIGH, URGENT`.
- `RemoteSupportType`: `VNC, ANYDESK, ON_LOCATION`.
- `UserRole`: `EMPLOYEE, ADMIN, MANAGER, SUPER_ADMIN`.

### 4.4 Schema ↔ backend ↔ frontend inconsistencies (verified)

1. **Legacy statuses vs UI:** DB enum still has `WAITING_USER`/`RESOLVED`. Backend normalizes on input/read (`normalizeStatusInput`/`visibleStatus` in `tickets.service.ts`). Any raw SQL/analytics query filtering `status = 'CLOSED'` will **miss** unmigrated `RESOLVED` rows; the data migration `20261218120000` normalized legacy rows on the dev DB only (**production not verified**).
2. **`reportedBy` semantics:** schema/doc describe it as a validated active account id, but `createTicket` writes `reportedById || affectedEmployee?.id || actor.username` — self-service and unregistered-caller tickets therefore store a **username/email string**, not an account id (evidence `tickets.service.ts:353`).
3. **No `TicketHistory`/`TicketAssignment` unified model** despite common expectations; history is split (see above).
4. **Missing `TicketAttachment.ticketId` index.**
5. **Base64 in DB** for `TicketAttachment.fileUrl` inflates storage/backups.

---

## 5. Authentication and Authorization

### 5.1 Guard chain (verified)

```mermaid
flowchart TD
  R[HTTP request] --> AG{Global AuthGuard}
  AG -- "@Public()" --> NEXT[Controller handler]
  AG -- "no/invalid/expired session cookie" --> U401[401 Unauthorized]
  AG -- valid session + active account --> PG{Global PermissionsGuard}
  PG -- "no @Permissions metadata" --> NEXT
  PG -- "SUPER_ADMIN" --> NEXT
  PG -- "all required keys owned" --> NEXT
  PG -- "missing any key" --> F403[403 Forbidden]
  NEXT --> SVC[Service-level checks: branch/ownership/assignment]
```

- `AuthGuard` (global `APP_GUARD`, provided in `auth.module.ts`) — loads `AdminSession` by SHA-256 of cookie, checks `expiresAt`/`isActive`, attaches `request.user` + computes effective `permissions[]`. `@Public()` bypasses.
- `PermissionsGuard` (global `APP_GUARD`, provided in `permissions.module.ts`) — reads `@Permissions(...)`, AND semantics (every key required). SUPER_ADMIN bypasses.
- **Service-level authorization** remains authoritative for scoping (visibility/ownership/branch).
- **`RolesGuard` (verified finding):** defined in `auth/roles.guard.ts` and registered as a provider in `auth.module.ts`, but **no controller applies it and zero `@Roles(...)` decorators exist in the codebase** (grep count = 0). Consequently the earlier docs describing `@Roles` on assets/inventory/SLA/analytics/agent-management are **stale/unimplemented**; actual route gating is entirely `@Permissions(...)` + service checks. `RolesGuard` is effectively dead code today.

### 5.2 Dynamic permissions evaluation

- Catalog: `permissions/permission-catalog.ts` — 70 keys across 13 modules (verified count; docs sometimes say 69). Keys are stable strings like `tickets.view`, `tickets.progress`.
- Storage: `Permission` + `RolePermission` (role-level) + `UserPermissionOverride` (per-user ALLOW/DENY).
- Evaluation precedence (`permission-checks.ts` non-SUPER_ADMIN): explicit user **DENY** → explicit user **ALLOW** → role permission → legacy derivation (`DERIVED_PERMISSION_SOURCES`) for granular keys (`inventory.devices.view`, `reports.*.view`). `inventory.devices.view_all` has no derivation.
- `AuthGuard` recomputes effective keys **per request** (no cache), so revocations apply on the next request of the same session.
- SUPER_ADMIN: no rows; guard returns the full catalog synthetically and bypasses both `PermissionsGuard` and `RolesGuard`.
- Management API: `GET/PUT /roles/permissions/*` + user-override endpoints — SUPER_ADMIN only (guard `roles.permissions.manage` + service `assertCanManageRoles`), audit-logged.

### 5.3 Enforced default role permission seeds (verified from migration `20261215130000` + `20261215143000`)

- **EMPLOYEE** (7): `dashboard.view`, `tickets.view`, `tickets.view_assigned`, `tickets.create`, `tickets.comment`, `inventory.view_own`, `lookups.view`.
- **ADMIN** (40): inventory/assets/maintenance read+write+export, `tickets.{view,view_assigned,create,edit,assign,approve,comment,progress,export}`, knowledge read/write/delete, users.view, cpanel view/manage, agents/apps, reports.view, lookups view/manage. **Notably absent: `tickets.delete`, `users.create`, `users.edit`, `users.delete`, `tickets.analytics.view`, `tickets.sla.manage`.**
- **MANAGER** (17): dashboard, tickets view/view_all/view_assigned/create/edit/assign/approve/comment/progress/export, `tickets.analytics.view`, `tickets.analytics.export`, `tickets.sla.manage`, knowledge read/create/edit/delete, reports.view, logs.view, logs.analytics.view, lookups.view, users.view, users.manage_branches. **Notably absent: `tickets.delete`.**
- The catalog's `DEFAULT_ROLE_PERMISSIONS` constant matches these seeds (used as a defensive fallback by `PermissionsService`).
- **Live role assignments may differ** from seeds: `LATEST_HANDOVER.md` records locally user-modified counts (e.g., EMPLOYEE=24 / ADMIN=44 / MANAGER=17 assignments). Live DB state is **not verified**.

### 5.4 Authentication mechanisms summary

| Actor | Mechanism | Storage |
|---|---|---|
| Users (all roles) | Cookie `itam_session`, random 32-byte token | SHA-256 hash in `AdminSession`; HttpOnly/SameSite=Strict/Secure(prod) |
| Windows Agent | `Authorization: Bearer <secret>` | SHA-256 `secretHash` in `WindowsAgent` |
| Agent config password | Server-side check | scrypt hash + salt in `WindowsAgentConfigurationPassword` |
| Registration/reset codes | 6-digit email code | HMAC, 10-min TTL, 5 attempts |

There is **no user JWT**.

### 5.5 Frontend authorization

- `PermissionProvider` (`lib/permissions.tsx`) exposes `hasPermission`, `canAccessRoute`, `isSuperAdmin`.
- `route-permissions.ts` maps each protected path to required catalog keys (AND). `<PermissionGuard>` blocks routes the user lacks.
- UI action buttons are additionally gated by `hasPermission(...)` (e.g., `tickets.assign`, `tickets.approve`).
- **Mismatch example:** the status dropdown is gated by `tickets.progress` and the "Close Ticket" button is rendered for staff without checking `tickets.delete`, while `POST /tickets/:id/close` requires `tickets.delete` which default ADMIN/MANAGER lack (see §11).

---

## 6. Complete Ticket Lifecycle (verified against `tickets.service.ts` / `ticket-access.service.ts`)

### 6.1 A. Ticket Creation

- **Who can create:** any role with `tickets.create` (all four roles by default). `POST /tickets` (`@Permissions("tickets.create")`).
- **Three creation paths in `createTicket` (`tickets.service.ts:192-393`):**
  1. **Staff intake (registered employee):** `affectedEmployeeId` (requires `tickets.progress`). Validated as an active `EMPLOYEE` and must be in the actor's branch scope (`assertAffectedEmployeeInScope`). Requester identity/branch/department/phone are **derived server-side** from the employee record; `requesterId = null`; `affectedEmployeeId` stored.
  2. **Staff unregistered caller ("support call"):** `tickets.progress` + `requesterName`; `requesterLocation` mandatory; `requesterId = null`, `requesterUsername = email || "phone-call"`. Ticket is **auto-claimed** by the creating staff (`assignedAdminId = actor.id`, assignmentHistory `CLAIMED`, `firstRespondedAt` set).
  3. **Employee self-service / colleague:** self (`requesterId = actor.id`) or a colleague by `requesterId`/`requesterEmail` (active EMPLOYEE in the **same branch**; only employees may submit for a colleague; non-support only; `requesterId === actor.id` with requesterEmail rejected).
- **Required/validated fields (`CreateTicketDto`):** `title` (3–160), `description` (5–10000), `category` (enum, required), `priority` (enum, optional, default MEDIUM), `branch` (optional; staff/super branch rules), `departmentId` (active DEPARTMENT lookup), `requesterEmail` (email), `requesterPhone` (regex), `remoteSupport*`/`vncId`/`anydeskId` (combined validation via `resolveRemoteSupport`), `affectedEmployeeId`, `reportedBy`, `reportedVia` (`Phone|Walk-in|Other`), `createdAt` (ISO; **only staff with `tickets.progress`** may set it).
- **Branch resolution (`resolveCreateBranch`):** EMPLOYEE forced to own branch; ADMIN = requested or own branch; MANAGER/SUPER_ADMIN must supply a valid active branch. Branch must exist and be active.
- **Ticket number:** generated by PostgreSQL `autoincrement()` sequence on `Ticket.ticketNumber` (unique). **Not** generated in application code.
- **Initial status:** `OPEN` (schema default + explicit OPEN `statusHistory` entry at creation).
- **SLA:** `SlaService.dueDates(priority, createdAtValue)` computes `responseDueAt`/`resolutionDueAt` from the default active policy (returns `{}` if none). SLA anchor is `createdAt` (server time unless staff overrides).
- **Persistence:** single `prisma.ticket.create` nested-creating the opening `TicketStatusHistory` (and, for support-call tickets, the `CLAIMED` `TicketAssignmentHistory`). Audit via `recordOperation` → `LogsService.audit` (`ApplicationLog` "Ticket created").
- **Notifications on creation:** **none.** `createTicket` creates no `Notification` rows (verified — only an `ApplicationLog` entry). The only assignment notification is produced by `assignTicket` (claim/assign), not by creation.
- **Frontend:** `/tickets/new` → `EmployeeTickets create` → `TicketForm` (self-service); `/admin/tickets/new` → `AdminTicketCreate` → `AdminTicketIntakeForm` (4-section ITSM intake with `EmployeePicker`, inline `EmployeeCreateDialog`, attachment upload ≤5 MB PDF/PNG/JPEG via `POST /tickets/:id/attachments`).

### 6.2 B. Ticket Assignment

- **Who can assign:** `PATCH /tickets/:id/assign`, `@Permissions("tickets.assign")` (ADMIN/MANAGER/SUPER_ADMIN by default).
- **ADMIN:** may **only self-claim** an unassigned, non-CLOSED, **employee-created** ticket. Implemented with an atomic `updateMany` guarded on `assignedAdminId null` + `status not CLOSED` (concurrency-safe). Cannot assign to another admin (must use a transfer request).
- **MANAGER:** `assertCanManageTicket` (ticket branch within managed branches); may assign to an active `ADMIN` whose branch is within manager scope.
- **SUPER_ADMIN:** may assign to any active `ADMIN` (must have branch) or `MANAGER`; can self-assign.
- **Automatic assignment:** only for staff-created support-call tickets (auto-owned at creation). No round-robin/least-loaded auto-assignment exists.
- **Reassignment:** MANAGER/SUPER_ADMIN reassign to a different target → action `REASSIGNED` (or `TAKEOVER` if self and previously owned). Pending transfer requests are auto-cancelled and targets notified.
- **Assignee/owner change:** sets `assignedAdminId/Name/Username`, `assignedById`, `assignedAt`, and `firstRespondedAt` if null. Records `TicketAssignmentHistory` and creates `Notification` to the new assignee (and previous owner if different) inside the transaction.
- **Assignment history:** maintained in `TicketAssignmentHistory` (claim/assign/reassign/takeover/transfer request/accept/reject/cancel/status/close/reopen). Additionally an `ApplicationLog` "Ticket assigned" audit entry.
- **Transfers (`TicketTransferRequest`):** only the current owning ADMIN may request (`POST /tickets/:id/transfer-requests`, reason/message required, target must be an active ADMIN with a branch, one PENDING at a time). Target accepts/rejects (`tickets.approve`) — accept atomically moves ownership (guarded update) and logs `TRANSFER_ACCEPTED`; reject logs `TRANSFER_REJECTED`. Requester or scoped manager/SUPER_ADMIN can cancel (`POST /tickets/transfer-requests/:id/cancel`). Assignment/transfer **never mutates `ticket.branch`** (origin branch preserved; `originBranch` set at creation).

### 6.3 C. Ticket Processing

- **Statuses exposed:** `OPEN`, `IN_PROGRESS`, `CLOSED` only. Legacy `WAITING_USER`→`IN_PROGRESS`, `RESOLVED`→`CLOSED` normalized on input/read.
- **Status change mechanism:** `PATCH /tickets/:id` (`@Permissions("tickets.edit")`). There is **no explicit allowed-transition matrix**; any status can be set to any other status via update, except reopen is restricted (see §6.4). `statusHistory` and `assignmentHistory` (`STATUS_CHANGED`/`CLOSED`/`REOPENED`) entries are written when status actually changes; `firstRespondedAt` is set for support actors.
- **Who can change status:**
  - EMPLOYEE: **no** (update rejects status/priority/createdAt changes).
  - ADMIN: only the **assigned** owner (`assertCanManageTicket`); cannot reopen.
  - MANAGER: ticket within managed branches.
  - SUPER_ADMIN: any.
- **Employees updating own tickets:** `updateTicket` allows EMPLOYEE (requester/creator) to edit title/description/category/remote-support **only while `status === OPEN`**; cannot change status/priority/createdAt.
- **Comments vs internal notes:**
  - `TicketComment` via `POST /tickets/:id/comment` (`@Permissions("tickets.comment")`); `assertCanInteractWithTicket` allows the requester/creator (employee) or managing staff. **No status guard** → comments are possible even on CLOSED tickets.
  - `TicketProgressUpdate` via `POST /tickets/:id/progress` (`@Permissions("tickets.progress")`); support staff + `assertCanManageTicket`; internal only, not included in employee ticket serialization, loaded via `GET /tickets/:id/progress`.
- **Attachments:** `POST /tickets/:id/attachments` (`@Permissions("tickets.comment")`, no dedicated permission). Multer `FileInterceptor` limit 5 MB, MIME allow-list PDF/PNG/JPEG, **magic-byte signature validation** in service; stored as Base64 data URL in `TicketAttachment.fileUrl`. Download via `GET /tickets/:id/attachments/:attachmentId` (`@Permissions("tickets.view")` + view-scope check). **No status guard** (backend allows attaching to CLOSED tickets, though the UI hides the control when CLOSED).
- **SLA:** `SlaService` (default active policy, 60 s cache) computes `responseDueAt`/`resolutionDueAt`; `sla.utils.ts` provides `overdueMinutes`, `metResponseSla`, `metResolutionSla`, `isReopenTransition` (terminal `RESOLVED`/`CLOSED` → non-terminal). Analytics/KPIs compute overdue/response/resolution compliance.
- **Priority & category:** both used for SLA targeting (`SlaPolicyTarget` per priority) and for filtering/sorting/analytics.

### 6.4 D. Ticket Resolution

- **How a technician resolves:** there is **no dedicated "resolve" endpoint/status**. Resolution is represented by moving the ticket to `CLOSED` — either via `PATCH /tickets/:id { status: "CLOSED" }` (`tickets.edit`, assigned staff/manager/super) or via the dedicated `POST /tickets/:id/close` endpoint (`tickets.delete`, transactional).
- **Resolution description mandatory?** **No.** There is no required resolution text field; a closing note is optional (comment/progress). `resolvedById` is set to the acting support user (or kept if already set).
- **`resolvedAt` update:** set to `statusChangedAt` when transitioning to CLOSED (if not already set); the dedicated close endpoint sets both `closedAt` and `resolvedAt` (`?? closedAt`). On leaving CLOSED (reopen), `closedAt`, `resolvedAt`, and `resolvedById` are cleared to null.
- **Reopening a resolved/closed ticket:** possible via `PATCH /tickets/:id` moving terminal → active. `isReopenTransition` detects it. `reopenCount` increments and `lastReopenedAt` is set; SLA resolution due date is recomputed from now.
- **What happens on reopen:** new `TicketStatusHistory` (`isReopen=true`) + `TicketAssignmentHistory` `REOPENED` entry; notification `TICKET_REOPENED` to requester/assignee; `ApplicationLog` "Ticket updated".

### 6.5 E. Ticket Closure

- **Who can close:**
  - Dedicated `POST /tickets/:id/close` requires `tickets.delete`. **Default ADMIN and MANAGER seeds do NOT include `tickets.delete`** → by default this endpoint is usable only by SUPER_ADMIN (synthetic full access). Non-support (EMPLOYEE) is explicitly forbidden.
  - Setting status to CLOSED via `PATCH /tickets/:id` requires `tickets.edit` (ADMIN assigned / MANAGER scoped / SUPER_ADMIN).
- **Employee confirmation required?** **No.** There is no employee acceptance/confirmation step. The requester is only notified (`TICKET_CLOSED`).
- **Resolved vs Closed difference:** none in the exposed model. `RESOLVED` is a **legacy alias** normalized to `CLOSED`; both map to terminal state in `sla.utils.ts`.
- **Are closed tickets editable?** Staff with management rights **can** still edit fields (title/description/category/priority/remote support/status) via `updateTicket` because no CLOSED guard is applied for staff. Employees cannot edit non-OPEN tickets.
- **Can closed tickets be reopened?** Yes — by MANAGER or SUPER_ADMIN only; ADMIN is explicitly forbidden (`updateTicket`, `tickets.service.ts:663-665`).
- **Notifications/history on closure:** `TicketStatusHistory` + `TicketAssignmentHistory (CLOSED)`; `TICKET_CLOSED` notifications to requester/assignee; `ApplicationLog` "Ticket closed"/"Ticket updated".

### 6.6 F. Ticket History and Audit

| Concern | Storage | Retrieval |
|---|---|---|
| Status history | `TicketStatusHistory` | included in ticket serialization (`ticketInclude.statusHistory`, last 100) |
| Assignment/transfer history | `TicketAssignmentHistory` | included (`ticketInclude.assignmentHistory`, last 50) |
| Comments | `TicketComment` | included (`ticketInclude.comments`, asc) |
| Internal notes | `TicketProgressUpdate` | staff-only `GET /tickets/:id/progress` (NOT in ticket payload) |
| Attachments | `TicketAttachment` | metadata in ticket payload; bytes via `GET /tickets/:id/attachments/:id` |
| Pending transfers | `TicketTransferRequest` | included (PENDING) + `GET /tickets/admin/transfers/inbox` |
| Notifications | `Notification` | `GET /notifications`, `/read`, `/read-all` |
| User activity/audit | `ApplicationLog` | `GET /logs` (manager/super), `GET /logs/analytics`; also `LogsService.audit` writes per ticket operation |
| Timestamps | `createdAt`, `updatedAt`, `assignedAt`, `firstRespondedAt`, `resolvedAt`, `closedAt`, `lastReopenedAt`, history `changedAt/createdAt` | surfaced in ticket payload/analytics |

Audit messages emitted by ticket operations (via `recordOperation`): "Ticket created", "Ticket updated", "Ticket closed", "Ticket assigned", "Ticket progress updated", "Ticket comment added", "Ticket attachment uploaded", "Ticket transfer requested", "Ticket transfer cancelled" (and inline `ApplicationLog` writes inside `respondToTransfer` for approve/reject).

---

## 7. Ticket Status Transition Diagram

```mermaid
stateDiagram-v2
  [*] --> OPEN: createTicket (default OPEN)
  OPEN --> IN_PROGRESS: PATCH status (staff with tickets.edit)
  OPEN --> CLOSED: PATCH status=CLOSED or POST /close
  IN_PROGRESS --> OPEN: PATCH status=OPEN
  IN_PROGRESS --> CLOSED: PATCH status=CLOSED or POST /close
  CLOSED --> OPEN: reopen (MANAGER / SUPER_ADMIN only)
  CLOSED --> IN_PROGRESS: reopen (MANAGER / SUPER_ADMIN only)
  note right of CLOSED
    Legacy RESOLVED and WAITING_USER are normalized:
    WAITING_USER -> IN_PROGRESS, RESOLVED -> CLOSED.
    No transition matrix is enforced; only reopen is role-restricted.
  end note
```

- **Verified:** any non-reopen transition is allowed whenever the caller passes `tickets.edit` + `assertCanManageTicket` (or is the employee editing own OPEN ticket — but employees cannot change status at all). The only hard rule is: **ADMIN cannot reopen**; only MANAGER/SUPER_ADMIN may move terminal → active.
- **Note:** the diagram shows the intended 3-status UX; because no transition guard exists, transitions like `OPEN→CLOSED` directly and repeated `CLOSED→OPEN`→`CLOSED` loops are permitted (reopenCount tracks them).

---

## 8. API Endpoint Reference

Base prefix: `/api/v1`. All endpoints require a valid session (+ the listed `@Permissions` keys, AND semantics) unless noted Public. Service-level checks still apply on top.

### 8.1 Tickets (`tickets.controller.ts`, `@Controller("tickets")`)

| Method & path | `@Permissions` | Service method | Notes |
|---|---|---|---|
| `POST /tickets` | `tickets.create` | `createTicket` | 3 creation paths (§6.1) |
| `GET /tickets` | `tickets.view` + `tickets.view_assigned` | `listTickets` | scoped by `visibilityWhere` + `viewWhere` |
| `GET /tickets/:id` | `tickets.view` | `getTicket` | `assertCanViewTicket` |
| `PATCH /tickets/:id` | `tickets.edit` | `updateTicket` | edit fields/status; reopen restricted |
| `POST /tickets/:id/close` | `tickets.delete` | `closeTicket` | transactional |
| `PATCH /tickets/:id/assign` | `tickets.assign` | `assignTicket` | claim/assign/reassign |
| `GET /tickets/admin/branch/:branch` | `tickets.view` | `listBranchTickets` | branch scope enforced |
| `GET /tickets/branches` | `tickets.view` | `listTicketBranches` | support staff |
| `GET /tickets/employees` | `tickets.create` + `tickets.progress` | `listEmployees` | staff-scoped employee lookup |
| `GET /tickets/open-queue` | `tickets.view` + `tickets.assign` | `listOpenQueue` | unclaimed employee-created |
| `GET /tickets/manager/dashboard` | `dashboard.view` | `getManagerDashboard` | `assertManager` (`tickets.analytics.view`) |
| `GET /tickets/manager/tickets` | `tickets.view` | `listTickets` | scoped |
| `GET /tickets/manager/stats` | `dashboard.view` | `getManagerStats` | `assertManager` |
| `GET /tickets/admin/dashboard` | `dashboard.view` | `getAdminDashboard` | also needs `tickets.assign` in service |
| `GET /tickets/admin/transfer-targets` | `tickets.assign` | `getTransferTargets` | |
| `GET /tickets/admin/transfers/inbox` | `tickets.approve` | `getTransferInbox` | |
| `GET /tickets/:id/progress` | `tickets.progress` | `listProgressUpdates` | internal notes |
| `POST /tickets/:id/progress` | `tickets.progress` | `addProgressUpdate` | |
| `POST /tickets/:id/transfer-requests` | `tickets.assign` | `requestTransfer` | owner ADMIN only |
| `POST /tickets/transfer-requests/:requestId/approve` | `tickets.approve` | `respondToTransfer(true)` | target only |
| `POST /tickets/transfer-requests/:requestId/reject` | `tickets.approve` | `respondToTransfer(false)` | target only |
| `POST /tickets/transfer-requests/:requestId/cancel` | `tickets.assign` | `cancelTransfer` | requester/manager |
| `POST /tickets/:id/comment` | `tickets.comment` | `addComment` | |
| `POST /tickets/:id/attachments` | `tickets.comment` | `addAttachment` | multipart, 5 MB, PDF/PNG/JPEG |
| `GET /tickets/:id/attachments/:attachmentId` | `tickets.view` | `getAttachment` | Base64 data URL |

> Route ordering note: static routes (`employees`, `open-queue`, `manager/*`, `admin/*`) are declared before `:id`, so they are not captured by the param route. Verified in `tickets.controller.ts`.

### 8.2 Ticket analytics (`tickets/analytics`)

| Method & path | `@Permissions` |
|---|---|
| `GET /tickets/analytics/summary` | `reports.view` + `tickets.analytics.view` + `reports.tickets.view` |
| `GET /tickets/analytics/table` | same as summary |
| `GET /tickets/analytics/export` | `reports.view` + `reports.tickets.view` + `tickets.analytics.export` + `tickets.export` |

Analytics scope is actor-scoped via `TicketAccessService.scopePredicate` (SQL predicate); `TicketAnalyticsController` passes the authenticated user to summary/table/export.

### 8.3 SLA (`tickets/sla`)

| Method & path | `@Permissions` |
|---|---|
| `GET /tickets/sla/policies` | `tickets.sla.manage` |
| `PATCH /tickets/sla/policies/:id/targets` | `tickets.sla.manage` |

### 8.4 Notifications (`/notifications`)

| Method & path | Auth | Service |
|---|---|---|
| `GET /notifications` | any authenticated (own only) | `list` |
| `POST /notifications/:id/read` | any authenticated (own only) | `markRead` |
| `POST /notifications/read-all` | any authenticated (own only) | `markAllRead` |

### 8.5 Auth / Users (selected, `auth.controller.ts`)

| Method & path | Auth / `@Permissions` |
|---|---|
| `POST /auth/login` | Public |
| `GET /auth/registration/branches`, `/departments` | Public |
| `POST /auth/registration/code`, `/complete` | Public |
| `POST /auth/password-reset/request`, `/complete` | Public |
| `GET /auth/me`, `GET /auth/settings` | session; returns `permissions[]` |
| `PUT /auth/settings`, `POST /auth/logout` | session |
| `GET /auth/users` | `users.view` |
| `POST /auth/users` | `users.create` (service requires SUPER_ADMIN) |
| `POST /auth/employees` | `tickets.create` + `tickets.progress` + `users.view` |
| `PATCH /auth/users/:id` | `users.edit` |
| `DELETE /auth/users/:id` | `users.delete` |
| `GET /auth/admins` | `users.view` |
| `PUT /auth/admins/:id/branch` | `users.manage_branches` |
| `GET/POST/DELETE /auth/cpanel/*` | `cpanel.view` / `cpanel.manage` |

### 8.6 Other controllers (verified prefixes / permissions)
- `inventory` (`inventory.*`, `branches.manage`, `branch_patterns.manage`), `assets` + `assets/analytics` (`assets.*`, `maintenance.*`), `windows-agent/*` (public + Bearer agent guard), `agent-management/*` (`agents.*`), `logs` (`reports.view` + `logs.view` + `reports.activity.view` etc.), `lookups` (`lookups.view` / `lookups.manage`), `knowledge-base` (`knowledge.*`), `roles/permissions/*` (SUPER_ADMIN), `health/live|ready` (public).

---

## 9. Frontend / Backend Execution Flow

Common pipeline for every ticket operation (verified):

`React component → lib/ticketsApi.ts → apiClient (Axios, withCredentials) → Nginx /api/ → AuthGuard (global) → PermissionsGuard (global, @Permissions) → Controller → Service (service-level checks) → Prisma → PostgreSQL → response → component state refresh (onRefresh/loadTickets)`

### 9.1 Create ticket (self-service)
`EmployeeTickets(create)` → `TicketForm` (collects title/description/category/priority/remote support/email/phone/branch, optional file) → `ticketsApi.create(...)` → `POST /api/v1/tickets` → `@Permissions("tickets.create")` → `TicketsService.createTicket` → `prisma.ticket.create` (+ SLA + opening statusHistory + audit) → returns ticket → optional `ticketsApi.upload(ticket.id, file)` → `POST /tickets/:id/attachments` → `onCreated()` reloads list.
- Files: `pages/EmployeeTickets.tsx`, `components/TicketForm.tsx`, `lib/ticketsApi.ts`, `modules/tickets/tickets.controller.ts` + `tickets.service.ts`.

### 9.2 Create ticket (staff intake)
`pages/AdminTicketCreate.tsx` → `components/AdminTicketIntakeForm.tsx` → `GET /tickets/employees` (EmployeePicker) → optional `POST /auth/employees` (EmployeeCreateDialog) → `ticketsApi.create({ affectedEmployeeId, reportedBy, reportedVia, ... })` → `POST /tickets` → `createTicket` (validates employee scope, derives identity) → optional attachment upload.

### 9.3 View ticket
`ticketsApi.get(id)` / list via `ticketsApi.list|openQueue|branch|managerList` → `GET /tickets...` → `@Permissions("tickets.view")` → `getTicket`/`listTickets` → `visibilityWhere`+`viewWhere` (or `assertCanViewTicket`) → `presentTicket` (status normalization) → `TicketCard`/`TicketRow`/`TicketDetails` render.

### 9.4 Update ticket (incl. status change)
`TicketCard` (edit form / status `<select>`) → `ticketsApi.update(id, {title?,description?,category?,status?,priority?,remoteSupport*,createdAt?})` → `PATCH /tickets/:id` → `@Permissions("tickets.edit")` → `updateTicket` (employee-open-only or staff manage check; reopen restriction) → `prisma.ticket.update` (statusHistory/assignmentHistory/SLA/notifications) → `onRefresh()`.

### 9.5 Assign ticket
`TicketCard` (SUPER_ADMIN assignment select; ADMIN claim button; AdminDashboard transfer panel) → `ticketsApi.assign(id, assignedAdminId, reason?)` / `ticketsApi.requestTransfer(...)` → `PATCH /tickets/:id/assign` or `POST /tickets/:id/transfer-requests` → `@Permissions("tickets.assign")` → `assignTicket`/`requestTransfer` → assignmentHistory + notifications → refresh.
- Transfer acceptance: `AdminDashboard` inbox → `ticketsApi.respondToTransfer(requestId, approve)` → `POST /tickets/transfer-requests/:requestId/approve|reject` → `@Permissions("tickets.approve")` → `respondToTransfer`.

### 9.6 Change status
Same as §9.4 via `PATCH /tickets/:id { status }`. (There is no separate status endpoint; `POST /:id/close` is the transactional close path.)

### 9.7 Add comment
`TicketCard` comment box → `ticketsApi.comment(id, content)` → `POST /tickets/:id/comment` → `@Permissions("tickets.comment")` → `addComment` (`assertCanInteractWithTicket`) → `prisma.ticketComment.create` → `onRefresh()` reloads comments.

### 9.8 Upload attachment
`TicketCard` file input → `ticketsApi.upload(id, file)` (FormData) → `POST /tickets/:id/attachments` (Multer) → `@Permissions("tickets.comment")` → `addAttachment` (magic-byte check, Base64 encode) → `prisma.ticketAttachment.create`. Download: `ticketsApi.getAttachment` → `GET /tickets/:id/attachments/:attachmentId` → `@Permissions("tickets.view")` → `getAttachment` → decoded in-browser (`atob` → Blob → object URL preview/download).

### 9.9 Resolve ticket
No distinct endpoint: `TicketCard` status `<select>` → `PATCH /tickets/:id { status: "CLOSED" }` (or `ticketsApi.close(id)` → `POST /tickets/:id/close`). Service sets `resolvedAt`/`closedAt`/`resolvedById` and writes history/notifications.

### 9.10 Close ticket
`TicketCard` "Close Ticket" button → `ticketsApi.close(id)` → `POST /tickets/:id/close` → `@Permissions("tickets.delete")` → `closeTicket` (transaction) → refresh.
- **Caveat:** default ADMIN/MANAGER lack `tickets.delete` → 403; the button does not check the permission.

### 9.11 Reopen ticket
`TicketCard` status `<select>` → choose `OPEN`/`IN_PROGRESS` from a CLOSED ticket → `PATCH /tickets/:id { status }` → `@Permissions("tickets.edit")` → `updateTicket` (ADMIN forbidden; MANAGER/SUPER allowed) → `reopenCount++`, SLA recompute, `REOPENED` history, `TICKET_REOPENED` notification.

### 9.12 Internal progress (staff notes)
`TicketCard` (mode admin) → `TicketProgressPanel` → `ticketsApi.progress(id)` (`GET /tickets/:id/progress`) and `ticketsApi.addProgress(id, content)` (`POST /tickets/:id/progress`) → `@Permissions("tickets.progress")` → `listProgressUpdates`/`addProgressUpdate` (`assertSupportRole` + `assertCanManageTicket`).

---

## 10. Role and Permission Matrix

Derived from **verified** default seeds (§5.3), guard decorators, and service-level checks. SUPER_ADMIN bypasses all guards and holds the full catalog synthetically. "Scope" means service-enforced data boundaries. *Live DB assignments may differ from seeds (not verified).*

### 10.1 Ticket capabilities

| Capability | EMPLOYEE | ADMIN | MANAGER | SUPER_ADMIN | Enforcement |
|---|---|---|---|---|---|
| Create own ticket | ✓ | ✓ | ✓ | ✓ | `tickets.create` + service |
| Create colleague ticket | ✓ (same branch) | — (uses intake) | — | — | service |
| Staff intake / affected employee | — | ✓ (own branch scope) | ✓ (managed branches) | ✓ (all) | `tickets.progress` + service |
| Create unregistered-caller ticket | — | ✓ | ✓ | ✓ | `tickets.progress` + service |
| Set ticket createdAt | — | ✓ | ✓ | ✓ | `tickets.progress` + service |
| View own tickets | ✓ | ✓ | ✓ | ✓ | `tickets.view` + visibility |
| View branch/managed tickets | — | — (own/claimable/transferred only) | ✓ (managed branches) | ✓ (all) | `TicketAccessService.visibilityWhere` |
| View transferred history (read-only) | — | ✓ (own past) | ✓ | ✓ | service |
| Comment / attach | ✓ (own tickets) | ✓ | ✓ | ✓ | `tickets.comment` + `assertCanInteractWithTicket` |
| Edit ticket fields | ✓ (own OPEN only) | ✓ (assigned) | ✓ (branch) | ✓ | `tickets.edit` + service |
| Change status | — | ✓ (assigned) | ✓ (branch) | ✓ | `tickets.edit` + service |
| Claim unassigned employee ticket | — | ✓ (self only) | — (may assign) | ✓ | `tickets.assign` + atomic update |
| Assign to another admin | — | — (transfer request only) | ✓ (to ADMIN in scope) | ✓ (ADMIN/MANAGER) | `tickets.assign` + service |
| Request transfer (owning ADMIN) | — | ✓ | — (admin-only request) | — | `tickets.assign` + service |
| Accept/reject transfer | — | ✓ (target) | ✓ (target only; approve requires ADMIN) | ✓ | `tickets.approve` + service |
| Cancel transfer | — | ✓ (requester) | ✓ (scoped) | ✓ | `tickets.assign` + service |
| Internal progress notes | — | ✓ (assigned) | ✓ (branch) | ✓ | `tickets.progress` + service |
| Close via `POST /:id/close` | — | ✗ (no `tickets.delete` seed) | ✗ (no `tickets.delete` seed) | ✓ | `tickets.delete` |
| Close via status=CLOSED | — | ✓ (assigned) | ✓ (branch) | ✓ | `tickets.edit` |
| Reopen closed ticket | — | ✗ (explicitly forbidden) | ✓ | ✓ | service (`isReopenTransition`) |
| Manager dashboard/stats | — | ✗ (`assertManager` requires `tickets.analytics.view`) | ✓ | ✓ | service |
| Admin dashboard | — | ✓ | ? (needs `dashboard.view` + `tickets.assign`; manager seeds lack `tickets.assign`? seeds include it) | ✓ | `dashboard.view` + service |
| Ticket analytics/export | — | ✗ (no `tickets.analytics.view`) | ✓ | ✓ | `reports.*` + `tickets.analytics.*` |
| SLA policy management | — | ✗ | ✓ | ✓ | `tickets.sla.manage` |

### 10.2 Frontend/backend permission mismatches (verified)

1. **Close button vs `tickets.delete`:** UI renders "Close Ticket" for staff (not ADMIN-assigned check only) but the endpoint needs `tickets.delete`, absent from default ADMIN/MANAGER seeds → **403 for default admins/managers** (§9.10).
2. **TicketCard transfer-request branch is dead UI:** inside `{isSuperAdmin && (...)}` the code branches `user.role === "ADMIN" ? requestTransfer : assign`, but SUPER_ADMIN can never satisfy `user.role === "ADMIN"` → that branch is unreachable in `TicketCard`. Admins actually reach transfer through `AdminDashboard`'s separate panel (`hasPermission("tickets.assign")`). (Low/Medium — functional duplicate, no missing capability overall.)
3. **`tickets.delete` label** ("Close/delete ticket") is overloaded; the only route using it is `/close` (no delete endpoint exists).
4. **Silent permission gating:** status change UI is hidden unless `tickets.progress`; a user granted `tickets.edit` but not `tickets.progress` could still change status via API but not via UI.
5. **Docs vs code:** `AUTHORIZATION_AND_RBAC.md` describes `@Roles` on assets/inventory/SLA/analytics/agent-management; **no `@Roles` exists** (0 usages). Enforcement there is now `@Permissions` + service checks. Documentation is stale.

---

## 11. Identified Issues and Risks

### Critical

| # | Finding | Evidence |
|---|---|---|
| C-1 | **Windows Agent enrollment is unauthenticated** (public endpoint, no token, no Nginx rate limit). Anyone who can reach `/api/v1/windows-agent/enroll` can attempt to enroll an agent. | `windows-agent.controller.ts:34-35` (`@Public()` + `POST enroll`); `nginx/*conf` has no `/windows-agent/enroll` limit. Matches SECURITY_AUDIT C-02. |
| C-2 | **Agent release-signing private key path was present in Git history; rotation not verified.** | `AGENTS.md` security warnings; `SECURITY_AUDIT.md` C-01. **Not re-verified** against Git history in this pass. |

### High

| # | Finding | Evidence |
|---|---|---|
| H-1 | **Close endpoint permission mismatch:** `POST /tickets/:id/close` requires `tickets.delete`, but default ADMIN and MANAGER seeds do not include it → 403 for default non-SUPER staff, while the UI still shows the "Close Ticket" button. | `tickets.controller.ts:256-260`; migration `20261215130000` seeds (no `tickets.delete` for ADMIN/MANAGER); `TicketCard.tsx:406-411` renders close without permission check. |
| H-2 | **`reportedBy` stores a username/email instead of an account id** for self-service and unregistered-caller tickets, contradicting the documented "validated active account id" semantics. | `tickets.service.ts:353` (`reportedById || affectedEmployee?.id || actor.username`). |
| H-3 | **Ticket creation emits no notification** to staff/requester (only an audit log). Staff have no push signal for new employee tickets beyond polling the open queue. | `createTicket` (`tickets.service.ts:192-393`) has no `notifications.create*` call. |
| H-4 | **No status transition state machine.** Arbitrary status jumps (e.g., `OPEN→CLOSED→OPEN→CLOSED`, `IN_PROGRESS→OPEN`) are allowed; only reopen is role-restricted. Risk of inconsistent lifecycle/SLA metrics. | `updateTicket` (`tickets.service.ts:627-757`) only checks `reopened && actor.role === ADMIN`. |
| H-5 | **Production migrations unverified:** ticket-workflow schema/data migrations + permissions migrations applied only to the local dev DB; production apply not confirmed. Legacy `RESOLVED`/`WAITING_USER` rows in production would be hidden/miscounted. | `LATEST_HANDOVER.md`; `DATABASE.md`; migration files `20261218110000/120000`. |

### Medium

| # | Finding | Evidence |
|---|---|---|
| M-1 | **Status-change update + notification not transactional.** `updateTicket` writes the ticket then calls `notifyStatusChange` / `recordOperation` outside a transaction — partial failure leaves history/notification divergence. | `tickets.service.ts:684-756`. |
| M-2 | **Comments and attachments allowed on CLOSED tickets** (no status guard in `addComment`/`addAttachment`), while the UI hides attachment upload when CLOSED — inconsistent behavior and post-closure mutation. | `tickets.service.ts:1387-1442`; `TicketCard.tsx:428-454`. |
| M-3 | **Affected-employee tickets set `requesterId = null`**, so `notifyStatusChange` (which notifies `requesterId`) never notifies the affected employee of status changes. | `tickets.service.ts:281-289`, `1939-1985`. |
| M-4 | **Dead/duplicate admin transfer UI:** `TicketCard`'s ADMIN-transfer branch is nested under `isSuperAdmin`, making it unreachable; the reachable path is `AdminDashboard`. Confusing duplication. | `TicketCard.tsx:279-336`; `AdminDashboard.tsx:383-408`. |
| M-5 | **`RolesGuard`/`@Roles` entirely unused.** Documentation claims role enforcement on many controllers; actual enforcement is permissions + service checks. Any future author relying on docs may assume `@Roles` protection that does not exist. | grep `@Roles(` = 0; `roles.guard.ts`; `auth.module.ts`. |
| M-6 | **Missing `TicketAttachment.ticketId` index** — attachment reads/joins scan. | `schema.prisma:983-991`. |
| M-7 | **In-process timers only** (session purge, log retention, rate limiter): with multiple backend replicas, each instance runs its own sweep; the rate limiter is per-instance (not shared). | `auth.service.ts:103`, `log-retention.service.ts:19`, `sliding-window-rate-limiter.service.ts:14`. |
| M-8 | **Base64 attachments in PostgreSQL** inflate backups/restores and limit attachment scale. | `tickets.service.ts:1431`; `DATABASE.md`. |

### Low / Informational

| # | Finding | Evidence |
|---|---|---|
| L-1 | No unified `TicketHistory`/`TicketAssignment` models; history split across status/assignment/progress/log tables. | `schema.prisma`. |
| L-2 | `tickets.delete` key is overloaded ("close/delete") and no delete-ticket endpoint exists. | `permission-catalog.ts:63`; `tickets.controller.ts`. |
| L-3 | SLA policy cache is 60s per process; SLA edits propagate with up to 60s delay. | `sla.service.ts` `CACHE_MS = 60_000`. |
| L-4 | `tickets.view_all` catalog key is defined but scope semantics still owned by services (catalog-only). | `permission-catalog.ts:59`; `AUTHORIZATION_AND_RBAC.md`. |
| L-5 | Pre-existing Prisma schema drift (DB-only indexes not in `schema.prisma`). | `DATABASE.md`; prior handover notes. |
| L-6 | Nginx `windows-agent/enroll` lacks rate limiting (part of C-1). | `nginx/production.conf`. |
| L-7 | Manager dashboard resolution-owner attribution falls back to audit logs/comments when `resolvedById`/`assignedAdminId` missing (heuristic, can misattribute). | `tickets.service.ts:1613-1714`. |

> **Positive verified controls:** atomic `updateMany` guards on claim/assign/transfer-accept prevent double-claim races; attachment magic-byte validation; scrypt password hashing with `timingSafeEqual`; session token hashed at rest; ownership/branch scoping in `TicketAccessService` incl. SQL predicate for analytics; SUPER_ADMIN tamper protections; audit logging of every mutation.

---

## 12. Missing or Incomplete Features

| Area | Status | Detail / Evidence |
|---|---|---|
| Status transition rules / state machine | **Missing** | Any status jump allowed; only reopen role-restricted (`updateTicket`). |
| Employee confirmation on closure | **Missing** | No requester accept/reopen prompt; only notifications (`TICKET_CLOSED`). |
| Mandatory resolution description | **Missing** | Closing requires no resolution text. |
| Notification on ticket creation | **Missing** | No `Notification` row created in `createTicket`. |
| Notification to affected employee | **Incomplete** | Affected-employee tickets have `requesterId = null`, so status notifications skip them. |
| `tickets.delete` default assignment | **Incomplete** | Seed omits it; `POST /:id/close` unusable by default ADMIN/MANAGER. |
| Automatic assignment / routing | **Missing** | Only staff-created call tickets auto-own; no round-robin/queue routing. |
| Dedicated notifications page/route | **Missing** | Only inline `NotificationsBell` panel; no `/notifications` route. |
| Attachment storage abstraction | **Missing** | Base64-in-DB; no object storage (M-08). |
| `TicketAttachment.ticketId` index | **Missing** | Not in schema (M-07). |
| Agent enrollment protection | **Missing** | Public unauthenticated enroll (C-02). |
| Static frontend serving | **Missing** | Production serves via `vite preview` (M-11). |
| Unit tests for `AuthGuard`/`PermissionsGuard` + `RolesGuard` | **Partial** | `permissions.guard.spec.ts` exists; `auth.guard`/`roles.guard` have no dedicated specs (per docs). |
| Production migration application | **Incomplete / Unverified** | Only dev DB applied; production apply not verified. |

**Legend applied per the brief:** *Implemented* = verified in source and wired; *Partially implemented* = present with gaps (e.g., notifications only on assign/status, not create); *Documented-only* = described in docs but not in code (`@Roles`/`RolesGuard` enforcement); *Missing* = no implementation found.

---

## 13. Recommendations for Future Improvements

Ordered by risk/impact (no changes made in this task — proposals only):

1. **Fix the close-permission mismatch (H-1):** either grant `tickets.delete` to ADMIN/MANAGER defaults, or gate `POST /:id/close` on `tickets.edit`/`tickets.close`, and make the UI check the same permission. Keep API contract stable unless approved.
2. **Close the two Critical security items (C-1/C-2)** per `SECURITY_AUDIT.md`: one-time enrollment token or quarantine+approval for Agent enrollment with Nginx rate limiting; complete signing-key rotation and history coordination.
3. **Add a status-transition state machine (H-4):** centralize legal transitions (e.g., `OPEN→IN_PROGRESS→CLOSED`, controlled reopen) in the service and return 409/400 on illegal transitions; audit each.
4. **Notify on creation (H-3) and to affected employees (M-3):** create notifications for open-queue visibility and include `affectedEmployeeId` recipients in `notifyStatusChange`.
5. **Fix `reportedBy` semantics (H-2):** store account id only, or rename/document the field as a display identity; align `DATABASE.md`.
6. **Make status-change + notifications transactional (M-1):** wrap `updateTicket`'s status/history/notification writes in one `prisma.$transaction` (as `closeTicket` already does).
7. **Guard closed-ticket mutations (M-2):** decide whether comments/attachments are allowed on CLOSED tickets; enforce consistently in service and UI.
8. **Reconcile docs with code (M-5):** either remove `RolesGuard`/`@Roles` dead code or actually apply it, and update `AUTHORIZATION_AND_RBAC.md` so it reflects the real `@Permissions` + service-check model.
9. **Add DB index + performance work (M-6):** add `@@index([ticketId])` on `TicketAttachment` after capturing representative `EXPLAIN`; move attachments off Base64 to file/object storage (M-08).
10. **Production migration plan (H-5):** apply pending ticket-workflow/permission migrations via the normal CD flow with a verified backup and explicit approval; reconcile known schema drift.
11. **Multi-instance readiness (M-7):** move session/log/rate-limit sweeps to a shared mechanism (DB advisory lock or external scheduler) if scaling beyond one backend replica.
12. **Test hardening:** add route × role E2E matrix, `AuthGuard`/`PermissionsGuard` unit specs, IDOR tests on ticket IDs, and a status-transition test suite.

---

*End of report. No application code, schema, migrations, Docker configs, or services were modified during this investigation.*
