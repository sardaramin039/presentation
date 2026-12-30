import { describe, it, expect } from 'vitest';
import {
  computeSlideReadiness,
  formatPresentationMarkdown,
  isSafeMediaUrl,
  parseImportedPresentationJson,
  sanitizeExportFilename
} from './presentation-extras.util';
import { Presentation, PresentationTimingSchedule } from '../models/presentation.model';

describe('presentation-extras.util', () => {
  it('sanitizes unsafe export filenames and falls back cleanly', () => {
    expect(sanitizeExportFilename('  تاقیکردنەوە: /\\*?"<>| سیمینار  ')).toBe('تاقیکردنەوە_سیمینار');
    expect(sanitizeExportFilename('...', 'fallback_name')).toBe('fallback_name');
    expect(sanitizeExportFilename('')).toBe('presentation');
  });

  it('rejects dangerous URI schemes and fake picsum.photos URLs', () => {
    expect(isSafeMediaUrl('https://example.org/chart.png')).toBe(true);
    expect(isSafeMediaUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isSafeMediaUrl('data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E')).toBe(true);
    expect(isSafeMediaUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeMediaUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeMediaUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeMediaUrl('https://picsum.photos/800/600')).toBe(false);
    expect(isSafeMediaUrl('http://example.org/chart.png')).toBe(false);
    expect(isSafeMediaUrl('//third-party.example/tracker.png')).toBe(false);
    expect(isSafeMediaUrl('///third-party.example/tracker.png')).toBe(false);
    expect(isSafeMediaUrl('/\\\\third-party.example/tracker.png')).toBe(false);
    expect(isSafeMediaUrl('/assets/chart.png')).toBe(true);
    expect(isSafeMediaUrl('https://user:password@example.org/chart.png')).toBe(false);
    expect(isSafeMediaUrl('')).toBe(false);
    expect(isSafeMediaUrl(null)).toBe(false);
  });

  it('computes honest objective slide readiness metrics', () => {
    const empty = computeSlideReadiness(null);
    expect(empty.score).toBe(0);

    const partial = computeSlideReadiness({
      slideNumber: 1,
      title: 'ناونیشانی تاقیکردنەوە',
      points: ['خاڵی یەکەم', 'خاڵی دووەم'],
      speakerNotes: 'ئەمە دەقێکی وتەی پێشکەشکارە بۆ تاقیکردنەوەی ڕاستەقینە.',
      visualSuggestion: 'خشتە'
    });
    expect(partial.score).toBe(60);
    expect(partial.missingItems).toContain('بینراو یان خشتە');
    expect(partial.missingItems).toContain('سەرچاوە');
  });

  it('formats Markdown handout with timing schedule', () => {
    const pres: Presentation = {
      id: 'pres_md_1',
      title: 'تیۆری زانستی',
      topic: 'میتۆدۆلۆژی',
      academicLevel: 'bachelor',
      createdAt: new Date().toISOString(),
      slides: [
        {
          slideNumber: 1,
          title: 'دەروازە',
          points: ['خاڵی یەک', 'خاڵی دوو'],
          speakerNotes: 'دەستپێکی سیمینار',
          visualSuggestion: ''
        }
      ]
    };
    const schedule: PresentationTimingSchedule = {
      presentationId: pres.id,
      totalTargetMinutes: 5,
      qaBufferMinutes: 0,
      slideSpeakingMinutes: 5,
      totalAllocatedSeconds: 300,
      entries: [
        {
          slideNumber: 1,
          title: 'دەروازە',
          allocatedSeconds: 300,
          formattedDuration: '05:00',
          startTime: '00:00',
          endTime: '05:00',
          wordCount: 10,
          pointsCount: 2,
          hasVisualData: false,
          pacing: 'ئاسایی',
          pacingNote: 'گونجاوە',
          pointTimings: []
        }
      ]
    };

    const md = formatPresentationMarkdown(pres, 'کورتەی جێبەجێکار', schedule, () => 'زانکۆ');
    expect(md).toContain('# تیۆری زانستی');
    expect(md).toContain('## کورتەی جێبەجێکار');
    expect(md).toContain('## خشتەی کاتی پێشنیارکراو');
    expect(md).toContain('5 خولەک');
  });

  it('validates imported JSON presentations and strips unsafe URLs', () => {
    expect(() => parseImportedPresentationJson('{bad json')).toThrow();
    expect(() => parseImportedPresentationJson(JSON.stringify({ title: 'No slides', slides: [] }))).toThrow();

    const imported = parseImportedPresentationJson(
      JSON.stringify({
        title: 'پرێزێنتەیشنی هاوردەکراو',
        topic: 'تاقیکردنەوە',
        academicLevel: 'postgrad',
        slides: [
          {
            title: 'سلایدی ١',
            points: ['خاڵی ئەی', 'خاڵی بی'],
            imageUrl: 'javascript:alert(1)'
          }
        ]
      })
    );
    expect(imported.academicLevel).toBe('postgrad');
    expect(imported.slides.length).toBe(1);

    expect(imported.slides[0].imageUrl).toBeUndefined();

    const sixtySlides = Array.from({ length: 60 }, (_, index) => ({
      title: `Slide ${index + 1}`,
      points: ['First point', 'Second point']
    }));
    expect(parseImportedPresentationJson(JSON.stringify({ title: 'Sixty slides', slides: sixtySlides })).slides)
      .toHaveLength(60);

    const sixtyOneSlides = [...sixtySlides, { title: 'Slide 61', points: ['First point'] }];
    expect(() => parseImportedPresentationJson(JSON.stringify({
      title: 'Over-limit deck',
      slides: sixtyOneSlides
    }))).toThrow(/٦٠ سلاید/);

  });
});
