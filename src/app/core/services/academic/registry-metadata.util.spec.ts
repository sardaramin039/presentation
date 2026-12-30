import { describe, it, expect } from 'vitest';
import { Source } from '../../models/research.model';
import { assessRegistryMatch } from './registry-metadata.util';

const source: Source = {
  id: 'source-1',
  metadata: {
    title: 'The Effects of Digital Learning on Student Outcomes',
    authors: ['Jane Smith'],
    publicationYear: 2024,
    doi: '10.1234/digital-learning',
    sourceType: 'journal_article',
    verificationStatus: 'unverified'
  },
  addedAt: '2026-12-29T00:00:00.000Z',
  provenance: { sourceProvider: 'manual', retrievalTimestamp: '2026-12-29T00:00:00.000Z', transformationHistory: [] }
};

describe('assessRegistryMatch', () => {
  it('verifies a matching title, author surname and publication year', () => {
    const result = assessRegistryMatch(source, {
      title: 'The Effects of Digital Learning on Student Outcomes',
      authors: ['Jane Smith'],
      publicationYear: 2024,
      doi: '10.1234/digital-learning'
    }, 'Crossref');
    expect(result.status).toBe('verified');
  });


  it('rejects titles with the same words in a substantially different order', () => {
    const result = assessRegistryMatch(source, {
      title: 'Student Outcomes on Digital Learning Effects of The',
      authors: ['Jane Smith'],
      publicationYear: 2024,
      doi: '10.1234/digital-learning'
    }, 'Crossref');
    expect(result.status).toBe('rejected');
  });

  it('rejects a DOI record whose title identifies a different work', () => {
    const result = assessRegistryMatch(source, {
      title: 'Climate Change and Coastal Ecosystems',
      authors: ['Jane Smith'],
      publicationYear: 2024
    }, 'Crossref');
    expect(result.status).toBe('rejected');
    expect(result.errors.length).toBeGreaterThan(0);
  });


  it('keeps verification partial when the first author matches but the full author list differs', () => {
    const result = assessRegistryMatch({
      ...source,
      metadata: { ...source.metadata, authors: ['Jane Smith', 'Tom White'] }
    }, {
      title: 'The Effects of Digital Learning on Student Outcomes',
      authors: ['Jane Smith'],
      publicationYear: 2024,
      doi: '10.1234/digital-learning'
    }, 'OpenAlex');
    expect(result.status).toBe('partially_verified');
  });

  it('returns partial verification when important metadata cannot be compared', () => {
    const result = assessRegistryMatch(source, {
      title: 'The Effects of Digital Learning on Student Outcomes',
      authors: [],
      publicationYear: undefined
    }, 'OpenAlex');
    expect(result.status).toBe('partially_verified');
  });

  it('rejects a registry record whose DOI differs from the DOI supplied with the source', () => {
    const result = assessRegistryMatch(source, {
      title: 'The Effects of Digital Learning on Student Outcomes',
      authors: ['Jane Smith'],
      publicationYear: 2024,
      doi: '10.9999/a-different-record'
    }, 'Crossref');
    expect(result.status).toBe('rejected');
    expect(result.errors.join(' ')).toContain('DOI');
  });

  it('rejects different full given names that share a surname and first initial', () => {
    const result = assessRegistryMatch(source, {
      title: 'The Effects of Digital Learning on Student Outcomes',
      authors: ['Joan Smith'],
      publicationYear: 2024,
      doi: '10.1234/digital-learning'
    }, 'Crossref');
    expect(result.status).toBe('rejected');
  });

  it('accepts a registry abbreviated given name when the surname and initial match', () => {
    const result = assessRegistryMatch(source, {
      title: 'The Effects of Digital Learning on Student Outcomes',
      authors: ['J. Smith'],
      publicationYear: 2024,
      doi: '10.1234/digital-learning'
    }, 'Crossref');
    expect(result.status).toBe('verified');
  });

  it('does not treat a matching co-author as confirmation when the first author differs', () => {
    const result = assessRegistryMatch({
      ...source,
      metadata: { ...source.metadata, authors: ['Alex Brown', 'Jane Smith'] }
    }, {
      title: 'The Effects of Digital Learning on Student Outcomes',
      authors: ['Jane Smith', 'Alex Brown'],
      publicationYear: 2024,
      doi: '10.1234/digital-learning'
    }, 'Crossref');
    expect(result.status).toBe('rejected');
  });
});

