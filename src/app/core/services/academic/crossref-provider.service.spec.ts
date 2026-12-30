import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CrossrefProviderService } from './crossref-provider.service';

describe('CrossrefProviderService', () => {
  let service: CrossrefProviderService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), CrossrefProviderService]
    });
    service = TestBed.inject(CrossrefProviderService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('maps Crossref records and verifies exact DOI, title, author and year from the cached registry record', async () => {
    const searchPromise = service.search('digital learning', { limit: 5 });
    await Promise.resolve();
    const request = httpMock.expectOne(req => req.url.startsWith('https://api.crossref.org/works'));
    expect(request.request.method).toBe('GET');
    expect(new URL(request.request.urlWithParams).searchParams.get('query.bibliographic')).toBe('digital learning');
    request.flush({
      message: {
        items: [{
          DOI: '10.1234/digital-learning',
          title: ['The Effects of Digital Learning on Student Outcomes'],
          author: [{ given: 'Jane', family: 'Smith' }],
          'published-print': { 'date-parts': [[2024, 4, 1]] },
          type: 'journal-article',
          URL: 'https://doi.org/10.1234/digital-learning'
        }]
      }
    });

    const sources = await searchPromise;
    expect(sources).toHaveLength(1);
    expect(sources[0].metadata.authors).toEqual(['Jane Smith']);
    expect(sources[0].metadata.publicationYear).toBe(2024);

    const verification = await service.verifySource(sources[0]);
    expect(verification?.status).toBe('verified');
    expect(verification?.verificationProvider).toBe('Crossref');
  });


  it("uses Crossref's DOI-specific work lookup route for records not already cached", async () => {
    const source = {
      id: 'manual-doi-1',
      metadata: {
        title: 'A study of careful source matching',
        authors: ['Jane Smith'],
        publicationYear: 2024,
        doi: '10.1234/registry-check',
        sourceType: 'journal_article' as const,
        verificationStatus: 'unverified' as const
      },
      addedAt: new Date().toISOString(),
      provenance: { sourceProvider: 'manual', retrievalTimestamp: new Date().toISOString(), transformationHistory: [] }
    };

    const verificationPromise = service.verifySource(source);
    await Promise.resolve();
    const request = httpMock.expectOne('https://api.crossref.org/works/doi/10.1234%2Fregistry-check');
    request.flush({
      message: {
        DOI: '10.1234/registry-check',
        title: ['A study of careful source matching'],
        author: [{ given: 'Jane', family: 'Smith' }],
        published: { 'date-parts': [[2024, 1, 1]] }
      }
    });

    const verification = await verificationPromise;
    expect(verification?.status).toBe('verified');
  });

  it('does not replace an invalid supplied DOI with title-only matching', async () => {
    const invalidSource = {
      id: 'manual-1',
      metadata: {
        title: 'A valid looking title',
        authors: ['Jane Smith'],
        publicationYear: 2024,
        doi: 'not-a-doi',
        sourceType: 'journal_article' as const,
        verificationStatus: 'unverified' as const
      },
      addedAt: new Date().toISOString(),
      provenance: { sourceProvider: 'manual', retrievalTimestamp: new Date().toISOString(), transformationHistory: [] }
    };

    await expect(service.verifySource(invalidSource)).resolves.toBeNull();
    httpMock.expectNone(() => true);
  });
});

