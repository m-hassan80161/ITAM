# DEVOLP Pre-Merge Version Restoration Report

**Date:** 2027-01-01
**Restored source commit:** `cafb9e3cec8c1470d2f4dddeba65242d13dd6de6`
**Primary project directory:** `/home/mohamed/Projects/ITAM-V2.1/it-asset`
**Primary branch:** `devolp`

## Result

The local reflog for `refs/remotes/origin/devolp` records:

- `cafb9e3` — “update by push” at 2027-01-01 22:22:03, before the merge.
- `41390d4` — “update by push” at 2027-01-01 22:47:11, after the merge.

Thus `cafb9e3` is the last pushed DEVOLP commit **before** the merge. The merge commit was subsequently pushed too. No fetch was performed, so the current live remote state was not independently checked. The local `origin/devolp` tracking ref currently points to `41390d4`.

The exact target was first checked out and validated in a separate worktree. On the user's explicit approval, the primary checkout was then promoted to `cafb9e3`. The two inventory repair diffs and all untracked files from the original merge checkout were preserved outside the repository before the tracked tree was restored. The merge commit and its backup tag remain available. The recovery worktree is retained.

## Recoverability references

- `backup/pre-merge-repair-41390d4` → `41390d4a359c449357ead0f2c54fc1b5cc7c1386`
- `backup/devolp-last-pushed-pre-merge` → `cafb9e3cec8c1470d2f4dddeba65242d13dd6de6`
- `restore/devolp-last-pushed` → `cafb9e3cec8c1470d2f4dddeba65242d13dd6de6`
- `/home/mohamed/.copilot/session-state/230e9125-c047-4f1b-88b6-338c6e8d730b/files/itam-promotion-preservation-20270101/` — mode `700`; exact original tracked diff, untracked report, status, original HEAD, and untracked path list (files mode `600`).

The merge commit, both backup tags, and recovery worktree remain. The local `devolp` branch was moved to the target; the local `origin/devolp` tracking ref was not changed and still points at the merge commit.

## Git operations

Read-only inspection:

- `git status --short --branch`
- `git log --all --graph --oneline --decorate`
- `git log origin/devolp -1`
- `git reflog show origin/devolp --date=local -12`
- `git show-ref`
- `git show --no-patch` and ancestry checks for `cafb9e3` and `41390d4`

Recovery:

- `git tag backup/devolp-last-pushed-pre-merge cafb9e3`
- `git worktree add -b restore/devolp-last-pushed ../it-asset-devolp-cafb9e3 cafb9e3`
- `git tag backup/pre-merge-repair-41390d4 41390d4`
- Saved `git diff --binary HEAD`, the untracked report, and status metadata under the protected session backup directory above.
- Gracefully stopped only the identified recovery test processes (Nest PID `850605`, Vite PID `850624`) using `SIGTERM`; ports `3001` and `5175` were released.
- `git update-ref refs/heads/devolp cafb9e3 41390d4`
- `git restore --source=cafb9e3 --staged --worktree -- :/`

No fetch, reset, rebase, amend, revert, force-push, commit, or push was performed. No production service was restarted.

## Merge-regression context

The merge result duplicated three component routes in `inventory.controller.ts`. It also added a second inventory-component/software synchronization block in `inventory.service.ts`; that duplicate software insertion omitted the `normalizedName` calculation from the existing complete block. The merge version also retained stale `RolesGuard`/`Roles` controller decorators after removing their imports, causing backend TypeScript compilation to fail.

The pre-merge target contains one `POST`, one `PUT`, and one `DELETE` component route, and one inventory component/software synchronization block, including normalized software names. The isolated target was not patched or refactored.

Software Compliance remains present in the restored commit. Its module is imported by `AppModule`, and compiled route metadata lists all 14 endpoints under `/api/v1/software-compliance`. No schema or migration files were changed by this restoration.

## Validation

The initial build/test/browser checks below ran in the isolated `cafb9e3` worktree. Primary-directory checks are listed in the promotion section.

| Check | Command/action | Result |
|---|---|---|
| Exact source restoration | `git status --short --branch`, `git rev-parse HEAD`, `git diff --exit-code cafb9e3 --` | HEAD is `cafb9e3cec8c1470d2f4dddeba65242d13dd6de6`; no tracked differences |
| Backend dependencies | `cd backend && npm ci --no-audit --no-fund` | Passed |
| Frontend dependencies | `cd frontend && npm ci --no-audit --no-fund` | Passed |
| Backend TypeScript/build | `cd backend && npm run build` | Passed (`nest build`, exit 0) |
| Relevant tests | `cd backend && npm test -- --runInBand src/modules/inventory/inventory.service.spec.ts src/modules/software-compliance/software-compliance.controller.spec.ts src/modules/software-compliance/software-compliance.service.spec.ts src/modules/software-compliance/software-compliance-evaluation.spec.ts` | 4 suites passed; 74 tests passed |
| Frontend type-check/build | `cd frontend && npm run build` | Passed (`tsc` and Vite production build) |
| Nest startup | Started built target on local port 3001; `GET /api/v1/health/live` | HTTP 200, `{"status":"ok"}` |
| DB readiness (read-only probe) | `GET /api/v1/health/ready` | HTTP 200; health controller executes `SELECT 1`; no migration or data write |
| Software Compliance wiring/routes | Inspected compiled Nest metadata for `AppModule` and controller | `SoftwareComplianceModule` imported; 14 routes listed |
| Frontend runtime | Started target Vite dev server on port 5175 and opened `/software/compliance` in browser | Page rendered with dashboard content; backend and frontend are running from the isolated target |
| Unauthenticated route behavior | `GET /api/v1/software-compliance/overview` without a session | HTTP 401, expected authentication enforcement |
| Initial target worktree | `git status --short --branch` and `git diff --exit-code cafb9e3 --` | Clean tracked tree; ignored `node_modules`/build output only |

