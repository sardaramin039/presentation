import { verifyOpenAlexRecordsWithCrossref } from './crossref-evidence-verification.util';

export interface OpenAlexEvidenceRecord {
  reference: string;
  title: string;
  abstract: string;
  publicationYear?: number;
  doi?: string;
  recordUrl: string;
  crossrefStatus?: 'verified' | 'metadata_mismatch' | 'not_found' | 'unavailable' | 'no_doi';
}

export interface LicensedCommonsImage {
  url: string;
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
  attribution: string;
  description: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
}

interface OpenAlexWork {
  id?: string;
  title?: string;
  publication_year?: number;
  doi?: string;
  is_retracted?: boolean;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: {
    landing_page_url?: string;
    source?: { display_name?: string };
  };
  abstract_inverted_index?: Record<string, number[]>;
}

interface CommonsImageInfo {
  thumburl?: string;
  descriptionurl?: string;
  thumbmime?: string;
  mime?: string;
  extmetadata?: Record<string, { value?: string }>;
}

interface CommonsSearchPage {
  title?: string;
  imageinfo?: CommonsImageInfo[];
}

function plainText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function reconstructAbstract(index: Record<string, number[]> | undefined): string {
  if (!index || typeof index !== 'object') return '';
  const words: { position: number; word: string }[] = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const position of positions) {
      if (Number.isInteger(position) && position >= 0 && position < 4000) {
        words.push({ position, word });
      }
    }
  }
  words.sort((a, b) => a.position - b.position);
  return words.map(item => item.word).join(' ').replace(/\s+/g, ' ').trim().slice(0, 1800);
}

function buildOpenAlexReference(work: OpenAlexWork): string {
  const authors = (work.authorships || [])
    .map(item => plainText(item.author?.display_name, 100))
    .filter(Boolean)
    .slice(0, 5);
  const authorText = authors.length > 0
    ? authors.join('; ') + ((work.authorships?.length || 0) > authors.length ? '; et al.' : '')
    : 'Author not listed in OpenAlex record';
  const year = Number.isInteger(work.publication_year) ? String(work.publication_year) : 'n.d.';
  const title = plainText(work.title, 400);
  const journal = plainText(work.primary_location?.source?.display_name, 180);
  const doi = typeof work.doi === 'string' ? work.doi.trim() : '';
  const canonicalDoi = doi
    ? (doi.startsWith('http') ? doi : 'https://doi.org/' + doi.replace(/^doi:\s*/i, ''))
    : '';
  const recordUrl = typeof work.id === 'string' && work.id.startsWith('https://openalex.org/')
    ? work.id
    : '';
  return [
    authorText + ' (' + year + ').',
    title + '.',
    journal ? journal + '.' : '',
    canonicalDoi || recordUrl,
    recordUrl ? '(OpenAlex record: ' + recordUrl + ')' : ''
  ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
}

/**
 * Retrieves a small, bounded set of OpenAlex works with actual indexed abstracts.
 * The abstract is context, not full text; retracted records are excluded.
 * Failure is non-fatal so presentation generation can continue without research data.
 */
export async function searchOpenAlexEvidence(topic: string): Promise<OpenAlexEvidenceRecord[]> {
  const query = topic.trim().slice(0, 240);
  if (!query) return [];

  try {
    const params = new URLSearchParams({
      search: query,
      select: 'id,doi,title,publication_year,authorships,primary_location,abstract_inverted_index,is_retracted',
      per_page: '8'
    });
    const response = await fetch('https://api.openalex.org/works?' + params.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'AsoPresentationStudio/1.0' },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) return [];

    const payload = await response.json() as { results?: OpenAlexWork[] };
    const records = (payload.results || [])
      .filter(work => work && work.is_retracted !== true && plainText(work.title, 400).length > 0)
      .map(work => {
        const recordUrl = typeof work.id === 'string' && work.id.startsWith('https://openalex.org/')
          ? work.id
          : '';
        const abstract = reconstructAbstract(work.abstract_inverted_index);
        return {
          reference: buildOpenAlexReference(work),
          title: plainText(work.title, 400),
          abstract,
          publicationYear: Number.isInteger(work.publication_year) ? work.publication_year : undefined,
          doi: typeof work.doi === 'string' ? work.doi : undefined,
          recordUrl
        };
      })
      .filter(record => Boolean(record.recordUrl && record.abstract.length >= 160 && record.reference))
      .slice(0, 5);

    // DOI-bearing records are cross-checked before they are exposed as citeable
    // research context. Metadata conflicts are excluded; outages remain clearly
    // labelled as unverified rather than being mistaken for successful checks.
    const checks = await verifyOpenAlexRecordsWithCrossref(records);
    return checks.flatMap(check => {
      if (check.status === 'metadata_mismatch' || check.status === 'not_found') return [];
      const statusLabel = check.status === 'verified'
        ? 'Crossref DOI/title/year verified'
        : check.status === 'no_doi'
          ? 'OpenAlex record only; no DOI available; unverified'
          : 'Crossref unavailable; metadata unverified';
      return [{
        ...check.record,
        crossrefStatus: check.status,
        reference: check.record.reference + ' [' + statusLabel + ']'
      }];
    });
  } catch {
    return [];
  }
}

