# Phase 2 — Durable quota and AI abuse resistance

## Scope

Phase 2 replaces process-local quota state with a Firestore-backed store and applies shared limits to every AI write route. It does not change `package.json` or `package-lock.json`.

## Quota policy

- Presentation generation remains capped at 5 successful reservations per user per UTC day.
- AI write operations share a 40-unit daily budget. The units are internal request weights, not dollar prices or provider token counts.
- Requests share a 10-unit per-minute limit per user. `generate-presentation` and `generate-image` cost 2 units; `refine-slide`, `generate-summary`, and `generate-audience-qa` cost 1 unit each.
- The public, read-only quota endpoint is also protected by the 10-unit per-minute limit. Quota reads do not consume the daily AI-write budget.
- A verified Firebase UID is the subject for authenticated requests. Anonymous quota reads use Express `req.ip`; `X-Forwarded-For` is not trusted. Express proxy trust is explicitly disabled until a specific trusted proxy range is configured.

These are conservative application-level request budgets. They are not a claim about exact Gemini billing; provider token accounting and per-model cost attribution remain a later hardening task.

## Durable storage and atomicity

- Records are stored at `serverQuota/{sha256(subject)}` in the Firebase project's configured Firestore database.
- Raw UIDs, email addresses, and IP addresses are not used as document IDs.
- Updates use Firestore REST read-write transactions with update-time/existence preconditions and up to five retries on transaction conflicts.
- The server obtains a short-lived access token from the Cloud Run metadata server. `GOOGLE_CLOUD_ACCESS_TOKEN` is supported only as a server-side, short-lived local test/development override; it must never be exposed to a browser.
- The Cloud Run service identity needs Firestore data access (for example, the `roles/datastore.user` role) on the configured project/database. Firestore Security Rules remain default-deny for clients; server requests are authorized through Google Cloud IAM.
- A manually supplied `GOOGLE_CLOUD_ACCESS_TOKEN` is accepted only outside production. In production, the service must use the Cloud Run metadata identity.
- If metadata credentials or Firestore are unavailable, quota enforcement fails closed with HTTP 503. There is no in-memory fallback that would reset on restart or diverge across instances.

## Regression coverage added

- A Firestore REST adapter test simulates transactions, compare-and-set conflicts, concurrent quota reservations, and persistent rate counters.
- Existing security integration coverage checks the daily presentation cap, refunds, shared per-minute limits across endpoints, weighted image calls, and the daily AI-operation budget.
- The authentication middleware checks that an authenticated quota read preserves the verified UID while an anonymous read remains read-only.

## Verification status

The initial implementation also passed focused TypeScript checks and local runtime/transaction simulations. The current branch has subsequently passed the repository's full GitHub Actions CI run: `npm ci --no-audit --no-fund`, `npm run lint`, all 269 Vitest tests across 69 test files, and the Angular production build.

This CI result verifies build and automated tests only. It does **not** verify that the deployed Cloud Run service identity can obtain metadata credentials or that it has the required Firestore IAM permissions. A live Firestore/Cloud Run IAM test and production multi-instance behavior remain release gates.

## Remaining verification

- Verify the deployed service identity and least-privilege Firestore IAM permissions.
- Run integration tests against a Firestore emulator or isolated test database, including transaction contention and multiple server instances.
- Confirm proxy identity behavior for anonymous quota reads in the actual hosting environment before enabling any trusted proxy configuration.
- Add provider token/cost attribution if request-weight budgets are insufficient for the intended billing model.
## Named Firestore database release gate

The application Firebase configuration selects a named database rather than the default database. The Firebase Emulator Suite currently does not emulate multiple Firestore databases in one emulator instance; its startup log explicitly warns that multiple databases are unsupported. Therefore the CI Auth/Firestore integration test intentionally targets the default database with the checked-in deny-by-default rules. It verifies the rules logic in the supported emulator mode, but it does **not** prove that the application's named production database has those rules deployed.

Before production release, an operator must independently verify that:
- The named database ID configured for the application exists in the intended Firebase project.
- The checked-in firestore.rules (or an audited equivalent) is deployed to that exact named database, not only to the default database.
- Server-side quota access is scoped to the same named database and the Cloud Run service identity has only the required IAM permissions.
- A staging/live integration test confirms owner access, cross-user denial, unverified-user denial, and protected billing/quota fields against the named database.

Do not interpret a green emulator workflow as evidence that these production checks passed.