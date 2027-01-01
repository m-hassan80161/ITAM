# Roadmap

Sequenced stabilization plan. Each phase ends at an approval gate; do not start security-sensitive phases without explicit user approval. No phase may break existing API contracts without a compatibility plan.

## Phase 0 — Containment and decisions (prerequisite)
**Goal:** remove the two Critical unknowns.
- [ ] C-01: decide key-rotation mechanics (new key pair, trust-migration MSI, server key update order, fleet rollout windows, history-purge coordination). Move the private key out of the repo tree into approved secret storage.
- [ ] C-02: choose enrollment model (one-time token via GPO/MSI vs quarantine+approval) and pilot scope; keep existing agents working.
- [ ] H-03: relocate local backups to encrypted storage outside the repo; define retention.
- **Acceptance:** written decisions recorded in [`DECISIONS.md`](./DECISIONS.md); no key material in repo/index.

## Phase 1 — Hardening (DONE in code; verify live)
Implemented during stabilization (see [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) “Fixed” items).
- [ ] Redeploy/restart containers so Nginx/Compose changes take effect; capture live headers, CORS, body-limit (413), loopback-binding evidence.
- [ ] Smoke-test login throttling + Agent config flows; decide on enforcing CSP (from Report-Only) after browser validation.
- **Acceptance:** backend suite green; `nginx -t` green; live header/CORS checks recorded; no contract changes.

## Phase 2 — Test baseline (RBAC + reliability)
- [ ] Guard specs (`AuthGuard`, `RolesGuard`, `WindowsAgentGuard`).
- [ ] Route×role integration matrix for the four roles incl. branch scoping/IDOR (H-04).
- [ ] Identify and disposition the 2 skipped suites.
- [ ] Wire `/health/live|ready` into CD gates (after Phase 1 evidence).
- [ ] ESLint flat-config migration; add PR checks (M-12 first half).
- **Acceptance:** matrix passes in CI; skips explained; PR CI required for `devolp`.

## Phase 3 — Agent trust completion
- [ ] Implement/roll out C-02 enrollment control to pilot OU/devices, then fleet.
- [ ] Execute C-01 key rotation with staged MSI trust migration; verify old signatures rejected fleet-wide.
- [ ] M-10 hardening (DPAPI scope/ACLs/pipes) + M-09 streaming verification/timeouts, each behind pilot validation.
- **Acceptance:** rogue enroll rejected; signed update succeeds on pilot fleet; standard-user abuse tests pass.

## Phase 4 — Performance and data
- [ ] Measure baselines (p95/p99, bytes, DB timings, Web Vitals) per `docs/PERFORMANCE_MONITORING.md`.
- [ ] H-05/P-01 server pagination for Agent list + scheduled stale-state job.
- [ ] Verify/fix software & assets server paging (P-02/P-03) preserving exports.
- [ ] M-07 index only with EXPLAIN evidence.
- **Acceptance:** before/after timings recorded; result parity; exports intact.

## Phase 5 — Deployment maturity
- [ ] Staging restore + rollback drills (H-06); expand/contract migration policy adopted.
- [ ] M-11: static frontend serving via Nginx; pin base images.
- [ ] Attachment-storage design (M-08) as its own approved project if growth warrants.
- **Acceptance:** timed restore on staging; rollback rehearsal passed; image sizes recorded.

## Dependencies and ordering notes
- Phase 3 depends on Phase 0 decisions; Phase 5 drills depend on Phase 2 test baseline.
- Phase 4 pagination must precede any frontend list redesign for the same endpoints.
- CSP enforcement (M-03) depends on browser validation in Phase 1.
- Key rotation (C-01) interacts with every Agent release — freeze unrelated Agent changes during migration windows.

## Rules for every phase
Backup before migrations → additive schema only → tests (unit + relevant live checks) → report exactly what passed and what remains unverified → no auto commit/push.
