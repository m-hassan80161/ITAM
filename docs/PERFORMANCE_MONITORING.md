# ITAM Performance Monitoring

## Targets

These are goals, not measured current results:

- Core Web Vitals: LCP <= 2.5 seconds, INP <= 200 ms, CLS <= 0.1.
- API latency: establish endpoint-specific baselines and alert on sustained
  regressions in p95/p99 rather than relying on a single global average.
- API errors: track 5xx rate and distinguish upstream/database failures from
  expected validation and authorization responses.
- Database: observe query duration, active/idle connections, transaction
  duration, lock waits, and table/index growth.
- Containers: observe CPU, memory, restart count, and filesystem/volume usage.

## Measurement procedure

### Frontend

1. Test a production build, not the Vite development server.
2. Use browser DevTools Network with cache disabled to record initial JS/CSS
   bytes, request count, route chunks, and API timing.
3. Test representative roles and the pages with the largest lists; check
   pagination, search, empty/error/loading states, and full-result exports.
4. Record Web Vitals (LCP, INP, CLS) for representative desktop and mobile
   sessions. Do not record user-identifying values in performance telemetry.

### Backend and PostgreSQL

1. Use a staging or local database with representative synthetic data; never
   run `EXPLAIN ANALYZE` or load testing against production without explicit
   approval.
2. Record endpoint latency percentiles, response size, query duration/count,
   error rate, and concurrent connection count for the same workload before
   and after each change.
3. Use `EXPLAIN (ANALYZE, BUFFERS)` for targeted read queries on a safe test
   dataset. Avoid adding indexes based only on schema inspection.
4. For agent tests, model the stated heartbeat cadence and on-demand inventory
   scans while measuring write volume and transaction duration.

### Docker and Nginx

1. Record image sizes and container CPU/memory from the deployment environment
   without printing environment variables or secrets.
2. Check compression and `Cache-Control` headers for HTML, fingerprinted
   assets, and authenticated API routes separately.
3. Compare deployment and migration durations from CI artifacts/logs; do not
   alter production resources based on local measurements alone.

## Data handling

- Keep telemetry aggregate and redact credentials, authorization headers,
  email addresses, IP/MAC addresses, and request bodies.
- Never publicly cache authenticated API responses or mix per-user cache data.
- Retain only the minimum telemetry needed for trend analysis and incident
  diagnosis.
