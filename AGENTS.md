# ITAM Platform — Agent Entry Point

Before exploring the entire codebase, read AGENTS.md and the relevant documents in docs/ai-context/. Use those documents as the initial source of project knowledge. Only inspect source code relevant to the current task or when documentation needs verification or updating.

## What this project is

ITAM is an internal IT asset-management platform for device inventory, tracked assets and maintenance, branch-based support tickets, user accounts, a staff knowledge base, application/audit logs, and Windows endpoint inventory collection.

## Core stack

- Frontend: React 18, TypeScript, Vite 7, TailwindCSS, React Router 7, Axios.
- Backend: NestJS 10, Express, Prisma 5, PostgreSQL 16.
- Windows Agent: .NET 10 Worker Service, Windows Forms tray app, WiX MSI.
- Infrastructure: Docker Compose, Nginx, GitHub Actions.


## Start here — Context-efficient workflow

Use documentation selectively. Do NOT read all documentation files at the beginning of every task.

1. Read `docs/ai-context/README.md` to understand the documentation structure.
2. Read `docs/ai-context/AI_COLLABORATION_GUIDE.md` — the shared workflow for every AI assistant (9-phase task
   lifecycle, sequential collaboration rules, handover protocol, safety rules). It is binding for Cline, GitHub Copilot
   and any future assistant.
3. Read `docs/ai-context/LATEST_HANDOVER.md` only when starting a genuinely new task or when previous task state is needed. Do not reread it repeatedly during the same task.
4. Read `PROJECT_OVERVIEW.md` only when project scope or current status is relevant.
5. Read `ARCHITECTURE.md` only when architecture, integrations, or data flow are involved.
6. Read only the module-specific documentation required for the current task.
7. Read additional documentation only when needed to verify a technical decision or existing behavior.

### Context management rules

- Never load all files in `docs/ai-context/` automatically.
- Never read unrelated modules or historical reports.
- Prefer targeted searches and relevant sections over reading entire documents.
- Do not reread files already inspected unless they have changed or additional context is necessary.
- Treat `LATEST_HANDOVER.md` as a concise current-state document, not a historical activity log.
- Use source code only for the relevant task and verify documentation when necessary.
- Before implementation, identify the minimum files and documentation needed.

### Task completion

- Update only the documentation affected by the implementation.
- Update `LATEST_HANDOVER.md` with a concise summary of significant changes, verification results, and remaining issues.
- Do not duplicate existing documentation or copy entire historical reports into the handover.






## Mandatory rules

- Preserve existing API contracts, routes, field names, role meanings, and user-visible behavior unless the user explicitly approves a compatible change.
- Understand the relevant module before editing; do not rewrite a working module for style alone.
- For UI work, also follow `.github/copilot-instructions.md`, `.github/skills/itam-ui-standards/SKILL.md`, and—when data fetching, lists, performance, caching or images change—`.github/skills/speed-engineer/SKILL.md`.
- Never expose or copy secrets, private keys, tokens, passwords, connection strings, or `.env` values into source code, logs, commits, or documentation.
- Never run destructive database commands, `prisma db push`, resets, table drops, or silent schema changes without explicit approval and a verified backup plan.
- Do not add dependencies, paid services, UI libraries, or new infrastructure without explaining the reason and receiving approval.
- Do not commit or push automatically.
- Keep the frontend Arabic RTL. Emails, IPs, MAC addresses, versions and codes remain LTR where applicable.
- Lists that can exceed 10 items must use the shared pagination pattern; do not render unbounded lists.
- Run relevant builds/tests after changes and report exactly what passed and what could not be verified.

## Security warnings

- The local Git history previously contained the Agent release-signing private key path; treat that key material as exposed until rotation is verified. See `SECURITY_AUDIT.md` finding C-01.
- Windows Agent enrollment is currently an unauthenticated public endpoint by design of the existing implementation; do not describe it as token-protected. See C-02.
- Authorization is defense-in-depth: global session guard, selected role decorators/guards, and extensive service-level checks. Always inspect the relevant service before adding an endpoint.
- Local SQL backup files can contain complete application data. Keep them outside shared locations, restrict permissions, and never commit them.
- Production secrets belong in the deployment environment/GitHub production secrets, never in repository files.

## Documentation maintenance

After a significant change, update this knowledge base in the same task:

- New or changed module: update `MODULES.md`.
- Database/schema/index/migration change: update `DATABASE.md`.
- RBAC or permission change: update `AUTHORIZATION_AND_RBAC.md`.
- Agent behavior, update, signing, or packaging change: update `WINDOWS_AGENT.md`.
- Infrastructure, Docker, Nginx, CI/CD or deployment change: update `INFRASTRUCTURE_AND_DEPLOYMENT.md`.
- Security finding or remediation: update `SECURITY_AUDIT.md` and `KNOWN_ISSUES.md`.
- Architectural decision: update `DECISIONS.md`.
- New technical debt or limitation: update `KNOWN_ISSUES.md` and, when sequencing changes, `ROADMAP.md`.

Documentation must describe the implemented system, not planned features. Mark unverified information explicitly as **Unverified** or **Not verified**.

## Efficient Agent Workflow

- Classify each task as Small, Medium, or Large.
- Small: inspect only directly affected files.
- Medium: inspect the relevant module and its dependencies.
- Large: inspect relevant architecture, database, and RBAC documentation as needed.
- Search before reading; prefer `rg` and targeted file sections.
- Identify the minimum files required before editing.
- Reuse existing implementations and make the smallest correct change.
- Do not repeat investigations or read unchanged files.
- If context is running low, create a concise continuation summary instead of repeating work.
- Update LATEST_HANDOVER.md only for significant changes.
- Final report: changes, modified files, verification, and unresolved issues.

## Build Execution Policy

- Never build after every edit.
- Use targeted checks such as `npx tsc --noEmit` when appropriate.
- Run one final production build only when necessary.
- Docker builds are only for changes that require rebuilding images.
- Never claim unexecuted checks passed.
