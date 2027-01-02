import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachOpenAlexPublicationTrend,
  enrichSlidesWithLicensedImages,
  searchOpenAlexEvidence,
  searchOpenAlexPublicationTrend,
  searchWikimediaCommonsImage
} from './presentation-enrichment.util';

describe('presentation enrichment providers', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reconstructs real OpenAlex abstracts and excludes retracted or abstract-free records', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async input => {
      if (String(input).includes('api.crossref.org')) {
        return new Response(JSON.stringify({
          message: {
            DOI: '10.1000/example',
            title: ['Evidence in education'],
            published: { 'date-parts': [[2024]] }
          }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({
      results: [
        {
          id: 'https://openalex.org/W123',
          title: 'Evidence in education',
          publication_year: 2024,
          doi: 'https://doi.org/10.1000/example',
          authorships: [{ author: { display_name: 'A. Researcher' } }],
          primary_location: { source: { display_name: 'Journal of Evidence' } },
          abstract_inverted_index: {
            'This': [0],
            'study': [1],
            'examines': [2],
            'evidence': [3],
            'in': [4],
            'education': [5],
            'with': [6],
            'a': [7],
            'clear': [8],
            'abstract': [9],
            'supports': [10],
            'source': [11],
            'grounded': [12],
            'discussion': [13],
            'of': [14],
            'research': [15],
            'methods': [16],
            'and': [17],
            'limitations': [18],
            'supporting': [19],
            'academic': [20],
            'analysis': [21],
            'today': [22],
            'real': [23],
            'peer': [24],
            'reviewed': [25],
            'scientific': [26],
            'article': [27],
            'providing': [28],
            'reliable': [29],
            'context': [30],
            'for': [31],
            'the': [32],
            'presentation': [33]
          }
        },
        {
          id: 'https://openalex.org/W999',
          title: 'Retracted work',
          is_retracted: true,
          abstract_inverted_index: { 'retracted': [0] }
        },
        {
          id: 'https://openalex.org/W456',
          title: 'No abstract',
          abstract_inverted_index: undefined
        }
      ]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const records = await searchOpenAlexEvidence('education evidence');
    expect(records).toHaveLength(1);
    expect(records[0].abstract).toContain('study examines evidence in education');
    expect(records[0].reference).toContain('10.1000/example');
    expect(records[0].recordUrl).toBe('https://openalex.org/W123');
    expect(records[0].crossrefStatus).toBe('verified');
    expect(records[0].reference).toContain('[Crossref DOI/title/year verified]');
  });

  it('only returns Commons images with an allowed licence and attribution metadata', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      query: {
        pages: [
          {
            title: 'File:Non-commercial photo.jpg',
            imageinfo: [{
              thumburl: 'https://upload.wikimedia.org/noncommercial.jpg',
              descriptionurl: 'https://commons.wikimedia.org/wiki/File:Non-commercial_photo.jpg',
              thumbmime: 'image/jpeg',
              extmetadata: {
                LicenseShortName: { value: 'CC BY-NC 4.0' },
                Artist: { value: 'A contributor' }
              }
            }]
          },
          {
            title: 'File:Licensed photo.jpg',
            imageinfo: [{
              thumburl: 'https://upload.wikimedia.org/licensed.jpg',
              descriptionurl: 'https://commons.wikimedia.org/wiki/File:Licensed_photo.jpg',
              thumbmime: 'image/jpeg',
              extmetadata: {
                LicenseShortName: { value: 'CC BY-SA 4.0' },
                LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' },
                Artist: { value: '<a>Example Photographer</a>' },
                ImageDescription: { value: 'A real scientific laboratory' }
              }
            }]
          }
        ]
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const image = await searchWikimediaCommonsImage('scientific laboratory');
    expect(image?.url).toBe('https://upload.wikimedia.org/licensed.jpg');
    expect(image?.license).toBe('CC BY-SA 4.0');
    expect(image?.attribution).toBe('Example Photographer');
    expect(image?.sourceUrl).toContain('commons.wikimedia.org/wiki/File:');
  });

  it('does not return a Commons image when licence metadata is absent', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      query: {
        pages: [{
          title: 'File:Unlicensed.jpg',
          imageinfo: [{
            thumburl: 'https://upload.wikimedia.org/unlicensed.jpg',
            descriptionurl: 'https://commons.wikimedia.org/wiki/File:Unlicensed.jpg',
            thumbmime: 'image/jpeg',
            extmetadata: {}
          }]
        }]
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    expect(await searchWikimediaCommonsImage('laboratory')).toBeNull();
  });

  it('enriches no more than six slides with unique licensed images and preserves slide text', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async input => {
      const url = new URL(String(input));
      const query = url.searchParams.get('gsrsearch') || 'unknown';
      const file = query.replace(/\s+/g, '-');
      return new Response(JSON.stringify({
        query: {
          pages: [{
            title: 'File:' + file + '.jpg',
            imageinfo: [{
              thumburl: 'https://upload.wikimedia.org/' + file + '.jpg',
              descriptionurl: 'https://commons.wikimedia.org/wiki/File:' + file + '.jpg',
              thumbmime: 'image/jpeg',
              extmetadata: {
                LicenseShortName: { value: 'CC BY-SA 4.0' },
                LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' },
                Artist: { value: 'Photographer ' + file }
              }
            }]
          }]
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const slides = Array.from({ length: 7 }, (_, index) => ({
      title: 'Slide ' + (index + 1),
      points: ['Original academic point ' + (index + 1), 'Second meaningful point ' + (index + 1)],
      speakerNotes: 'Original speaker notes remain unchanged.',
      visualLayout: 'hero-split-image',
      imageSearchTerms: 'research topic ' + (index + 1),
      sources: ['Existing source ' + (index + 1)]
    }));

    const result = await enrichSlidesWithLicensedImages(slides);
    const enriched = result.filter(slide => Boolean(slide['imageUrl']));

    expect(result).toHaveLength(7);
    expect(enriched).toHaveLength(6);
    expect(new Set(enriched.map(slide => slide['imageUrl'])).size).toBe(6);
    expect(result[6]['imageUrl']).toBeUndefined();
    expect(result[6]['visualLayout']).toBe('bento-grid');
    expect(result[0]['points']).toEqual(slides[0].points);
    expect(result[0]['speakerNotes']).toBe(slides[0].speakerNotes);
    expect(result[0]['sources']).toEqual(slides[0].sources);
    expect((result[0]['visualData'] as { image: { license: string; attribution: string } }).image)
      .toMatchObject({ license: 'CC BY-SA 4.0', attribution: expect.stringContaining('Photographer') });
  });

  it('builds a publication-count chart only on a literature/research slide', () => {
    const slides = [
      { title: 'پێناسەی بابەت', points: ['چەمکی سەرەکی'], sources: [] },
      { title: 'پێداچوونەوەی توێژینەوەکان', points: ['بەڵگەی ئەکادیمی'], sources: [] }
    ];
    const result = attachOpenAlexPublicationTrend(
      slides,
      [
        { year: '2022', count: 14 },
        { year: '2023', count: 18 },
        { year: '2024', count: 23 }
      ],
      'education',
      '2026-12-30T00:00:00.000Z'
    );

    expect(result[0]).toEqual(slides[0]);
    const enriched = result[1] as Record<string, unknown>;
    const visualData = enriched['visualData'] as { chart: { labels: string[]; datasets: { data: number[] }[] } };
    expect(visualData.chart.labels).toEqual(['2022', '2023', '2024']);
    expect(visualData.chart.datasets[0].data).toEqual([14, 18, 23]);
    expect(enriched['sources']).toEqual(expect.arrayContaining([expect.stringContaining('OpenAlex API')]));
    expect(enriched['speakerNotes']).toContain('بەڵگەی ئەنجامی ڕاستەقینەی دیاردەکە نین');
  });

  it('treats unavailable registry calls as an empty result rather than failing generation', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('network unavailable'));
    expect(await searchOpenAlexEvidence('climate science')).toEqual([]);
    expect(await searchOpenAlexPublicationTrend('climate science')).toEqual([]);
  });
});
