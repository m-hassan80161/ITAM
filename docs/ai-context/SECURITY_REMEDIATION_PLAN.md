# Security Remediation Plan

**Date:** 2026-12-31 · Companion to [`COMPREHENSIVE_SECURITY_AUDIT.md`](./COMPREHENSIVE_SECURITY_AUDIT.md).
**Nothing in this plan was executed.** It is a sequenced proposal. Every item that changes authentication, authorization, API contracts, business logic, the database, or deployment behaviour requires explicit approval before work starts.

Legend — **Effort:** S (≤1 h), M (≤1 day), L (multi-day). **Risk** = likelihood of breaking existing behaviour.

---

## Phase 0 — Before any production use (blocking)

| # | Item | Owner | Effort | Risk | Approval | Acceptance criteria |
|---|---|---|---|---|---|---|
| 0.1 | **Rotate the Agent release-signing key (C-01).** New RSA pair offline; publish the new `agent-update-public.pem` in a pilot MSI; then roll the fleet. Do **not** rely on history rewriting as the primary fix — treat the old key as compromised forever | Security + IT ops | L | High | Product owner + Security | **Not verified / still open.** No key operation or fingerprint check was performed; prove new-key acceptance and old-key rejection before closing |
| 0.2 | **Verify the deployed Agent TLS certificate and trust path** (SA-03) | IT ops | S | Medium (availability) | IT ops | Confirm endpoint SAN and chain, exact public certificate bundled in MSI, and successful Windows enrollment with normal validation. A self-signed certificate is acceptable only when the exact certificate is trusted and hostname validation succeeds |
| 0.3 | **Serve the SPA statically instead of `vite preview` (M-11)** — build `dist`, serve it from Nginx, drop `node_modules`/`vite.config.ts` from the runtime image | Backend/Frontend | M | Medium | Product owner | Login, uploads, A4 reports, 70×45 labels and CSV export verified through the proxy; image size documented |
| 0.4 | **Verify and plan additive migrations separately for each target environment** via the normal CD flow after a verified backup | DBA + Backend | M | High | Product owner + DBA (explicit) | Do not infer applied state from migration files or historical dev startup. Current DB status was not obtained because `DATABASE_URL` is unavailable; verify status on an authorized target before scheduling any migration |
| 0.5 | **Verify deployment of Nginx enrollment rate limiting** (C-02 residual) | Backend/Infra | S | Low | Backend owner | Config source contains `limit_req` and a request-body cap; the deployed proxy and burst behavior are **Not Verified** in this task |

## Phase 1 — High value, low risk (next sprint)

| # | Item | Effort | Risk | Approval | Acceptance criteria |
|---|---|---|---|---|---|
| 1.1 | Origin/Referer validation for cookie-authenticated mutations (M-04) | M | Medium | Backend owner | Cross-site `POST`/`PATCH`/`DELETE` rejected; all SPA flows pass; evidence recorded |
| 1.2 | Password policy ≥8 chars + top-N common-password block, on registration, reset and admin create (SA-02) | S | Low | Product owner (policy) | Policy tests added; existing accounts still log in and can change password |
| 1.3 | Historical enrollment-token exposure (SA-04) | — | — | — | **Superseded by tokenless enrollment.** Do not reintroduce a token or add token-provisioning changes; retain legacy-value cleanup and verify on Windows when available |
| 1.4 | `USER` directive + `cap_drop`/`no-new-privileges` for all containers (SA-06) | M | Medium | IT ops | Containers start non-root; uploads still work |
| 1.5 | Stop running `prisma migrate deploy` from the app container in dev; make it an explicit deploy step (SA-09) | S | Low | Backend owner | `docker compose up` still yields a healthy stack; migrations run by the documented command |
| 1.6 | Remove `ssh2` and `semver`, update the lockfile | S | Low | Backend owner | `npm ci` + build + full test suite pass; image rebuilt |
| 1.7 | Remove the 7 unused frontend runtime dependencies | S | Low | Frontend owner | `npm ci` + build pass; bundle size unchanged or smaller; UI smoke-tested |
| 1.8 | Remove the tracked 0-byte `.sig` artefacts and the untracked `test.txt` (L-05) | S | Low | Repository owner | `git status` clean of them; nothing references them |
| 1.9 | Fix `.env.example` — drop `JWT_SECRET`, keep placeholders (SA-10) | S | None | Backend owner | `grep JWT_SECRET` → 0 hits in code |

## Phase 2 — Agent hardening (requires Windows validation)

