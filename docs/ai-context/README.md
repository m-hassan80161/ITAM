# ITAM AI Knowledge Base

This directory is the permanent, agent-oriented knowledge base for the ITAM Platform. It complements—not replaces—the operational setup guides in the parent `docs/` directory.

## How to use it

Start with [`AGENTS.md`](../../AGENTS.md) and [`AI_COLLABORATION_GUIDE.md`](./AI_COLLABORATION_GUIDE.md), then read the document relevant to the task:

| File | Purpose |
|---|---|
| [`AI_COLLABORATION_GUIDE.md`](./AI_COLLABORATION_GUIDE.md) | Unified workflow for every AI assistant (Cline, GitHub Copilot, future): mandatory reading, 9-phase task lifecycle, sequential collaboration rules, handover protocol, safety rules, Copilot onboarding, validation commands |
| [`AI_TASK_HANDOVER_TEMPLATE.md`](./AI_TASK_HANDOVER_TEMPLATE.md) | Mandatory 17-field handover template used when a task completes, stops midway, hits a blocker, or passes to another assistant |
| [`LATEST_HANDOVER.md`](./LATEST_HANDOVER.md) | Living handoff between agents: current state, uncommitted changes, open tasks, actual test results, next step |
| [`PROJECT_OVERVIEW.md`](./PROJECT_OVERVIEW.md) | Product purpose, users, features, and current status |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | Short entry point to the canonical runtime architecture in `docs/ARCHITECTURE.md` |
| [`TECH_STACK.md`](./TECH_STACK.md) | Verified technologies and dependency versions from lockfile-backed manifests |
| [`MODULES.md`](./MODULES.md) | Backend/frontend module map, responsibilities, endpoint groups, and status |
| [`DATABASE.md`](./DATABASE.md) | Prisma schema, models, relationships, indexes, migrations, and storage constraints |
| [`AUTHORIZATION_AND_RBAC.md`](./AUTHORIZATION_AND_RBAC.md) | Roles, guards, decorators, service-level authorization, and testing gaps |
| [`WINDOWS_AGENT.md`](./WINDOWS_AGENT.md) | Windows Service, tray app, inventory collection, enrollment, updates, MSI, and signing |
| [`AGENT_UPDATE_STALLED_LIFECYCLE_INVESTIGATION.md`](./AGENT_UPDATE_STALLED_LIFECYCLE_INVESTIGATION.md) | Source-backed investigation of the Agent update lifecycle, target-version mismatch, audit-event coverage, signing compatibility limits, and production evidence still required |
| [`AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md`](./AUTOMATIC_AGENT_ENROLLMENT_DESIGN.md) | Tokenless enrollment: architecture, trust model, identity rules, credential lifecycle, abuse protection and residual risks |
| [`AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md`](./AUTOMATIC_AGENT_ENROLLMENT_IMPLEMENTATION_REPORT.md) | What was changed/removed for automatic enrollment, migration status, tests executed and not executed |
| [`AGENT_SERVICE_PROTECTION_DESIGN.md`](./AGENT_SERVICE_PROTECTION_DESIGN.md) | Service DACL (exact SDDL), recovery, file/registry ACLs, pipes, maintenance-password limits |
| [`AGENT_SERVICE_PROTECTION_TEST_REPORT.md`](./AGENT_SERVICE_PROTECTION_TEST_REPORT.md) | Which protection checks ran (static only) and the mandatory real-Windows test matrix |
| [`SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md`](./SOFTWARE_COMPLIANCE_IMPLEMENTATION_REPORT.md) | Software Compliance Management: architecture, schema/migration, API, status rules, version comparison, RBAC, Agent compatibility, test results, limitations |
| [`HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md`](./HARDWARE_INVENTORY_XLSX_REPORT_IMPLEMENTATION.md) | Hardware Inventory Excel report: XLSX writer, seven-column contract, physical-storage-only rules, RBAC/filters, worksheet/print layout, test results and limitations |
| [`SOFTWARE_COMPLIANCE_DIALOG_BROWSER_VERIFICATION.md`](./SOFTWARE_COMPLIANCE_DIALOG_BROWSER_VERIFICATION.md) | Real-browser (Chrome/CDP) acceptance run of the software policy dialog: typing, selects, aliases, create/edit/save/reload, StrictMode, console and network findings, verdict |
| [`REPOSITORY_CLEANUP_REPORT.md`](./REPOSITORY_CLEANUP_REPORT.md) | Obsolete enrollment code deleted, DB objects deliberately retained, cleanup verification |
| [`FINAL_SECURITY_VALIDATION_REPORT.md`](./FINAL_SECURITY_VALIDATION_REPORT.md) | Requirement→evidence matrix, live probes, remaining vulnerabilities and the production-readiness verdict |
| [`INFRASTRUCTURE_AND_DEPLOYMENT.md`](./INFRASTRUCTURE_AND_DEPLOYMENT.md) | Docker, Nginx, PostgreSQL, CI/CD, backup, health checks, and rollback |
| [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) | Audit findings with evidence, severity, impact, remediation, tests, and current status |
| [`COMPREHENSIVE_SECURITY_AUDIT.md`](./COMPREHENSIVE_SECURITY_AUDIT.md) | Full-repository audit (backend, Agent, Agent↔Server channel, frontend, infra, secrets) with `SA-*` findings, live evidence and rejected false positives |
| [`SECURITY_REMEDIATION_PLAN.md`](./SECURITY_REMEDIATION_PLAN.md) | Prioritized, sequenced remediation with approval gates and acceptance criteria |
| [`DOCUMENTATION_CONSISTENCY_AUDIT.md`](./DOCUMENTATION_CONSISTENCY_AUDIT.md) | Original documentation findings DCA-01…DCA-08; preserved as audit evidence |
| [`DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md`](./DOCUMENTATION_REMEDIATION_AND_VERIFICATION_REPORT.md) | Current source-backed remediation decisions, exact validation results, environment gaps, and reproducible source-tree counts |
| [`PHYSICAL_STORAGE_REMEDIATION_REPORT.md`](./PHYSICAL_STORAGE_REMEDIATION_REPORT.md) | Physical storage integrity and branch-scope remediation, regression evidence, migration impact, business approval gates, and unverified hardware/runtime risks |
| [`PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md`](./PHYSICAL_STORAGE_DUPLICATION_AND_AGENT_UPDATE_IMPLEMENTATION.md) | Follow-up fix for duplicate storage inventory, strict Windows UniqueId correlation, volume association consistency, and staggered automatic Agent update checks |
| [`DEAD_CODE_AND_CLEANUP_REPORT.md`](./DEAD_CODE_AND_CLEANUP_REPORT.md) | Unused files/exports/CSS/dependencies, what was removed, and what must be kept |
| [`UI_UX_CLEANUP_REPORT.md`](./UI_UX_CLEANUP_REPORT.md) | UI/UX consistency audit, cleanup performed, and reported UI debt (UI-01…UI-05) |
| [`PERFORMANCE.md`](./PERFORMANCE.md) | Performance architecture, bottlenecks, pagination, and optimization strategy |
| [`KNOWN_ISSUES.md`](./KNOWN_ISSUES.md) | Bugs, technical debt, limitations, and unresolved risks |
| [`ROADMAP.md`](./ROADMAP.md) | Sequenced stabilization and improvement phases with acceptance criteria |
| [`DEVELOPMENT_GUIDELINES.md`](./DEVELOPMENT_GUIDELINES.md) | Mandatory rules for future AI coding agents |
| [`DECISIONS.md`](./DECISIONS.md) | Architectural and technical decision log |