function isPermissiveImageLicense(shortName: string): boolean {
  const normalized = plainText(shortName, 100).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normalized) return false;
  // Excludes NonCommercial and NoDerivatives variants.
  return /^(?:cc0(?: 1\.0)?|public domain(?: mark)?|cc by(?: 2\.0| 2\.5| 3\.0| 4\.0)?|cc by-sa(?: 2\.0| 2\.5| 3\.0| 4\.0)?)$/i.test(normalized);
}

function safeHttpsUrl(value: unknown, allowedHost?: string): string {
  if (typeof value !== 'string' || value.length > 2000) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return '';
    if (allowedHost && url.hostname !== allowedHost) return '';
    return url.toString();
  } catch {
    return '';
  }
}

/**
 * Searches Commons and returns only a real raster thumbnail with explicit
 * attribution and a permissive licence. Images without machine-readable
 * licensing metadata are deliberately skipped.
 */
export async function searchWikimediaCommonsImage(query: string): Promise<LicensedCommonsImage | null> {
  const cleanQuery = plainText(query, 180);
  if (cleanQuery.length < 3) return null;

  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: cleanQuery,
      gsrnamespace: '6',
      gsrlimit: '8',
      prop: 'imageinfo',
      iiprop: 'url|mime|extmetadata',
      iiurlwidth: '1000',
      format: 'json',
      formatversion: '2'
    });
    const response = await fetch('https://commons.wikimedia.org/w/api.php?' + params.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'AsoPresentationStudio/1.0 (Wikimedia Commons image attribution)' },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) return null;

    const payload = await response.json() as { query?: { pages?: CommonsSearchPage[] } };
    for (const page of payload.query?.pages || []) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const mime = info.thumbmime || info.mime || '';
      if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') continue;

      const imageUrl = safeHttpsUrl(info.thumburl, 'upload.wikimedia.org');
      const sourceUrl = safeHttpsUrl(info.descriptionurl, 'commons.wikimedia.org');
      if (!imageUrl || !sourceUrl) continue;

      const metadata = info.extmetadata || {};
      const license = plainText(metadata['LicenseShortName']?.value, 100);
      if (!isPermissiveImageLicense(license)) continue;

      const attribution = plainText(metadata['Artist']?.value || metadata['Credit']?.value, 240);
      if (!attribution) continue;
      const description = plainText(
        metadata['ImageDescription']?.value || page.title || cleanQuery,
        300
      );

      return {
        url: imageUrl,
        sourceUrl,
        license,
        licenseUrl: safeHttpsUrl(metadata['LicenseUrl']?.value),
        attribution,
        description,
        mime
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Adds a maximum of six relevant, licensed Commons images to a deck.
 * Text, citations, tables and numeric claims are not modified.
 */
export async function enrichSlidesWithLicensedImages<T extends Record<string, unknown>>(
  slides: T[]
): Promise<T[]> {
  const eligible = slides
    .map((slide, index) => ({ slide, index }))
    .filter(({ slide }) => {
      const title = plainText(slide['title'], 240).toLowerCase();
      const query = plainText(slide['imageSearchTerms'], 180);
      const layout = plainText(slide['visualLayout'], 80);
      const isClosing = /سوپاس|پرسیار\s*و\s*وەڵام|q\s*&\s*a|گفتوگۆی\s*کۆتایی|references|سەرچاوەکان/.test(title);
      const isStructured = layout === 'comparison-table' || layout === 'process-timeline' || layout === 'scientific-diagram' || layout === 'chart-insight' || layout === 'stat-kpi-dashboard';
      return query.length >= 3 && !isClosing && !isStructured;
    })
    .slice(0, 6);

  const usedUrls = new Set<string>();
  const enriched = await Promise.all(eligible.map(async ({ slide, index }) => {
    const query = plainText(slide['imageSearchTerms'], 180);
    const asset = await searchWikimediaCommonsImage(query);
    if (!asset || usedUrls.has(asset.url)) return { index, slide };
    usedUrls.add(asset.url);

    const existingVisualData = slide['visualData'] && typeof slide['visualData'] === 'object'
      ? slide['visualData'] as Record<string, unknown>
      : {};
    const existingImage = existingVisualData['image'] && typeof existingVisualData['image'] === 'object'
      ? existingVisualData['image'] as Record<string, unknown>
      : {};

    const updatedSlide = {
      ...slide,
      imageUrl: asset.url,
      visualLayout: 'hero-split-image',
      visualData: {
        ...existingVisualData,
        layout: 'hero-split-image',
        transition: existingVisualData['transition'] || 'fade',
        image: {
          ...existingImage,
          url: asset.url,
          searchQuery: query,
          alt: asset.description || plainText(slide['title'], 240),
          position: 'right',
          sourceUrl: asset.sourceUrl,
          license: asset.license,
          licenseUrl: asset.licenseUrl,
          attribution: asset.attribution
        }
      }
    } as T;
    return { index, slide: updatedSlide };
  }));

  const result = [...slides];
  for (const item of enriched) result[item.index] = item.slide;

  // If no eligible photo was found, render the slide as a complete content grid
  // rather than leaving the image half of a split layout empty.
  return result.map(slide => {
    if (slide['visualLayout'] !== 'hero-split-image' || slide['imageUrl']) return slide;
    const visualData = slide['visualData'] && typeof slide['visualData'] === 'object'
      ? slide['visualData'] as Record<string, unknown>
      : {};
    return {
      ...slide,
      visualLayout: 'bento-grid',
      visualData: { ...visualData, layout: 'bento-grid' }
    } as T;
  });
}

/**
 * Returns a topic-scoped bibliometric series. It counts OpenAlex-indexed works
 * matching the query by publication year; it is not a real-world outcome metric.
 */
export async function searchOpenAlexPublicationTrend(
  topic: string,
  firstYear = 2016,
  lastYear = 2025
): Promise<{ year: string; count: number }[]> {
  const query = topic.trim().slice(0, 240);
  if (!query || firstYear > lastYear) return [];
  try {
    const params = new URLSearchParams({
      search: query,
      filter: 'publication_year:' + firstYear + '-' + lastYear,
      group_by: 'publication_year',
      per_page: '50'
    });
    const response = await fetch('https://api.openalex.org/works?' + params.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'AsoPresentationStudio/1.0' },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) return [];
    const payload = await response.json() as {
      group_by?: { key?: string; count?: number }[];
    };
    return (payload.group_by || [])
      .filter(item => /^\d{4}$/.test(item.key || '') && Number.isInteger(item.count) && (item.count || 0) >= 0)
      .map(item => ({ year: item.key as string, count: item.count as number }))
      .sort((a, b) => a.year.localeCompare(b.year))
      .filter(item => Number(item.year) >= firstYear && Number(item.year) <= lastYear);
  } catch {
    return [];
  }
}

