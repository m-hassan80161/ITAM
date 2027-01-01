# AI Collaboration Guide — ITAM Platform

> **Binding for every AI coding assistant in this repository:** Cline, GitHub Copilot, and any future assistant.
> Established **2027-01-01** on branch `devolp` (verify with `git branch --show-current`).
> This guide standardises **process only**. It adds no product behaviour and overrides no existing rule.
>
> **Operating model — sequential, not parallel.** Exactly one assistant works on the repository at a time. The project
> owner assigns a task to Cline or to Copilot; that assistant investigates, implements, validates and documents it, then
> stops. The next task may go to either assistant. There is no simultaneous editing, no live locking and no shared
> chat context: **the repository is the only shared memory**, and every task starts from the latest actual repository
> state. Everything in this guide follows from that model.

## 1. Purpose and authority

Goal: assistants work on the same repository one after another without conflicting approaches, duplicated work,
inconsistent standards, undocumented changes or lost context. Every assistant is an **equal contributor under the same
repository rules** — not an independent developer with private conventions — and must be able to take over a task
started by another assistant using only what is written in the repository.

**Precedence when instructions overlap (highest first):**

1. The current user instruction and its explicit approvals (and the active plan/act mode).
2. `AGENTS.md` and `.clinerules` — mandatory project rules and the build/token policy.
3. **This guide** — task lifecycle, sequential collaboration, handover, safety rules.
4. `.github/copilot-instructions.md` and `.github/skills/itam-ui-standards/SKILL.md`
   (plus `.github/skills/speed-engineer/SKILL.md` when queries, lists, fetching, images, caching or loading states change).
5. `docs/ai-context/` module knowledge (`ARCHITECTURE.md`, `MODULES.md`, `DATABASE.md`,
   `AUTHORIZATION_AND_RBAC.md`, `WINDOWS_AGENT.md`, `INFRASTRUCTURE_AND_DEPLOYMENT.md`, …) and the implementation
   reports listed in `docs/ai-context/README.md`.
6. Source code is the final truth. When a document contradicts the code, follow the code, **report the discrepancy**,
   and do not silently trust either side (precedent: D-11 "code truth over stale SETUP wording").

If two rules genuinely conflict, **stop**, quote both with file paths, and ask the project owner. Never pick one silently.

## 2. Mandatory initial reading (every assistant, every task)

Read in this order and only this much:

1. `AGENTS.md` — entry point, mandatory rules, security warnings, documentation map.
2. `docs/ai-context/AI_COLLABORATION_GUIDE.md` — this file.
3. `docs/ai-context/LATEST_HANDOVER.md` — current state, uncommitted change sets, open tasks, real test results.
   Read it once when starting a task; do not re-read it repeatedly inside the same task.
4. Any task-specific documentation identified from the index table in `docs/ai-context/README.md` — in particular the
   implementation report of the feature you are about to change (`MODULES.md` status entries point to them), and
   `AI_TASK_HANDOVER_TEMPLATE.md` if you are continuing or will hand over work.

**Never trust old conversation context, a previous assistant's recollection, or an unverified "done" claim.** Verify the
current repository state (`git status`, `git diff`, the actual source, the actual test output) before continuing.

**Additional reading by change type (all sources already exist in the repository):**

| If the task touches… | Also read |
|---|---|
| Any UI page, table, list, ticket, form, dialog, report, printing | `.github/copilot-instructions.md`, `.github/skills/itam-ui-standards/SKILL.md` |
| DB queries/schema, list or table data fetching, API routes, images, caching, loading states | `.github/skills/speed-engineer/SKILL.md` |
| Auth, roles, permissions, guards, branch scoping | `docs/ai-context/AUTHORIZATION_AND_RBAC.md` |
| Prisma models, indexes, migrations | `docs/ai-context/DATABASE.md` |
| Backend module boundaries or endpoints | `docs/ai-context/MODULES.md`, `docs/ai-context/ARCHITECTURE.md` |
| Windows Agent, enrollment, updates, MSI/GPO, signing | `docs/ai-context/WINDOWS_AGENT.md`, `docs/ai-context/SECURITY_AUDIT.md` |
| Docker, Nginx, CI/CD, backups, rollout/rollback | `docs/ai-context/INFRASTRUCTURE_AND_DEPLOYMENT.md`, `docs/CI-CD.md`, `docs/SETUP.md` |
| Security findings or remediation | `docs/ai-context/SECURITY_AUDIT.md`, `KNOWN_ISSUES.md` |

**Never** bulk-load `docs/ai-context/`; use its README index and targeted section reads
(`AGENTS.md` → "Context management rules").

## 3. The development methodology actually followed in this repository

This section documents **what is really done here**, not an idealised process. Every statement is labelled:

- **Verified** — traceable to a repository file, a command result, or a recorded task run in `LATEST_HANDOVER.md`.
- **Documented** — stated in an existing repository document but not re-tested in this task.
- **Recommendation** — a practice that is *not currently enforced*; it must not be treated as a rule until the
  project owner approves it (see §12).

### 3.1 Task analysis: requirements, acceptance criteria, affected files

- **Requirements** come from the user instruction plus repository documentation. Where the request touches a documented
  feature, that feature's implementation report (`docs/ai-context/*_REPORT.md`, referenced from `MODULES.md`) is the
  starting point — **Verified** practice.
- **Acceptance criteria are derived explicitly, before coding:** what must work, what must *not* change (API contract,
  roles, visible behaviour, print/export formats), and what evidence will prove it (test, build, probe, browser run).
  Change sets in `LATEST_HANDOVER.md` are described exactly this way — **Verified**.
- **Ambiguity is resolved by asking, not by inventing scope.** A request that would change user-visible behaviour, role
  meaning or an API contract without an explicit instruction is an approval gate (§3.3) — **Mandatory rule**
  (`AGENTS.md`).
- **Existing implementation is investigated before it is touched:** `rg` for the symbol/route/Arabic label, then the
  owning module's controller → service → DTO → spec, then the page and API client that consume it — **Verified**.
