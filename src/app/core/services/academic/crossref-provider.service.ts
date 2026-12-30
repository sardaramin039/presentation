import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { Source, SourceMetadata, VerificationResult } from '../../models/research.model';
import { MetadataNormalizationService } from './metadata-normalization.service';
import type { SearchOptions, ResearchSourceProvider, ExternalVerificationProvider } from './registry-provider-contracts';
import {
  assessRegistryMatch,
  createRegistryVerificationResult,
  RegistryMetadataSnapshot
} from './registry-metadata.util';

interface CrossrefPerson {
  given?: string;
  family?: string;
  name?: string;
}

interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: CrossrefPerson[];
  published?: { 'date-parts'?: number[][] };
  'published-print'?: { 'date-parts'?: number[][] };
  'published-online'?: { 'date-parts'?: number[][] };
  issued?: { 'date-parts'?: number[][] };
  publisher?: string;
  'container-title'?: string[];
  volume?: string;
  issue?: string;
  page?: string;
  URL?: string;
  type?: string;
  abstract?: string;
  language?: string;
  ISBN?: string[];
}

interface CrossrefResponse {
  message?: {
    items?: CrossrefWork[];
    'total-results'?: number;
    [key: string]: unknown;
  };
}

@Injectable({ providedIn: 'root' })
export class CrossrefProviderService implements ResearchSourceProvider, ExternalVerificationProvider {
  readonly providerName = 'Crossref';
  private readonly http = inject(HttpClient);
  private readonly normalizer = inject(MetadataNormalizationService);
  private readonly baseUrl = 'https://api.crossref.org/works';
  private readonly recordCache = new Map<string, { record: CrossrefWork; cachedAt: number }>();
  private requestQueue: Promise<void> = Promise.resolve();
  private lastRequestStartedAt = 0;
  private readonly cacheTtlMs = 6 * 60 * 60 * 1000;

  async search(query: string, options?: SearchOptions): Promise<Source[]> {
    const page = Math.max(1, Math.trunc(options?.page || 1));
    const limit = Math.max(1, Math.min(20, Math.trunc(options?.limit || 10)));
    const params = new URLSearchParams({
      'query.bibliographic': query.trim(),
      rows: String(limit),
      offset: String((page - 1) * limit),
      select: 'DOI,title,author,published,published-print,published-online,issued,publisher,container-title,volume,issue,page,URL,type,abstract,language,ISBN'
    });
    const payload = await this.request<CrossrefResponse>(`${this.baseUrl}?${params.toString()}`);
    const works = payload.message?.items || [];
    return works
      .filter(work => typeof work.DOI === 'string' && work.DOI.trim().length > 0 && Boolean(work.title?.[0]?.trim()))
      .map(work => {
        this.cacheWork(work);
        return this.mapWork(work);
      })
      .filter(source => this.matchesOptions(source, options));
  }

  async getSource(id: string): Promise<Source | null> {
    const doi = id.replace(/^crossref:/i, '').trim();
    if (!doi) return null;
    const work = await this.lookupDoi(doi);
    return work ? this.mapWork(work) : null;
  }

  async getMetadata(id: string): Promise<SourceMetadata | null> {
    const source = await this.getSource(id);
    return source?.metadata || null;
  }

  async verifySource(source: Source): Promise<VerificationResult | null> {
    let work: CrossrefWork | null = null;
    const doi = this.normalizer.normalizeDoi(source.metadata.doi);

    if (source.metadata.doi && !doi) return null;
    if (doi) {
      work = await this.lookupDoi(doi);
      if (!work) return null;
    } else if (source.metadata.title?.trim()) {
      const params = new URLSearchParams({ 'query.bibliographic': source.metadata.title, rows: '5' });
      const payload = await this.request<CrossrefResponse>(`${this.baseUrl}?${params.toString()}`);
      const candidates = (payload.message?.items || []).filter(candidate => candidate.DOI);
      const ranked = candidates.map(candidate => {
        const assessment = assessRegistryMatch(source, this.toRegistrySnapshot(candidate), this.providerName);
        const titleScore = assessment.checks.find(check => check.checkName.endsWith('title match'))?.score ?? 0;
        const statusRank = assessment.status === 'verified' ? 2 : assessment.status === 'partially_verified' ? 1 : 0;
        return { candidate, assessment, titleScore, statusRank };
      }).sort((left, right) => right.statusRank - left.statusRank || right.titleScore - left.titleScore || right.assessment.confidence - left.assessment.confidence);
      const best = ranked[0];
      if (!best || best.titleScore < 0.8) return null;
      work = best.candidate;
      return createRegistryVerificationResult(source, this.providerName, best.assessment);
    } else {
      return null;
    }

    const snapshot = this.toRegistrySnapshot(work);
    const assessment = assessRegistryMatch(source, snapshot, this.providerName);
    return createRegistryVerificationResult(source, this.providerName, assessment);
  }

