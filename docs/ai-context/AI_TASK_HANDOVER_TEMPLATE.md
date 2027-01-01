# AI Task Handover Template

> **Mandatory for Cline, GitHub Copilot and any future AI assistant.**
> Reference: [`AI_COLLABORATION_GUIDE.md`](./AI_COLLABORATION_GUIDE.md) §6 (sequential collaboration) and §7 (handover protocol).

## How to use this template

1. **Copy the template below** and fill **every** field. Write `None` or `Not applicable` — never delete a field.
2. **Where it goes:** append it as a new dated `##` section at the end of
   [`LATEST_HANDOVER.md`](./LATEST_HANDOVER.md), so the next assistant finds it without any conversation history.
   For large features, the same content may also live in a dedicated
   `<FEATURE>_IMPLEMENTATION_REPORT.md` listed in [`README.md`](./README.md).
3. **When it is mandatory:** finishing a significant task, stopping midway, hitting a blocker, running low on context,
   or handing work to another assistant. A task boundary with no handover is a lost task.
4. **Facts only.** Real paths, real commands, real output. Never write "tests pass" without the command and its result,
   and never describe unexecuted work as done.
5. **No conversation references.** "As discussed before", "the previous agent said" and similar are forbidden; the
   handover must stand alone.
6. **Do not duplicate this guide or existing module documentation** — link to the file and section instead.
7. Keep it concise: another assistant must be able to continue from it in a few minutes.

## Template

```markdown
## <Task title> (<YYYY-MM-DD>)

### 1. Task title and objective
- Title: <short feature/task name>
- Objective: <what the owner asked for, in one or two sentences, in their terms>
- Requested by: <project owner> | Assistant: <Cline | GitHub Copilot | other>

### 2. Current phase
<Investigation | Requirements | Planning | Approval | Implementation | Validation | Code review | Documentation | Handover>
<One line on why work stopped here (completed / blocked / context limit / owner pause).>

### 3. Scope and acceptance criteria
- In scope: <bullets>
- Out of scope: <bullets>
- Acceptance criteria: <what must work when done>
- Must not change: <API contracts, routes, field names, roles/permissions, visible behaviour, print/export, Agent compatibility>

### 4. Files inspected
- `<path>` — <why it was read / what was learned>
- (documentation read: `AGENTS.md`, `LATEST_HANDOVER.md` §…, `docs/ai-context/…`)

### 5. Files created
- `<path>` — <purpose>
- Migration `<backend/prisma/migrations/…/migration.sql>` — <created? applied? where?>

### 6. Files modified
- `<path>` — <what changed and why (function/line where useful)>
- `<path>` — <what changed>

### 7. Implementation details
- Backend: <endpoints, services, DTOs, guards, audit events>
- Frontend: <pages, components, API client, routes, permissions>
- Agent: <files, protocol/compatibility impact, or "unchanged">
- Database: <schema/migration/index changes, or "unchanged">
- Docs: <documents updated>

### 8. Completed work
- [x] <bullet per completed item>

### 9. Incomplete work
- [ ] <bullet per unfinished item, with the file it belongs to>

### 10. Exact stopping point
<The precise place work stopped: file + function/section, what was being done, what was already written to disk,
and what was only planned. If a command was running or failed, quote it and its output.>

### 11. Tests executed and actual results
| Check | Command | Actual result |
|---|---|---|
| <type-check> | `<command>` | <exit code / output> |
| <targeted tests> | `<command>` | <x suites passed / y tests passed / z skipped> |
| <full suite> | `<command>` | <result> |
| <build> | `<command>` | <result> |
| <live probe / browser check> | <what was done> | <observed result> |

### 12. Tests not executed
- <what was not run and why (no Windows host, no credentials, no browser session, approval missing, out of scope)>
- <which risks therefore remain unverified>

### 13. Known issues and blockers
- <bug/limitation introduced or discovered, with file:line if known>
- <blocker + exactly what is needed to unblock it (approval, access, host, decision)>

### 14. Security and compatibility considerations
- Auth/RBAC impact: <none | keys added/used | service-level scope touched>
- Agent security: <none | enrollment/credential/TLS/update impact>
- Secrets: <none created or read — confirm>
- Compatibility: <existing API clients, installed Agents, legacy enum values, uncommitted work preserved>
- Data safety: <backup taken / additive only / destructive risk>

### 15. Important technical decisions
- <decision> — <alternatives considered> — <why> — <recorded in `DECISIONS.md` as D-xx? yes/no>

### 16. Next recommended steps
1. <exact next action, with file path or command>
2. <approval needed before step …>
3. <validation still required, and how to perform it>

### 17. Explicit actions not performed
- [ ] No migration applied to any database (`prisma migrate deploy` not run)
- [ ] No production/staging deployment
- [ ] No commit
- [ ] No push
- [ ] No container rebuild/recreate   <delete this line only if it does not apply, and say what was restarted>
- [ ] No signing key / certificate / secret touched
- <add any other action deliberately not taken>
```

## Quality check before saving a handover

- [ ] Every one of the 17 sections is present.
- [ ] All paths are real and resolve in the repository.
- [ ] Test results are copied from the terminal, with counts.
- [ ] Section 10 lets a different assistant resume without asking anything.
- [ ] Section 17 correctly reflects that nothing was committed, pushed, deployed or migrated.
- [ ] No secrets, tokens, passwords, keys, connection strings or real employee data appear anywhere.
