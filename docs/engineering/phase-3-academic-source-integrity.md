# Phase 3 — Academic Source Discovery and Registry Verification

## Scope

This phase connects the existing source-discovery workflow to two public scholarly metadata registries:

- Crossref REST API for DOI and bibliographic metadata.
- OpenAlex Works API for scholarly-work metadata and a second registry check.

The search UI uses Crossref first and calls OpenAlex only if Crossref fails or returns no matching records. Search results are initially unverified; a result is checked when the user adds it to a project. Manually entered sources remain unverified until the user runs the registry check. A complete Crossref identity match short-circuits verification, avoiding an unnecessary second registry request.

## Verification semantics

The status describes **bibliographic identity in an external metadata registry**, not the scientific truth of the work or whether its full text supports a claim.

- `verified`: a registry record was found and the supplied metadata matches the registry on title (including word order), supplied DOI, first-author surname, the full ordered author-surname list, and publication year.
- `partially_verified`: a likely registry record exists but one or more identity fields are missing or incomplete, or the metadata is not an exact match.
- `rejected`: a supplied DOI resolves to a different DOI/title, the title is substantially different, or the first author conflicts.
- `unverified`: no registry record could be confirmed, no provider is configured, or a provider request failed. A syntactically valid DOI/ISBN/URL is not proof that a record exists.

A citation can still be bibliographically valid while a scientific claim is unsupported. Claim-to-evidence review and full-text assessment remain separate requirements.

## Safety and resilience

- Providers are registered through Angular dependency injection; no fake or sample provider is installed as a real registry. Crossref is the primary provider and OpenAlex is a fallback, deliberately reducing unauthenticated API usage.
- Registry calls use a six-hour in-memory metadata cache.
- Crossref DOI resolution uses the documented DOI-specific work endpoint (`/works/doi/{doi}`) and URL-encodes the DOI path value. Requests are serialized with at least 1.1 seconds between calls. The public pool currently permits one query/filter request per second and one concurrent request; DOI lookups have a separate higher allowance. The implementation intentionally stays within the more restrictive query limit.
- OpenAlex requests are serialized with a minimum 150 ms interval per provider instance and retry one `429`/`503` response using `Retry-After` when supplied. The current UI only requests the first search page; it does not yet expose OpenAlex cursor pagination.
- Both providers retry one transient `429`/`503` response and bound response time.
- The UI warns that registry search is not full-text verification. Registry outages do not upgrade a source; the status remains unverified.
- Visualization plans without explicit verified source/evidence links are unverified. Citation and academic-integrity gates no longer return PASS solely because a visualization was generated.

## External service limits

Crossref does not require an API key. Its current public-pool limit for query/filter requests is one request per second, with one concurrent request. See https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/.

OpenAlex allows basic requests without a key, but its current keyless daily budget is shared by network and is limited to USD 0.10/day. A free API key raises the daily budget to USD 1/day after email activation. This application currently does not embed or expose an OpenAlex key in browser code; deployments that need more capacity should configure a free key through a server-side secret and a backend proxy in a later deployment-hardening phase. See https://docs.openalex.org/how-to-use-the-api/rate-limits-and-authentication.

## Tests and verification evidence

- Focused TypeScript semantic checks and a local runtime harness were used during implementation for registry identity matching, provider mapping/cache, verification status, and source discovery behavior.
- Focused Vitest specs cover registry matching, provider mapping/cache, verification status, source discovery configuration, and visualization provenance.
- The full GitHub Actions CI run has since passed: `npm ci --no-audit --no-fund`, `npm run lint`, all 269 Vitest tests across 69 test files, and the Angular production build.
- The successful CI run does not constitute a live Crossref/OpenAlex connectivity test from the deployed application. Live HTTP/CORS behavior, rate-limit handling against the providers, and full browser end-to-end behavior remain unverified.

## Not included / remaining work

- Full-text retrieval or claim-level evidence verification.
- A shared distributed cache/rate limiter across multiple Cloud Run instances.
- OpenAlex API-key setup or a backend proxy for that key.
- ISBN catalogue matching across library registries.
- Live provider smoke tests from the deployment environment and operational monitoring.
