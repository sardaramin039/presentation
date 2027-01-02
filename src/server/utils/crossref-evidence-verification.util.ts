export type CrossrefVerificationStatus =
  | 'verified'
  | 'metadata_mismatch'
  | 'not_found'
  | 'unavailable'
  | 'no_doi';

export interface CrossrefCandidate {
  doi?: string;
  title: string;
  publicationYear?: number;
}

export interface CrossrefVerificationResult<T extends CrossrefCandidate> {
  record: T;
  status: CrossrefVerificationStatus;
  crossrefTitle?: string;
  crossrefYear?: number;
}

interface CrossrefWork {
  DOI?: string;
  title?: string[];
  published?: { 'date-parts'?: number[][] };
  'published-print'?: { 'date-parts'?: number[][] };
  'published-online'?: { 'date-parts'?: number[][] };
  created?: { 'date-parts'?: number[][] };
}

interface CrossrefResponse {
  message?: CrossrefWork;
}

function normalizeDoi(value: string | undefined): string {
  if (!value) return '';
  return value.trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[\s.,;]+$/g, '')
    .toLowerCase();
}

function normalizeTitle(value: string): string {
  return value.normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function titlesMatch(left: string, right: string): boolean {
  const a = normalizeTitle(left);
  const b = normalizeTitle(right);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;

  const leftTokens = new Set(a.split(' ').filter(token => token.length > 1));
  const rightTokens = new Set(b.split(' ').filter(token => token.length > 1));
  if (leftTokens.size === 0 || rightTokens.size === 0) return false;
  const intersection = [...leftTokens].filter(token => rightTokens.has(token)).length;
  const overlap = intersection / Math.max(leftTokens.size, rightTokens.size);
  return overlap >= 0.85;
}

function publicationYear(work: CrossrefWork): number | undefined {
  const dates = [
    work['published-print']?.['date-parts']?.[0],
    work['published-online']?.['date-parts']?.[0],
    work.published?.['date-parts']?.[0],
    work.created?.['date-parts']?.[0]
  ];
  for (const date of dates) {
    const year = date?.[0];
    if (Number.isInteger(year) && year! >= 1500 && year! <= 2200) return year;
  }
  return undefined;
}

async function verifyOne<T extends CrossrefCandidate>(
  record: T,
  fetcher: typeof fetch
): Promise<CrossrefVerificationResult<T>> {
  const doi = normalizeDoi(record.doi);
  if (!doi) return { record, status: 'no_doi' };

  try {
    const response = await fetcher(
      'https://api.crossref.org/works/' + encodeURIComponent(doi),
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'AsoPresentationStudio/1.0 (bibliographic metadata verification)'
        },
        signal: AbortSignal.timeout(4500)
      }
    );

    if (response.status === 404) return { record, status: 'not_found' };
    if (!response.ok) return { record, status: 'unavailable' };

    const payload = await response.json() as CrossrefResponse;
    const work = payload.message;
    const crossrefDoi = normalizeDoi(work?.DOI);
    const crossrefTitle = Array.isArray(work?.title) ? work.title[0] || '' : '';
    const crossrefYear = work ? publicationYear(work) : undefined;

    const doiMatches = Boolean(crossrefDoi && crossrefDoi === doi);
    const titleMatches = titlesMatch(record.title, crossrefTitle);
    const yearMatches = !record.publicationYear || !crossrefYear
      || Math.abs(record.publicationYear - crossrefYear) <= 1;

    if (!doiMatches || !titleMatches || !yearMatches) {
      return {
        record,
        status: 'metadata_mismatch',
        crossrefTitle: crossrefTitle || undefined,
        crossrefYear
      };
    }

    return {
      record,
      status: 'verified',
      crossrefTitle,
      crossrefYear
    };
  } catch {
    return { record, status: 'unavailable' };
  }
}

/**
 * Cross-checks OpenAlex DOI records against Crossref metadata.
 * A provider outage is reported as unverified, never as a successful check.
 * Records with conflicting metadata are explicitly flagged for exclusion.
 */
export async function verifyOpenAlexRecordsWithCrossref<T extends CrossrefCandidate>(
  records: T[],
  fetcher: typeof fetch = fetch
): Promise<CrossrefVerificationResult<T>[]> {
  return Promise.all(records.slice(0, 8).map(record => verifyOne(record, fetcher)));
}
