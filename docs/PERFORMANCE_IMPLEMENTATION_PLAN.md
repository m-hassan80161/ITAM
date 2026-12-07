# ITAM Performance Implementation Plan

## Guardrails

- Preserve route paths, payload compatibility, permissions, exports, and
  existing ticket/asset behavior.
- Do not run benchmarks, migrations, or load tests against production.
- Do not add external services, paid services, or dependencies without
  approval.
- Prioritize measurable transfer and query reductions; avoid speculative
  indexes, caching of authenticated data, and premature virtualization.

## Prioritized work

| Priority | Work | Plan | Status |
|---|---|---|---|
| P1 | Route-based frontend chunks | Lazy-load page modules at route boundaries, retaining the existing route guards and showing an accessible loading state. Compare build chunks and manually verify navigation. | Implemented; build passed; visual navigation not verified |
| P1 | Static response compression/cache policy | Enable gzip for compressible content; long-cache only fingerprinted assets, revalidate HTML, and bypass shared caching for `/api/`. Validate Nginx config and response headers. | Frontend-only gzip implemented in source; both configs pass `nginx -t`; cache headers and running container not verified |
| P1 | Software inventory paging | Add optional bounded server-side filtering/page parameters without changing the existing response when omitted; update UI and preserve all-results export behavior. Confirm total-count semantics first. | Deferred to a focused follow-up |
| P2 | Assets and Windows Agent list bounds | Inspect current endpoint semantics, add backward-compatible paging, update UI page controls, and test role scope and all-filtered-row export. Review the all-agent scan path separately from browsing. | Deferred; needs careful API/UI regression tests |
| P2 | Database query plans and indexes | Capture representative local/test query plans at expected data volume; add only justified indexes through migrations. | Deferred until representative data/query plans exist |
| P2 | Heartbeat and inventory writes | Measure writes/second, query duration, transaction time, and database connection use during representative scan and heartbeat load. Preserve Agent contracts. | Measurement required |
| P2 | Log analytics | Determine whether summaries must represent the entire time range or a documented sample; move aggregation into SQL only if accuracy/load evidence supports it. | Product semantics/measurement required |
| P3 | Frontend runtime image | Compare current image size and static-file serving options; propose the deployment change before switching from Vite preview. | Deferred as architectural |
| P3 | Runtime capacity and monitoring | Collect API latency percentiles, errors, database duration/connections, container CPU/memory, and browser Web Vitals. Set resource limits only from measurements. | Monitoring procedure documented separately |
| P3 | ESLint v9 migration | Migrate legacy ESLint config to flat config in an isolated change, then make lint a CI check after validating the existing rule set. | Tooling follow-up |

## Validation gates

For each UI/list/API change:

1. Run frontend TypeScript/build and relevant backend tests.
2. Verify role authorization, search/filter reset, stable ordering, page totals,
   and export/print inclusion of all filtered rows.
3. Compare request count, response bytes, and route chunk size before/after in
   a local production build.
4. Run `nginx -t` and inspect actual cache/compression headers for HTML, hashed
   assets, and authenticated API responses.
5. Record what could not be visually or operationally verified.
