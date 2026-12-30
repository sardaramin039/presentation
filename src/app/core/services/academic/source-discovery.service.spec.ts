import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { SourceDiscoveryService, ResearchSourceProvider } from './source-discovery.service';
import { DuplicateDetectionService } from '../validation/duplicate-detection.service';
import { SourceMergingService } from './source-merging.service';
import { SourceVerificationService } from './source-verification.service';
import { Source, SourceMetadata } from '../../models/research.model';

class MockFailingProvider implements ResearchSourceProvider {
  readonly providerName = 'FailingProvider';
  async search(): Promise<Source[]> { throw new Error('Network Connection Failed'); }
  async getSource(): Promise<Source | null> { return null; }
  async getMetadata(): Promise<SourceMetadata | null> { return null; }
}

class MockSuccessfulProvider implements ResearchSourceProvider {
  readonly providerName = 'SuccessfulProvider';
  async search(): Promise<Source[]> {
    return [{
      id: 'succ_1',
      addedAt: new Date().toISOString(),
      metadata: {
        title: 'Artificial Intelligence in Medicine',
        authors: ['Dr. Sarah Connor'],
        publicationYear: 2023,
        sourceType: 'journal_article',
        verificationStatus: 'unverified'
      },
      provenance: {
        sourceProvider: 'SuccessfulProvider',
        retrievalTimestamp: new Date().toISOString(),
        transformationHistory: []
      }
    }];
  }
  async getSource(): Promise<Source | null> { return null; }
  async getMetadata(): Promise<SourceMetadata | null> { return null; }
}

describe('SourceDiscoveryService', () => {
  let service: SourceDiscoveryService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        SourceDiscoveryService,
        { provide: DuplicateDetectionService, useValue: { compareSources: () => ({ isDuplicate: false }) } },
        { provide: SourceMergingService, useValue: { mergeSources: (a: Source, b: Source) => ({ mergedSource: a || b }) } },
        { provide: SourceVerificationService, useValue: { verifySource: async (source: Source) => ({
          sourceId: source.id,
          status: 'unverified',
          verifiedAt: new Date().toISOString(),
          verificationProvider: 'test',
          checks: [],
          fieldVerifications: [],
          confidence: 0,
          warnings: [],
          errors: []
        }) } }
      ]
    });
    service = TestBed.inject(SourceDiscoveryService);
  });

  it('reports a configuration error when no registry providers are registered', async () => {
    const result = await service.searchWithResilience('AI Medicine');
    expect(result.results).toHaveLength(0);
    expect(result.providerErrors?.[0].providerName).toBe('Registry configuration');
  });

  it('isolates provider failure and returns partial results from working providers', async () => {
    service.registerProvider(new MockFailingProvider());
    service.registerProvider(new MockSuccessfulProvider());

    const searchResult = await service.searchWithResilience('AI Medicine', { autoVerify: false });

    expect(searchResult.results).toHaveLength(1);
    expect(searchResult.results[0].metadata.title).toBe('Artificial Intelligence in Medicine');
    expect(searchResult.providerErrors).toHaveLength(1);
    expect(searchResult.providerErrors?.[0].providerName).toBe('FailingProvider');
    expect(searchResult.providersUsed).toContain('SuccessfulProvider');
  });

  it('does not call the fallback registry after the primary registry returns results', async () => {
    let fallbackCalls = 0;
    const primary: ResearchSourceProvider = {
      providerName: 'Crossref',
      search: async () => [{
        id: 'crossref:10.1234/primary',
        metadata: {
          title: 'A primary registry record',
          authors: ['Jane Smith'],
          sourceType: 'journal_article',
          verificationStatus: 'unverified'
        },
        addedAt: new Date().toISOString(),
        provenance: { sourceProvider: 'Crossref', retrievalTimestamp: new Date().toISOString(), transformationHistory: [] }
      }],
      getSource: async () => null,
      getMetadata: async () => null
    };
    const fallback: ResearchSourceProvider = {
      providerName: 'OpenAlex',
      search: async () => { fallbackCalls++; return []; },
      getSource: async () => null,
      getMetadata: async () => null
    };

    service.registerProvider(primary);
    service.registerProvider(fallback);
    const result = await service.searchWithResilience('primary registry', { autoVerify: false });

    expect(result.results).toHaveLength(1);
    expect(result.providersUsed).toEqual(['Crossref']);
    expect(fallbackCalls).toBe(0);
  });

  it('records verification provider and timestamp in source provenance', async () => {
    service.registerProvider(new MockSuccessfulProvider());
    const result = await service.searchWithResilience('AI Medicine');
    expect(result.results[0].provenance.verificationProvider).toBe('test');
    expect(result.results[0].provenance.verificationTimestamp).toBeTruthy();
  });
});
