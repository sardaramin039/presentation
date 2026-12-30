# Presentation application: production-readiness roadmap

## Baseline and working rules

- Repository: `sardaramin039/presentation`
- Baseline branch: `main`
- Baseline commit reviewed: `7689df10aed24ed47479321cfcbee832218841dc`
- The work is divided into evidence-based phases. A phase is complete only after its code changes, tests, and acceptance criteria are verified.
- No phase should weaken type checking, security controls, validation, or existing tests to obtain a green build.
- Changes should be made on a dedicated branch and proposed through a pull request; do not push directly to `main`.

## Planned phases

1. **Identity and security baseline** — require a verified Firebase ID token for AI API operations, preserve the explicitly read-only anonymous quota lookup, restore persisted Firebase sessions independently of the short-lived Google OAuth token, remove the legacy local profile/token cache, add regression tests, and introduce CI checks.
2. **Abuse resistance and quota correctness** — replace process-local quota accounting with a durable atomic store, define trusted-proxy handling, add request/model cost limits, and prove concurrency and reset behavior.
3. **Research-provider verification** — integrate real academic metadata providers, validate DOI/ISBN against provider records, handle provider outages and rate limits, and distinguish format checks from external verification.
4. **Evidence-grounded generation** — connect selected research sources to generation, refinement, summaries, and Q&A; preserve source provenance and attach claim-level evidence; never label unverified metadata as verified.
5. **AI reliability and output contracts** — verify supported model identifiers, enforce schema and semantic validation, bound retries/timeouts, make fallback behavior explicit, and test malformed or adversarial model outputs.
6. **Persistence and multi-user isolation** — verify Firestore rules and server authorization, implement durable project sync and recovery, isolate user data, and document backup/deletion behavior.
7. **PowerPoint, RTL, and PDF fidelity** — validate Kurdish/Arabic mixed-script layout, fonts, object editability, notes, tables, charts, and selectable/searchable PDF text across target office viewers.
8. **Product workflow and accessibility** — exercise complete desktop/mobile journeys, navigation and menus, keyboard operation, empty/error/loading states, import/export, and accessibility.
9. **Release qualification** — complete unit/integration/end-to-end tests, dependency and security review, performance/load tests, deployment/secrets checks, observability, and release documentation.

Nine phases are the current planning estimate, not a promise that the work is finished after nine steps. New phases may be added if verification finds further defects. “Perfect” is not a measurable engineering state; the release target should instead be a published set of acceptance criteria with no unresolved critical/high security issues and reproducible passing checks.

## Phase 1 scope and acceptance criteria

- API requests are denied by default when no valid Firebase ID token is supplied.
- Only `GET /api/ai/quota` and the legacy `GET /api/quota` read-only snapshots may be requested anonymously.
- An invalid or expired bearer token is rejected and does not reach an AI handler.
- A restored Firebase user remains authenticated after a page reload even if no Google OAuth access token is cached. The OAuth token remains separate from the Firebase ID token.
- The legacy encrypted local profile cache is no longer treated as an authentication source and is removed; Firebase Auth owns session persistence.
- Automated tests cover all of the above behaviors.
- CI runs `npm ci`, lint, the Vitest suite, and a production build without changing package manifests or lockfiles.

## Execution status

Phase 1 and Phase 2 changes are prepared locally as a combined patch against the baseline commit. They have not been pushed to GitHub: the connected GitHub App installation currently includes only `sardaramin039/-`, not `sardaramin039/presentation`, so branch creation is rejected with HTTP 403 (`Resource not accessible by integration`). Local dependency installation timed out. Focused TypeScript checks and isolated runtime/Firestore-transaction simulations passed, but the complete Vitest suite, Angular lint, production build, and live Cloud Run/Firestore IAM verification remain outstanding. The GitHub App must be configured to include this repository before a branch/commit/PR can be created.