- **Affected files are listed before editing.** That list plus dependencies is the basis of the plan in §3.3 and of the
  final report — **Verified** practice, **Recommendation** to always show it.
- **Reuse is checked first:** a shared hook, component, helper, service method, catalog table or migration may already
  exist (this repository repeatedly reused instead of rebuilding: `MasterSoftware` as the software-policy catalog,
  `LookupOption` as the department catalog, `FloatingPanel` for all overlays) — **Verified**.
- **Task size classification** (mandatory in `AGENTS.md` → "Efficient Agent Workflow"):
  - **Small** — one or two files, no schema/RBAC/API-contract change → inspect only directly affected files.
  - **Medium** — one module plus its dependencies (controller + service + DTO + spec + page + API client).
  - **Large** — architecture, schema/migrations, RBAC, Agent protocol, cross-tier feature.
  The classification sets investigation depth, not the size of the change set.

### 3.2 Architecture investigation: dependencies, contracts, auth, order of operations

How the tiers are traced before a change — **Verified** against the current code layout (`ARCHITECTURE.md`, `MODULES.md`):

- **Backend:** `*.controller.ts` (paths, guards, decorators, DTO in/out) → `*.service.ts` (business rules, Prisma
  queries, transactions) → `dto/` (validation) → `*.spec.ts` (current expected behaviour); module wiring and global
  guards in `backend/src/app.module.ts`; cross-cutting helpers in `backend/src/common/` (`prisma/`, `security/`,
  `health/`, `identity/`, `software/`).
- **Frontend:** route in `frontend/src/App.tsx` → page in `frontend/src/pages/` → client call in
  `frontend/src/lib/api.ts` (or `ticketsApi.ts`, `logsApi.ts`) → shared component in `frontend/src/components/` →
  route/permission gate in `frontend/src/lib/route-permissions.ts` and labels in `frontend/src/lib/labels.ts`.
- **Database:** `backend/prisma/schema.prisma` model graph, relations and indexes; `docs/ai-context/DATABASE.md`; the
  migration history in `backend/prisma/migrations/` to see what exists and what was deliberately retained (D-03).
- **Windows Agent:** `agent/ITAM.WindowsAgent/` (`AgentWorker`, `DeviceInventoryCollector`, `AgentConfiguration`,
  `AgentServiceProtection`) → `/windows-agent/*` endpoints → `WindowsAgentService` ingest path. Every Agent change must
  stay compatible with already-installed Agents (`WINDOWS_AGENT.md`) — **Verified** requirement.
- **API contracts are read from code, never guessed:** HTTP method + path on the controller, the DTO that validates the
  request, and the `select`/`include`/mapping in the service that defines the response; then the matching TypeScript types
  on the frontend. Contracts are documented in `MODULES.md` and `docs/SETUP.md` § API endpoints — when those disagree
  with the code, the code wins and the discrepancy is reported (§11).
- **Authentication and authorization are verified across all four layers:** global `AuthGuard` (session cookie → hashed
  token in `AdminSession`), `@Roles` + `RolesGuard` (per controller/route), global `PermissionsGuard` + `@Permissions`
  (catalog keys), and the **service-level** branch/ownership assertions. `RolesGuard` allows a request when no role
  metadata exists, so a route without service checks is a security bug (`AUTHORIZATION_AND_RBAC.md`) — **Verified**.
- **Runtime facts come from configuration, never memory:** `backend/src/main.ts` (prefix `api/v1`,
  `ValidationPipe({ whitelist: true, transform: true })`, CORS allowlist, body limits), `app.module.ts`, `App.tsx`,
  `docker-compose*.yml`, `nginx/*.conf`.

Order of operations actually used (**Verified**):

1. **`git status --short --branch` first.** The working tree carries a large uncommitted change set
   (~100 modified and ~40 untracked paths on `devolp`, verified 2027-01-01). Ignoring it is how work gets destroyed.
2. `rg` for the symbol, route, model or Arabic label instead of opening whole files.
3. Read the owning module's controller/service/DTO/spec, and only the documentation section that names them.
4. Confirm current behaviour with evidence when documentation is uncertain (HTTP status/body, container logs,
   `prisma migrate status`, database counts, DOM/console) — then label it **Verified**.

### 3.3 Planning and approval gates

Before writing code, produce a short plan containing: goal, files to be touched, risk areas, validation
commands, documentation to update, and whether an approval gate applies.

**Hard approval gates — stop and ask the project owner before:**

- Editing or applying anything under `backend/prisma/` that changes existing data (additive schema-only work still needs the plan explained).
- Applying a migration to a real database — production always, development when it touches existing rows.
- Any destructive operation: `prisma db push`, `--accept-data-loss`, reset, drop, data-rewrite migration.
- Changing an API contract, route path, field name, role meaning, permission semantics, or user-visible behaviour.
- Adding a dependency, UI library, paid/external service, or new infrastructure.
- Agent security surface: enrollment, credentials, signing/keys, update channel, service protection, MSI/GPO.
- Any commit, push, deploy, release image build, or CI/CD change.

### 3.4 Implementation rules

- Smallest correct change. Reuse existing implementations before adding new ones (`usePagination` + `Pagination`,
  `TicketList`/`TicketRow`/`TicketDetails`, `FloatingPanel`, `CentralizedSelect`, `PageHeader`, `Badge`,
  `EmptyState`, `ConfirmDialog`).
- Additive and backward-compatible first: expand → backfill → contract; optional params keep old behaviour when absent.
- No unrelated refactoring, no drive-by formatting, no renaming for style (`AGENTS.md`).
- User-visible text is Arabic RTL; codes, versions, emails, IPs, MACs, hostnames stay LTR.
- Preserve existing functionality: never remove an action or a piece of information — reorganise instead
  (tabs/sections/menu) — and review the diff for lost behaviour before reporting.

### 3.5 Database schema and migrations (verified practice)

1. **Backup before schema work**; keep local SQL dumps out of shared locations, mode `600`, never committed
   (`AGENTS.md` security warnings; the dumps in the repository root are git-ignored).
2. Add an ordered, additive migration directory `backend/prisma/migrations/<YYYYMMDDHHMMSS>_<snake_case>/migration.sql`
   plus the matching `backend/prisma/schema.prisma` change (existing folders define the naming).
