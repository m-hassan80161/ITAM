# Infrastructure and Deployment

> Operational runbook detail lives in [`../SETUP.md`](../SETUP.md) and [`../CI-CD.md`](../CI-CD.md). This file is the architecture-level summary for agents.

## Docker Compose

| Aspect | Development (`docker-compose.yml`) | Production (`docker-compose.prod.yml`) |
|---|---|---|
| Postgres | `postgres:16-alpine`, healthcheck, volume `postgres_data` | `postgres:16`, named volumes (fixed names) |
| Backend | Build `backend/Dockerfile`; bind-mounts source; `prisma migrate deploy` then `start:dev` | Prebuilt `itam-backend:${IMAGE_TAG}`; `node dist/main.js` |
| Frontend | Build `frontend/Dockerfile`; Vite preview image | Prebuilt `itam-frontend:${IMAGE_TAG}`; Vite preview image |
| Nginx | `nginx:alpine` + `default.conf`; host ports 8080/8443 published on `NGINX_BIND_IP` (default `0.0.0.0` = any network) | Built `itam-nginx:${IMAGE_TAG}` + `production.conf`; public 8080/8443 on all interfaces |
| pgAdmin | Optional `--profile tools` (`dpage/pgadmin4:latest`, unpinned) | Not included |
| Secrets | Local `.env` (git-ignored) | Generated on server from GitHub production secrets via `scripts/production-compose.sh` (file 600, dir 700) |

Postgres, backend, frontend and pgAdmin bind `127.0.0.1` in both stacks; Nginx is the only published entry point. The dev Nginx proxy publishes on `NGINX_BIND_IP` (default `0.0.0.0`) so the same checkout works on any network or after a DHCP address change; set `NGINX_BIND_IP=127.0.0.1` (local-only) or a fixed LAN IP in `.env` to restrict exposure. Production publishes `8080`/`8443` on all interfaces and relies on firewall rules.

## Nginx

- TLS terminator (443, TLS 1.2+); port 80 redirects to HTTPS 8443.
- Body limits per location (after hardening): auth/config 1MB; tickets/KB 30MB; assets 12MB; generic `/api/` 5MB; MSI releases 210MB (exact location only).
- Rate limits (429): auth paths and Agent config/exit zones at 5r/m burst 5; enrollment source config also defines an exact-path per-IP limit (30r/m, burst 10) and 2 MB body cap. Deployed proxy state is **Not Verified**.
- Headers after hardening: HSTS, nosniff, `X-Frame-Options: SAMEORIGIN`, Referrer-Policy, CSP **Report-Only**; `server_tokens off`.
- Gzip only on frontend `/` location, not `/api/`.
- Both configs passed `nginx -t` in temporary containers during earlier hardening (**historical verification**). Current deployment reflection is **Not Verified**.
- **Agent enrollment throttling:** both `nginx/default.conf` and `nginx/production.conf` define `limit_req_zone $binary_remote_addr zone=agent_enroll_ip_limit:10m rate=30r/m` and an exact-match `location = /api/v1/windows-agent/enroll` with `client_max_body_size 2m`, `limit_req zone=agent_enroll_ip_limit burst=10 nodelay`, `Cache-Control: no-store` and security headers. A 2026-12-31 dev-stack probe historically returned **11×409 / 34×429** for 45 rapid requests; that does not verify the current proxy or production.

## PostgreSQL operations

- Production CD: `pg_dump | gzip` to `~/.local/share/itam/backups/pre-deploy-<run>-<attempt>.sql.gz` (600) **before** migrations; integrity checked with `gzip -t`.
- Local dumps in repo root are git-ignored; permissions tightened to 600 during hardening. Never commit them. Test restores only on non-production databases (**production restore not verified** in this pass).

## CI/CD (GitHub Actions)

| Workflow | Trigger | Behavior |
|---|---|---|
| `main.yaml` | Push to `devolp` | Backend Prisma validate+migrate (fresh PG16), build, Jest; frontend `tsc && vite build`; Nginx config test; build images → Trivy (fixable CRITICAL/HIGH fails) → push SHA + `devolp-latest` tags |
| `deploy.yaml` | PR `devolp → main` closed **and merged** | Waits for successful CI for head SHA; TLS gen/renew (IP SAN); writes prod env; pull; Postgres up; backup; migrate deploy; schema checks; start; health checks; image rollback on failure |
| `agent-build.yaml` | Push `agent/**` to `devolp` **and** message contains `agent update` | Windows/.NET 10 MSI build (`1.1.<run>`), SHA-256 sums, 90-day artifact. No release publishing, no private keys |

