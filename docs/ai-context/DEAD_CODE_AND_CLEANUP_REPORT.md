# Dead Code & Cleanup Report

**Date:** 2026-12-31 · **Scope:** whole repository (`backend/`, `frontend/`, `agent/`, `nginx/`, `scripts/`, repo root).
**Constraint honoured:** nothing was deleted on the basis of a text search alone. Every candidate below was cross-checked against static imports, dynamic/lazy imports, NestJS DI registration, Prisma usage, decorators, build scripts and CI workflows. **No file has been removed in this task** — whole-file deletion needs approval (see §6).

## Method

| Check | Command / technique | Result |
|---|---|---|
| Unreferenced frontend modules | import-graph resolver over `frontend/src` (relative specifiers + `import()` incl. `lazy()`); 0 importers = candidate | 2 candidates |
| Unreferenced backend modules | same resolver over `backend/src` | 1 candidate (+ specs, expected) |
| Unused locals/imports | `npx tsc --noEmit --noUnusedLocals` (frontend) | **0 errors** — no unused import/local anywhere in the frontend |
| Unused CSS | every class selector in `index.css` searched across all TSX/TS/HTML | 1 real candidate (runtime-generated `lucide-*` classes excluded) |
| Duplicate CSS selectors | duplicate-selector scan over `index.css` | 0 duplicates |
| Unused dependencies | per-package import scan in `backend/src` and `frontend/src` | 2 backend + 7 frontend |
| Obsolete root artefacts | Git tracking state + reference search | 4 items |
| Backend TypeScript | `npx tsc --noEmit -p tsconfig.json` | exit 0 |

## 1. Definitely unused — safe to remove (awaiting file-deletion approval)

| File | Evidence | Why it is safe | Risk if removed |
|---|---|---|---|
| `frontend/src/components/DeviceMovementHistory.tsx` | 0 importers across `frontend/src`, `frontend/tests`, `index.html`; grep for the symbol returns only the file itself plus one documentation mention | No route, no lazy chunk, no dynamic import | None found. **Caveat:** `docs/ai-context/DECISIONS.md:99` cites it as an "in-flow accordion example" — documentation needs the same edit |
| `frontend/src/components/tickets/TicketList.tsx` | 0 importers; the `TicketList` *type* used by `ticketsApi.ts` comes from `lib/api.ts` (unrelated) | Not routed, not lazy-loaded, not imported by any page | **Medium:** `MODULES.md:84` and `DEVELOPMENT_GUIDELINES.md:15` mandate "Tickets UI must reuse `components/tickets/TicketList`". The component exists but **no page uses it** — either the convention is stale or a page regressed. Decide intent before deleting |
| `backend/src/modules/tickets/entities/ticket.entity.ts` | 0 importers everywhere (`grep -rn 'ticket.entity\|TicketEntity'` → the file itself only) | Not a Nest provider, not a Prisma model, not in Swagger; a hand-written class duplicating the Prisma `Ticket` type | None found |

## 2. Removed in this task (strictly safe)

| Item | File | Change | Verification |
|---|---|---|---|
| Dead CSS class `.app-mobile-menu-button` (definition) | `frontend/src/index.css` (former lines 636-640) | Deleted the rule. The mobile menu button in `Navigation.tsx` uses inline Tailwind utilities and no longer carries this class | repo-wide grep afterwards → 0 matches |
| Dead CSS class in the print rule | `frontend/src/index.css` (former line 939, `@media print`) | Removed `.app-mobile-menu-button,` from the `display: none !important` list | same grep; all real elements kept |

Rationale for stopping there: the frontend has **no unused imports or locals** (`tsc --noUnusedLocals` clean), `index.css` has **no duplicate selectors**, and every further candidate is either a whole-file deletion or a shared-component refactor — both need approval under the task rules.

## 3. Probably unused — needs investigation before any change

| Item | Evidence | Assessment |
|---|---|---|
| `frontend/src/components/tickets/TicketList.tsx` | See §1 — contradicts a documented rule | Investigate whether pages should adopt it (refactor) or the rule should be retired |
| Legacy Prisma tables (AD/onboarding models, `CpanelAccount` history) | Unreferenced in application source (existing L-04) | **Required to keep.** Removing them is a schema migration with data-loss potential; no retention decision exists |
| Tracked 0-byte `ITAM.WindowsAgent.msi.sig`, `ITAM.WindowsAgent.msi.sig.txt` | Zero bytes; no reference in `build-agent.ps1` or the workflows | Safe to remove once approved; commit noise from an earlier signing experiment (L-05) |
| Root `test.txt` ("Testing Jira Connection / SCRUM-2 / SCRUM-6") | Untracked, no reference anywhere | Scratch file from an abandoned Jira experiment — delete locally, no `git rm` needed |
| `agent/dist/` | Untracked build output, git-ignored (`agent/**/dist/`) | Build artefact; safe to leave or clean, must never be committed |