3. Seeds are **idempotent** (permission catalog rows and grants use `INSERT … ON CONFLICT`/`WHERE NOT EXISTS`
   guards, as in the 2026-12-15 permission migrations and the 2026-12-31 Agent migrations).
4. Validate locally: `npx prisma validate` (a dummy `DATABASE_URL` is acceptable, as recorded in the handover),
   then `npx prisma generate`.
5. Apply to **development** through `prisma migrate deploy` (the dev compose backend runs it on start) and record
   that it was applied. **Production** migrations go through the normal CD flow only, with explicit approval, a
   verified backup and a documented rollout/rollback order in `INFRASTRUCTURE_AND_DEPLOYMENT.md`.
6. If a migration fails: mark it rolled back, verify it changed no data, fix the SQL deterministically, re-deploy,
   and document the incident (precedent: `20261218120000_ticket_workflow_data`, PostgreSQL `42P10`).
7. Never edit an applied migration — add a new one.
8. Indexes only with query-plan evidence on representative data; record the rationale and every
   model/relationship/index change in `DATABASE.md`.
9. Known drift: raw-SQL indexes from earlier migrations are not declared in `schema.prisma`
   (`prisma migrate diff` reports it). Do not "clean it up" inside an unrelated task.
10. State plainly whether a migration was applied, where, and what remains unverified. "Migration not applied"
    is a normal, expected state in this repository.

### 3.6 Coordinating backend, frontend and Agent changes

- **Contract first, then tiers:** decide the endpoint shape/DTO/field names → backend (`controller` + `service` +
  `dto` + `spec`) → frontend client (`frontend/src/lib/api.ts` plus page/component) → Agent only if needed.
- Each tier must build and be verifiable independently; a cross-tier change set is reported per tier.
- Agent changes must stay compatible with already-installed Agents and legacy payload fields (existing practice:
  snapshot/protocol compatibility, `agentVersion` checks, new identity fields added alongside the legacy ones).
- Server-side improvements must not require re-installing the fleet where a safe alternative exists
  (precedent: server-URL migration with automatic revert instead of reinstall; the MSI preserves `credential.bin`
  and `install-id` across upgrades).
- Never weaken Agent authentication or TLS to make an integration easier (`SECURITY_AUDIT.md` C-01/C-02, SA-03).

### 3.7 Verifying RBAC and permissions

- For **every** endpoint inspect all four layers: `@Public()`, `@Roles(...)` + `RolesGuard`, `@Permissions(...)` +
  global `PermissionsGuard`, and the **service-level** branch/ownership checks. `RolesGuard` allows a request when
  no role metadata exists, so a route without service checks is a security bug.
- New capability keys: add to `backend/src/modules/permissions/permission-catalog.ts`, enforce them on the route,
  seed grants idempotently in a migration, never create `RolePermission` rows for `SUPER_ADMIN` (synthetic full
  access), never add a self-escalation path. `permission-enforcement.spec.ts` fails CI if a key stops being enforced.
- Frontend must gate routes, navigation and actions (`frontend/src/lib/route-permissions.ts`,
  `PermissionProvider`/`usePermissions`) — the backend stays authoritative.
- Record role/permission changes in `AUTHORIZATION_AND_RBAC.md`, and never describe an unverified grant as granted.

### 3.8 How tests are selected and executed

1. **Targeted first:** run the spec(s) for the module you changed (`npx jest src/modules/<module> --runInBand`),
   plus the pure-helper tests for extracted frontend logic.
2. **Full backend suite once** before reporting (`npx jest --runInBand`).
3. **Type-check every touched package** (`npx tsc --noEmit …`); a passing build does not prove typing and vice versa.
4. **Live/UI evidence where the change is observable:** API probes with real status codes, or a real browser (CDP)
   for UI flows, recording console and network findings.
5. **One final production build** when warranted (§13) — never after each edit.
6. **Never claim a check you did not run.** Report a table of *check → actual result*, plus a separate list of what
   could not be verified (Windows host, credentials, production DB, visual review).

Backend tests are Jest specs beside services (`backend/jest.config.js`). Frontend tests are Node built-in tests
under `frontend/tests/` run with `node --test tests/*.test.ts` — there is **no** `test` script in
`frontend/package.json` (verified).

### 3.9 Documentation updates (same task, always)

| Change | Update |
|---|---|
| New/changed module | `MODULES.md` |
| Schema/index/migration | `DATABASE.md` |
| Roles/permissions/guards | `AUTHORIZATION_AND_RBAC.md` |
| Agent behaviour/update/packaging | `WINDOWS_AGENT.md` |
| Docker/Nginx/CI/deploy | `INFRASTRUCTURE_AND_DEPLOYMENT.md` |
| Security finding/fix | `SECURITY_AUDIT.md` + `KNOWN_ISSUES.md` |
| Performance work | `PERFORMANCE.md` |
| Architectural decision | `DECISIONS.md` |
| Sequencing/status/debt | `ROADMAP.md` + `KNOWN_ISSUES.md` |
| Task state / handover | `LATEST_HANDOVER.md` — one concise dated section, no history duplication |

Documentation describes the **implemented** system. Label statements **Verified**, **Documented** or
**Not verified** (`docs/ai-context/README.md` → "Evidence rule").

### 3.10 Handover when a task is incomplete

Use the protocol and template in §7. A task is not finished because the code compiles: unfinished validation,
unapplied migrations and open decisions must be written down with exact paths.

### 3.11 Reporting errors and blockers

- **Reproduce before fixing.** Establish the real cause with evidence (HTTP status + body, container logs, SQL
  counts, `prisma migrate status`, DOM/console) — precedent: the enrollment-token list `400` came from
  `@IsBoolean()` without `@Transform` on a query DTO, proven by a spec that drives the real `ValidationPipe`.
