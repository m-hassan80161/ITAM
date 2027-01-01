# ITAM repository instructions (always applied)

This is an Arabic RTL frontend: React + TypeScript + Tailwind + lucide-react. Do not add UI libraries.

## Shared AI assistant workflow (read before any change)

This repository is worked on by AI assistants (Cline, GitHub Copilot, future assistants) **one at a time**, all on the
same long-lived uncommitted working tree. Before editing anything:

1. Read `AGENTS.md` (mandatory project rules) and `docs/ai-context/AI_COLLABORATION_GUIDE.md` (9-phase task lifecycle,
   sequential collaboration rules, handover protocol, safety rules, validation commands).
2. Read `docs/ai-context/LATEST_HANDOVER.md` (newest section first) to learn the current state and the exact stopping
   point of the previous task.
3. Run `git status --short --branch`; never overwrite, reset, stash or revert work left by previous tasks.

Rules you must not break: no commit/push/deploy unless explicitly requested, no secrets in repository files, no
`prisma db push`/resets/destructive migrations, no changes to API contracts, route paths, field names, role
permissions or user-visible behaviour without explicit approval. Finish by writing a handover with
`docs/ai-context/AI_TASK_HANDOVER_TEMPLATE.md`, exactly as every other assistant does.

For ANY UI change (pages, tables, lists, tickets, devices/assets, forms, dialogs, reports, printing):
1. Read and follow `.github/skills/itam-ui-standards/SKILL.md` before editing.
2. Every list that can exceed 10 items must be paginated using the shared `usePagination` hook and `Pagination` component. Never render unbounded lists, and never use a nested scroll box instead of pagination.
3. Long pages are split into tabs/sections. Tickets use the shared `TicketList` / `TicketRow` / `TicketDetails` components everywhere.
4. Do not change business logic, API contracts, route paths, field names, role permissions, or remove any existing action or information.
5. Keep A4 report printing, the 70x45mm asset label, and CSV export (Arabic, UTF-8 BOM). Exports and printed reports include all filtered rows, not only the current page.
6. All visible text is Arabic; emails, IP, MAC, versions and codes stay LTR. Use logical Tailwind classes (ms/me/ps/pe/text-start).
7. When finished: run build, type-check and tests, review the diff for lost behavior, and list what could not be verified visually.

For ANY change that touches DB queries/schema, list or table data fetching, API routes, images, caching or loading states, ALSO follow `.github/skills/speed-engineer/SKILL.md`.
- Ask before adding a dependency or paid service, or changing the backend beyond adding indexes via migration and optional (backward-compatible) page/limit params.
- Never weaken security or permissions for speed, and never cache per-user data in a shared cache.

## Performance profile
- Tier: M (expected users: 100–500 initially; hundreds of thousands of inventory/software records over time)
- Growing data: inventory, installed software, tickets, logs and Agent records; annual row volume not specified.
- Freshness: frequent Agent heartbeats and inventory updates; reports use current status snapshots.
- Images and infrastructure budget: not specified.
- Always use the `speed-engineer` skill when touching DB queries/schema, lists, data fetching, images or loading states.
