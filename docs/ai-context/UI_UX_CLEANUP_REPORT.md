# UI/UX Cleanup Report

**Date:** 2026-12-31 · **Scope:** `frontend/src` (36 routed pages, 20 shared components, `index.css`).
**Rule followed:** remove clutter and inconsistency, **not** redesign. No feature, action, column, filter, pagination behaviour, print output, label layout or translation was removed. Arabic RTL remains the default direction; English stays available through the existing toggle.

**Method:** structural audit of the routing table, the navigation model, the shared UI kit (`components/Ui.tsx` — 19 exports), and a usage census of every shared primitive across all pages. Visual polish was assessed from source (class/token usage) plus the live stack running during the audit; a full per-page browser visual pass was **not** performed (§6).

---

## 1. What was changed (strictly safe, no behaviour change)

| Change | File | Detail |
|---|---|---|
| Removed the dead `.app-mobile-menu-button` rule | `frontend/src/index.css` | The class was superseded by inline Tailwind utilities on the mobile menu button in `Navigation.tsx`. Zero elements carried it |
| Removed the same class from the `@media print` hide-list | `frontend/src/index.css` | Printed output stays identical (nothing carried the class); removes a misleading selector |

No other file was touched. The UI therefore behaves exactly as before; only dead style declarations are gone. See [`DEAD_CODE_AND_CLEANUP_REPORT.md`](./DEAD_CODE_AND_CLEANUP_REPORT.md) §2.

---

## 2. Verified-consistent areas (checked, **no** change needed)

| Area | Evidence |
|---|---|
| Page headers | `PageHeader` used in **29 of 36** pages. The 7 exceptions are legitimate: `Login`, `Register`, `ForgotPassword` (standalone auth screens), `Home` (manager dashboard with its own KPI header), and `AssetTypeSettings` / `BranchPatternSettings` (tab panels embedded in `ListsSettings`, which owns the header). `RolePermissions` renders its own section header because it is also embedded in the settings area |
| Pagination | `usePagination` used **72×**, shared `Pagination` rendered **50×** — the "lists over 10 items must paginate" rule is followed |
| Empty states | Shared `EmptyState` used **43×**; inspected instances carry guidance text rather than a blank panel |
| Arabic / English coverage | Both directions are produced by the established `t(ar, en)` / `localize(isEnglish, …)` helpers; no untranslated screen was found. Technical identifiers (emails, IPs, MACs, versions, codes) render with `dir="ltr"` where required |
| Native `<select>` vs `CentralizedSelect` | **Not** an inconsistency: 39 native selects (dashboards/filters) are globally token-styled at `index.css:361-445` (height, border, focus, disabled, placeholder), while `CentralizedSelect` (52 uses) covers searchable lookups — decision D-13, working as designed |
| RTL handling | Logical CSS properties (`margin-inline`, `inset-inline`, `ps/pe`) throughout; RTL icon mirroring in `index.css` (`lucide-*` rules); print styles hide sidebar/overlay/floating panels |
| Print / label output | A4 reports and 70×45 mm labels unchanged: the `@media print` block, `assetPrinting.ts` and `deviceBarcode.ts` were not touched |
| Floating dropdowns | `FloatingPanel` shared by `CentralizedSelect`, `CpanelEmployeePicker`, `TicketForm` suggestions and the `DeviceList` row menu; 320 px max height with an internal scrollbar prevents page shift (D-15) |
| Navigation structure | No duplicate destination except the intentional `→ /users` pair ("User accounts" for managers, "My account" for everyone else — mutually exclusive labels). Settings is a disclosure, not a second navigation tree |

## 3. Findings — real inconsistencies (reported, **not** changed)

These need a product/ownership decision or a cross-page refactor; changing them unilaterally would be a redesign and risks regressions in 30+ pages.

### UI-01 · Shared `Button` is barely adopted (Medium)
**Evidence:** 192 `<button>` elements in `pages/*` vs **7** uses of the shared `<Button>` (`Ui.tsx:114`). Every raw button re-declares its own padding, radius, border, disabled and hover classes.
**Impact:** button height/padding/disabled styling drift between pages; a design-token change must be applied in ~190 places; inconsistent `disabled:` and focus-visible treatment (accessibility risk).
**Safe path:** adopt `<Button>` page by page, starting with the busiest screens (`AssetDetail` 19 buttons, `PendingDeviceIdentities` 12, `ManagerDashboard` 12), verifying each page visually. **Do not** do a single sweeping replace.

