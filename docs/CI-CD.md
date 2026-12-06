# CI/CD and production operations

## Release flow

The development branch is named `devolp` in this repository.

1. Push changes to `devolp`. Backend migrations/tests, frontend type-check/build, and Nginx configuration checks run on GitHub-hosted runners.
2. Only after all three checks succeed, the `devolp` workflow runs three separate Docker jobs:
   - `Build Docker images` builds Backend, Frontend, and Nginx, then uploads one short-lived GitHub Artifact containing those exact images.
   - `Scan built Docker images` downloads and loads that Artifact, then scans each image. All image scans run so the report includes each image, even if an earlier scan fails.
   - `Push scanned Docker images` runs only if both previous jobs succeeded. It downloads the same Artifact and pushes those exact images to Docker Hub using both the immutable source commit SHA and the moving `devolp-latest` tag.

   Trivy currently fails on HIGH/CRITICAL findings that have fixes available; when any image scan fails, the push job is blocked.

   Production images refresh OS packages during the build. The Backend image installs production dependencies only and removes npm/npx after generating Prisma Client; CD runs the local Prisma executable directly for migrations. The Frontend uses the supported Node 24 image and lockfile-based installs. Re-run the workflow when Trivy's database changes, since new advisories can appear after a release was built.
3. Open a Pull Request from `devolp` into `main`. The checks run again on GitHub-hosted runners. PR code does not run on the production server and does not receive production secrets. No images are built or pushed by the `main` workflow.
4. After the PR is merged, CI checks the resulting `main` commit. Only after CI succeeds does production CD run on the self-hosted Linux runner. CD resolves the merged PR, takes its `devolp` head SHA, and pulls the three images tagged with that exact SHA—the images already built, scanned, and pushed after the development checks. It then backs up PostgreSQL, applies migrations, starts services, and checks health.

The frontend's existing ESLint 9 setup uses a legacy `.eslintrc.cjs` file, so this workflow currently relies on the TypeScript/Vite production build rather than a lint step. Migrate the ESLint config to flat config before making lint a required CI check.

The `build` / `scan` words in commit messages no longer control application-image publishing. The `newdevelop` and `main` branches run checks but do not build or push application images. Production CD expects a merged Pull Request whose head branch is exactly `devolp` and whose commit image exists in Docker Hub. Direct pushes to `main`, PRs from other branches, or missing development images stop safely before deployment.

## GitHub Actions settings

Open **Repository → Settings → Secrets and variables → Actions**.

### Repository variables

| Name | Value |
|---|---|
| `DOCKERHUB_USERNAME` | Docker Hub account or organization that owns `itam-backend`, `itam-frontend`, and `itam-nginx` |
| `PRODUCTION_IP` | Public IPv4 address of the production server; the certificate SAN and site URL use this address |
| `AGENT_SERVER_URL` | `https://<PRODUCTION_IP>:8443` |
| `AGENT_UPDATE_PUBLIC_KEY_PEM` | RSA public key PEM used by the Windows Agent to verify signed updates; public key only |
| `AGENT_SERVER_CERTIFICATE_PEM` | The current public `server.crt` PEM from the production deployment artifact; never use `server.key` |

`AGENT_SERVER_CERTIFICATE_PEM` is public certificate material. After a certificate is renewed, update this variable from the new `itam-production-server-certificate` artifact before building a new MSI. Existing Agents that trust the old self-signed certificate must be updated/reconfigured to trust the new certificate before the old one is replaced.

### Repository secrets

| Name | Value |
|---|---|
| `DOCKERHUB_PUSH_TOKEN` | Docker Hub access token with read/write access; used only by CI to push images |

Create a separate Docker Hub access token with **read-only** access for production and add it as the `DOCKERHUB_PULL_TOKEN` secret in the `production` environment below.

### Production environment secrets

Create an Actions environment named `production`, then add:

| Name | Required | Value |
|---|---:|---|
| `DOCKERHUB_PULL_TOKEN` | Yes | Docker Hub read-only token |
| `POSTGRES_USER` | Yes | Database username |
| `POSTGRES_PASSWORD` | Yes | Unique database password |
| `POSTGRES_DB` | Yes | Database name |
| `ADMIN_USERNAME` | Yes | Initial super-admin username |
| `ADMIN_PASSWORD` | Yes | Unique password, at least 12 characters |
| `EMAIL_VERIFICATION_SECRET` | Yes | Random value, at least 32 characters |
| `MAIL_HOST` | No | SMTP host; blank if email is not configured |
| `MAIL_PORT` | No | SMTP port; defaults to `587` |
| `MAIL_SECURE` | No | `true` or `false`; defaults to `false` |
| `MAIL_USER` | No | SMTP user |
| `MAIL_PASSWORD` | No | SMTP password |
| `MAIL_FROM` | No | Sender address/name |

Do not add `.env`, a Docker Hub password, a TLS private key, or the Agent signing private key to the repository. Every deployment regenerates the canonical `.env` on the production server at `~/.local/share/itam/production/.env` from the current GitHub Actions Environment secrets and repository variables, safely quotes values for Compose, percent-encodes database credentials in `DATABASE_URL`, and sets file permissions to `0600` (parent directory `0700`). All production Compose commands use this persistent file via `scripts/production-compose.sh`; it does not depend on a `.env` in the checked-out workspace. Updating a GitHub secret/variable takes effect on the next deployment; changing a GitHub secret alone does not trigger a workflow.