## 4. Unused dependencies (reported, **not** changed — dependency removal needs approval)

### Backend — production dependencies

| Package | Imports found | Note |
|---|---|---|
| `ssh2` | **0** | Remote-shell library shipped in the production image for no reason. Highest-value removal: smaller image, smaller supply-chain surface. Needs `package.json` + lockfile update and one build to prove nothing referenced it at runtime |
| `semver` | **0** (`@types/semver` also unused) | Version comparison is hand-written (`IsNewerVersion` in the Agent, numeric compare in `windows-agent.service.ts:74`) |

Verified-as-used (do not touch): `nodemailer`, `class-transformer`, `class-validator`, `@nestjs/config`, `@nestjs/swagger`, `@prisma/client`, `prisma`, `reflect-metadata`, `rxjs`.

### Frontend — runtime dependencies with no import

| Package | Imports found |
|---|---|
| `clsx` | 0 |
| `tailwind-merge` | 0 (no `cn()` helper exists in the repo) |
| `class-variance-authority` | 0 |
| `@radix-ui/react-dropdown-menu` | 0 |
| `@radix-ui/react-select` | 0 |
| `@radix-ui/react-tabs` | 0 |
| `@radix-ui/react-toast` | 0 |

Used and must stay: `react`, `react-dom`, `react-router-dom`, `axios`, `lucide-react`, `recharts`, `jsbarcode`, `@zxing/browser`, `@floating-ui/react-dom`, `@radix-ui/react-dialog` (1 use).

**Impact if removed:** the production frontend image copies `node_modules` wholesale, so these packages currently sit on the *server* filesystem (they are not shipped to browsers — Vite tree-shakes the bundle). Removing them shrinks the image and the audit surface.

## 5. Verified as **required — keep** (explicitly checked)

| Item | Why it looked unused | Why it must stay |
|---|---|---|
| Every `*.module.ts` (`health`, `prisma`, `security`, feature modules) | No file "imports" them | NestJS DI: registered in `app.module.ts`; deleting them breaks boot |
| Every `*.spec.ts` | No importer | Discovered by Jest |
| `backend/prisma/migrations/**` | Not imported | Applied by `prisma migrate deploy` in Docker/CI |
| `Package.wxs`, `build-agent.ps1`, `Install-ITAMAgent-Gpo.ps1`, `Change-ITAMAgentServer.ps1` | Not referenced by .NET code | MSI packaging, GPO deployment, administrator operations |
| `frontend/src/pages/*` with no static import | Reached via `lazy(() => import(...))` | All 38 pages are routed in `App.tsx` (checked page-by-page) |
| `agent-update-public.pem` | Looks like a fixture | Read at update time by `AgentConfiguration.GetReleasePublicKey()` — the pinned trust anchor for MSI verification |
| `lucide-arrow-left/right`, `lucide-chevron-left/right` CSS rules | No literal class in TSX | Generated at runtime by `lucide-react`; these rules implement RTL icon mirroring |
| `text-right` / `text-left` CSS rules | Not literal in every call site | Tailwind utilities used dynamically as part of the RTL table-alignment strategy |
| Legacy redirect routes (`/logs`, `/manager/logs`, `/monitoring`, `/assets/report`, `/assets/analytics`, `/tickets/analytics`, `/devices/branch-rules`, `/settings/asset-types`) | "Duplicate" of the reports centre | They preserve existing bookmarks/links → user-visible behaviour; removal needs approval |
| Inactive Prisma models (AD/onboarding) | App-unreferenced | Intentional retention (L-04) |

## 6. Deliberately **not** done (needs approval)

1. Deleting the three files in §1 (whole-file deletion + one documented-convention conflict).
2. Removing the seven frontend and two backend dependencies (change to `package.json`/lockfile + rebuild).
3. Deleting the tracked 0-byte `.sig` files and the untracked `test.txt` / `agent/dist`.
4. Rewriting Git history to purge the leaked signing key (C-01) — security-sensitive, needs a coordinated rollout.
5. Splitting the oversized service files (`tickets.service.ts` ~1.5k lines, `windows-agent.service.ts` ~2.4k, `inventory.service.ts`, `auth.service.ts`, `AssetDetail.tsx` ~1.26k) — a split without full regression coverage is riskier than the size (existing L-03).

## 7. Verification performed

| Check | Result |
|---|---|
| Frontend `npx tsc --noEmit --noUnusedLocals` | **exit 0** (no unused locals/imports) |
| Backend `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| Backend `npx jest --runInBand` | **36 suites passed, 2 skipped; 323 tests passed, 2 skipped** |
| Frontend helper tests `node --test tests/*.test.ts` | **8 passed** |
| Grep for `app-mobile-menu-button` after the CSS edit | 0 matches |
| CSS duplicate-selector scan after the edit | 0 duplicates |

