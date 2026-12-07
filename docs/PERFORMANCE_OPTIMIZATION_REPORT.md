# ITAM Performance Optimization Report

## Completed in this iteration

### Route-based loading

- Replaced static imports of routed pages with `React.lazy` adapters for their
  existing named exports.
- Wrapped the existing route tree with a localized, accessible loading state.
- Kept route paths, permission guards, redirects, and page behavior unchanged.

### Frontend response compression

- Enabled gzip for text-based frontend responses in both Nginx source configs.
- Scoped compression to the frontend `location /`; API locations do not inherit
  the gzip policy, avoiding compression of authenticated API responses.
- Did not add a cache policy. Hashed asset caching and HTML revalidation still
  need HTTP-header validation against the actual production serving path.

## Before/after build output

| Metric | Before | After |
|---|---:|---:|
| Initial JS emitted in build | About 1,263 KB across two chunks | 273.60 KB entry chunk |
| Gzip estimate for initial JS output | About 337.27 KB | 91.64 KB entry |
| Route-specific chunks | Page modules were statically imported | Page modules emitted as separate chunks |
| TypeScript + frontend build | Passed | Passed |

These are local Vite build figures, not real browser transfer measurements.
The estimated entry output decreased by approximately 78% before gzip and 73%
by the reported gzip sizes. Network transfer, cached repeat visits, and
Largest Contentful Paint were not measured.

## Verification

- Frontend build and TypeScript check passed after route splitting.
- Backend build passed.
- Backend tests passed: 6 suites, 41 tests.
- Nginx syntax checks passed for both current source configs in temporary
  containers; no production deployment occurred.
- `git diff --check` passed.
- Frontend ESLint did not run successfully: ESLint 9.39.5 could not find a
  flat `eslint.config.*`; this repository still has legacy configuration.
- No frontend test script is defined.

## Not changed

- No database schema, API response shape, or Agent heartbeat contract changed.
- No dependencies or external services were added.
- Server-side paging for software/assets/agents, indexes, query rewrites,
  connection-pool tuning, log analytics, and container runtime changes are
  deferred until they can be implemented and validated module by module.
- Static cache headers remain deferred pending verification of hashed asset
  paths and HTML/API response headers.

## Operational caveat and remaining risks

- The running local Nginx container's mounted config fails `nginx -t` at EOF,
  although the current source configs pass in clean temporary containers. The
  local container was not recreated or reloaded; its active gzip behavior is
  therefore unverified. Recreate only the local development Nginx service if
  you want it to consume the updated source config. No production service was
  modified.
- Browser route navigation, loading-state appearance, role-specific redirects,
  and actual compressed response headers were not checked visually or through
  a production preview.
- The larger local frontend image and the growing inventory/software-list
  paths remain potential scalability costs; their production impact was not
  measured.

See the [audit](./PERFORMANCE_AUDIT.md), [implementation plan](./PERFORMANCE_IMPLEMENTATION_PLAN.md),
and [monitoring guide](./PERFORMANCE_MONITORING.md) for evidence and follow-up
steps.
