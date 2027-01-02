import { describe, expect, it } from 'vitest';
import {
  PresentationOutputValidationError,
  validateGeneratedPresentationOutput
} from './presentation-output-validation.util';

function makeSlide(slideNumber: number, title = 'Slide ' + slideNumber): Record<string, unknown> {
  return {
    slideNumber,
    title,
    subtitle: slideNumber === 2 ? 'سوپاس و پرسیار و وەڵام' : undefined,
    points: ['یەکەم خاڵی زانستی بۆ سلایدی ' + slideNumber, 'دووەم خاڵی زانستی بۆ سلایدی ' + slideNumber],
    speakerNotes: [
      "لەم سلایدەدا چەمکی سەرەکی بە شێوەیەکی ڕوون و ئەکادیمی پێشکەش دەکرێت. سەرەتا پێناسەی بابەتەکە دەخەینەڕوو و پاشان",
      "پەیوەندیی نێوان خاڵەکان ڕوون دەکەینەوە. ئەم شیکردنەوەیە گرنگیی هەر بەشێک و کاریگەریی ئەو لەسەر تێگەیشتنی گشتی دیاری",
      "دەکات. لە کۆتاییدا ئەنجامی ئەم باسە بە سلایدی دواتر دەبەستینەوە. بۆ ئەوەی تێگەیشتنەکە تەواو بێت، پێویستە نموونەکان",
      "لەگەڵ چوارچێوەی تیۆریی بابەتەکە بەراورد بکرێن و سنووری هەر بانگەشەیەک دیاری بکرێت. هەروەها پەیوەندیی ئەم",
      "زانیارییانە بە پرسیاری سەرەکیی پێشکەشکردنەکە ڕوون دەکەینەوە، بۆ ئەوەی گوێگر بتوانێت لە نێوان بەشەکاندا بەستەرێکی",
      "لۆژیکی ببینێت. ئەم ڕێبازە یارمەتی دەدات ناوەڕۆک تەنها زانیارییەکی جیاواز نەبێت، بەڵکوو بە شێوەیەکی ڕێکخراو بگاتە",
      "ئەنجام.",
    ].join(' '),
    visualSuggestion: 'هێڵکارییەکی ڕوون و پەیوەندیدار بە بابەتەکە',
    visualLayout: 'bento-grid',
    sources: ['سەرچاوەی ڕاستەقینەی A', 'سەرچاوەی ساختەی B']
  };
}

function makePresentation() {
  return { title: 'ناونیشانی تاقیکردنەوە', slides: [makeSlide(1), makeSlide(2)] };
}