| # | Item | Effort | Risk | Approval | Acceptance criteria |
|---|---|---|---|---|---|
| 2.1 | Narrow named-pipe ACLs to Administrators + SYSTEM, and give the tray a separately gated channel (SA-06) | M | Medium | Product owner (standard-user exit/update UX) | A standard user cannot write to the pipes; admin tray flows still work; verified on a real host |
| 2.2 | Authenticode-sign the MSI and document the trust chain (M-10) | M | Medium | Product owner | `signtool verify` passes; install on a clean VM shows a trusted publisher |
| 2.3 | Optional origin allowlist / explicit confirmation for server-URL migration (SA-05) | S | Low | Backend + Agent owner | A non-allowlisted origin is refused and audited; legitimate migration still works |
| 2.4 | Stream the MSI to disk with incremental hashing instead of buffering it (M-09) | M | Medium | Agent owner | Update verified on a low-memory VM; corrupt package still rejected |
| 2.5 | Execute the Windows validation matrix never yet run: MSI install/upgrade, GPO, DPAPI across reboot, rotation/revocation, interrupted update, rollback | L | — | IT ops | Written pass/fail report replacing today's "Not verified" labels |

## Phase 3 — Structural / larger (needs approval + design)

| # | Item | Effort | Risk | Approval |
|---|---|---|---|---|
| 3.1 | `@nestjs/*` major upgrade to clear SA-01, then re-run `npm audit` | L | High | Backend owner + regression plan |
| 3.2 | Backward-compatible server-side pagination for the agent list; move stale-status transitions to a scheduled job (H-05) | M | Medium | Backend owner |
| 3.3 | RBAC matrix: route × role × branch scope executed against staging (H-04) | L | Low | QA |
| 3.4 | Move attachments out of PostgreSQL Base64 into object storage (M-08) | L | High | Product owner (data migration) |
| 3.5 | Add the `TicketAttachment.ticketId` index **after** an `EXPLAIN` on representative data (M-07) | S | Low | DBA |
| 3.6 | Relocate/encrypt database backups and rehearse a restore (H-03, H-06) | M | Medium | IT ops |
| 3.7 | CI hardening: PR checks on `devolp`, SHA-pinned actions, path-based Agent build trigger (M-12, SA-12) | S | Low | Repo owner |
| 3.8 | Split the oversized services (`windows-agent.service.ts` ~2.4k, `tickets.service.ts` ~1.5k lines) behind tests (L-03) | L | Medium | Backend owner |
| 3.9 | Reduce `/logs/client` noise by skipping expected 4xx (SA-07) | S | Low | Frontend/Backend owner |

## Phase 4 — UI debt (independent of security; separate commits)

| # | Item | Effort | Risk | Approval |
|---|---|---|---|---|
| 4.1 | Migrate the 6 `window.confirm` sites to `ConfirmDialog` (UI-02) — start with `RolePermissions` | M | Low | Frontend owner |
| 4.2 | Progressive `<Button>` adoption, page by page (UI-01) | L | Medium | Frontend owner |
| 4.3 | Move the 8 hand-rolled overlays to the shared `Modal` (UI-02) | M | Medium | Frontend owner |
| 4.4 | Decide the `TicketList` convention — adopt it in pages, or retire the rule and delete the file (dead-code §1) | M | Medium | Frontend owner |
| 4.5 | Rename "My tickets" for non-employees; consider an "Endpoint agents" nav group (UI-03) | S | Low | Product owner |

---

## Sequencing rationale

1. **Phase 0 first.** Three of its items are blocking for *reality*, not code quality: without 0.1 the Agent trust chain is compromised; without 0.2 no real Agent can enroll; without 0.4 the new Agent features do not exist in the database.
2. **Phase 1 items are independent and low-blast-radius**, so they can run in parallel with different owners.
3. **Phase 2 must be validated on Windows.** Coding hardening without 2.5 only relocates the "Not verified" labels.
4. **Phase 3 holds the remaining architectural debt** — each item deserves its own approval and PR.
5. **Never mix phases in one commit.** Security changes and cosmetic cleanup stay in separate logical groups (task rule).

## Definition of "production-ready" (not yet met)

- [ ] C-01 rotation and old-key rejection proven against a real Agent (currently **Not Verified**).
- [ ] Active certificate SAN/trust match with the bundled certificate and a real Windows host enrolled end-to-end (**Not Verified**).
- [ ] Migration status verified independently per target environment before any planned migration (current status **Not Verified**).
- [ ] Static frontend serving (no `vite preview`, no dev `node_modules` in the runtime image).
- [ ] Containers non-root with dropped capabilities.
- [ ] RBAC route × role matrix executed on staging.
- [ ] Windows validation matrix (2.5) executed and recorded.
- [ ] Backups relocated + one full restore drill.
- [ ] `@nestjs/*` upgrade executed, or the residual advisories formally accepted in writing.