For the production environment, enable **Required reviewers** if available and restrict deployment branches to `main`.

## Self-hosted production runner

Install a Linux x64 GitHub Actions runner on the production server and register it with the labels `self-hosted`, `linux`, and `x64`. The runner account needs Docker and Docker Compose access, Python 3, OpenSSL, gzip, and permission to keep files in its home directory. Keep the runner patched and dedicated to this private repository. Membership in the Docker group is effectively root access.

Do not allow untrusted PR workflows to use this runner. PR checks use GitHub-hosted runners; production deployment is only triggered after a successful `main` CI run. There is intentionally no manual deploy path that can bypass CI; after fixing a failed deploy, rerun the successful CI workflow for that `main` commit to trigger CD again.

Create the three Docker Hub repositories before the first deployment. Ensure the production server can reach Docker Hub and that incoming firewall rules expose only the intended application ports (`8080` and `8443`). The production Compose file binds the backend (`3000`) and frontend (`5173`) to loopback only; Nginx is the public entry point.

The deployment uses named Docker volumes for PostgreSQL and agent releases. Keep the runner's home directory and Docker volumes persistent across runner upgrades and workflow runs.

## Windows Agent build workflow

The separate **CI/CD - Windows Agent Build** workflow runs only on pushes to `devolp` that change `agent/**` and whose latest commit message contains `agent update` (case-insensitive). For example:

```text
git commit -m "agent update: report additional device specification"
git push origin devolp
```

Changing the Agent workflow by itself, pushing other files, using another branch, or omitting `agent update` from the commit message will not run it. The Windows GitHub-hosted runner installs .NET 10, validates the public key/certificate, builds the MSI, writes a SHA-256 checksum, and uploads both as a 90-day GitHub Artifact. MSI versions are generated as `1.1.<GitHub run number>` so each qualifying build has a higher version than the existing `1.0.x` builds. It does not publish an Agent release to the application or use a signing private key.

To download the installer, open the successful workflow run and download the artifact named `ITAM-Windows-Agent-<version>-<commit>`. Verify `SHA256SUMS.txt` before distributing the MSI through the approved software deployment channel.

**Signing-key action required before enabling signed Agent updates:** `agent/agent-release-private.pem` is currently tracked in this repository. Treat that key as exposed; do not copy it into GitHub Actions. Generate a replacement key pair, put the new public key in `AGENT_UPDATE_PUBLIC_KEY_PEM` and production configuration, and store the new private key only as a protected GitHub environment secret when a future signed-release workflow needs it. Removing a tracked file alone does not remove it from Git history. Rotate the key only with a plan to update existing Agents that trust the old public key.

## TLS on an IP address

Because the service is addressed by IP and has no DNS name, the workflow creates a one-year self-signed certificate with the IP in its SAN and replaces it when it is invalid or within 24 hours of expiry. This provides encryption but does **not** make browsers trust the site automatically. Each user device/browser must trust the certificate; the Windows Agent MSI also installs the bundled certificate into the Local Computer trusted-root store.

The renewed certificate is published as the public `itam-production-server-certificate` artifact. Certificate renewal changes the certificate identity: update `AGENT_SERVER_CERTIFICATE_PEM`, rebuild the Agent MSI, and distribute the new trust certificate to managed clients. Do not copy or upload `server.key`. For automatic trust without per-device certificate distribution, use a DNS name and a publicly trusted certificate instead.

## Rollback

Before migrations, CD creates a compressed PostgreSQL dump under:

```text
~/.local/share/itam/backups/pre-deploy-<run-id>-<attempt>.sql.gz
```

After a successful deployment it stores the deployed image SHA in:

```text
~/.local/share/itam/current-image-tag
```

If a deployment fails after the previous version is known, the workflow automatically resets `IMAGE_TAG` to the last successful SHA, pulls those immutable images, and restarts the services. It does not automatically restore the database: restoring a pre-migration backup can discard writes that happened after the backup, and some schema migrations are not backward-compatible.

If image rollback does not restore service health:

1. Stop application services, but leave PostgreSQL running:

   ```bash
   ./scripts/production-compose.sh stop backend frontend nginx
   ```
2. Check the last successful SHA:

   ```bash
   cat "$HOME/.local/share/itam/current-image-tag"
   ```
3. Restore the previous SHA in `~/.local/share/itam/production/.env`, then pull and start the application images:

   ```bash
   ./scripts/production-compose.sh pull backend frontend nginx
   ./scripts/production-compose.sh up -d
   ```
4. Restore the database only if the previous application cannot use the migrated schema and an authorized operator approves the data-loss window. Stop the full stack and restore the appropriate `pre-deploy-*.sql.gz` backup before restarting. Never run `prisma db push` or reset the production database as a rollback.

Test a release on a separate staging system before production when the change includes a risky or non-backward-compatible database migration.
