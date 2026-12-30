import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { Source, VerificationResult } from '../../models/research.model';
import { IdentifierVerificationService } from './identifier-verification.service';
import {
  EXTERNAL_VERIFICATION_PROVIDERS,
  ExternalVerificationProvider,
  SourceVerificationService
} from './source-verification.service';

const makeSource = (): Source => ({
  id: 'manual-source-1',
  metadata: {
    title: 'A reliable study about learning systems',
    authors: ['Jane Smith'],
    publicationYear: 2024,
    doi: '10.1234/example.2024',
    sourceType: 'journal_article',
    verificationStatus: 'unverified'
  },
  addedAt: '2026-12-29T00:00:00.000Z',
  provenance: {
    sourceProvider: 'user_input',
    retrievalTimestamp: '2026-12-29T00:00:00.000Z',
    transformationHistory: []
  }
});

function externalResult(source: Source, status: VerificationResult['status'], providerName = 'TestRegistry'): VerificationResult {
  return {
    sourceId: source.id,
    status,
    verifiedAt: '2026-12-29T00:00:00.000Z',
    verificationProvider: providerName,
    checks: [{ checkName: 'Registry identity match', passed: status === 'verified', score: status === 'verified' ? 1 : 0, message: 'test' }],
    fieldVerifications: [],
    confidence: status === 'verified' ? 1 : 0.4,
    warnings: [],
    errors: []
  };
}

class StaticProvider implements ExternalVerificationProvider {
  readonly providerName = 'TestRegistry';
  constructor(private readonly status: VerificationResult['status']) {}
  async verifySource(source: Source): Promise<VerificationResult> {
    return externalResult(source, this.status, this.providerName);
  }
}

describe('SourceVerificationService — external registry gate', () => {
  const source = makeSource();

  beforeEach(() => TestBed.resetTestingModule());

  function createService(providers: ExternalVerificationProvider[] = []): SourceVerificationService {
    TestBed.configureTestingModule({
      providers: [
        IdentifierVerificationService,
        SourceVerificationService,
        { provide: EXTERNAL_VERIFICATION_PROVIDERS, useValue: providers }
      ]
    });
    return TestBed.inject(SourceVerificationService);
  }

  it('does not mark plausible metadata and a syntactically valid DOI as verified without a registry', async () => {
    const result = await createService().verifySource(source);
    expect(result.status).toBe('unverified');
    expect(result.verificationProvider).toContain('No external registry');
    expect(result.confidence).toBe(0);
  });

  it('marks a source verified only when an external provider confirms its identity', async () => {
    const result = await createService([new StaticProvider('verified')]).verifySource(source);
    expect(result.status).toBe('verified');
    expect(result.verificationProvider).toBe('TestRegistry');
    expect(result.confidence).toBe(1);
  });

  it('checks a secondary registry even after a complete primary identity match', async () => {
    let fallbackCalls = 0;
    const fallback: ExternalVerificationProvider = {
      providerName: 'OpenAlex',
      verifySource: async item => {
        fallbackCalls++;
        return externalResult(item, 'verified', 'OpenAlex');
      }
    };
    const result = await createService([new StaticProvider('verified'), fallback]).verifySource(source);
    expect(result.status).toBe('verified');
    expect(result.verificationProvider).toBe('TestRegistry + OpenAlex');
    expect(fallbackCalls).toBe(1);
  });

  it('preserves a partial result when the registry record is incomplete', async () => {
    const result = await createService([new StaticProvider('partially_verified')]).verifySource(source);
    expect(result.status).toBe('partially_verified');
    expect(result.confidence).toBe(0.4);
  });

  it('does not allow a positive registry result to override a conflicting registry result', async () => {
    const result = await createService([
      new StaticProvider('verified'),
      { providerName: 'ConflictingRegistry', verifySource: async item => externalResult(item, 'rejected', 'ConflictingRegistry') }
    ]).verifySource(source);
    expect(result.status).toBe('rejected');
  });

  it('does not label a missing title as verified even when a registry provider responds positively', async () => {
    const incomplete = makeSource();
    incomplete.metadata.title = '';
    const result = await createService([new StaticProvider('verified')]).verifySource(incomplete);
    expect(result.status).toBe('rejected');
  });
});

