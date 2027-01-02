import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcademicRefsService } from './academic-refs.service';

describe('AcademicRefsService', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it('searches both registries and preserves original non-Latin metadata', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async input => {
      const url = String(input);
      if (url.includes('api.crossref.org')) {
        return new Response(JSON.stringify({
          message: {
            items: [{
              DOI: '10.1000/kurdish-study',
              title: ['کاریگەریی خوێندنەوە لەسەر زمان'],
              author: [{ given: 'ئاوات', family: 'محەمەد' }],
              published: { 'date-parts': [[2024]] },
              'container-title': ['گۆڤاری زانست']
            }]
          }
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        results: [{
          id: 'https://openalex.org/W1',
          doi: 'https://doi.org/10.1000/kurdish-study',
          title: 'کاریگەریی خوێندنەوە لەسەر زمان',
          publication_year: 2024,
          authorships: [{ author: { display_name: 'ئاوات محەمەد' } }],
          primary_location: { source: { display_name: 'گۆڤاری زانست' } }
        }]
      }), { status: 200 });
    });

    const service = new AcademicRefsService();
    const result = await service.search('خوێندنەوە و زمان');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].provider).toBe('Crossref');
    expect(result.items[0].title).toBe('کاریگەریی خوێندنەوە لەسەر زمان');
    expect(service.format(result.items[0], 'apa7')).toContain('https://doi.org/10.1000/kurdish-study');
    expect(service.format(result.items[0], 'harvard')).toContain('Available at:');
  });

  it('caches the same query in memory for subsequent searches', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ results: [], message: { items: [] } }), { status: 200 }));
    const service = new AcademicRefsService();
    await service.search('climate adaptation');
    await service.search('climate adaptation');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports rate limiting and never invents results', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response('', { status: 429 }));
    const service = new AcademicRefsService();
    const result = await service.search('missing academic paper');
    expect(result.items).toEqual([]);
    expect(result.rateLimited).toBe(true);
    expect(result.unavailable).toBe(false);
  });

  it('returns unavailable when both public registries fail', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('network unavailable'));
    const service = new AcademicRefsService();
    const result = await service.search('a topic with no network');
    expect(result.items).toEqual([]);
    expect(result.unavailable).toBe(true);
  });
});
