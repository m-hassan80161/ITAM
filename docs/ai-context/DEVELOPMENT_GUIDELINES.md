# Development Guidelines for AI Agents

These rules are mandatory. If a task conflicts with them, stop and ask the user.

## Before modifying code

1. Read [`../../AGENTS.md`](../../AGENTS.md) and the relevant files in this `docs/ai-context/` directory. Use them as the initial source of project knowledge. Only inspect source relevant to the task, or to verify/update documentation.
2. For UI work: follow [`../../.github/copilot-instructions.md`](../../.github/copilot-instructions.md), `.github/skills/itam-ui-standards/SKILL.md`, and `.github/skills/speed-engineer/SKILL.md` when touching queries, lists, fetching, images, caching or loading states.
3. Check `git status` first. Preserve the user's uncommitted changes — never reset, checkout, stash, or overwrite them without explicit instruction.

## Compatibility rules

- Understand the existing architecture before modifying code. Never rewrite a working module without a clear, approved reason.
- Preserve API contracts, route paths, field names, role permissions, and visible behavior unless explicitly approved. Prefer additive, backward-compatible changes (e.g. behave old-style when new optional params are absent).
- Follow existing conventions: Nest module layout (controller/service/dto/spec), Prisma patterns, shared frontend components (`TicketList/TicketRow/TicketDetails`, `usePagination` + `Pagination`), Arabic RTL with logical Tailwind properties.
- Every list that can exceed 10 items must be paginated with the shared hook/component. Never render unbounded lists or nested scroll boxes instead of pagination.
- Keep A4 printing, 70×45mm labels, and Arabic UTF-8-BOM CSV working; exports/prints include all filtered rows.
- Respect RBAC: check both route guards/decorators **and** service-level scope rules before adding/changing endpoints. Remember `RolesGuard` allows requests with no role metadata.

## Data and migrations

- Back up before any schema work. Use ordered Prisma migrations + `prisma migrate deploy` on real databases.
- **Forbidden without explicit approval:** `prisma db push`, `--accept-data-loss`, resets, table/column drops, data-rewriting migrations. Prefer expand → backfill → contract.
- Add indexes only with query-plan evidence on representative data; record rationale in [`DATABASE.md`](./DATABASE.md).
- Never run destructive database operations against production.

## Security rules

- Never expose, print, commit, or document secrets: passwords, tokens, private keys, connection strings, `.env` values, Authorization headers, or real personal/HR data.
- Never weaken authentication, authorization, validation, or upload checks for convenience or speed. Never cache per-user data in a shared cache.
- Keep new values configuration-driven (environment variables). Avoid hardcoded IPs, URLs, credentials, branch names, or environment-specific settings in code/docs. (Existing code contains a hardcoded listen-host comment in `main.ts` — do not copy that pattern.)
- Treat the historically committed Agent signing key as exposed until owner-approved rotation/containment is verified (C-01). Agent enrollment is intentionally public and tokenless by the approved design; do not describe it as token-protected, and assess its residual abuse/resource-exhaustion risks (C-02).

## Dependencies and infrastructure

- Do not add libraries, UI kits, paid/external services, or new infrastructure without explaining the reason and getting approval. The frontend intentionally uses only Radix primitives + Tailwind + lucide-react.
- Do not change CI/CD workflows, Dockerfiles, or Nginx behavior as a side effect of an unrelated task.
- Ask before changing the backend beyond additive indexes and optional backward-compatible pagination parameters (repo performance rule).

## Testing and reporting

- Add or update tests for behavior changes. Backend Jest specs live beside services. Frontend has four pure-helper test files using Node's built-in test runner; run them with `cd frontend && node --test tests/*.test.ts`. There is no frontend `test` package script, CI does not run these tests, and no DOM/component test harness is configured.
- After changes, run the relevant build/type-check/tests (backend `npm test -- --runInBand`; frontend `npm run build`; `nginx -t` for Nginx changes) and review the diff for lost behavior.
- Report exactly: files changed, tests run/passed, and anything that could not be verified (visual, live, Windows, production). Never claim a fix is verified without evidence.
- Frontend lint is `cd frontend && npm run lint`. ESLint 9.39.5 currently fails because only the legacy `frontend/.eslintrc.cjs` exists and no `eslint.config.*` flat config is present. Do not report lint as passing until the configuration is migrated and the command succeeds.
- Do not create commits or push unless the user explicitly asks.

## Documentation maintenance (same task, every time)

| Change | Update |
|---|---|
| New/changed module | [`MODULES.md`](./MODULES.md) |
| Schema/index/migration | [`DATABASE.md`](./DATABASE.md) |
| Roles/permissions/guards | [`AUTHORIZATION_AND_RBAC.md`](./AUTHORIZATION_AND_RBAC.md) |
| Agent behavior/updates/packaging | [`WINDOWS_AGENT.md`](./WINDOWS_AGENT.md) |
| Docker/Nginx/CI/deploy | [`INFRASTRUCTURE_AND_DEPLOYMENT.md`](./INFRASTRUCTURE_AND_DEPLOYMENT.md) |
| Security finding/fix | [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) + [`KNOWN_ISSUES.md`](./KNOWN_ISSUES.md) |
| Performance work | [`PERFORMANCE.md`](./PERFORMANCE.md) |
| Architectural decision | [`DECISIONS.md`](./DECISIONS.md) |
| Sequencing/status | [`ROADMAP.md`](./ROADMAP.md) |

Documentation must reflect the implemented system. Distinguish **Verified**, **Documented**, and **Not verified**; never invent features, permissions, metrics, or production facts.
