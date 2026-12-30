import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OpenAlexProviderService } from './openalex-provider.service';

describe('OpenAlexProviderService', () => {
  let service: OpenAlexProviderService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), OpenAlexProviderService]
    });
    service = TestBed.inject(OpenAlexProviderService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('maps OpenAlex records and verifies the matching DOI from its registry cache', async () => {
    const searchPromise = service.search('digital learning', { limit: 5 });
    await Promise.resolve();
    const request = httpMock.expectOne(req => req.url.startsWith('https://api.openalex.org/works'));
    expect(new URL(request.request.urlWithParams).searchParams.get('search')).toBe('digital learning');
    request.flush({
      results: [{
        id: 'https://openalex.org/W123456789',
        title: 'The Effects of Digital Learning on Student Outcomes',
        publication_year: 2024,
        doi: 'https://doi.org/10.1234/digital-learning',
        authorships: [{ author: { display_name: 'Jane Smith' } }],
        type: 'article',
        primary_location: { landing_page_url: 'https://doi.org/10.1234/digital-learning', source: { display_name: 'Journal of Learning' } }
      }]
    });

    const sources = await searchPromise;
    expect(sources).toHaveLength(1);
    expect(sources[0].id).toBe('openalex:W123456789');
    expect(sources[0].metadata.doi).toBe('10.1234/digital-learning');

    const verification = await service.verifySource(sources[0]);
    expect(verification?.status).toBe('verified');
    expect(verification?.verificationProvider).toBe('OpenAlex');
  });
});

