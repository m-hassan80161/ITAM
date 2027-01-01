# Software Compliance Dialog — Browser Verification Report

**Date:** 2027-01-01 · **Feature:** Software Compliance policy create/edit dialog
**Verdict: PASS** — all executed browser scenarios passed; the typing, selection and continuous-refresh
defects are not reproducible in the running application.

## 1. Test environment

| Item | Value |
|---|---|
| Browser | Google Chrome **159.0.8154.58**, `--headless=new`, driven over the Chrome DevTools Protocol (real text input events, DOM inspection, network + console capture) |
| Frontend under test | Vite **7.3.8 dev server** `http://127.0.0.1:5174` running from the working tree (**React.StrictMode active**, so effects are double-invoked in development), API proxied to the backend |
| Production bundle | `npm run build` output served with `vite preview` on `http://127.0.0.1:4174` (smoke test only) |
| Backend / DB | Running Docker stack: `itam_backend` :3000, `itam_postgres` (local dev database), `itam_proxy`, `itam_frontend` |
| Session | Existing active `SUPER_ADMIN` from `.env` (`ADMIN_USERNAME`/`ADMIN_PASSWORD`). Credentials were read inside a script only, **never printed**; the session cookie was injected over CDP and the cookie jar was deleted after the run |
| Language/layout | Default Arabic RTL UI; versions and hostnames rendered LTR |

**Why not the containerised frontend on :5173?** That container runs `vite preview` with **no source bind mount**,
so it serves a prebuilt bundle from image build time (stale for this fix). No image was rebuilt or deployed.
The project's own dev server/preview were started on the host from the current working tree instead — the same
workflow used by earlier verification tasks in this repository.

**Database note (transparency):** migration `20270101100000_software_compliance` **was already applied to the local
dev database at 10:54 by the backend container's own startup command** (`docker-compose.yml`:
`npx prisma migrate deploy && npm run start:dev`), before this verification started. **I executed no migration,
no deployment and no production operation.**

## 2. Data safety

- Environment is the **local Docker development database** (`itam_platform`), not production.
- Test records used clearly identifiable names: `ZZZ Browser Verification 2027-01-01` and
  `ZZZ Refetch Check 2027-01-01`.
- Both test policies (and their aliases, targets, exemptions, history via cascade) were **deleted after the run**;
  verified: `remainingPolicies = ["Microsoft Office Professional Plus 2016 - en-us", "…2017…", "…2018…"]`,
  `exemptionsLeft = 0`. Those three policies are **pre-existing user records and were not modified**.
- One `ApplicationLog` audit row for the deleted test policy is intentionally retained (audit trail).

## 3. Tests executed

### Test A — Create policy (StrictMode dev build)

| ID | Check | Result |
|---|---|---|
| S0 | Authenticated session rendered in the browser | PASS |
| A1 | Create dialog opens from “سياسة برنامج جديدة” | PASS |
| A2 | **Per-character typing** of `Google Chrome` retains every keystroke (`G`, `Go`, `Goo`, … `Google Chrome`) | PASS |
| A3 | Value still `Google Chrome` after 600 ms (no reset loop) | PASS |
| A4 | Dialog **re-renders without remounting** (same input node, same dialog node, exactly 1 dialog) | PASS |
| A5 | Publisher `Google LLC` + category `Browser` keep their text | PASS |
| A6 | Criticality select = `HIGH`, still `HIGH` after 400 ms | PASS |
| A7 | Comparison mode = `MINIMUM_VERSION` persists | PASS |
| A8 | Version `131.0.6778.86` typed with dots intact | PASS |
| A9 | Scope `SELECTED` reveals branch targeting | PASS |
| A10 | Branch draft typing, `Rowad` chip added, draft cleared | PASS |
| A11 | Alias row added; alias name + publisher keep typed values | PASS |
| A12 | Description textarea keeps text | PASS |
| A13 | **All 10 earlier values still present** (no cross-field reset) | PASS |
| A14 | Typing/selecting caused **0** `/software-compliance` API calls | PASS |
| A15 | **0 document navigations** while editing (no reload) | PASS |
| A16 | Parent re-render (dashboard search changed behind the modal) does not reset the dialog | PASS |
| A17 | Screenshot captured (`/tmp/shot-A-create-form.png`) | PASS |

