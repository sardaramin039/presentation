# Presentation application: production-readiness roadmap

## Baseline and working rules

- Repository: `sardaramin039/presentation`
- Baseline branch: `main`
- Baseline commit reviewed: `7689df10aed24ed47479321cfcbee832218841dc`
- Current implementation branch: `codex/phase-1-5-integration`
- Pull request: [#1](https://github.com/sardaramin039/presentation/pull/1)
- Work is divided into evidence-based phases. A phase is complete only after its code changes, tests, and acceptance criteria are verified.
- No phase should weaken type checking, security controls, validation, or existing tests to obtain a green build.
- Changes are made on a dedicated branch and proposed through a pull request; do not push directly to `main`.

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

## Verified CI status — 2026-12-30

Validated feature-branch head: `61dc3d78fc2788f8a2139c57115f9d04b2a9f312`.

Latest GitHub Actions run (`52745307467`) completed successfully:
- `npm ci --no-audit --no-fund`: passed.
- `npm run lint`: passed.
- Vitest: **72 test files passed; 291 tests passed**.
- `npm run build -- --configuration production`: passed.

These checks verify install, lint, automated tests, and Angular production compilation. They are not proof of a successful deployment or live runtime integrations.

## Implemented work and current boundaries

### Phases 1–5

Implementation changes are present on the feature branch and included in PR #1: Firebase ID-token gates, persistent Firestore-backed quota/rate limits, Crossref/OpenAlex client-side discovery and metadata identity checks, bounded source-aware generation, output validation, safer AI error handling, and bounded Gemini fallback.

**Source-verification boundary:** metadata may be compared with Crossref/OpenAlex by the client, but a browser can forge its own verification status. The server now discards client-supplied verification claims and marks incoming source metadata `unverified_on_server`. It does not yet perform its own live Crossref/OpenAlex verification. Therefore no client-supplied `verified` state should be treated as backend attestation or proof that a work supports a scientific claim.

### Phase 6 — partially implemented, not release-complete

- Academic projects now have UID-scoped local storage and Firestore save/load/delete paths under each user's private subcollection.
- Firestore rules include owner-scoped academic project validation and verified-email write checks.
- Account switching reloads the corresponding project/history/cache scope; user A's local project cache is not migrated into user B's account.
- Project sync exposes local/loading/syncing/synced/error states and a retry operation.
- Legacy unscoped project data is retained for guest mode only.
- Known limitation: browser `localStorage` project data is still plaintext at rest. `SecureStorageUtils` now requires a caller-provided secret and derives an AES-256-GCM key with PBKDF2, but this utility is not yet wired into the workspace persistence path. Do not claim that local project content is encrypted.
- Known limitation: Cloud Firestore IAM, Cloud Run metadata identity, deployed rules, cross-device live sync, and backup/deletion recovery have not been verified against the target production environment.

### Security and output hardening added during the deeper review

- Firebase ID-token timestamp claims and signing-key rotation handling were strengthened.
- Raw upstream AI error text and Firestore PII are no longer copied into user-facing API errors/logs by the changed handlers.
- Slide-refinement input/output has dedicated prompt-injection containment and a strict response allowlist.
- SVG output is filtered through a restricted static SVG tag/attribute allowlist; SVG text nodes are escaped and preserved.
- Generated slide output is allowlisted and bounded; unsupported model fields are discarded.
- The production-readiness audit no longer fabricates PASS results for live auth, cryptography, source evidence, rate-limit infrastructure, E2E, or real PowerPoint/RTL viewer checks. Those are reported as `BLOCKED_NOT_VERIFIED` until evidence exists.

## Remaining production release gates

- **Firebase / Firestore runtime:** verify the configured Firebase project/database exist in the target environment; verify the Cloud Run service identity can obtain metadata credentials and has least-privilege Firestore permissions; deploy/test Firestore rules with the emulator or an isolated live test database.
- **Gemini runtime:** verify the deployed `GEMINI_API_KEY` secret, account/model entitlement, regional access, and structured-output requests using the deployment credentials.
- **Academic providers:** perform server-side Crossref/OpenAlex verification or keep incoming sources unverified; test provider outages/rate limits and distinguish bibliographic identity from claim-level full-text support.
- **Persistence:** connect secure local-storage strategy to actual app data if client-side encryption is required; test offline edits, multi-device conflicts, deletion, recovery, and account separation.
- **End-to-end product quality:** test desktop/mobile workflows, authentication, source selection, generation/refinement, exports, and Kurdish/Arabic mixed-script RTL in target browsers and real PowerPoint/PDF viewers.
- **Release qualification:** complete dependency/security review, load/performance tests, deployment/secrets checks, monitoring/alerting, backups, and deletion procedures.

Do not mark production readiness complete until the remaining gates have reproducible evidence. PR #1 remains open and unmerged. Do not merge it or deploy to production without explicit authorization and a fresh review of the PR head and CI.
