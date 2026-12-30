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

/**
 * Rejects incomplete or structurally inconsistent AI output before it reaches
 * the editor, and only preserves slide sources copied from user-supplied records.
 */
export function validateGeneratedPresentationOutput(
  raw: unknown,
  expectedSlideCount: number,
  providedSources: readonly string[] = []
): ValidatedGeneratedPresentation {
  if (!isRecord(raw)) {
    throw new PresentationOutputValidationError('وەڵامی Gemini پێکهاتەی JSON ـی دروستی نییە.');
  }

  const title = typeof raw['title'] === 'string' ? raw['title'].trim() : '';
  if (!title || title.length > 240) {
    throw new PresentationOutputValidationError('ناونیشانی پرێزێنتەیشن بەتاڵە یان زۆر درێژە.');
  }

  const slides = raw['slides'];
  if (!Array.isArray(slides) || slides.length !== expectedSlideCount) {
    throw new PresentationOutputValidationError(
      `ژمارەی سلایدەکانی وەڵامی Gemini دەبێت ڕێک ${expectedSlideCount} بێت.`
    );
  }

  const allowedSources = new Set(
    providedSources.filter(source => typeof source === 'string' && source.trim()).map(normalizeSource)
  );

  const validatedSlides = slides.map((slide, index): Record<string, unknown> => {
    if (!isRecord(slide)) {
      throw new PresentationOutputValidationError(`سلایدی ${index + 1} پێکهاتەی دروستی نییە.`);
    }

    const slideNumber = slide['slideNumber'];
    if (slideNumber !== index + 1) {
      throw new PresentationOutputValidationError(`ژمارەی سلایدی ${index + 1} ڕیزبەندیی دروستی نییە.`);
    }

    const slideTitle = typeof slide['title'] === 'string' ? slide['title'].trim() : '';
    const speakerNotes = typeof slide['speakerNotes'] === 'string' ? slide['speakerNotes'].trim() : '';
    const visualSuggestion = typeof slide['visualSuggestion'] === 'string'
      ? slide['visualSuggestion'].trim()
      : '';
    const points = Array.isArray(slide['points'])
      ? slide['points'].filter((point): point is string => typeof point === 'string').map(point => point.trim()).filter(Boolean)
      : [];
    const visualLayout = typeof slide['visualLayout'] === 'string' ? slide['visualLayout'] : '';

    if (!slideTitle || slideTitle.length > 240) {
      throw new PresentationOutputValidationError(`ناونیشانی سلایدی ${index + 1} بەتاڵە یان زۆر درێژە.`);
    }
    if (points.length < 2 || points.length > 6) {
      throw new PresentationOutputValidationError(`سلایدی ${index + 1} دەبێت لە نێوان ٢ تا ٦ خاڵی هەبێت.`);
    }
    if (!speakerNotes || speakerNotes.length > 12000) {
      throw new PresentationOutputValidationError(`وتەی پێشکەشکاری سلایدی ${index + 1} نادروستە.`);
    }
    if (!visualSuggestion || visualSuggestion.length > 1000) {
      throw new PresentationOutputValidationError(`پێشنیاری دیزاینی سلایدی ${index + 1} نادروستە.`);
    }
    if (!VALID_VISUAL_LAYOUTS.has(visualLayout)) {
      throw new PresentationOutputValidationError(`شێوازی دیزاینی سلایدی ${index + 1} ناسراو نییە.`);
    }

    const rawSlideSources = Array.isArray(slide['sources']) ? slide['sources'] : [];
    const safeSources = rawSlideSources
      .filter((source): source is string => typeof source === 'string')
      .map(source => source.trim())
      .filter(source => source && allowedSources.has(normalizeSource(source)));

    return {
      ...slide,
      slideNumber,
      title: slideTitle,
      points,
      speakerNotes,
      visualSuggestion,
      visualLayout,
      sources: [...new Set(safeSources)]
    };
  });

  const lastSlide = validatedSlides[validatedSlides.length - 1];
  const closingText = `${String(lastSlide['title'] ?? '')} ${String(lastSlide['subtitle'] ?? '')}`.toLocaleLowerCase();
  if (!/سوپاس|پرسیار\s*و\s*وەڵام|q\s*&\s*a|گفتوگۆی\s*کۆتایی/.test(closingText)) {
    throw new PresentationOutputValidationError('سلایدی کۆتایی دەبێت سوپاسگوزاری یان پرسیار و وەڵام (Q&A) لەخۆبگرێت.');
  }

  return { title, slides: validatedSlides };
}

