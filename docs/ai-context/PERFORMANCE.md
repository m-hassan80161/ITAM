# Performance

> Earlier measured work: [`../PERFORMANCE_AUDIT.md`](../PERFORMANCE_AUDIT.md), [`../PERFORMANCE_OPTIMIZATION_REPORT.md`](../PERFORMANCE_OPTIMIZATION_REPORT.md), [`../PERFORMANCE_IMPLEMENTATION_PLAN.md`](../PERFORMANCE_IMPLEMENTATION_PLAN.md), [`../PERFORMANCE_MONITORING.md`](../PERFORMANCE_MONITORING.md). This file consolidates them with the stabilization audit. Production-scale numbers are **not verified** unless stated.

## Current performance architecture

- **Scale profile (documented):** Tier M — 100–500 initial users; inventory/software/tickets/logs/Agent rows expected to grow to hundreds of thousands over time. Annual volume unspecified.
- **Frontend:** React.lazy route chunks (entry ~274KB in the recorded post-split build vs ~1,263KB before — build-output comparison, not browser timing). Shared `usePagination` keeps page state in URL + page-size in localStorage.
- **Backend:** Prisma uses indexes including trigram GIN for substring search; offset pagination on tickets/logs/assets lists; bounded `take` caps on analytics/search paths (e.g. 500 lookups, 100 KB list, 50-group analytics); cursor-style export batching in places. Avoid evergreen source-index totals; use the dated report for reproducible counts.
- **Slow-query observability:** `PrismaService` middleware logs operations >1s and failures to `ApplicationLog`.
- **Agent:** 1-min heartbeats (identity only); full scans on enrollment/on-demand; hourly update checks with 0–60min randomized rollout delay.
- **Nginx:** gzip for frontend assets only; API responses not gzip-cached by that location.

## Identified bottlenecks / concerns

| # | Area | Evidence | Priority |
|---|---|---|---|
| P-01 | Agent list unbounded | `listAgents` returns whole fleet; stale-install writes inside GET (H-05) | High |
| P-02 | Software inventory client-side accumulation | Earlier audit: UI fetched device batches until all loaded, then filtered/paginated client-side (`SoftwareInventory.tsx`). Current server-paging status **not re-verified** in this pass — inspect before changing | High |
| P-03 | Assets list bounds | Earlier audit noted browser-side pagination over returned set; confirm current API bounds + export semantics before change | Medium |
| P-04 | `TicketAttachment` index missing | No `@@index([ticketId])` (M-07) | Medium |
| P-05 | Base64 attachments in PostgreSQL | DB size/backup/restore growth (M-08) | Medium |
| P-06 | Agent memory/WMI time | Whole-MSI in memory; unbounded WMI collection (M-09) | Medium |
| P-07 | Deep offset pagination | Tickets/logs use skip/take; costly at large offsets — consider cursor where ordering is stable | Medium |
| P-08 | Log analytics sampling | Earlier audit flagged capped-sample aggregation semantics; verify product expectation before optimizing | Medium |
| P-09 | Dashboard polling/request fan-out | Manager dashboard loads multiple endpoints + interval refresh (earlier audit) — measure before consolidating | Low–Med |
| P-10 | Frontend runtime image | Vite Preview + copied `node_modules` (~472MB local image in earlier audit) (M-11) | Low |

## Database performance concerns

- Substring (`contains`, insensitive) searches dominate inventory/asset queries; B-tree indexes alone may not help — trigram indexes already exist for key asset fields. Any new index requires representative `EXPLAIN (ANALYZE, BUFFERS)` on synthetic/staging data (never load-test production without approval).
- Heartbeat (1/min/agent) + scan ingestion writes are transactional; measure writes/sec, transaction duration, lock waits, and connection usage before redesigning.
- No Compose CPU/memory limits declared; set only from measured host/container usage with headroom.

## API pagination (current state)

- **Paginated server-side:** tickets lists, logs, assets, maintenance log/catalog, analytics tables, Agent releases list.
- **Bounded by caps:** lookups (500), KB list (100 latest), branches/departments (500), analytics groups (50), recent agents (10).
- **Unbounded risk:** Agent fleet list (P-01); verify each new `findMany` has `take`/cursor or a documented small-domain justification.
- Exports/prints must include **all filtered rows**, not only the current page (repo rule) — pagination changes must preserve export behavior.

## Frontend loading

- Route lazy-loading implemented; keep role guards/redirects identical when touching `App.tsx`.
- No TanStack Query/SWR: data fetching is Axios + hooks. Avoid adding a caching layer without approval; never cache per-user data in a shared cache.
- ESLint 9 flat-config migration pending (lint not in CI).

## Agent resource consumption

- Heartbeat: tiny payload each minute; dominant cost is server DB writes at fleet scale.
- Full scan: one burst per enrollment/on-demand request; WMI/registry enumeration cost on endpoint is **not measured** (M-09).
- Update: hourly lightweight check; download burst staggered 0–60min; MSI verified then installed silently.

## Recommended optimization strategy (order)

1. **Measure first:** endpoint p95/p99, response bytes, DB query duration/count, container CPU/mem, browser Web Vitals on production-like builds (procedure in `docs/PERFORMANCE_MONITORING.md`). Targets there (LCP ≤2.5s, INP ≤200ms, CLS ≤0.1) are goals, not measurements.
2. **Bound the fleet list** (P-01) with backward-compatible pagination + scheduled stale-state job.
3. **Verify software/assets paging** (P-02/P-03) module-by-module; keep old behavior when page params absent; preserve full-result exports.
4. **Index only with evidence** (P-04 first candidate) via additive migrations.
5. **Agent stream/timeout hardening** (P-06) coordinated with server release flow.
6. **Attachment storage project** (P-05) as a separate, approved design (volume/object storage + metadata migration + backup strategy) — do not fold into routine changes.
