# Architecture reference

[`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) is the **canonical runtime architecture** for the ITAM platform. It
documents the current source-defined tiers, backend module inventory, authentication, authorization, Agent trust
boundary, data flows, and deployment topology.

Use the module-specific references for implementation detail:

- [`MODULES.md`](./MODULES.md) — module responsibilities and endpoint groups.
- [`AUTHORIZATION_AND_RBAC.md`](./AUTHORIZATION_AND_RBAC.md) — guards, permissions, and service-level scope.
- [`DATABASE.md`](./DATABASE.md) — Prisma models and migrations.
- [`WINDOWS_AGENT.md`](./WINDOWS_AGENT.md) — Agent enrollment, credentials, update signing, and MSI.
- [`INFRASTRUCTURE_AND_DEPLOYMENT.md`](./INFRASTRUCTURE_AND_DEPLOYMENT.md) — Docker, Nginx, and deployment runbooks.

This file is intentionally an entry point, not a second architecture specification. Dated historical implementation
reports may describe earlier states; they are not current operational instructions unless explicitly identified as
current and verified.