  private async lookupDoi(doi: string): Promise<CrossrefWork | null> {
    const key = doi.toLowerCase();
    const cached = this.recordCache.get(key);
    if (cached && Date.now() - cached.cachedAt < this.cacheTtlMs) return cached.record;

    try {
      const encodedDoi = encodeURIComponent(doi);
      const payload = await this.request<CrossrefResponse>(`${this.baseUrl}/doi/${encodedDoi}`);
      const record = payload.message as CrossrefWork | undefined;
      if (!record?.DOI) return null;
      this.cacheWork(record);
      return record;
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 404) return null;
      throw error;
    }
  }

  private async request<T>(url: string): Promise<T> {
    const operation = this.requestQueue.then(async () => {
      const send = async (): Promise<T> => {
        // Crossref's public pool allows one concurrent query per second.
        const delayMs = Math.max(0, 1100 - (Date.now() - this.lastRequestStartedAt));
        if (delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));
        this.lastRequestStartedAt = Date.now();
        return firstValueFrom(this.http.get<T>(url, { headers: { Accept: 'application/json' } }).pipe(timeout(12000)));
      };

      try {
        return await send();
      } catch (error) {
        if (!(error instanceof HttpErrorResponse) || ![429, 503].includes(error.status)) throw error;
        const retryAfter = error.headers.get('Retry-After');
        const retrySeconds = retryAfter ? Number(retryAfter) : NaN;
        const retryDate = retryAfter && !Number.isFinite(retrySeconds) ? Date.parse(retryAfter) : NaN;
        const retryMs = Number.isFinite(retrySeconds)
          ? Math.max(1100, Math.min(30000, retrySeconds * 1000))
          : Number.isFinite(retryDate)
            ? Math.max(1100, Math.min(30000, retryDate - Date.now()))
            : 2000;
        await new Promise(resolve => setTimeout(resolve, retryMs));
        return send();
      }
    });
    this.requestQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private cacheWork(work: CrossrefWork): void {
    if (!work.DOI) return;
    this.recordCache.set(work.DOI.toLowerCase(), { record: work, cachedAt: Date.now() });
    this.trimCache();
  }

  private trimCache(): void {
    const now = Date.now();
    for (const [key, value] of this.recordCache) {
      if (now - value.cachedAt >= this.cacheTtlMs) this.recordCache.delete(key);
    }
    while (this.recordCache.size > 1000) {
      const oldestKey = this.recordCache.keys().next().value;
      if (!oldestKey) break;
      this.recordCache.delete(oldestKey);
    }
  }

  private matchesOptions(source: Source, options?: SearchOptions): boolean {
    const metadata = source.metadata;
    if (options?.sourceType && metadata.sourceType !== options.sourceType) return false;
    if (options?.yearStart && (!metadata.publicationYear || metadata.publicationYear < options.yearStart)) return false;
    if (options?.yearEnd && (!metadata.publicationYear || metadata.publicationYear > options.yearEnd)) return false;
    if (options?.language && metadata.language?.toLowerCase() !== options.language.toLowerCase()) return false;
    return true;
  }

  private mapWork(work: CrossrefWork): Source {
    const doi = this.normalizer.normalizeDoi(work.DOI);
    const title = work.title?.[0] || 'Untitled Source';
    const authors = (work.author || [])
      .map(author => author.name || [author.given, author.family].filter(Boolean).join(' '))
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0);
    const year = this.readYear(work['published-print'])
      || this.readYear(work.published)
      || this.readYear(work['published-online'])
      || this.readYear(work.issued);
    const metadata = this.normalizer.normalizeMetadata({
      title,
      authors,
      publicationYear: year,
      publisher: work.publisher,
      journal: work['container-title']?.[0],
      volume: work.volume,
      issue: work.issue,
      pages: work.page,
      doi,
      isbn: work.ISBN?.[0],
      url: work.URL || (doi ? `https://doi.org/${doi}` : undefined),
      abstract: work.abstract,
      language: work.language,
      sourceType: this.normalizer.normalizeSourceType(work.type),
      databaseProvider: this.providerName,
      verificationStatus: 'unverified'
    });
    const now = new Date().toISOString();
    const id = `crossref:${doi || encodeURIComponent(title)}`;
    return {
      id,
      metadata,
      addedAt: now,
      provenance: {
        sourceProvider: this.providerName,
        providerSourceId: doi,
        retrievalTimestamp: now,
        originalUrl: work.URL || (doi ? `https://doi.org/${doi}` : undefined),
        retrievedMetadataSnapshot: {
          doi,
          title,
          publicationYear: year,
          type: work.type
        },
        transformationHistory: [{
          timestamp: now,
          action: 'normalized_crossref_metadata',
          actor: this.providerName
        }]
      }
    };
  }

  private toRegistrySnapshot(work: CrossrefWork): RegistryMetadataSnapshot {
    const year = this.readYear(work['published-print'])
      || this.readYear(work.published)
      || this.readYear(work['published-online'])
      || this.readYear(work.issued);
    const authors = (work.author || [])
      .map(author => author.name || [author.given, author.family].filter(Boolean).join(' '))
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0);
    return { title: work.title?.[0] || '', authors, publicationYear: year, doi: work.DOI };
  }

  private readYear(date: { 'date-parts'?: number[][] } | undefined): number | undefined {
    const year = date?.['date-parts']?.[0]?.[0];
    return typeof year === 'number' && Number.isInteger(year) ? year : undefined;
  }


}

