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

interface OpenAlexAuthor {
  author?: { display_name?: string };
}

interface OpenAlexWork {
  id?: string;
  title?: string;
  publication_year?: number;
  doi?: string;
  authorships?: OpenAlexAuthor[];
  publisher?: string;
  primary_location?: { landing_page_url?: string; source?: { display_name?: string } };
  biblio?: { volume?: string; issue?: string; first_page?: string; last_page?: string };
  type?: string;
}

interface OpenAlexResponse {
  results?: OpenAlexWork[];
  meta?: { count?: number; page?: number; per_page?: number };
}

@Injectable({ providedIn: 'root' })
export class OpenAlexProviderService implements ResearchSourceProvider, ExternalVerificationProvider {
  readonly providerName = 'OpenAlex';
  private readonly http = inject(HttpClient);
  private readonly normalizer = inject(MetadataNormalizationService);
  private readonly baseUrl = 'https://api.openalex.org/works';
  private readonly recordCache = new Map<string, { record: OpenAlexWork; cachedAt: number }>();
  private readonly cacheTtlMs = 6 * 60 * 60 * 1000;
  private requestQueue: Promise<void> = Promise.resolve();
  private lastRequestStartedAt = 0;
  private readonly minRequestIntervalMs = 150;

  async search(query: string, options?: SearchOptions): Promise<Source[]> {
    const page = Math.max(1, Math.trunc(options?.page || 1));
    const limit = Math.max(1, Math.min(25, Math.trunc(options?.limit || 10)));
    const params = new URLSearchParams({ search: query.trim(), page: String(page), 'per_page': String(limit) });
    const payload = await this.request<OpenAlexResponse>(`${this.baseUrl}?${params.toString()}`);
    return (payload.results || []).filter(work => Boolean(work.id && work.title?.trim())).map(work => {
      this.cacheWork(work);
      return this.mapWork(work);
    }).filter(source => this.matchesOptions(source, options));
  }

  async getSource(id: string): Promise<Source | null> {
    const workId = id.replace(/^openalex:/i, '').replace('https://openalex.org/', '').trim();
    if (!workId) return null;
    const record = await this.lookupWork(workId);
    return record ? this.mapWork(record) : null;
  }

  async getMetadata(id: string): Promise<SourceMetadata | null> {
    const source = await this.getSource(id);
    return source?.metadata || null;
  }

  async verifySource(source: Source): Promise<VerificationResult | null> {
    const doi = this.normalizer.normalizeDoi(source.metadata.doi);
    let work: OpenAlexWork | null = null;

    if (source.metadata.doi && !doi) return null;
    if (doi) {
      const cached = this.recordCache.get(doi.toLowerCase());
      if (cached && Date.now() - cached.cachedAt < this.cacheTtlMs) {
        work = cached.record;
      } else {
        const params = new URLSearchParams({
          filter: `doi:https://doi.org/${doi}`,
          'per_page': '1'
        });
        const payload = await this.request<OpenAlexResponse>(`${this.baseUrl}?${params.toString()}`);
        work = payload.results?.[0] || null;
        if (work) this.cacheWork(work);
      }
      if (!work) return null;
    } else if (source.metadata.title?.trim()) {
      const ownOpenAlexId = source.id.replace(/^openalex:/i, '').toLowerCase();
      const cachedOwnRecord = ownOpenAlexId ? this.recordCache.get(ownOpenAlexId) : undefined;
      if (cachedOwnRecord && Date.now() - cachedOwnRecord.cachedAt < this.cacheTtlMs) {
        work = cachedOwnRecord.record;
      } else {
        const params = new URLSearchParams({ search: source.metadata.title, 'per_page': '5' });
        const payload = await this.request<OpenAlexResponse>(`${this.baseUrl}?${params.toString()}`);
        const candidates = payload.results || [];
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
      }
    } else {
      return null;
    }

    return createRegistryVerificationResult(
      source,
      this.providerName,
      assessRegistryMatch(source, this.toRegistrySnapshot(work), this.providerName)
    );
  }

  private async lookupWork(id: string): Promise<OpenAlexWork | null> {
    const key = id.toLowerCase();
    const cached = this.recordCache.get(key);
    if (cached && Date.now() - cached.cachedAt < this.cacheTtlMs) return cached.record;
    const record = await this.request<OpenAlexWork>(`${this.baseUrl}/${encodeURIComponent(id)}`);
    if (!record?.id) return null;
    this.cacheWork(record);
    return record;
  }

  private async request<T>(url: string): Promise<T> {
    const operation = this.requestQueue.then(async () => {
      const send = async (): Promise<T> => {
        const delayMs = Math.max(0, this.minRequestIntervalMs - (Date.now() - this.lastRequestStartedAt));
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
          ? Math.max(1000, Math.min(30000, retrySeconds * 1000))
          : Number.isFinite(retryDate)
            ? Math.max(1000, Math.min(30000, retryDate - Date.now()))
            : 1500;
        await new Promise(resolve => setTimeout(resolve, retryMs));
        return send();
      }
    });
    this.requestQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private cacheWork(work: OpenAlexWork): void {
    const id = work.id?.replace('https://openalex.org/', '').toLowerCase();
    const cachedAt = Date.now();
    if (id) this.recordCache.set(id, { record: work, cachedAt });
    const doi = this.normalizer.normalizeDoi(work.doi);
    if (doi) this.recordCache.set(doi.toLowerCase(), { record: work, cachedAt });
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

  private mapWork(work: OpenAlexWork): Source {
    const doi = this.normalizer.normalizeDoi(work.doi);
    const authors = (work.authorships || [])
      .map(entry => entry.author?.display_name || '')
      .filter(name => name.trim().length > 0);
    const biblio = work.biblio || {};
    const page = biblio.first_page && biblio.last_page && biblio.first_page !== biblio.last_page
      ? `${biblio.first_page}-${biblio.last_page}`
      : biblio.first_page;
    const url = work.primary_location?.landing_page_url || (doi ? `https://doi.org/${doi}` : undefined);
    const metadata = this.normalizer.normalizeMetadata({
      title: work.title,
      authors,
      publicationYear: work.publication_year,
      publisher: work.publisher,
      journal: work.primary_location?.source?.display_name,
      volume: biblio.volume,
      issue: biblio.issue,
      pages: page,
      doi,
      url,
      sourceType: this.normalizer.normalizeSourceType(work.type),
      databaseProvider: this.providerName,
      verificationStatus: 'unverified'
    });
    const now = new Date().toISOString();
    const id = work.id?.replace('https://openalex.org/', '') || encodeURIComponent(metadata.title);
    return {
      id: `openalex:${id}`,
      metadata,
      addedAt: now,
      provenance: {
        sourceProvider: this.providerName,
        providerSourceId: id,
        retrievalTimestamp: now,
        originalUrl: url,
        retrievedMetadataSnapshot: {
          openAlexId: id,
          doi,
          title: metadata.title,
          publicationYear: metadata.publicationYear
        },
        transformationHistory: [{
          timestamp: now,
          action: 'normalized_openalex_metadata',
          actor: this.providerName
        }]
      }
    };
  }

  private toRegistrySnapshot(work: OpenAlexWork): RegistryMetadataSnapshot {
    return {
      title: work.title || '',
      authors: (work.authorships || []).map(entry => entry.author?.display_name || '').filter(Boolean),
      publicationYear: work.publication_year,
      doi: this.normalizer.normalizeDoi(work.doi)
    };
  }


}

