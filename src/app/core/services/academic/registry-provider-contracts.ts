import { InjectionToken } from '@angular/core';
import { Source, SourceMetadata, VerificationResult } from '../../models/research.model';

export interface SearchOptions {
  limit?: number;
  page?: number;
  sourceType?: string;
  yearStart?: number;
  yearEnd?: number;
  language?: string;
  autoVerify?: boolean;
}

export interface ResearchSourceProvider {
  readonly providerName: string;
  search(query: string, options?: SearchOptions): Promise<Source[]>;
  getSource(id: string): Promise<Source | null>;
  getMetadata(id: string): Promise<SourceMetadata | null>;
}

export const RESEARCH_SOURCE_PROVIDERS = new InjectionToken<ResearchSourceProvider[]>(
  'RESEARCH_SOURCE_PROVIDERS'
);

export interface ExternalVerificationProvider {
  readonly providerName: string;
  verifySource(source: Source): Promise<VerificationResult | null>;
}

export const EXTERNAL_VERIFICATION_PROVIDERS = new InjectionToken<ExternalVerificationProvider[]>(
  'EXTERNAL_VERIFICATION_PROVIDERS'
);