- Report: symptom → root cause with evidence → exact fix (file:line) → verification actually performed → what remains.
- Do not guess, do not write "probably fixed", never upgrade a finding to "fixed" without inspecting current code.
- If blocked (no Windows host, no credentials, approval missing, another assistant's uncommitted work in the way):
  stop that sub-task, continue with the unblocked parts, and state the blocker with the exact command or approval needed.
- Check environment traps before blaming code: containers do **not** pick up source changes on restart (rebuild the
  image, recreate the service), a stale `tsconfig.tsbuildinfo` can produce false type errors, and the dev backend
  container applies pending migrations on start.

### 3.12 Mandatory project rules vs. Cline's working preferences

**Mandatory for every assistant** (each traceable to a repository file):

- Read the mandatory documents first (§2); preserve uncommitted work; never reset, stash or checkout
  (`AGENTS.md`, `.clinerules`, `DEVELOPMENT_GUIDELINES.md`).
- Preserve API contracts, routes, field names, roles and visible behaviour; no unrelated refactoring (`AGENTS.md`).
- No `db push`/reset/drops/data-rewrite migrations; backup first; ordered additive migrations
  (`AGENTS.md`, `DEVELOPMENT_GUIDELINES.md`, D-02).
- Defensive authorization at route **and** service level (`AUTHORIZATION_AND_RBAC.md`).
- Arabic RTL, shared pagination for lists over 10 items, protected A4 printing / 70×45mm labels / Arabic UTF-8-BOM
  CSV, no new UI libraries (`AGENTS.md`, `.github/copilot-instructions.md`, UI skill).
- Build/token discipline: no build after every edit, targeted `tsc` while developing, one final build, no Docker
  rebuild for code-only changes, never claim unexecuted checks (`.clinerules`).
- No secrets in code, logs, commits or docs; no commit/push/deploy unless explicitly requested (`AGENTS.md`).
- Documentation updated in the same task (§3.9).

**Cline's working preferences** (habitual and useful, but not binding on other assistants — adopt or replace them,
never in conflict with the mandatory rules):

- Read `LATEST_HANDOVER.md` once at task start and treat it as state, not history.
- Present a plan before editing, then implement in small reviewable batches (one area per batch).
- Prefer targeted `rg` searches and section reads; never re-read unchanged files.
- Verify UI work in a real browser (Chrome/CDP) and endpoints with live probes.
- Append new dated sections to the **end** of `LATEST_HANDOVER.md`; adjust the numbered header sections only when
  the overall state actually changed.
- Finish with: files changed, commands actually run + results, not-verified list, next step.
- Keep user-facing reports concise, in the user's language, with technical identifiers in English.

## 4. Unified development rules

These rules apply to every assistant. Where a rule already lives in another file, that file stays authoritative
and is referenced instead of duplicated.

### 4.1 Architecture and module layout (verified)

- Backend: NestJS 10 + Prisma 5 + PostgreSQL 16, global prefix `api/v1`, one folder per module under
  `backend/src/modules/<module>/` with `*.controller.ts`, `*.service.ts`, `dto/`, `*.spec.ts`; cross-cutting code in
  `backend/src/common/` (`prisma/`, `security/`, `health/`, `identity/`, `software/`).
- Frontend: React 18 + TypeScript + Vite 7 + Tailwind + React Router 7 + Axios; pages in `frontend/src/pages/`,
  shared UI in `frontend/src/components/` (`ui/`, `tickets/`, `software/`, `permissions/`), API clients and helpers in
  `frontend/src/lib/`, shared pagination hook in `frontend/src/hooks/usePagination.ts`.
- Windows Agent: .NET 10 Worker Service + WinForms tray + WiX MSI under `agent/`.
- Runtime topology, data flows and Docker layout: `ARCHITECTURE.md`. Do not re-derive them from scratch.
- New module = new folder with the same layout, registered in `app.module.ts` (backend) or lazily routed in
  `App.tsx` (frontend), and documented in `MODULES.md`.

### 4.2 Naming conventions (observed in the repository)

| Element | Convention | Example |
|---|---|---|
| Backend files | `<name>.controller.ts`, `<name>.service.ts`, `<name>.module.ts`, `<name>.guard.ts`, `<name>.util.ts` | `windows-agent.service.ts` |
| Backend DTOs | `dto/<verb-or-entity>-<thing>.dto.ts` with class-validator decorators | `dto/create-ticket.dto.ts`, `dto/ticket-query.dto.ts` |
| Backend tests | spec beside the unit, `*.spec.ts` | `tickets.service.spec.ts` |
| Prisma models / enums | `PascalCase` singular model, `UPPER_SNAKE` enum values | `WindowsAgent`, `UserRole.EMPLOYEE` |
| DB columns | camelCase via Prisma (quoted identifiers in raw SQL) | `"affectedEmployeeId"` |
| Migrations | `<YYYYMMDDHHMMSS>_<snake_case>/migration.sql` | `20270101100000_software_compliance` |
| Permission keys | lowercase dotted `module.entity.action` | `software.policies.update` |
| Audit categories / error codes | `UPPER_SNAKE` | `AGENT_CREDENTIAL_REVOKED` |
| Frontend components/pages | `PascalCase.tsx` | `PendingDeviceIdentities.tsx` |
| Frontend hooks / helpers | `useX.ts`, `camelCase.ts` | `usePagination.ts`, `deviceIdentityHelpers.ts` |
| Frontend tests | `frontend/tests/<helper>.test.ts` (Node built-in runner) | `softwarePolicyForm.test.ts` |
| API routes | lower-case/kebab path segments under the existing prefix | `/agent-management/identity-resolution/pending` |

Never rename an existing file, route, field, permission key or exported symbol as part of an unrelated task.

### 4.3 Error handling and logging

- Backend throws standard Nest exceptions (`BadRequestException`, `UnauthorizedException`, `ForbiddenException`,
  `ConflictException`, `NotFoundException`); validation is enforced by the global
  `ValidationPipe({ whitelist: true, transform: true })`, so query/body DTOs need the right `@Transform` for
  booleans and numbers arriving as strings.
- Agent-facing failures carry a machine-readable `code` next to the HTTP status (pattern:
  `agentUnauthorized(message, code)` → `{ statusCode, message, code }`, e.g. `AGENT_CREDENTIAL_REVOKED`,
  `AGENT_INSTALLATION_DELETED`). Keep codes stable — the Agent branches on them.