## Existing operational documentation

These files remain authoritative for step-by-step setup and operations:

- [`../SETUP.md`](../SETUP.md) — local setup, email registration, Agent deployment, cPanel registry, migrations, backups, and troubleshooting.
- [`../CI-CD.md`](../CI-CD.md) — GitHub Actions flow, production environment, self-hosted runner, TLS, Agent build workflow, and rollback.
- [`../ARCHITECTURE.md`](../ARCHITECTURE.md) — concise runtime architecture and retired-integration policy.
- [`../PERFORMANCE_AUDIT.md`](../PERFORMANCE_AUDIT.md) — earlier measured performance audit.
- [`../PERFORMANCE_OPTIMIZATION_REPORT.md`](../PERFORMANCE_OPTIMIZATION_REPORT.md) — route-splitting and compression work already applied.
- [`../PERFORMANCE_IMPLEMENTATION_PLAN.md`](../PERFORMANCE_IMPLEMENTATION_PLAN.md) — prioritized performance follow-ups.
- [`../PERFORMANCE_MONITORING.md`](../PERFORMANCE_MONITORING.md) — measurement targets and procedure.
- [`../../README.md`](../../README.md) — product quick start and main endpoints.
- [`../../.github/copilot-instructions.md`](../../.github/copilot-instructions.md) — mandatory UI and performance rules for coding agents.

## Evidence rule

Statements in this knowledge base are labeled by confidence:

- **Verified**: directly observed in source, manifests, configuration, Git metadata, or a runtime check performed during the audit/documentation task.
- **Documented**: stated in existing repository documentation but not independently re-tested in this task.
- **Not verified**: unknown, environment-specific, production-specific, or requiring live data/credentials/devices to confirm.

Do not upgrade a finding to “fixed” unless the fix was inspected in current source and, where relevant, exercised by a test or runtime check.
