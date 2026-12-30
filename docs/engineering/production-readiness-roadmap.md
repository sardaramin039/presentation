# Presentation application: production-readiness roadmap

## Baseline and working rules

- Repository: `sardaramin039/presentation`
- Baseline branch: `main`
- Baseline commit reviewed: `7689df10aed24ed47479321cfcbee832218841dc`
- Implementation branch: `codex/phase-1-5-integration`
- Pull request: [#1](https://github.com/sardaramin039/presentation/pull/1)
- Work is divided into evidence-based phases. A phase is complete only after code, tests, and acceptance criteria are verified.
- Do not weaken type checking, security controls, validation, or tests to obtain a green build.
- Keep changes on the feature branch; do not push directly to `main`.

## Planned phases

1. **Identity and security** — Firebase ID-token verification, safe session restore, user isolation, server-only credentials, and security regression tests.
2. **Abuse resistance and quotas** — durable atomic quota storage, rate limiting, trusted-proxy policy, and concurrency tests.
3. **Research-provider verification** — Crossref/OpenAlex discovery, DOI/bibliographic identity checks, provider failure handling, and explicit verification semantics.
4. **Evidence-grounded generation** — bounded source context, provenance, supported-claim checks, and no invented sources or statistics.
5. **AI reliability and output contracts** — supported model candidates, bounded retries, strict output schema, semantic validation, and safe fallbacks.
6. **Persistence and multi-user isolation** — UID-scoped Firestore data, offline recovery, cloud sync, deletion handling, and account separation.
7. **PowerPoint, RTL, and PDF fidelity** — editable objects, Kurdish/Arabic/English mixed-script direction, fonts, notes, tables, charts, and target-viewer testing.
8. **Product workflow and accessibility** — desktop/mobile journeys, navigation, keyboard access, empty/error/loading states, and accessibility.
9. **Release qualification** — integration/E2E tests, dependency/security review, performance/load tests, deployment secrets, observability, backups, and release documentation.

Nine phases are a planning estimate, not a promise that the application will be production-ready after nine steps. “Perfect” is not measurable; release readiness requires explicit acceptance criteria and reproducible evidence.

## Latest verified CI status — 2026-12-30

Validated code head: `c313c1a26ea74784ac506fde21321468afa45fa1`.

GitHub Actions run `52773766824` completed successfully (run #273, pull-request event; 2026-12-30 14:48:58–14:50:26 UTC). Both jobs passed:
- Standard verification: `npm ci --no-audit --no-fund`, `npm run lint`, **75 Vitest files / 311 tests**, and `npm run build -- --configuration production`.
- Firebase emulator integration: **13 Auth/Firestore SDK checks passed** against isolated demo project `demo-presentation`, using the repository's `firestore.rules` on the emulator's `(default)` database.
- Browser E2E: **2/2 Playwright tests passed** in desktop Chromium and mobile Chromium. They assert HTTP 200, verify that the initial HTML contains the editor topic input (SSR output), and exercise the Sorani RTL topic, academic level, slide count, sample disclosure, and generation-button readiness.
- The E2E run had no Angular SSR host-rejection/CSR-fallback warning after adding an explicit SSR host allowlist.

CI uses Node 22 and Java 25 for the Firebase Emulator toolchain. Firebase CLI and Playwright are installed transiently outside the application dependency tree; `package.json` and `package-lock.json` remain unchanged. No production Firebase project, live user data, service-account credential, or Gemini API key is used by this job.

The production build still reports non-blocking CommonJS optimization warnings for `debug`, `agent-base`, `node-domexception`, `jszip`, `web-streams-polyfill`, `@grpc/grpc-js`, and `@grpc/proto-loader`.

These checks prove install, lint, automated tests, production compilation, Auth/Firestore Emulator rule behavior on the default database, and the tested browser journey only. They do **not** prove access to the live named Firestore database, deployed rules/IAM, Google OAuth popup, Gemini generation, PowerPoint/PDF viewer fidelity, or production deployment.

## Implemented work and boundaries

### Phases 1–5 — implementation present; live release verification remains

- AI write routes require Firebase ID-token verification. Test mock tokens are accepted only when `NODE_ENV === 'test'`, not when the environment variable is missing or production.
- Quotas/rate limits use durable Firestore-backed atomic updates; proxy trust is disabled unless a trusted proxy is deliberately configured.
- Crossref/OpenAlex discovery and bibliographic identity matching are implemented with bounded provider handling.
- The server discards client-supplied source-verification claims and marks incoming source metadata `unverified_on_server`. Browser-side registry matching is not backend attestation.
- Source confidence now reflects external registry match scores only; local field plausibility cannot inflate it.
- Generated output is allowlisted and bounded. Unsupported model fields/statistics are discarded; unsupported percentage claims are rejected when no verified numeric dataset is supplied.
- A visualization is not marked factual solely because a source's bibliography matched a registry: it also requires a supported claim, matching evidence mapping, and citation provenance.
- Gemini fallback and upstream error handling are bounded and avoid exposing raw provider errors or secrets.

**Important academic-integrity boundary:** registry identity verification does not prove that a source's full text supports a claim. The server does not yet independently perform live Crossref/OpenAlex checks or full-text claim verification. Do not present client verification as server attestation.

### Phase 6 — code integration substantially improved; production verification incomplete

- Academic projects use UID-scoped Firestore save/load/delete and account-scoped local caches.
- Presentation history is now connected to Firestore save/load, with debounced and deduplicated writes, local draft fallback, and merge by update timestamp.
- Themes, export themes, transition style, annotations, verified-reference metadata, and executive summaries are persisted with presentations.
- Per-user sync status is surfaced in the UI. Account switching cancels queued writes for the previous user.
- Firestore deletion tombstones propagate presentation deletions on the next app/history load. Transactional saves refuse tombstoned IDs and reject writes with older client update timestamps, preventing stale autosaves from recreating or overwriting newer cloud data.
- Local storage remains the offline fallback.

**Known persistence limitations:**
- Conflict resolution uses client-generated timestamps; stale older writes are rejected, but device clock skew can also reject a legitimate edit. It is not real-time collaborative editing.
- Deletion markers are read during history restore; an already-open second device does not receive an immediate live deletion event.
- Firestore documents are capped below 1 MiB (application guard: 800,000 bytes). Decks containing large base64 images may fail cloud sync; the local draft remains available.
- Browser `localStorage` is plaintext at rest. `SecureStorageUtils` is not yet integrated into the actual workspace persistence path; do not claim local project content is encrypted.
- Cloud Run identity, Firestore IAM, deployed rules, and real multi-device behavior have not been verified in the target production environment.

### Phase 7 — code-level RTL/LTR improvements; viewer qualification incomplete

- PPTX text direction is inferred per paragraph and table cell from its actual script: Kurdish/Arabic text is RTL; English-only text remains LTR.
- PPTX theme and table font handling use `Noto Sans Arabic` for mixed-script support.
- Export model validation preserves editable text/table objects and per-text direction.

**Known export limitations:**
- PPTX fonts are referenced, not embedded. Recipients need Noto Sans Arabic installed (or PowerPoint may substitute another font).
- Real PowerPoint/LibreOffice rendering, mobile viewer fidelity, and selectable/searchable PDF output have not been qualified end-to-end.

### Phase 10 — Firebase emulator integration and browser E2E

- Added an emulator-only Firebase CLI configuration. It loads the repository's existing `firestore.rules` and starts isolated Authentication and Cloud Firestore emulators under the `demo-presentation` demo project. No production Firebase project, billing account, service-account credential, or live user data is used by this workflow.
- Added integration checks using the Firebase Web SDK against the real Auth and Firestore emulator processes. The checks cover verified/unverified accounts, owner profile access, owner presentation create/read/list/delete, cross-user read/write denial, protected role and billing fields, immutable creation timestamps, workspace ownership, and deletion-marker isolation.
- Added Playwright browser smoke/E2E coverage on desktop and mobile Chromium for the editor's Sorani RTL shell, topic input, academic-level selection, slide-count control, sample-topic disclosure, and generate-button readiness.
- The browser workflow uses a temporary `demo-presentation` client configuration and stubs only the read-only quota HTTP response. It does not call Gemini or claim that presentation generation, OAuth sign-in, export, or production deployment has been end-to-end qualified.
- Verification tools are installed transiently in CI with pinned versions; `package.json` and `package-lock.json` remain unchanged.

**Critical named-database limitation:** the application config targets a named Firestore database, while the current Firestore Emulator does not fully enforce configured rules on implicitly-created named databases (those can run with open rules). To avoid a false green security result, rule tests target the emulator's `(default)` database, loading the same `firestore.rules` source. This validates rule logic but does **not** prove the deployed named-database rules, its indexes, Cloud Run IAM, or production network access. A staging Firebase project with the same named database is still required for that release gate. See the [Firebase Emulator Firestore limitations](https://firebase.google.com/docs/emulator-suite/connect_firestore).

**Verified status — 2026-12-30:** GitHub Actions run `52773766824` completed successfully on head `c313c1a26ea74784ac506fde21321468afa45fa1`. All 13 Auth/Firestore Emulator integration checks and both desktop/mobile Playwright browser tests passed. The E2E tests verify a 200 response and server-rendered editor markup, not only client-side rendering. ESLint, all 75 Vitest files / 311 tests, and the production build also passed.

The test environment deliberately uses a demo Firebase project and the emulator's `(default)` database. This is not a live-project or deployed named-database test. The browser E2E stubs the read-only quota response and does not invoke the real Google OAuth popup, Gemini, actual presentation generation, or export workflows.

## Remaining production release gates

- **Firebase / Firestore:** deploy and test the exact rules with the Firestore emulator or isolated production-like project; verify Cloud Run metadata identity and least-privilege IAM; test multi-device conflicts, deletion, offline recovery, and backup/restore.
- **Gemini:** verify deployed API secrets, model entitlement/region access, structured-output calls, timeouts, and failure behavior using deployment credentials.
- **Academic evidence:** add server-side registry verification and full-text claim-to-evidence checks, or continue to label incoming sources unverified.
- **Persistence security:** decide whether local encryption is required and, if so, integrate it into real local project/history storage; test key lifecycle and recovery.
- **End-to-end quality:** test authentication, research selection, generation/refinement, PowerPoint export, Kurdish/Arabic/English direction, and PDF output in real desktop/mobile browsers and office viewers.
- **Release operations:** complete dependency/security review, performance/load tests, monitoring/alerting, deployment/secret checks, backups, and deletion procedures.

Do not mark production readiness complete until these gates have reproducible evidence. PR #1 remains open and unmerged. Do not merge it or deploy to production without explicit authorization and a fresh review of the PR head and CI.