- Sensitive/admin actions write an audit row through `LogsService.audit(userId, message, details)` with a structured
  `details` object (English message + category keys). Never put secrets, passwords, tokens, hashes or personal data
  into audit details or logs.
- Prisma failures surface through the shared `PrismaService` logging; no ad-hoc `console.log` on production paths.
- Frontend: API messages stay English/technical, user-visible text is Arabic. Pages keep a local
  `getErrorMessage(error, isEnglish)`-style helper and render loading / empty / error(+retry) / success states from the
  UI standard. Never surface a stack trace or raw backend payload to the user.

### 4.4 API contracts

- `/api/v1` prefix, existing controller prefixes and field names are frozen unless the owner approves a compatible change.
- New behaviour must be additive: optional request params, optional response fields, old behaviour when absent
  (precedent: `linkedAsset.employee` added to inventory responses without touching any write path).
- No response-shape change that breaks an existing client; pagination params stay optional and backward-compatible.
- Agent endpoints are a protocol: keep accepting legacy fields, never remove a field an installed Agent still sends.
- Frontend client additions belong in `frontend/src/lib/api.ts` (or the module client such as `ticketsApi.ts`)
  together with matching TypeScript types.

### 4.5 Database and migration strategy

Follow §3.5. Additional invariants:

- Prisma migrations only; `prisma db push` is forbidden on real data (D-02).
- Expand → backfill → contract: additive columns/tables before any removal; never drop legacy
  AD/onboarding/cPanel tables or history (D-03).
- Attachments/photos/invoices are currently Base64 text in PostgreSQL (D-04); do not change storage design casually.
- Every schema/index/migration change is documented in `DATABASE.md`, including whether it was applied and where.

### 4.6 RBAC and authorization rules

Follow §3.7. Additional invariants:

- `RolesGuard` allows requests without role metadata, so route decorators alone are never sufficient.
- Branch scope is an authorization dimension, not a display filter (D-07): `AdminAccount.branch` + `managedBranches`.
- SUPER_ADMIN has synthetic full access and must never appear in `RolePermission` rows; elevation is an administrator
  operation, never self-service; at least one active SUPER_ADMIN must remain.
- Password/settings changes invalidate sessions; disabling or deleting an account/Agent rejects access immediately.
- Internal ticket progress must never be serialized into employee responses.

### 4.7 Frontend RTL and UI conventions

