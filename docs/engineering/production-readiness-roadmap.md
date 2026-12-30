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

## Verified implementation status — 2026-12-30

Phases 1–5 have implementation changes on the feature branch and are included in PR #1. The PR is open and not merged.

Latest recorded GitHub Actions run for head commit `86ec2e0542efb0bdc0213e927f18c3f137c894ef`:
- `npm ci --no-audit --no-fund`: passed.
- `npm run lint`: passed.
- Vitest: 69 test files passed; 269 tests passed.
- `npm run build -- --configuration production`: passed.

These are CI results, not proof of a successful live deployment. They do not verify external credentials, live provider access, Cloud Run service identity, Firestore IAM, or production user journeys.

## Remaining release gates

- **Firebase / Firestore runtime:** verify the configured Firebase project and Firestore database exist in the target environment; verify the Cloud Run service identity can obtain metadata credentials and has only the required Firestore permissions; verify the deployed Firestore rules and user-data isolation with emulator or live integration tests.
- **Gemini runtime:** verify the deployed `GEMINI_API_KEY` secret is valid, the configured model IDs are enabled for that key and region, and structured-output requests work against the actual Gemini Developer API. The checked-in defaults are `gemini-4-hydrogen` and `gemini-3.5-flash-lite`; model availability and account access must still be tested with the deployment's credentials.
- **Academic providers:** verify live Crossref and OpenAlex requests, provider failure handling, rate limits, and identity-conflict behavior.
- **End-to-end product quality:** test real desktop/mobile workflows, including authentication, research selection, generation, edits, exports, and Kurdish/Arabic RTL fidelity.
- **Release qualification:** complete dependency/security review, load/performance tests, deployment and secret checks, monitoring/alerting, and backup/deletion procedures.

Do not mark production readiness complete until the remaining gates have reproducible evidence. Do not merge PR #1 or deploy to production without explicit authorization and a fresh review of the PR head and CI.