### Test B — Cancel and reopen

| ID | Check | Result |
|---|---|---|
| B1 | Cancel closes the dialog without submitting | PASS |
| B2 | Reopened form shows clean defaults (`""`, `MEDIUM`, `MINIMUM_VERSION`, `ALL_DEVICES`, 0 aliases, 0 branches) | PASS |
| B3 | Second close works | PASS |

### Test C — Edit existing policy

| ID | Check | Result |
|---|---|---|
| C1–C6 | Detail shows saved approved version, comparison mode, criticality, alias, branch target, scope label | PASS |
| C7 | Edit dialog pre-fills **name, publisher, category, approved + minimum version, criticality, comparison mode, scope, alias, branch chip** | PASS |
| C8 | Changing approved version + category leaves alias and branch intact | PASS |

### Test D — Save and persistence

| ID | Check | Result |
|---|---|---|
| D1 | Exactly **1** `POST /software-compliance/policies` on save | PASS |
| D2 | Create response **201** | PASS |
| D3 | Saved policy appears in the dashboard list | PASS |
| D4 | Opening detail does not burst duplicate GETs (detail + devices + history only) | PASS |
| D5 | Exactly **1** `PATCH /policies/:id` on edit save | PASS |
| D6 | Update succeeded (200) | PASS |
| D7–D11 | Detail shows new version `132.0.1` + new category, keeps alias, branch and unchanged minimum version | PASS |
| D12 | Values persist after a **full browser reload** (`Page.reload`, cache ignored) | PASS |

### Test E — StrictMode / re-render resilience

| ID | Check | Result |
|---|---|---|
| A4/A6/A13 | Values survive re-renders while StrictMode double-invokes effects | PASS |
| A16 | Parent data refetch (dashboard overview) while the dialog is open → no reset | PASS |
| R1–R2b | Throwaway policy detail → edit dialog → typed value | PASS |
| R3 | Detail data refetched while the dialog was open (exemption flow triggered `refresh()`) | PASS |
| R4 | Refetch did **not** reset the dialog (`Refetch Typing Check` preserved) | PASS |
| R5 | Dialog stayed open and unique | PASS |
| R6 | Cancel closes after the refetch | PASS |
| R7/R8 | No console errors / exceptions during the refetch | PASS |

*Create↔edit transition inside one mounted dialog is not reachable through the UI (create lives on the dashboard,
edit on the detail page); it is covered by the unit test `switching between create and edit re-initialises the form`.*

### Production bundle smoke (`vite preview` of the fresh build)

| ID | Check | Result |
|---|---|---|
| P0 | Authenticated session on the production bundle | PASS |
| P1 | Typing `Edge Test` keeps every character | PASS |
| P2 | Value stable after re-render | PASS |
| P3 | Criticality select persists (`LOW`) | PASS |
| P4 | Earlier fields survive later edits | PASS |
| P5 | Cancel closes the dialog | PASS |
| P6/P7 | No console errors / exceptions | PASS |

**Totals: 65 executed browser checks, 0 failures.**

## 4. Screenshots (session-local, not committed)

| File | Content |
|---|---|
| `/tmp/shot-A-create-form.png` | Filled create form: name, publisher, category, criticality, version, comparison mode, scope `SELECTED`, branch chip `Rowad`, alias row, description — all values intact, RTL layout |
| `/tmp/shot-D2-list.png` | Dashboard list containing the saved test policy |
| `/tmp/shot-D3-detail.png` | Policy detail with saved values |
| `/tmp/shot-C1-edit-prefilled.png` | Edit dialog pre-filled from the server (incl. alias + branch) |
| `/tmp/shot-D4-after-edit.png` | Detail after the edit (`132.0.1`, `Browser-QA`) |
| `/tmp/shot-D5-after-reload.png` | Detail **after a full page reload** — values persisted, history shows `VERSION_CHANGED 131.0.6778.86 → 132.0.1` |
| `/tmp/shot-E-refetch.png` | Edit dialog still holding typed text while the detail refetched |
| `/tmp/shot-P-preview.png` | Production-bundle smoke test |

