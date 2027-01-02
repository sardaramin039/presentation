import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyOpenAlexRecordsWithCrossref } from './crossref-evidence-verification.util';

describe('Crossref evidence verification', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('verifies DOI, title and compatible publication year', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      message: {
        DOI: '10.1000/example',
        title: ['Evidence in education: a systematic review'],
        published: { 'date-parts': [[2024, 3, 1]] }
      }
    }), { status: 200 }));

    const [result] = await verifyOpenAlexRecordsWithCrossref([{
      doi: 'https://doi.org/10.1000/example',
      title: 'Evidence in education: a systematic review',
      publicationYear: 2024
    }], fetcher);

    expect(result.status).toBe('verified');
    expect(result.crossrefYear).toBe(2024);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('flags a DOI whose Crossref title does not match the OpenAlex title', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      message: {
        DOI: '10.1000/example',
        title: ['An unrelated clinical trial'],
        published: { 'date-parts': [[2024]] }
      }
    }), { status: 200 }));

    const [result] = await verifyOpenAlexRecordsWithCrossref([{
      doi: '10.1000/example',
      title: 'Evidence in education',
      publicationYear: 2024
    }], fetcher);

    expect(result.status).toBe('metadata_mismatch');
  });

  it('flags a publication year conflict beyond the one-year tolerance', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      message: {
        DOI: '10.1000/example',
        title: ['Evidence in education'],
        published: { 'date-parts': [[2019]] }
      }
    }), { status: 200 }));

    const [result] = await verifyOpenAlexRecordsWithCrossref([{
      doi: '10.1000/example',
      title: 'Evidence in education',
      publicationYear: 2024
    }], fetcher);

    expect(result.status).toBe('metadata_mismatch');
  });

  it('does not claim verification when Crossref cannot find a DOI', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
    const [result] = await verifyOpenAlexRecordsWithCrossref([{
      doi: '10.1000/missing',
      title: 'Missing record'
    }], fetcher);
    expect(result.status).toBe('not_found');
  });

  it('reports provider outages as unavailable and records without DOI as no_doi', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('network unavailable'));
    const results = await verifyOpenAlexRecordsWithCrossref([
      { doi: '10.1000/unavailable', title: 'Network unavailable' },
      { title: 'Record without DOI' }
    ], fetcher);

    expect(results.map(result => result.status)).toEqual(['unavailable', 'no_doi']);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('bounds the number of external metadata lookups', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      message: { DOI: '10.1000/example', title: ['A title'] }
    }), { status: 200 }));
    const records = Array.from({ length: 10 }, (_, index) => ({
      doi: '10.1000/example-' + index,
      title: 'A title'
    }));

    const results = await verifyOpenAlexRecordsWithCrossref(records, fetcher);
    expect(results).toHaveLength(8);
    expect(fetcher).toHaveBeenCalledTimes(8);
  });
});
