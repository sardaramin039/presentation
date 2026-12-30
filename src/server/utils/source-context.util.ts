/**
 * Normalizes bibliography metadata received from the browser.
 * The client may claim that a registry check passed, but that claim is never
 * authoritative on the server; this payload deliberately strips it.
 */
export function normalizeClientSourceAsUnverified(raw: string): string {
  const rawInput = typeof raw === 'string' ? raw.trim() : '';
  if (rawInput.length > 8_000) {
    return JSON.stringify({
      sourceText: rawInput.slice(0, 350),
      serverVerificationStatus: 'unverified_on_server'
    });
  }
  const input = rawInput;
  let parsed: unknown;

  try {
    parsed = JSON.parse(input);
  } catch {
    return JSON.stringify({
      sourceText: input.slice(0, 350),
      serverVerificationStatus: 'unverified_on_server'
    });
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return JSON.stringify({
      sourceText: input.slice(0, 350),
      serverVerificationStatus: 'unverified_on_server'
    });
  }

  const record = parsed as Record<string, unknown>;
  const title = typeof record['title'] === 'string' ? record['title'].trim().slice(0, 120) : '';
  const authors = Array.isArray(record['authors'])
    ? record['authors']
      .filter((author): author is string => typeof author === 'string' && author.trim().length > 0)
      .slice(0, 3)
      .map(author => author.trim().slice(0, 40))
    : [];
  const publicationYear =
    typeof record['publicationYear'] === 'number' &&
    Number.isInteger(record['publicationYear']) &&
    record['publicationYear'] >= 1000 &&
    record['publicationYear'] <= 2200
      ? record['publicationYear']
      : null;
  const doi = typeof record['doi'] === 'string' ? record['doi'].trim().slice(0, 100) || null : null;

  return JSON.stringify({
    title: title || null,
    authors,
    publicationYear,
    doi,
    serverVerificationStatus: 'unverified_on_server'
  });
}
