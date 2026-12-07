# ITAM Performance Audit

## Scope and evidence

This is a proactive source/configuration audit plus local build and database
checks. No production host, production database, or production traffic was
queried. Statements below distinguish measured local facts from risks inferred
from source. The working tree already contained unrelated uncommitted changes;
the audit did not revert or incorporate those changes.

## Architecture and scale

- Frontend: React 18, TypeScript, Vite 7.3.8, React Router 7.
- API: NestJS 10 with Prisma 5.22 and PostgreSQL 16.
- Deployment: Docker Compose and Nginx; production uses prebuilt images.
- Expected scale supplied with this request: 100–500 users initially and
  hundreds of thousands of inventory/software records over time. This warrants
  a Tier M plan for growing record lists, while infrastructure capacity must
  be validated against production measurements.
- The frontend has no TanStack Query/SWR dependency. A shared pagination hook
  keeps page and page-size state in the URL and local storage.

## Findings

| # | Area | Status | Priority | Evidence and impact |
|---|---|---|---|---|
| 1 | Initial frontend loading | Needs improvement | High | Page modules are statically imported by [App.tsx](../frontend/src/App.tsx#L5), so route code is included before users visit those pages. Local `npm run build` emitted JavaScript chunks of about 809 KB and 454 KB (gzip estimates 220 KB and 117 KB). Route-based loading can reduce initial transfer; actual browser transfer and LCP remain unmeasured. |
| 2 | Large software inventory | Needs improvement | High | [SoftwareInventory.tsx](../frontend/src/pages/SoftwareInventory.tsx#L29) fetches devices in batches until all are loaded and then filters/paginates the combined client-side collection. As records grow, total requests, payload, and browser memory grow with the dataset. This requires a backward-compatible API paging/filtering design and validation of full-result exports. |
| 3 | Asset list completeness | Needs improvement | Medium | [Assets.tsx](../frontend/src/pages/Assets.tsx#L47) paginates returned data in the browser, while its UI can indicate that more records exist than were returned. Confirm intended API result bounds and export behavior before changing pagination. |
| 4 | Agent result bounds | Needs improvement | Medium | [windows-agent.service.ts](../backend/src/modules/windows-agent/windows-agent.service.ts#L323) and [windows-agent.service.ts](../backend/src/modules/windows-agent/windows-agent.service.ts#L552) include paths that read all matching agents. Response/work volume therefore scales with agent count. |
| 5 | Ingestion and heartbeat database work | Verify with measurements | Medium | [inventory.service.ts](../backend/src/modules/inventory/inventory.service.ts#L25) writes a device snapshot and related inventory rows in a transaction; [windows-agent.service.ts](../backend/src/modules/windows-agent/windows-agent.service.ts#L158) reads and updates an agent for heartbeat handling. Source inspection does not prove a current bottleneck; measure write/query rates before redesign. |
| 6 | Search query indexes | Verify with query plans | Medium | Inventory uses case-insensitive substring filters, e.g. [inventory.service.ts](../backend/src/modules/inventory/inventory.service.ts#L196). Standard B-tree indexes may not help arbitrary substring matching. Do not add trigram indexes without representative `EXPLAIN (ANALYZE, BUFFERS)` results. |
| 7 | Log analytics sample | Verify correctness at scale | Medium | [logs.service.ts](../backend/src/modules/logs/logs.service.ts#L164) aggregates a capped recent sample for some summaries. If matching log volume exceeds the cap, derived averages/trends may represent only that sample. Validate product semantics before changing it. |
| 8 | Compression and static caching | Needs improvement | Medium | [production.conf](../nginx/production.conf#L1) and [default.conf](../nginx/default.conf#L1) have no gzip directives or explicit static cache policy. Do not cache authenticated `/api/` responses; hashed assets and `index.html` need different cache lifetimes. |
| 9 | Container footprint | Opportunity; not a runtime finding | Low | Locally available tagged images measured about 472 MB for the frontend and 158 MB for the backend. The frontend image uses `vite preview` with copied `node_modules` per [frontend/Dockerfile](../frontend/Dockerfile#L1). These are local image sizes, not a production-host measurement. Serving static files from Nginx could reduce runtime footprint, but is a deployment architecture change and is deferred. |
| 10 | Pagination | Partially optimized | Medium | Ticket and log endpoints use bounded offset pagination; DTO page-size bounds are present in [ticket-query.dto.ts](../backend/src/modules/tickets/dto/ticket-query.dto.ts#L54). Deep offsets can become costly at larger scales. The shared UI hook exists, but not every long list has been exhaustively verified in this audit. |
| 11 | Dashboard polling | Measure before adjusting | Low–Medium | [ManagerDashboard.tsx](../frontend/src/pages/ManagerDashboard.tsx#L240) loads independent endpoints concurrently and refreshes on an interval at [ManagerDashboard.tsx](../frontend/src/pages/ManagerDashboard.tsx#L257). Network/query measurements are needed before consolidating requests or changing freshness. |
| 12 | Monitoring and resource limits | Needs operational evidence | Medium | Compose services have no declared CPU/memory limits. No production latency, connection-pool, memory, or error-rate measurements were available. Set limits only after measuring host/container usage and leave operational headroom. |

## Existing mechanisms

- The frontend production build runs TypeScript checking before Vite bundling.
- The shared pagination hook stores page state in the URL and selected page
  size in local storage.
- Ticket and log listing endpoints use bounded offset pagination.
- Prisma schema/migrations are tracked; production deployment documentation
  applies migrations explicitly and protects the database with a backup first.
- The local database check found approximately 1,659 `ApplicationLog` rows
  (about 16 MB total table/index size) and 341 `InstalledSoftware` rows
  (about 304 KB). These are local development data only, not production
  capacity indicators.

## Baseline checks

Measured in this workspace on 2026-12-07:

- Frontend `npm run build`: passed TypeScript and Vite build. Output was
  `index.js` about 809 KB (gzip estimate 220 KB), an additional JavaScript
  chunk about 454 KB (gzip estimate 117 KB), and CSS about 38 KB (gzip
  estimate 8.5 KB). Vite warned that chunks exceed 500 KB before minification.
- Backend `npm run build`: passed.
- Backend Jest: 6 suites and 41 tests passed.
- Frontend ESLint: not runnable as configured. ESLint 9.39.5 requires a flat
  `eslint.config.*`, while this repository currently has only legacy
  configuration. This is a tooling/configuration blocker, not a lint-clean
  result.
- No frontend test script is defined.
- No browser network/Lighthouse/route timing or production profiling was
  performed.

## Recommendations

1. Split page bundles by route and validate permissions, loading fallback, and
   navigation behavior.
2. Enable gzip for compressible responses and cache only content-addressed
   static assets; keep HTML revalidatable and API responses private/no-store.
3. Design server-side paging/filtering for installed software, assets, and
   agent lists while preserving existing filters, totals, and full-result
   exports. Stage this work by module and retain old API behavior when paging
   parameters are absent.
4. Collect query plans and request/database metrics with representative data
   before adding indexes, changing heartbeat writes, or altering log
   analytics.
5. Measure production image/build sizes and host resource usage before
   replacing the frontend runtime or setting container resource caps.

## Changes applied after the baseline checks

- Route modules now load on demand through `React.lazy`; the existing routes
  and role guards remain in place. The localized loading state stays inside
  the application shell. See [App.tsx](../frontend/src/App.tsx).
- Both Nginx source configs now enable gzip only for the frontend `/` location.
  `/api/` locations do not inherit that location-level policy. The production
  and development source configs passed `nginx -t` in temporary containers.
- The running local Nginx container still has a bind-mounted config that fails
  `nginx -t` at EOF, while the current source configs pass. It was not
  recreated or reloaded, so the active container has not been verified to use
  these changes. No production service was changed.
- After route splitting, the HTML entry references one JavaScript entry of
  273.60 KB (gzip estimate 91.64 KB). The previous build emitted two initial
  JavaScript chunks totaling about 1,263 KB (gzip estimates totaling
  337.27 KB). This is a build-output comparison, not a browser/network
  measurement; route chunk requests and runtime behavior still need visual
  verification.