- Arabic RTL everywhere; logical Tailwind properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`) instead of
  left/right, and mirrored chevrons. Codes, versions, emails, IPs, MACs and hostnames stay LTR (`dir="ltr"`).
- Every list that can exceed 10 items uses the shared `usePagination` + `Pagination` (server-side when the API
  supports it, client-side otherwise). No unbounded `.map()` over server data, no nested scroll box as a substitute.
- Long pages are split into tabs/sections; ticket UI always uses `TicketList` / `TicketRow` / `TicketDetails`.
- Overlays (dropdowns, menus, suggestion panels) render through `FloatingPanel`; native `<select>` stays native;
  manual resizing is forbidden platform-wide (`ResizableTable` is a compatibility wrapper only).
- Preserve A4 report printing (`.print-report`), the 70×45mm asset label (`.print-label`) and Arabic UTF-8-BOM CSV
  export, covering **all filtered rows**, not just the current page.
- No new UI libraries. Radix primitives + Tailwind + lucide-react only, with the single positioning exception
  `@floating-ui/react-dom` used through `FloatingPanel`.
- Details and the authoritative rules: `.github/copilot-instructions.md` and `.github/skills/itam-ui-standards/SKILL.md`.

### 4.8 Testing and validation standards

- Behaviour changes require tests: backend Jest spec beside the service/controller; pure frontend logic extracted to
  a helper and covered by `frontend/tests/*.test.ts`.
- Minimum evidence before declaring work done: `tsc --noEmit` on every touched package, targeted tests for the changed
  module, the full backend suite once, and a build only when the task warrants it (§13).
- UI changes additionally require a build plus a visual/manual statement — and an explicit "not verified visually"
  note when no browser session was available.
- Agent changes compile cross-target only (`dotnet build -p:EnableWindowsTargeting=true`); runtime, MSI, GPO and
  Windows behaviour remain **Not verified** until executed on a Windows host.
- Nginx changes are validated with `nginx -t` (CI does this with temporary certificates).
- Report actual numbers ("39 suites passed / 2 skipped, 344 tests passed / 2 skipped"), never adjectives.

### 4.9 Documentation requirements

- Update the documents in §3.9 in the **same** task; one concise dated section in `LATEST_HANDOVER.md`.
- Every factual statement is labelled **Verified**, **Documented** or **Not verified**.
- Never document secrets, `.env` values, real employee data or credentials; never claim production facts you did not observe.
- Keep the `docs/ai-context/README.md` index accurate when adding or renaming a document.

### 4.10 Dependencies, infrastructure and performance

- No new library, UI kit, paid/external service or infrastructure without explaining the reason and receiving approval.
- Performance-sensitive work (queries, schema, lists, fetching, images, caching, loading states) follows
  `.github/skills/speed-engineer/SKILL.md`; the project profile lives in `.github/copilot-instructions.md`.
- Do not change CI/CD, Dockerfiles or Nginx behaviour as a side effect of an unrelated task.
- Never weaken security or permissions for speed, and never cache per-user data in a shared cache.

## 5. Mandatory task lifecycle

Every task — Cline, Copilot or any future assistant — runs through the same **nine phases**. Do not skip a phase and
do not merge two phases silently; record which one you are in.

| # | Phase | Exit condition |
|---|---|---|
| 1 | **Investigation** | Mandatory reading done (§2), `git status` inspected, previous handover read, affected module and dependencies identified |
| 2 | **Requirements and impact analysis** | Objective, scope, acceptance criteria, "must not change" list and affected modules/files written down |
| 3 | **Implementation planning** | Plan contains everything in the list below (objective, scope, files, dependencies, risks, approvals, testing strategy) |
| 4 | **Project-owner approval** (when §3.3 applies) | Owner approved the specific risky step; the approval is quoted in the report |
| 5 | **Implementation** | Small additive diffs, conventions respected, no unrelated edits |
| 6 | **Validation** | Commands actually executed, results captured verbatim, unverified areas listed |
| 7 | **Code review** | Diff read end-to-end for lost behaviour, contract/schema/RBAC drift, leftover debug code and scope creep |
| 8 | **Documentation** | §3.9 documents updated, handover section written |
| 9 | **Handover** | `AI_TASK_HANDOVER_TEMPLATE.md` filled in with paths, state, stopping point, pending steps, decisions |

**Before significant implementation, the plan must identify:**

- **Task objective** — one sentence, in the user's terms.
- **Scope and acceptance criteria** — what will work when done, and explicitly what is out of scope.
- **What must not change** — API contracts, route paths, field names, roles/permissions, visible behaviour, print/export
  formats, Agent compatibility.
- **Affected modules and files** — backend, frontend, Agent, Prisma, docs, in that order.
- **Dependencies** — shared components/hooks, services, DTOs, migration prerequisites, features another module owns.
- **Risks** — schema/data risk, RBAC risk, Agent-compatibility risk, production-only behaviour, performance risk.
- **Required approvals** — which of the §3.3 gates apply (schema/apply, dependency, contract, Agent security, deploy).
- **Testing strategy** — targeted specs, full suite, type-checks, build (only if warranted), live/browser probes, and
  what will remain **Not verified** (typically Windows/MSI/GPO and production).

**Every assistant must be able to answer these at any moment** (use this block in progress updates and in the handover):

```markdown
### Task status block
- Task objective:          <one line>
- Current phase:           Investigation | Requirements | Planning | Approval | Implementation |
                           Validation | Code review | Documentation | Handover
- Branch / base commit:    <branch> @ <short sha>
- Acceptance criteria:     <bullets>
- Files being modified:    <paths>
- Files already modified:  <paths + what changed>
- Completed work:          <bullets>
- Remaining work:          <bullets>
- Tests completed:         <command → actual result>
- Tests not completed:     <what and why>
- Known issues / blockers: <bullets>
- Approval gates hit:      <none | what was asked and the answer>
```

Rules for the block: paths are repository-relative or absolute (never "the tickets file"); results are copied from the
terminal, not remembered; "not completed" is an acceptable and expected answer, "assumed fine" is not.

## 6. Sequential assistant collaboration rules

**Operating model: exactly one assistant works at a time.** Cline and Copilot never edit simultaneously, so no parallel
file-ownership registry, locking scheme or real-time coordination system is required or expected. Coordination state is
carried by two things only: **the Git working tree** and **the handover** (§7). What *is* required from every assistant:

1. **Every new task begins with Git inspection.** `git status --short --branch` plus `git diff` on the files you intend to
   touch. The diff — not a report — is the truth about what changed.
2. **Every new task begins by reading the latest handover** (`LATEST_HANDOVER.md`, newest section first) and the previous
   task's stopping point before touching any file.
3. **Never assume previous changes were committed, pushed or deployed.** In this repository nothing is committed without
   instruction, so "uncommitted and undeployed" is the normal state. Check before claiming otherwise.
4. **Preserve existing uncommitted changes.** `git checkout -- <path>`, `git reset`, `git restore`, `git stash`, bulk
   formatters and "cleanup" rewrites are forbidden without explicit instruction (`AGENTS.md`, `DEVELOPMENT_GUIDELINES.md`).
   If a change looks wrong, report it instead of deleting it.
5. **Inspect the actual implementation before continuing.** Do not trust a previous assistant's summary, a status claim or
   an old chat message; read the code, the spec and the last recorded test output.
6. **Continue an incomplete task only after understanding its exact stopping point.** If the handover is missing or
   ambiguous, reconstruct the state from Git + code, state your interpretation to the owner, and get confirmation before
   building on it. Do not guess what "almost done" meant.
7. **Do not duplicate existing implementations.** Search with `rg` first — the shared hook, component, helper, service
   method, catalog table or migration may already exist, possibly added by a previous task in this same working tree.
8. **Do not silently reverse previous architectural decisions.** Read `DECISIONS.md` before changing a pattern that looks
   unusual; if you believe a decision must change, propose it and record it — do not undo it in passing.
9. **Report documentation/code discrepancies instead of trusting either side.** Investigate, follow the code, and record
   the discrepancy (§11) rather than editing the document to match your assumption.
10. **Do not assume access to another assistant's conversation history.** Everything needed must be in the repository.
    Statements like "as we discussed earlier" are meaningless across assistants; if a fact is missing, inspect the code
    or ask the owner.
11. **Resuming mid-change is the real risk of the sequential model.** Before editing a file that another task already
    modified, read its `git diff` and decide whether the change is *complete*. If it looks half-wired (a new DTO with no
    controller use, a migration with no schema entry, a page with no route), **stop and report** instead of "finishing" it
    by guesswork. The most frequently touched files across tasks are `backend/prisma/schema.prisma`,
    `backend/src/app.module.ts`, `backend/src/modules/{auth,tickets,windows-agent}/*`, `frontend/src/App.tsx`,
    `frontend/src/components/Navigation.tsx`, `frontend/src/lib/{api.ts,route-permissions.ts}`,
    `docs/ai-context/LATEST_HANDOVER.md`, and the release/config files (`docker-compose*.yml`, `nginx/*.conf`,
    `package.json`, `.github/workflows/*`).
12. **A task boundary is a handover boundary.** Never stop an incomplete task — or end a finished significant task —
    without a handover written in the repository. Work that exists only in a chat is lost work.
13. **Keep the shared state honest.** If you discover that an earlier statement in the handover is wrong (for example a
    migration was actually applied by a container restart), record the correction in your own handover section; do not
    rewrite somebody else's history.
14. **Respect the environment's running state.** Containers do not pick up source changes on restart; a rebuild/recreate
    affects the next assistant too. Say what you restarted, rebuilt or reloaded, and why.

## 7. Handover protocol

A handover is **mandatory**, not optional politeness, whenever: the task is complete, you stop midway, you hit a
blocker, context is running low, or the work passes to another assistant.

**Canonical template:** [`AI_TASK_HANDOVER_TEMPLATE.md`](./AI_TASK_HANDOVER_TEMPLATE.md) — copy it and fill **all 17
fields**. Do not invent a shorter ad-hoc format; the template is what makes cross-assistant continuation possible.

The 17 required fields are: (1) task title and objective, (2) current phase, (3) scope and acceptance criteria,
(4) files inspected, (5) files created, (6) files modified, (7) implementation details, (8) completed work,
(9) incomplete work, (10) exact stopping point, (11) tests executed and actual results, (12) tests not executed,
(13) known issues and blockers, (14) security and compatibility considerations, (15) important technical decisions,
(16) next recommended steps, (17) explicit actions not performed (migration/deploy/commit/push).

Where the handover lives:

- **Always:** a new dated `##` section at the end of [`LATEST_HANDOVER.md`](./LATEST_HANDOVER.md) — the established
  pattern (heading with feature + date, what changed, verification table, not-verified list, next step). Its numbered
  sections §1–§8 stay a *snapshot of current state*; update them only when the state genuinely changed.
- **Additionally, for large features:** a dedicated `<FEATURE>_IMPLEMENTATION_REPORT.md` in this directory, listed in
  [`README.md`](./README.md) — the existing convention for sizeable work.
- **Inside the session:** the task status block (§5) in the conversation. This is *not* a substitute for the repository
  handover, because it disappears with the chat.

Rules: one section, factual, linkable; never duplicate the whole history or this guide inside the handover; the
**exact stopping point** (field 10) must be specific enough that a different assistant can resume without asking
anything; field 17 must state truthfully that no migration was applied, nothing deployed, committed or pushed.

Minimum content if you are out of room: current phase, exact files touched, what is unverified, and the single next
command. Anything less leaves the next assistant blind.

## 8. Safety rules (hard stops)

Restated from `AGENTS.md` and `DEVELOPMENT_GUIDELINES.md` because they override convenience:

1. **No commit, no push** unless explicitly requested. No branch switching, no rebasing, no history rewriting.
2. **No deployment** (production or shared environment) unless explicitly requested, and never a production migration
   without approval + verified backup + documented rollout order.
3. **No production database modifications.** No `prisma db push`, no `--accept-data-loss`, no resets, no drops, no
   data-rewriting migrations, no destructive SQL — even "just to test".
4. **No secrets in the repository.** Never write, print, copy or commit passwords, tokens, private keys, connection
   strings, `.env` values, Authorization headers or real personal/HR data. Do not read `.env` files to "check" a value.
   Local SQL dumps are git-ignored, mode `600`, and never committed or pasted into documentation.
5. **No unauthorized change to API contracts, RBAC/business logic, or Agent security.** Preserve roles, branch
   isolation, audit logging and data ownership. Never weaken authentication, authorization, validation or upload checks.
6. **No unrelated refactoring**, no dependency additions, no infrastructure or CI changes as a side effect.
7. **No silent behaviour removal.** Never delete an existing action, column, export, print format or piece of
   information without explicit approval.
8. **No invented facts.** Do not claim a test passed, a migration applied, a live flow verified, or a security fix
   effective unless you executed or inspected it. Label everything **Verified** / **Documented** / **Not verified**.
9. **No destructive or irreversible commands on shared state** (volumes, databases, releases, signing material) without
   explicit approval.

## 9. GitHub Copilot onboarding

Copilot is a **first-class contributor under the same rules**, not an independent developer with its own conventions.
It occupies the same single-assistant slot as Cline, in sequence: it must use the identical lifecycle (§5), the identical
architecture/coding rules (§4), the identical security and database restrictions (§3.5, §4.5, §4.6, §8), the identical
validation standards (§3.8, §13) and the identical handover format (§7 +
[`AI_TASK_HANDOVER_TEMPLATE.md`](./AI_TASK_HANDOVER_TEMPLATE.md)).

### 9.1 What Copilot loads automatically (and what it must open itself)

- `.github/copilot-instructions.md` is applied automatically to every request in this repository; it points here.
- Skills under `.github/skills/*/SKILL.md` (`itam-ui-standards`, `speed-engineer`, `site-ui-polish`) are **not** loaded
  automatically — open the relevant file when the change type requires it (§2).
- `AGENTS.md`, this guide and everything in `docs/ai-context/` are plain repository files: read them explicitly.

### 9.2 Copilot's first session in this repository

1. Read `AGENTS.md` → this guide → `docs/ai-context/LATEST_HANDOVER.md` (once, newest section first).
2. Run `git status --short --branch`; treat the uncommitted set as work produced by previous tasks (yours or Cline's).
3. Identify your phase (§5) and write the task status block before editing.
4. Read the module documentation, then the actual controller/service/page/spec — never edit from documentation alone.
5. Apply the rules exactly as Cline does: same conventions (§4), same validation commands (§13), same documentation
   table (§3.9), same handover template (§7).
6. Before finishing, write the handover in the repository so the next assistant (of either kind) can continue.

### 9.3 What Copilot must not do

- Do not assume access to Cline's conversation history. Everything needed must come from the repository; if a fact is
  missing, inspect the code or ask the owner — do not guess.
- Do not establish a parallel methodology: no alternative lifecycle, no separate style guide, no new instruction files
  with overlapping rules, no parallel coordination/ownership documents. Extend the existing documents (`AGENTS.md`, this
  guide, `.github/copilot-instructions.md`, `docs/ai-context/*`).
- Do not assume Cline's last task was committed, pushed, deployed or even finished — verify from Git and the handover.
- Do not re-litigate decisions already recorded in `DECISIONS.md` (e.g. D-13…D-15 overlay/resize policy, D-22 service
  ACL) or re-apply work that was intentionally removed. The reasoning was recorded deliberately.
- Do not mark work complete on the strength of a green type-check alone.
- Do not silently "fix" a stale statement in another document during an unrelated task — record it and let the owner
  decide (§11).

### 9.4 Reporting format for Copilot (identical to Cline)

`Files inspected` → `Files created/updated` → `What changed (path:line where useful)` →
`Validation actually run (command → result)` → `Not verified` → `Blockers / decisions needed` → `Next step`.
Numbers over adjectives, always.

## 10. Evidence and truthfulness

- **Verified** — observed in current source, configuration, Git metadata, a command you executed, or a runtime probe.
- **Documented** — stated in repository documentation but not re-tested in this task.
- **Not verified** — unknown, environment-specific, production-specific, or requiring live data, credentials or devices.

Never upgrade a finding to "fixed" unless the fix is in the current source **and** something (a test, a probe, an
inspection) exercises it. When a document and the code disagree, the code wins and the disagreement is reported (§11).

## 11. Known inconsistencies between existing instructions

Discovered while writing this guide (2027-01-01). The focused reconciliation and verification outcomes are recorded in
[`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md).

1. Agent enrollment is public and tokenless by approved design. `docs/SETUP.md`, `WINDOWS_AGENT.md`, and the security
   reports now distinguish this design from residual abuse risks. A fresh install matching a Device with any existing
   Agent row is routed to identity resolution; the legacy conflict code remains for compatibility. Live Windows behavior
   is still not verified.
2. `LATEST_HANDOVER.md` contains older token-based sections for historical context. Its current snapshot now points to
   the newer tokenless design; older dated sections must not be used as current instructions.
3. Frontend helper tests exist and are documented with their exact Node command. There is still no package test script,
   component/DOM test framework, or CI execution. ESLint 9.39.5 was executed and fails because no flat config exists.
4. Fixed model/page/migration/document counts are volatile. Evergreen summaries point to the dated report and command
   definitions rather than treating a prior count as permanent.
5. `docs/ARCHITECTURE.md` is the canonical runtime architecture. `docs/ai-context/ARCHITECTURE.md` is only a short
   entry point to it and related module/security references.
6. Software Compliance migration status is environment-specific. The current CLI check could not connect because
   `DATABASE_URL` is unavailable; the report preserves the older local-dev application note as historical evidence,
   not current verification.

## 12. Open decisions requiring project-owner approval

1. **Adopt this guide as the binding process** for every assistant, and record it as a decision entry (e.g. `D-23`) in
   `DECISIONS.md`.
2. **Resolved:** the stale statements listed in §11 were reconciled in the focused documentation remediation task.
   The detailed evidence, historical-report caveats, and remaining environment gaps are in
   [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md).
3. **Task tracking:** the sequential model needs no ownership registry — the handover plus `git status` is the tracker.
   Confirm that no additional task-board/ownership file should be introduced (recommendation: none).
4. **CI coverage for frontend helper tests** (`node --test tests/*.test.ts`) and a `test` script in
   `frontend/package.json` — CI currently runs `npm run build` only.
5. **ESLint configuration migration** (ESLint 9 flat config) so lint can be part of validation again.
6. **Local container operations:** may assistants rebuild/recreate dev containers as part of validation without asking
   each time? (Current practice records it, but `.clinerules` is silent on container recreation.)

## 13. Validation command reference

Exact commands used in this repository (verified from `package.json`, the CI workflows and recorded task runs):

| Layer | Check | Command |
|---|---|---|
| Backend | Type-check | `cd backend && npx tsc --noEmit -p tsconfig.json` (clear a stale `tsconfig.tsbuildinfo` if it reports false errors) |
| Backend | Targeted tests | `cd backend && npx jest src/modules/<module> --runInBand` |
| Backend | Full tests | `cd backend && npx jest --runInBand` (same as `npm test -- --runInBand`) |
| Backend | Build (once, when warranted) | `cd backend && npm run build` |
| Backend | Prisma | `cd backend && npx prisma validate` (dummy `DATABASE_URL` acceptable) and `npx prisma generate` |
| Frontend | Type-check | `cd frontend && npx tsc --noEmit` (add `--noUnusedLocals` after deletions) |
| Frontend | Helper tests | `cd frontend && node --test tests/*.test.ts` |
| Frontend | Build | `cd frontend && npm run build` (runs `tsc` + `vite build`) |
| Agent | Cross-target compile | `cd agent/ITAM.WindowsAgent && dotnet build ITAM.WindowsAgent.csproj -p:EnableWindowsTargeting=true -t:Rebuild` |
| Nginx | Config syntax | `nginx -t` inside an nginx container with temporary certificates (pattern used in CI) |
| Repo | Diff hygiene | `git diff --check`, `git status --short` |

CI (`.github/workflows/main.yaml`, on push to `devolp`) is authoritative: backend `prisma validate` + `generate` +
`migrate deploy` against an ephemeral PostgreSQL 16, backend build + `npm test -- --runInBand`, frontend `npm ci` +
`npm run build`, `nginx -t`, then image builds. Production deployment follows `docs/CI-CD.md` and `deploy.yaml`.

**Build policy** (`.clinerules`): no build after every edit; targeted `tsc`/tests while developing; a single final build
only when genuinely needed; no Docker rebuild for application-code-only changes (the image must still be rebuilt before
the running stack reflects code changes); never claim an unexecuted check.

### Pre-flight checklist

- [ ] Mandatory reading done (§2) and `git status --short --branch` inspected
- [ ] Task classified (Small / Medium / Large); plan written; approval gates identified
- [ ] Files checked for uncommitted work left by previous tasks; nothing will be reverted or overwritten
- [ ] Conventions located in the existing module (`controller/service/dto/spec`, shared components/hooks)
- [ ] RBAC layers identified for any endpoint; no permission weakened
- [ ] Migration strategy and backup plan decided if the schema changes

### Completion checklist

- [ ] Diff reviewed for lost behaviour, contract changes and unrelated edits
- [ ] `tsc --noEmit` on every touched package; targeted tests; full backend suite once; build if warranted
- [ ] Unverified areas listed explicitly (Windows, live browser, production, credentials)
- [ ] Documentation updated per §3.9 and one dated handover section added
- [ ] No commit/push/deploy, no secret, no destructive database command