Constraints: PRs/direct `main` pushes do not deploy; exact-SHA CI success is required. Frontend ESLint is not a CI gate (legacy config pending flat-config migration).

## Deployment order (production)

Pull → Postgres up → healthy → backup → migrate deploy (+ one known interrupted-migration recovery) → compare the full production schema with `schema.prisma` → targeted required-schema checks → `up -d` → Nginx reload if cert renewed → health checks → record `current-image-tag`.

Backend CI applies the complete migration chain to a fresh PostgreSQL 16 database and then runs `prisma migrate diff --from-schema-datasource ... --to-schema-datamodel ... --exit-code`. This fails if the migration chain does not produce the schema described by Prisma. Production CD runs the same read-only comparison after `migrate deploy` and before starting application services; `prisma migrate status` alone only checks migration history and cannot detect a missing column when no migration records that missing change. The diff command reports differences and does not modify the database. Prisma diff covers Prisma-supported schema objects; custom SQL features outside Prisma's data model still need explicit migration tests/checks.

## Health checks

- CD currently checks `GET /api/v1/auth/registration/branches` + HTTPS frontend.
- Hardening added `GET /api/v1/health/live` and `/ready` (`SELECT 1`). CD was **not** modified to use them — available, not yet a deploy gate.

## Rollback strategy and limits

- Automatic image rollback to the previous successful SHA on failure (with health re-check).
- Database is **never auto-restored**: restoring discards post-backup writes and some migrations are incompatible. Manual restore needs operator approval + `docs/CI-CD.md` runbook (finding H-06). Therefore migrations must be backward-compatible (expand/contract).

## Development vs production

| Area | Dev | Prod |
|---|---|---|
| Backend | `start:dev`, bind-mount, dev deps, unpinned `FROM node` | `Dockerfile.prod` multi-stage, prod deps, npm removed, `node:20-slim` |
| Frontend | Vite preview image :5173 | Same image, loopback-only behind Nginx |
| TLS | Local self-signed (`scripts/setup-local-https.sh`) | CD-generated IP-SAN self-signed (trusted CA recommended) |
| Swagger | Enabled (non-production) | Disabled unless `SWAGGER_ENABLED=true` |
| CORS | `FRONTEND_ORIGIN` allowlist | Origin allowlist via env |
| Data | Local volumes | Persistent named volumes; backup before migrations |

## Device identity migration rollout (2026-12-31; current environment state Not Verified)

1. Take and verify a PostgreSQL backup before deploying (`pg_dump` custom/gzip, restricted permissions).
2. Apply `backend/prisma/migrations/20261231000000_device_identity` through the normal CD migration flow (`prisma migrate deploy`) only with explicit approval. It is additive (new enums/tables/columns/indexes + unique-BIOS backfill + idempotent `Permission` row); it performs no deletes, merges, asset-number rewrites or TrackedAsset changes.
3. Because the schema is expand-only, application image rollback remains possible; the migration is not auto-reverted (database is never auto-restored).
4. Publish the updated Windows Agent MSI after deploy. Existing Agents continue working (optional new fields, legacy payload fallback). New hardware-identity behavior requires the upgraded Agent version.
5. Rollback: revert backend/frontend images; leave additive schema in place (old code ignores it). Do **not** drop new tables/columns unless an approved manual rollback plan exists; pending Agent rows and resolution audit remain intact.

## Agent credential lifecycle & rollout migration (2026-12-31; current environment state Not Verified)

1. Backup + verification, then apply `20261231000000_device_identity`, `20261231010000_secure_agent_enrollment` and `20261231120000_agent_credential_lifecycle` in order through the normal CD flow. All three are additive.
2. Deploy backend + frontend. Existing Agents keep working: every new heartbeat/release field is optional, and older Agents simply ignore directives they do not understand.
3. Build and sign a new MSI on Windows, publish it through `/agent-updates` as a **higher** version (publishing a non-increasing version is now rejected), and pilot it on 1–3 devices.
4. Pilot checklist: public tokenless enrollment, TLS certificate/SAN/trust, the fresh-install identity-resolution conflict, same-install revoked-credential recovery, DPAPI survival across restart/reboot, ACL result, one credential rotation, one revocation, one signed update, one interrupted-update report, tray display, server-address migration and its automatic revert.
5. Rollback: revert images only; the additive columns are inert without the new backend code and are not auto-dropped. Do not roll back the Agent fleet by publishing an older MSI — publish a higher version containing the previous code.
6. Full acceptance list and open blockers: [`AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md`](./AGENT_CONNECTIVITY_AND_LIFECYCLE_FINAL_AUDIT.md).