### UI-02 · Three confirmation mechanisms coexist (Medium)
**Evidence:** shared `<ConfirmDialog>` in 7 places, native `window.confirm` in 6 (`CpanelUsers.tsx:82`, `DeviceList.tsx:269`, `BranchPatternSettings.tsx:97,159`, `RolePermissions.tsx:224,250`), and 9 hand-rolled `fixed inset-0` overlays outside `Ui.tsx` (`Settings`, `WindowsAgents`, `AgentEnrollmentTokens`, `LocalUsers`, `PendingDeviceIdentities`, `TicketAnalytics`, `EmployeeCreateDialog`, `AssetMaintenanceReportDialog`, plus the `Navigation` mobile drawer).
**Impact:** `window.confirm` is blocking, unstylable, cannot express destructive-action severity or the affected object, and its button order follows the OS (a real usability hazard in Arabic RTL). Hand-rolled overlays lack the shared focus trap / Escape handling of `Modal`.
**Highest-priority instance:** `RolePermissions.tsx` uses `window.confirm` for **permission** changes — the most security-sensitive action in the UI.
**Safe path:** migrate the 6 `window.confirm` call sites to `ConfirmDialog` (hold the pending action in state), then progressively move the 8 page-level overlays to `Modal`.

### UI-03 · Navigation labels that do not match the destination (Low)
**Evidence:** the sidebar item labelled "My tickets / طلباتي" points at `/tickets`, which renders `AdminDashboard` for non-employees and `EmployeeTickets` for employees (`App.tsx:201`). The Assets group also hosts agent management (`/agents`, `/agents/pending-identities`, `/agents/enrollment-tokens`, `/agent-updates`), which is infrastructure rather than assets.
**Impact:** mild disorientation for admins ("My tickets" opens a queue they do not own); the Assets group grows to 8 items.
**Recommended fix (needs approval — user-visible text/IA change):** rename to "Tickets / التذاكر" for non-employees, or split an "Endpoint agents" group.

### UI-04 · Log noise from expected 4xx responses (Low)
**Evidence:** `lib/api.ts:24-41` posts to `/logs/client` for **every** failed request except `/logs/*` and `/auth/*`, including expected `403` (permission-denied UI paths) and `404`.
**Impact:** the activity log fills with normal-control-flow entries that can hide genuine failures, plus an extra request per blocked action.
**Recommended fix (needs approval — logging pipeline behaviour):** skip `403`/`404` or sample them.

### UI-05 · Busiest screens deserve a clutter review (Low, product input needed)
**Evidence:** `AssetDetail.tsx` (1 261 lines, 19 buttons, dense tabs) and `PendingDeviceIdentities.tsx` (831 lines, 12 buttons) carry the highest action density.
**Not changed:** removing or merging actions would alter user-visible capability, which the task forbids without approval. Recommendation: review those two screens with their owners for duplicate or rarely used actions.

## 4. Explicitly checked and rejected as findings

| Suspicion | Verdict |
|---|---|
| "`AssetTypeSettings` / `BranchPatternSettings` are unused pages" | **False positive** — both are embedded tab panels of `ListsSettings` (`ListsSettings.tsx:7-8,560,565`) |
| "Legacy redirect routes are duplicate navigation" | Intentional bookmark compatibility (`/logs`, `/manager/logs`, `/monitoring`, `/assets/report`, `/assets/analytics`, `/tickets/analytics`, `/devices/branch-rules`, `/settings/asset-types`) |
| "Unbounded lists" | `Pagination`/`usePagination` used across the app (50/72 call sites) |
| "Hardcoded Arabic text" | Arabic strings flow through the bilingual helper pattern; no bare Arabic literal outside a `t()`/`localize()` call in the audited files |
| "RTL misalignment" | Logical properties + mirrored icons + `dir="ltr"` overrides; no physical `left/right` alignment in the audited components |

## 5. Verification of the change

| Check | Result |
|---|---|
| Frontend `npx tsc --noEmit --noUnusedLocals` | exit 0 |
| Frontend production build (`npm run build` = tsc + Vite) | exit 0 — recorded in `LATEST_HANDOVER.md` |
| Grep for `app-mobile-menu-button` | 0 matches after the edit |
| CSS duplicate-selector scan | 0 duplicates |
| Print/label CSS untouched | yes — the `@media print` block is otherwise unmodified |

## 6. Not performed (be honest)

- No per-page browser visual pass for all 36 pages at desktop/tablet/mobile widths; RTL/LTR behaviour was derived from source and from the interaction tests recorded in `LATEST_HANDOVER.md`.
- No automated accessibility audit (axe/Lighthouse) — `Button`/`Modal` adoption gaps (UI-01/UI-02) are the likely findings if one is run.
- No screenshot diffing.
- No change to spacing/typography tokens: the semantic tokens in `index.css` are already the single source of truth and were left intact.

