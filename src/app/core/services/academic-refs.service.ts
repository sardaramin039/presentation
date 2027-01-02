import { Injectable } from '@angular/core';

export type ReferenceStyle = 'apa7' | 'harvard';
export interface AcademicReference {
  id: string;
  title: string;
  authors: string[];
  year?: number;
  journal?: string;
  doi?: string;
  url: string;
  provider: 'OpenAlex' | 'Crossref';
}
export interface ReferenceSearchResult {
  items: AcademicReference[];
  rateLimited: boolean;
  unavailable: boolean;
}

interface OpenAlexWork {
  id?: string;
  title?: string;
  publication_year?: number;
  doi?: string;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: { landing_page_url?: string; source?: { display_name?: string } };
}
interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: { given?: string; family?: string; name?: string }[];
  published?: { 'date-parts'?: number[][] };
  'published-print'?: { 'date-parts'?: number[][] };
  'published-online'?: { 'date-parts'?: number[][] };
  'container-title'?: string[];
  URL?: string;
}
interface ProviderResult<T> { results?: T[]; message?: { items?: T[] }; }

@Injectable({ providedIn: 'root' })
export class AcademicRefsService {
  private readonly cache = new Map<string, { expiresAt: number; result: ReferenceSearchResult }>();
  private readonly cacheMs = 10 * 60 * 1000;

  async search(query: string, limit = 8): Promise<ReferenceSearchResult> {
    const clean = query.trim().slice(0, 240);
    if (!clean) return { items: [], rateLimited: false, unavailable: false };
    const key = clean.toLocaleLowerCase();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.result;

    const [openAlex, crossref] = await Promise.all([
      this.searchOpenAlex(clean, limit),
      this.searchCrossref(clean, limit)
    ]);
    const combined = [...openAlex.items, ...crossref.items];
    const seen = new Set<string>();
    const items = combined.filter(item => {
      const identity = item.doi?.toLowerCase() || item.title.toLocaleLowerCase();
      if (!identity || seen.has(identity)) return false;
      seen.add(identity);
      return true;
    }).slice(0, Math.max(1, Math.min(20, limit)));

    const result = {
      items,
      rateLimited: openAlex.rateLimited || crossref.rateLimited,
      unavailable: openAlex.unavailable && crossref.unavailable
    };
    this.cache.set(key, { expiresAt: Date.now() + this.cacheMs, result });
    return result;
  }

  format(reference: AcademicReference, style: ReferenceStyle): string {
    const authors = this.formatAuthors(reference.authors);
    const year = reference.year ? String(reference.year) : 'n.d.';
    const journal = reference.journal ? ` ${reference.journal}.` : '';
    const link = reference.doi ? `https://doi.org/${reference.doi.replace(/^https?:\/\/doi\.org\//i, '')}` : reference.url;
    if (style === 'apa7') return `${authors} (${year}). ${reference.title}.${journal} ${link}`.trim();
    return `${authors} (${year}) ‘${reference.title}’.${journal} Available at: ${link}.`;
  }

  private async request<T>(url: string): Promise<{ data?: T; rateLimited: boolean; unavailable: boolean }> {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8500)
      });
      if (response.status === 429) return { rateLimited: true, unavailable: false };
      if (!response.ok) return { unavailable: true, rateLimited: false };
      return { data: await response.json() as T, rateLimited: false, unavailable: false };
    } catch {
      return { unavailable: true, rateLimited: false };
    }
  }

  private async searchOpenAlex(query: string, limit: number): Promise<ReferenceSearchResult> {
    const params = new URLSearchParams({
      search: query,
      select: 'id,doi,title,publication_year,authorships,primary_location',
      per_page: String(Math.min(10, limit))
    });
    const response = await this.request<ProviderResult<OpenAlexWork>>('https://api.openalex.org/works?' + params);
    const records = response.data?.results || [];
    const items = records.flatMap((work): AcademicReference[] => {
      const title = work.title?.trim() || '';
      const url = work.id?.startsWith('https://openalex.org/') ? work.id : '';
      if (!title || !url) return [];
      return [{
        id: work.id || url,
        title,
        authors: (work.authorships || []).map(author => author.author?.display_name || '').filter(Boolean).slice(0, 20),
        year: Number.isInteger(work.publication_year) ? work.publication_year : undefined,
        journal: work.primary_location?.source?.display_name,
        doi: work.doi?.replace(/^https?:\/\/doi\.org\//i, ''),
        url,
        provider: 'OpenAlex'
      }];
    });
    return { items, rateLimited: response.rateLimited, unavailable: response.unavailable };
  }

  private async searchCrossref(query: string, limit: number): Promise<ReferenceSearchResult> {
    const params = new URLSearchParams({
      'query.bibliographic': query,
      select: 'DOI,title,author,published,published-print,published-online,container-title,URL',
      rows: String(Math.min(10, limit))
    });
    const response = await this.request<ProviderResult<CrossrefWork>>('https://api.crossref.org/works?' + params);
    const records = response.data?.message?.items || [];
    const items = records.flatMap((work): AcademicReference[] => {
      const title = work.title?.[0]?.trim() || '';
      const doi = work.DOI?.trim() || '';
      const url = doi ? `https://doi.org/${doi}` : work.URL || '';
      if (!title || !url) return [];
      const date = work['published-print']?.['date-parts']?.[0]
        || work['published-online']?.['date-parts']?.[0]
        || work.published?.['date-parts']?.[0];
      const year = date?.[0];
      const authors = (work.author || []).map(author => author.name || [author.given, author.family].filter(Boolean).join(' ')).filter(Boolean);
      return [{
        id: doi || url,
        title,
        authors: authors.slice(0, 20),
        year: Number.isInteger(year) ? year : undefined,
        journal: work['container-title']?.[0],
        doi: doi || undefined,
        url,
        provider: 'Crossref'
      }];
    });
    return { items, rateLimited: response.rateLimited, unavailable: response.unavailable };
  }

  private formatAuthors(authors: string[]): string {
    if (authors.length === 0) return 'نووسەر تۆمار نەکراوە';
    return authors.slice(0, 20).join('; ');
  }
}
