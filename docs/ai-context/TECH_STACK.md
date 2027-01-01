# Tech Stack (verified versions)

Source of truth: `backend/package.json`, `frontend/package.json`, `agent/**/*.csproj`, Dockerfiles, and `backend/prisma/schema.prisma`. Ranges below are the manifest ranges, not resolved lockfile pins.

## Backend (`backend/`)

| Technology | Manifest version | Notes |
|---|---|---|
| Node runtime target | 20 (CI/Dockerfiles: `node:20-slim` prod; dev image `FROM node`) | Dev Dockerfile base is unpinned — see KNOWN_ISSUES. |
| NestJS (`@nestjs/common/core/platform-express`) | `^10.4.22` | Express underneath |
| `@nestjs/config` | `^4.0.4` | Global config |
| `@nestjs/swagger` | `^7.4.0` | Docs at `/api/docs` when enabled |
| Prisma (`prisma` / `@prisma/client`) | `^5.22.0` / `^5.19.0` | PostgreSQL, `pg_trgm` extension |
| `class-validator` / `class-transformer` | `^0.14.1` / `^0.5.1` | DTO validation + whitelist pipe |
| `nodemailer` | `^10.6.1` | SMTP for registration/reset codes |
| `rxjs` | `^7.8.1` | Nest dependency |
| `semver` | `^7.6.3` | Version handling |
| `ssh2` | `^1.17.0` | Present in manifest; purpose **not verified** in this documentation pass — inspect before reuse/removal |
| Jest + ts-jest | `^30.5.2` / `^29.4.14` | Config: `backend/jest.config.js` (ts-jest, node env) |
| TypeScript | `^5.5.4` | Backend `strictNullChecks: true`, `noImplicitAny: false` |

Scripts: `build` (`nest build`), `start` (`node dist/main.js`), `start:dev` (`prisma generate && nest start --watch`), `test` (`jest`), `prisma:generate|migrate|studio`.

## Frontend (`frontend/`)

| Technology | Manifest version | Notes |
|---|---|---|
| React / ReactDOM | `^18.3.1` | |
| TypeScript | `^5.5.4` | `strict: true` |
| Vite + `@vitejs/plugin-react` | `^7.3.8` / `^5.2.0` | Build = `tsc && vite build` |
| React Router | `react-router-dom ^7.18.7` | |
| TailwindCSS | `^3.4.7` (+ PostCSS/Autoprefixer) | Arabic RTL, logical properties |
| Radix UI (dialog, dropdown-menu, select, tabs, toast) | `^1.1.2`–`^2.1.2` | Only primitives; no extra UI kit (repo rule) |
| Axios | `^1.7.7` | `withCredentials: true` |
| Recharts | `^3.11.3` | Analytics charts (lazy route chunks) |
| `@zxing/browser` | `^0.2.1` | Camera barcode scanning |
| `jsbarcode` | `^3.12.3` | Code 128 labels |
| `lucide-react` | `^0.408.0` | Icons |
| `clsx`, `tailwind-merge`, `class-variance-authority` | `^2.1.1`, `^2.4.0`, `^0.7.0` | Class utilities |
| ESLint | `^9.9.1` (+ react-hooks/refresh plugins) | ESLint 9.39.5 with legacy `frontend/.eslintrc.cjs`; no flat config. `npm run lint` currently fails because ESLint cannot find `eslint.config.*`; lint is not a CI gate. |

Scripts: `dev`, `build`, `preview`, `lint`. There is no frontend test script. Four pure-helper tests exist under `frontend/tests/*.test.ts` and run with `cd frontend && node --test tests/*.test.ts`; CI does not execute them. No DOM/component testing framework is configured.

## Database

- PostgreSQL 16 (`postgres:16-alpine` dev, `postgres:16` prod).
- Prisma schema: `backend/prisma/schema.prisma` (`pg_trgm` extension enabled). Model/enum and migration-directory counts are volatile source-tree measurements; see [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md) for dated counts and reproducible commands.
- `backend/prisma/migrations/` contains source migration directories; this is not evidence that any environment has applied them.

## Windows Agent (`agent/`)

| Component | Technology | Verified detail |
|---|---|---|
| Service | .NET Worker (`Microsoft.NET.Sdk.Worker`) | `net10.0-windows`; default `AgentVersion` 1.0.2 in csproj |
| Tray | WinForms (`Microsoft.NET.Sdk`, `WinExe`) | `net10.0-windows`, `UseWindowsForms` |
| Packages (service) | `Microsoft.Extensions.Http` 10.0.0, `Microsoft.Extensions.Hosting.WindowsServices` 10.0.0, `System.Management` 10.0.0, `System.Security.Cryptography.ProtectedData` 10.0.0 | Exact versions in csproj |
| Packages (tray) | `System.Diagnostics.EventLog` 10.0.0, `System.ServiceProcess.ServiceController` 10.0.0 | Exact versions in csproj |
| Installer | WiX (`ITAM.WindowsAgent.Installer/Package.wxs`) | x64 MSI; service account `LocalSystem` |

## Infrastructure

- Docker Compose (dev + prod files), Nginx (`nginx:alpine` base; images built from `nginx/Dockerfile`), pgAdmin 4 (optional dev profile, `latest` tag — unpinned).
- GitHub Actions: `main.yaml` (CI/build/scan/publish), `deploy.yaml` (production CD on self-hosted runner), `agent-build.yaml` (Windows MSI build).
- Trivy image scanning in CI (`aquasecurity/trivy-action@v0.36.0`, fails on fixable CRITICAL/HIGH).
