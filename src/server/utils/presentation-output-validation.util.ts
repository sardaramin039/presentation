export class PresentationOutputValidationError extends Error {
  public readonly code = 'AI_OUTPUT_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'PresentationOutputValidationError';
  }
}

export interface ValidatedGeneratedPresentation {
  title: string;
  slides: Record<string, unknown>[];
}

const VALID_VISUAL_LAYOUTS = new Set([
  'hero-split-image',
  'bento-grid',
  'stat-kpi-dashboard',
  'chart-insight',
  'process-timeline',
  'comparison-table',
  'scientific-diagram'
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeSource(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function boundedString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function normalizePoint(value: string): string {
  return normalizeSource(value)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generation currently receives bibliographic records, not an independently
 * verified numeric dataset. Block measurable quantities and sample/count
 * claims even when they are written without a percent sign. Standalone years
 * remain valid for historical and bibliographic context.
 */
function hasUngroundedQuantitativeClaim(value: string): boolean {
  const percentage = /(?:[0-9٠-٩۰-۹]+(?:[.,٫٬][0-9٠-٩۰-۹]+)?\s*(?:%|٪|percent(?:age)?)|(?:%|٪)\s*[0-9٠-٩۰-۹]+)/iu;
  const numberWithUnit = /[0-9٠-٩۰-۹]+(?:[.,٫٬][0-9٠-٩۰-۹]+)?\s*(?:خوێندکار(?:ان)?|قوتابی(?:ان)?|بەشداربوو(?:ان)?|کەس|نەخۆش(?:ان)?|بەکارهێنەر(?:ان)?|نموونە|نمونە|خێزان(?:ەکان)?|طالب(?:ة|ات|ون|ين)?|طلاب|مشارك(?:ة|ات|ون|ين)?|مرضى|مريض|شخص|أشخاص|عينة|عينات|أسرة|مستخدم(?:ون|ين)?|students?|pupils?|participants?|respondents?|people|persons?|patients?|cases?|samples?|subjects?|households?|workers?|users?|employees?|dollars?|euros?|pounds?|dinars?|kilomet(?:er|re)s?|miles?|meters?|metres?|centimeters?|centimetres?|millimeters?|millimetres?|km|cm|mm|kg|grams?|tonnes?|tons?|lit(?:er|re)s?|hours?|minutes?|seconds?|degrees?|celsius|fahrenheit|کیلۆمەتر|کیلومەتەر|کیلۆگرام|گرام|مەتر|مەتەر|سانتیمەتر|میلیمەتر|کاتژمێر|خولەک|چرکە|دینار|دۆلار|یۆرۆ|پاوەند|كيلومتر|كيلوغرام|غرام|متر|سنتيمتر|ملليمتر|ساعة|ساعات|دقيقة|دقائق|ثانية|ثواني|دينار|دولار|هەزار|ملیۆن|میلیۆن|میلیارد|ملیار|ألف|مليون|مليار|thousands?|millions?|billions?)(?=$|[^\p{L}])/iu;
  const unitWithNumber = /(?:خوێندکار(?:ان)?|قوتابی(?:ان)?|بەشداربوو(?:ان)?|کەس|نەخۆش(?:ان)?|بەکارهێنەر(?:ان)?|نموونە|نمونە|خێزان(?:ەکان)?|طلاب|مشارك(?:ة|ات|ون|ين)?|مرضى|مريض|شخص|أشخاص|عينة|عينات|أسرة|مستخدم(?:ون|ين)?|students?|pupils?|participants?|respondents?|people|persons?|patients?|cases?|samples?|subjects?|households?|workers?|users?|employees?)\s*[:：=]?\s*[0-9٠-٩۰-۹]+(?:[.,٫٬][0-9٠-٩۰-۹]+)?/iu;
  const explicitCount = /(?:ژمارەی|کۆی|ڕێژەی|عدد|مجموع|number of|total of|count of)(?:\s+[\p{L}]+){0,3}\s*[:：=]?\s*[0-9٠-٩۰-۹]+(?:[.,٫٬][0-9٠-٩۰-۹]+)?/iu;

  return percentage.test(value) ||
    numberWithUnit.test(value) ||
    unitWithNumber.test(value) ||
    explicitCount.test(value);
}

function validateComparisonTable(raw: unknown, slideNumber: number): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined;
  const headers = Array.isArray(raw['headers'])
    ? raw['headers'].slice(0, 6).map(value => boundedString(value, 100))
    : [];
  const rows = Array.isArray(raw['rows'])
    ? raw['rows'].slice(0, 8).map(row =>
        Array.isArray(row) ? row.slice(0, 6).map(value => boundedString(value, 300)) : []
      )
    : [];

  if (headers.length < 2 || headers.some(header => !header)) return undefined;
  if (rows.length === 0 || rows.some(row => row.length !== headers.length || row.some(cell => !cell))) {
    throw new PresentationOutputValidationError('خشتەی بەراوردی سلایدی ' + slideNumber + ' پێکهاتەی نادروستی هەیە.');
  }

  return { headers, rows };
}

/**
 * Rejects incomplete/structurally inconsistent AI output and returns an explicit
 * allowlist only. The current generation API accepts bibliography strings, not
 * a structured, verified dataset; therefore model-generated numeric statistics
 * cannot be grounded and are deliberately never forwarded to the browser.
 */
export function validateGeneratedPresentationOutput(
  raw: unknown,
  expectedSlideCount: number,
  providedSources: readonly string[] = []
): ValidatedGeneratedPresentation {
  if (!isRecord(raw)) {
    throw new PresentationOutputValidationError('وەڵامی Gemini پێکهاتەی JSON ـی دروستی نییە.');
  }

  const title = boundedString(raw['title'], 240);
  if (!title) {
    throw new PresentationOutputValidationError('ناونیشانی پرێزێنتەیشن بەتاڵە یان نادروستە.');
  }

  const slides = raw['slides'];
  if (
    !Number.isInteger(expectedSlideCount) ||
    expectedSlideCount < 1 ||
    expectedSlideCount > 15 ||
    !Array.isArray(slides) ||
    slides.length !== expectedSlideCount
  ) {
    throw new PresentationOutputValidationError(
      'ژمارەی سلایدەکانی وەڵامی Gemini دەبێت ڕێک ' + expectedSlideCount + ' بێت.'
    );
  }

  const allowedSources = new Map<string, string>();
  for (const source of providedSources) {
    if (typeof source === 'string' && source.trim()) {
      const normalized = normalizeSource(source);
      if (normalized && !allowedSources.has(normalized)) allowedSources.set(normalized, source.trim());
    }
  }

  const seenSlideTitles = new Set<string>();
  const seenSlidePoints = new Set<string>();
  const validatedSlides = slides.map((slide, index): Record<string, unknown> => {
    const slideNumberExpected = index + 1;
    if (!isRecord(slide)) {
      throw new PresentationOutputValidationError('سلایدی ' + slideNumberExpected + ' پێکهاتەی دروستی نییە.');
    }

    if (slide['slideNumber'] !== slideNumberExpected) {
      throw new PresentationOutputValidationError('ژمارەی سلایدی ' + slideNumberExpected + ' ڕیزبەندیی دروستی نییە.');
    }

    const slideTitle = boundedString(slide['title'], 240);
    const subtitle = boundedString(slide['subtitle'], 500);
    const speakerNotes = boundedString(slide['speakerNotes'], 12_000);
    const visualSuggestion = boundedString(slide['visualSuggestion'], 1_000);
    const imageSearchTerms = boundedString(slide['imageSearchTerms'], 180);
    const requestedLayout = boundedString(slide['visualLayout'], 80);
    const points = Array.isArray(slide['points'])
      ? slide['points'].map(point => boundedString(point, 500)).filter(Boolean)
      : [];

    if (!slideTitle) {
      throw new PresentationOutputValidationError('ناونیشانی سلایدی ' + slideNumberExpected + ' بەتاڵە.');
    }
    const normalizedTitle = normalizeSource(slideTitle);
    if (seenSlideTitles.has(normalizedTitle)) {
      throw new PresentationOutputValidationError('ناونیشانی سلایدی ' + slideNumberExpected + ' دووبارە بووەتەوە؛ هەر سلایدێک دەبێت تەوەرێکی جیاواز بگرێتەوە.');
    }
    seenSlideTitles.add(normalizedTitle);
    if (points.length < 2 || points.length > 6) {
      throw new PresentationOutputValidationError('سلایدی ' + slideNumberExpected + ' دەبێت لە نێوان ٢ تا ٦ خاڵی هەبێت.');
    }
    if (points.some(point => point.length < 12)) {
      throw new PresentationOutputValidationError('هەموو خاڵەکانی سلایدی ' + slideNumberExpected + ' دەبێت زانیاریی بەمانا و ڕوون بگەیەنن.');
    }
    for (const point of points) {
      const normalizedPoint = normalizePoint(point);
      if (seenSlidePoints.has(normalizedPoint)) {
        throw new PresentationOutputValidationError(
          'خاڵێکی ناوەڕۆکی لە زیاتر لە یەک شوێندا دووبارە بووەتەوە؛ هەر سلایدێک دەبێت زانیاریی جیاواز بگەیەنێت.'
        );
      }
      seenSlidePoints.add(normalizedPoint);
    }
    const speakerWordCount = speakerNotes.split(/\s+/u).filter(Boolean).length;
    // Match the generation brief: a full script, not a short note. A single-slide
    // deck serves as both opening and closing, so use the closing threshold.
    const minimumSpeakerWords = slides.length === 1
      ? 60
      : slideNumberExpected === 1
        ? 40
        : slideNumberExpected === slides.length
          ? 60
          : 80;
    if (!speakerNotes || speakerWordCount < minimumSpeakerWords) {
      throw new PresentationOutputValidationError(
        'وتەی پێشکەشکاری سلایدی ' + slideNumberExpected +
        ' دەبێت لانیکەم ' + minimumSpeakerWords + ' وشەی تەواوی هەبێت؛ ئێستا ' +
        speakerWordCount + ' وشەیە.'
      );
    }
    if (!visualSuggestion) {
      throw new PresentationOutputValidationError('پێشنیاری دیزاینی سلایدی ' + slideNumberExpected + ' نادروستە.');
    }
    if (!VALID_VISUAL_LAYOUTS.has(requestedLayout)) {
      throw new PresentationOutputValidationError('شێوازی دیزاینی سلایدی ' + slideNumberExpected + ' ناسراو نییە.');
    }

    const rawSlideSources = Array.isArray(slide['sources']) ? slide['sources'] : [];
    const safeSources = [...new Set(rawSlideSources
      .filter((source): source is string => typeof source === 'string')
      .map(source => allowedSources.get(normalizeSource(source)))
      .filter((source): source is string => Boolean(source)))];

    const comparisonTable = validateComparisonTable(slide['comparisonTable'], slideNumberExpected);
    // Never select a visual layout that has no renderable data behind it.
    const visualLayout = requestedLayout === 'stat-kpi-dashboard' ||
      requestedLayout === 'chart-insight' ||
      requestedLayout === 'scientific-diagram' ||
      (requestedLayout === 'comparison-table' && !comparisonTable)
      ? 'bento-grid'
      : requestedLayout;
    const tableHeaders = comparisonTable?.['headers'];
    const tableRows = comparisonTable?.['rows'];
    const tableText = Array.isArray(tableHeaders) && Array.isArray(tableRows)
      ? [...tableHeaders, ...tableRows.flat()]
        .filter((cell): cell is string => typeof cell === 'string')
        .join(' ')
      : '';
    const quantitativeText = [
      slideTitle,
      subtitle,
      speakerNotes,
      visualSuggestion,
      ...points,
      tableText
    ].join(' ');
    if (hasUngroundedQuantitativeClaim(quantitativeText)) {
      throw new PresentationOutputValidationError(
        'بانگەشەی ژمارەیی یان پێوانەیی بێ داتاسێتی پشتڕاستکراو ڕێگەپێدراو نییە؛ ساڵە سەربەخۆکان وەک ٢٠٢٤ بە تەنها ڕێگرییان لێ ناکرێت.'
      );
    }

    return {
      slideNumber: slideNumberExpected,
      title: slideTitle,
      ...(subtitle ? { subtitle } : {}),
      points,
      speakerNotes,
      visualSuggestion,
      visualLayout,
      ...(imageSearchTerms ? { imageSearchTerms } : {}),
      sources: safeSources,
      ...(comparisonTable ? { comparisonTable } : {})
    };
  });

  if (allowedSources.size > 0 && !validatedSlides.some(slide =>
    Array.isArray(slide['sources']) && (slide['sources'] as string[]).length > 0
  )) {
    throw new PresentationOutputValidationError(
      'تۆماری سەرچاوەی بەردەست هەیە، بەڵام هیچ سلایدێک بە سەرچاوەی پشتگیری نەکراوە.'
    );
  }

  const lastSlide = validatedSlides[validatedSlides.length - 1];
  const closingText = (String(lastSlide['title'] ?? '') + ' ' + String(lastSlide['subtitle'] ?? '')).toLocaleLowerCase();
  if (!/سوپاس|پرسیار\s*و\s*وەڵام|q\s*&\s*a|گفتوگۆی\s*کۆتایی/.test(closingText)) {
    throw new PresentationOutputValidationError('سلایدی کۆتایی دەبێت سوپاسگوزاری یان پرسیار و وەڵام (Q&A) لەخۆبگرێت.');
  }

  return { title, slides: validatedSlides };
}