export function attachOpenAlexPublicationTrend<T extends Record<string, unknown>>(
  slides: T[],
  trend: { year: string; count: number }[],
  topic: string,
  retrievedAt = new Date().toISOString()
): T[] {
  if (trend.length < 3) return slides;
  const targetIndex = slides.findIndex(slide => {
    const title = plainText(slide['title'], 240);
    const points = Array.isArray(slide['points']) ? slide['points'].join(' ') : '';
    return /توێژینەوە|پێداچوونەوە|ئەدەبیاتی|literature|research review|publication trend/i.test(title + ' ' + points);
  });
  if (targetIndex < 0) return slides;

  const target = slides[targetIndex];
  const existingVisualData = target['visualData'] && typeof target['visualData'] === 'object'
    ? target['visualData'] as Record<string, unknown>
    : {};
  const reference = 'OpenAlex API: شمارەی توێژینەوە تۆمارکراوە هاوشێوەکان بەپێی ساڵ بۆ گەڕانی «' +
    plainText(topic, 120) + '»؛ وەرگیراوە لە ' + retrievedAt.slice(0, 10) +
    '. ئەم داتایە تەنها پێوانەی تۆمارەکانی OpenAlex ـە، نەک پێوانەی ڕووداوێکی جیهانی.';

  const updated = {
    ...target,
    visualLayout: 'chart-insight',
    speakerNotes: plainText(target['speakerNotes'], 10000) +
      '\n\nتێبینیی داتا: ئەم چارتە ژمارەی بەرهەمە ئەکادیمییە تۆمارکراوەکان لە OpenAlex پیشان دەدات کە بە وشەی گەڕانی بابەتەکە هاوتان؛ بەرهەمەکانی ٢٠٢٦ بەهۆی ساڵی ناتەواوەوە لە چارتەکەدا نیین. ئەم ژمارانە بەڵگەی ئەنجامی ڕاستەقینەی دیاردەکە نین.' ,
    sources: Array.isArray(target['sources'])
      ? [...new Set([...(target['sources'] as string[]), reference])]
      : [reference],
    visualData: {
      ...existingVisualData,
      layout: 'chart-insight',
      transition: existingVisualData['transition'] || 'fade',
      chart: {
        type: 'line',
        title: 'ژمارەی توێژینەوە تۆمارکراوەکان لە OpenAlex بەپێی ساڵ',
        labels: trend.map(item => item.year),
        datasets: [{ label: 'توێژینەوەی تۆمارکراو', data: trend.map(item => item.count) }]
      }
    }
  } as T;
  const result = [...slides];
  result[targetIndex] = updated;
  return result;
}