## Remaining risks and boundaries

- No fetch was made. The reflog records the merge commit as pushed at 22:47, but live remote state is **Not verified**.
- The uncommitted repair patch is preserved as a local patch, not applied to the restored source. Its backup is outside the repository and must be applied deliberately if needed.
- No production/staging deployment, push, database migration, schema change, or database write was performed.
- `npm ci` reported install scripts blocked by the repository's existing `allowScripts` policy for selected packages. Builds/tests succeeded despite these notices.
- The existing original checkout's Docker services were not rebuilt or restarted.

## Promotion to primary checkout (2027-01-01)

- Stopped only the recovery worktree's identified test servers gracefully; confirmed PIDs `850605` and `850624` exited and ports `3001`/`5175` were released. No Docker or production service was touched.
- Preserved the original merge checkout's full tracked diff (`git diff --binary HEAD`), the untracked restoration report, the original status, original HEAD, and untracked-file list under the protected session backup directory. The patch and untracked report checksums matched their originals. `git apply --check` was not used as a validity criterion because the patch describes changes already present in the original working tree.
- Moved the local `devolp` branch from `41390d4` to `cafb9e3` with an expected-old-value check, then restored the tracked index and worktree from the target commit. This retained `41390d4` by both its existing commit and `backup/pre-merge-repair-41390d4`.
- Before the documentation updates in this report and `LATEST_HANDOVER.md`, `git diff --exit-code cafb9e3 --` passed from the primary directory: the tracked source tree exactly matched the target. The intentional documentation edits are the only expected tracked differences afterward.
- The recovery worktree and `restore/devolp-last-pushed` branch remain in place. The ignored primary `.env` and existing `node_modules` directories were left untouched during promotion.

### Final validation from the primary directory

| Check | Command/action | Result |
|---|---|---|
| Backend dependencies | `cd backend && npm ci --no-audit --no-fund` | Passed; dependencies installed. npm reported blocked optional/install scripts under the existing `allowScripts` policy. |
| Frontend dependencies | `cd frontend && npm ci --no-audit --no-fund` | Passed; dependencies installed. npm reported blocked install scripts under the existing `allowScripts` policy. |
| Backend build | `cd backend && npm run build` | Passed (`nest build`, exit 0). |
| Frontend type-check/build | `cd frontend && npm run build` | Passed (`tsc` and Vite production build, exit 0). |
| Targeted Inventory and Software Compliance tests | `cd backend && npm test -- --runInBand src/modules/inventory/inventory.service.spec.ts src/modules/inventory/hardware-inventory.workbook.spec.ts src/modules/inventory/hardware-inventory.util.spec.ts src/modules/software-compliance/software-compliance-evaluation.spec.ts src/modules/software-compliance/software-compliance.controller.spec.ts src/modules/software-compliance/software-compliance.service.spec.ts` | Passed; 6 suites and 93 tests. |
| Compiled NestJS startup | `cd backend && timeout --signal=INT 20s npm start` | **Not fully started.** Nest initialized modules and mapped routes (including `/api/v1/inventory/export/hardware-inventory.xlsx` and Software Compliance routes), then Prisma startup failed because `DATABASE_URL` was not present in the process environment (`P1012`). No server-ready or HTTP check was possible. No database URL was read from or copied into documentation. |
| Software Compliance registration | Inspected `app.module.ts` and Nest startup output | `SoftwareComplianceModule` remains imported and initialized. Controller route registration was observed before Prisma startup failed. No live endpoint response was verified from the primary checkout. |
| Source fidelity and Git state | `git rev-parse HEAD`, `git branch --show-current`, `git diff --name-only cafb9e3... --` excluding the two restoration docs, `git status --short --branch` | Branch `devolp`, HEAD exactly `cafb9e3cec8c1470d2f4dddeba65242d13dd6de6`; application source matches the target. Only the intended `LATEST_HANDOVER.md` modification and untracked `DEVOLP_RESTORATION_REPORT.md` are present. |
| Whitespace check | `git diff --check` | Passed for the current working diff. |

The full runtime/API readiness check remains blocked until a safe local development `DATABASE_URL` is available. A loopback listener on port `3000` was present after the attempt; the process owner was not reported, so it was left untouched. The primary checkout was not pointed at an unknown or production database. No migrations, database writes, Docker operations, production service restarts, commits, or pushes were performed.