describe('generated presentation output validation', () => {
  it('accepts exact slide counts and retains canonical user-supplied source records', () => {
    const result = validateGeneratedPresentationOutput(
      makePresentation(),
      2,
      ['سەرچاوەی ڕاستەقینەی A']
    );

    expect(result.slides).toHaveLength(2);
    expect(result.slides[0]['sources']).toEqual(['سەرچاوەی ڕاستەقینەی A']);
    expect(result.slides[1]['slideNumber']).toBe(2);
  });

  it('rejects a deck that ignores all available source records', () => {
    const payload = makePresentation();
    payload.slides.forEach(slide => { slide['sources'] = []; });

    expect(() => validateGeneratedPresentationOutput(
      payload,
      2,
      ['OpenAlex source record with a real DOI']
    )).toThrow(/هیچ سلایدێک بە سەرچاوەی پشتگیری نەکراوە/);
  });

  it('rejects a response whose number of slides differs from the requested count', () => {
    expect(() => validateGeneratedPresentationOutput(makePresentation(), 3)).toThrow(
      PresentationOutputValidationError
    );
  });

  it('rejects invalid slide numbering', () => {
    const payload = makePresentation();
    payload.slides[1] = makeSlide(4);
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/ڕیزبەندی/);
  });

  it('rejects slides missing speaker notes or containing too few points', () => {
    const payload = makePresentation();
    payload.slides[0]['speakerNotes'] = '';
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/وتەی پێشکەشکاری/);

    payload.slides[0]['speakerNotes'] = 'وتەی پێشکەشکار';
    payload.slides[0]['points'] = ['تەنها یەک خاڵ'];
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/٢ تا ٦/);
  });

  it('rejects duplicate slide titles and placeholder-length points', () => {
    const duplicateTitles = makePresentation();
    duplicateTitles.slides[1]['title'] = duplicateTitles.slides[0]['title'];
    expect(() => validateGeneratedPresentationOutput(duplicateTitles, 2)).toThrow(/دووبارە بووەتەوە/);

    const shortPoints = makePresentation();
    shortPoints.slides[0]['points'] = ['کورت', 'خاڵی دووەم'];
    expect(() => validateGeneratedPresentationOutput(shortPoints, 2)).toThrow(/بەمانا/);
  });

  it('rejects underdeveloped narration on a content slide', () => {
    const payload = makePresentation();
    payload.slides.splice(1, 0, makeSlide(2, 'Middle content slide'));
    payload.slides[2] = makeSlide(3, 'سوپاس و گفتوگۆ');
    payload.slides[1]['speakerNotes'] =
      'ئەمە تێبینییەکی کورتە بۆ سلایدی ناوەڕاست و بەس نییە بۆ پێشکەشکردنی تەواو.';
    expect(() => validateGeneratedPresentationOutput(payload, 3)).toThrow(/لانیکەم 80 وشە/);
  });

  it('requires substantial speaker notes rather than a placeholder sentence', () => {
    const payload = makePresentation();
    payload.slides[0]['speakerNotes'] = 'تێبینیی کورت.';
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/وتەی پێشکەشکاری/);
  });

  it('requires a closing Q&A or gratitude slide', () => {
    const payload = makePresentation();
    payload.slides[1] = makeSlide(2, 'کۆتایی و پوختە');
    payload.slides[1]['subtitle'] = 'پوختەی بابەت';
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/سلایدی کۆتایی/);
  });

  it('falls back to a renderable layout when a table or diagram has no data', () => {
    const missingTable = makePresentation();
    missingTable.slides[0]['visualLayout'] = 'comparison-table';
    const tableResult = validateGeneratedPresentationOutput(missingTable, 2);
    expect(tableResult.slides[0]['visualLayout']).toBe('bento-grid');

    const unsupportedDiagram = makePresentation();
    unsupportedDiagram.slides[0]['visualLayout'] = 'scientific-diagram';
    const diagramResult = validateGeneratedPresentationOutput(unsupportedDiagram, 2);
    expect(diagramResult.slides[0]['visualLayout']).toBe('bento-grid');
  });

  it('rejects unsupported visual layout names', () => {
    const payload = makePresentation();
    payload.slides[0]['visualLayout'] = 'unknown-layout';
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/شێوازی دیزاین/);
  });

  it('drops untrusted model-only fields and limits oversized text', () => {
    const payload = makePresentation();
    payload.slides[0]['systemPrompt'] = 'leak';
    payload.slides[0]['points'] = ['پ'.repeat(900), 'خاڵی دووەمی زانستی'];

    const result = validateGeneratedPresentationOutput(payload, 2);
    const slide = result.slides[0];
    expect(slide['systemPrompt']).toBeUndefined();
    expect((slide['points'] as string[])[0]).toHaveLength(500);
  });

  it('keeps a bounded image search query but drops untrusted image URLs and unknown fields', () => {
    const payload = makePresentation();
    payload.slides[0]['imageSearchTerms'] = 'renewable energy wind turbine farm';
    payload.slides[0]['imageUrl'] = 'https://example.com/fake-image.jpg';
    payload.slides[0]['visualData'] = { image: { url: 'https://example.com/untrusted.jpg' } };

    const result = validateGeneratedPresentationOutput(payload, 2);
    expect(result.slides[0]['imageSearchTerms']).toBe('renewable energy wind turbine farm');
    expect(result.slides[0]['imageUrl']).toBeUndefined();
    expect(result.slides[0]['visualData']).toBeUndefined();
  });

  it('rejects unsupported percentages, counts, and physical measurements while allowing standalone years', () => {
    const percentagePayload = makePresentation();
    percentagePayload.slides[0]['points'] = ['٨٧٪ لە خوێندکاران سەرکەوتوون', 'دووەم خاڵی زانستی بۆ سلایدی 1'];
    expect(() => validateGeneratedPresentationOutput(percentagePayload, 2)).toThrow(/بانگەشەی ژمارەیی/);

    const countPayload = makePresentation();
    countPayload.slides[0]['points'] = ['٨٧ خوێندکار بەشدارییان لە توێژینەوەکەدا کرد', 'دووەم خاڵی زانستی بۆ سلایدی 1'];
    expect(() => validateGeneratedPresentationOutput(countPayload, 2)).toThrow(/بانگەشەی ژمارەیی/);

    const explicitCountPayload = makePresentation();
    explicitCountPayload.slides[0]['speakerNotes'] = explicitCountPayload.slides[0]['speakerNotes'] + ' ژمارەی بەشداربووان ١٢ بوو.';
    expect(() => validateGeneratedPresentationOutput(explicitCountPayload, 2)).toThrow(/بانگەشەی ژمارەیی/);

    const measurementPayload = makePresentation();
    measurementPayload.slides[0]['points'] = ['دووریی گەشتەکە ٢.٤ کیلۆمەتر بوو', 'دووەم خاڵی زانستی بۆ سلایدی 1'];
    expect(() => validateGeneratedPresentationOutput(measurementPayload, 2)).toThrow(/بانگەشەی ژمارەیی/);

    const yearOnlyPayload = makePresentation();
    yearOnlyPayload.slides[0]['points'] = ['توێژینەوەکە لە ساڵی ٢٠٢٤ ئەنجام دراوە', 'دووەم خاڵی زانستی بۆ سلایدی 1'];
    expect(validateGeneratedPresentationOutput(yearOnlyPayload, 2).slides).toHaveLength(2);
  });

  it('rejects exact repeated key points across separate slides', () => {
    const payload = makePresentation();
    payload.slides[1]['points'] = [...payload.slides[0]['points']];
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/خاڵێکی ناوەڕۆکی/);
  });

  it('rejects malformed comparison tables and strips unsupported generated statistics', () => {
    const payload = makePresentation();
    payload.slides[0]['comparisonTable'] = { headers: ['A', 'B'], rows: [['one']] };
    expect(() => validateGeneratedPresentationOutput(payload, 2)).toThrow(/خشتەی بەراورد/);

    const secondPayload = makePresentation();
    secondPayload.slides[0]['dataStats'] = [
      { label: 'Metric A', value: '87.4%' },
      { label: 'Metric B', value: '92.1%' }
    ];
    secondPayload.slides[0]['visualLayout'] = 'stat-kpi-dashboard';

    const result = validateGeneratedPresentationOutput(secondPayload, 2);
    expect(result.slides[0]['dataStats']).toBeUndefined();
    expect(result.slides[0]['visualLayout']).toBe('bento-grid');
  });
});