## 5. Browser console findings

- **0** console errors, **0** React warnings, **0** uncaught exceptions across phase 1 (create/cancel),
  phase 2 (save/edit/reload), phase 3 (refetch) and the production smoke test.
- No `Maximum update depth exceeded`, no "Cannot update a component while rendering" and no hydration warnings.
- No unexpected page reloads: `Page.frameNavigated` fired only for the intentional initial navigations and the
  explicit `Page.reload` in the persistence test.

## 6. Network / API findings

- **Typing and selecting produced 0 API requests** (`/software-compliance` calls during the typing window = 0).
- Save produced exactly **1** `POST /api/v1/software-compliance/policies` → **201**.
- Edit save produced exactly **1** `PATCH /api/v1/software-compliance/policies/:id` → **200**.
- Detail page calls only its legitimate endpoints (detail, devices, history). Duplicate counts seen in the raw log
  come from React StrictMode's intentional double-invocation of mount effects in **development** plus the explicit
  reload; they are not triggered by typing and do not repeat per keystroke.
- No failed requests (`4xx/5xx`) during the successful scenarios; the only non-2xx observed was the deliberate
  duplicate-name `409` while re-running the throwaway fixture creation, which the UI reports as a form error.

## 7. StrictMode status

- **Tested.** The dev server runs the app exactly as shipped (`src/main.tsx` wraps `App` in `React.StrictMode`), so
  React double-invoked mount effects during every scenario. Effects were observed as duplicated *initial* data
  fetches only; they never reset the form, and typing remained stable (A2/A3/A13/R4).
- The production bundle (StrictMode compiled out of the double-invoke behaviour) was smoke-tested separately.

## 8. Limitations / untested scenarios

- **Headless Chrome only** — no physical touch device, no OS-level screen reader, no mobile viewport at 320 px.
- The dialog was verified in the default Arabic RTL UI; the English toggle was not exercised for this dialog.
- React component *render counts* cannot be measured without devtools instrumentation; re-render vs remount was
  inferred from DOM node identity, dialog count, value stability and network traffic. No remount was observed.
- `create → edit` transition inside a single mounted dialog instance cannot be produced through the UI; covered by
  the unit test suite instead.
- The detail-refetch scenario was triggered through the exemption flow (a real data mutation on a throwaway policy);
  other refetch triggers (policy status change) were not exercised to avoid disabling user data.
- Timings (400–600 ms stability checks) are wall-clock based; a pathological slowdown could mask a very slow reset,
  although the per-character assertion (A2) already rules out the reported bug.

## 9. Additional code changes

- **None.** No application, backend, schema, RBAC or Agent code was modified for this verification.
- Added this report and a one-line verification note in `LATEST_HANDOVER.md` (documentation only).
- Temporary automation harness files (`/tmp/itam-*.mjs`), the Chrome profile and the session cookie jar were removed
  after the run; local dev/preview servers and the headless browser were stopped.

## 10. Final verdict

**PASS — Browser verification completed successfully.**

The reported symptoms (characters disappearing, dropdown selections reverting, repeated refreshes/unusable form)
are **not reproducible** in the running application: typing is retained character-by-character, selections persist,
no page reloads or API calls occur while editing, the dialog is not remounted, parent/data refetches do not reset it,
and create/edit/save/persistence all behave correctly with no console errors. The underlying fix (primitive session
key + ref-based initialisation guard + memoised parent props) is therefore confirmed at the browser level, not just
by compilation and unit tests.


