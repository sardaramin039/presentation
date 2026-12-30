import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PresentationService } from './presentation.service';
import { Presentation, Slide } from '../../models/presentation.model';
import { AuthService } from '../workspace/auth.service';

function makePresentation(slideCount: number): Presentation {
  return {
    id: 'pres_bounds_test',
    title: 'تاقیکردنەوەی سنووری سلاید',
    topic: 'سنووری گەڕان',
    academicLevel: 'bachelor',
    createdAt: new Date().toISOString(),
    slides: Array.from({ length: slideCount }, (_, i) => ({
      slideNumber: i + 1,
      title: `سلایدی ${i + 1}`,
      points: [`خاڵی ${i + 1}`],
      speakerNotes: `وتەی ${i + 1}`,
      visualSuggestion: 'هێڵکاری'
    }))
  };
}

describe('PresentationService', () => {
  let service: PresentationService;
  let authService: AuthService;

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    TestBed.configureTestingModule({
      providers: [PresentationService]
    });
    service = TestBed.inject(PresentationService);
    authService = TestBed.inject(AuthService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('پێویستە سێرڤسەکە بە دروستی دروست بکرێت', () => {
    expect(service).toBeTruthy();
  });

  it('پێویستە لە کاتی زیادکردنی سلایدی نوێدا ژمارەی سلایدەکان زیاد بکات', () => {
    const initialCount = service.slides().length;
    service.addSlide();
    expect(service.slides().length).toBe(initialCount + 1);
  });

  it('enforces the 60-slide ceiling across manual slide additions and generated utility slides', () => {
    const fullDeck = makePresentation(60);
    service.setPresentation(fullDeck);

    expect(service.canAddSlide()).toBe(false);
    service.addSlide();
    expect(service.totalSlidesCount()).toBe(60);
    expect(service.duplicateSlide(0)).toBe(false);

    service.addClosingQaSlide();
    expect(service.totalSlidesCount()).toBe(60);

    service.addTimingScheduleSlide();
    expect(service.totalSlidesCount()).toBe(60);

    const qaBundle = {
      presentationId: fullDeck.id,
      generatedAt: new Date().toISOString(),
      preparationAdvice: 'پشت بە داتای سەرچاوەکان ببەستە.',
      questions: [{
        id: 'q1',
        question: 'پرسیاری تاقیکردنەوە؟',
        category: 'شیکاری' as const,
        intent: 'هەڵسەنگاندن',
        scientificAnswer: 'وەڵامی تاقیکردنەوەی زانستی.',
        evidenceTip: '',
        relatedSlideNumber: 1
      }]
    };
    expect(service.addAudienceQaSlide(qaBundle)).toBe(false);
    expect(service.totalSlidesCount()).toBe(60);
  });

  it('should handle empty slide arrays safely in setActiveSlide, nextSlide, and prevSlide', () => {
    service.setPresentation(null);
    service.setActiveSlide(5);
    expect(service.activeSlideIndex()).toBe(0);
    service.nextSlide();
    expect(service.activeSlideIndex()).toBe(0);
    service.prevSlide();
    expect(service.activeSlideIndex()).toBe(0);

    service.setPresentation(makePresentation(0));
    service.setActiveSlide(-3);
    expect(service.activeSlideIndex()).toBe(0);
    service.nextSlide();
    expect(service.activeSlideIndex()).toBe(0);
    service.prevSlide();
    expect(service.activeSlideIndex()).toBe(0);
  });

  it('should clamp negative, out-of-range, NaN, and Infinity indices in setActiveSlide', () => {
    service.setPresentation(makePresentation(4));

    service.setActiveSlide(2);
    expect(service.activeSlideIndex()).toBe(2);

    service.setActiveSlide(-10);
    expect(service.activeSlideIndex()).toBe(0);

    service.setActiveSlide(99);
    expect(service.activeSlideIndex()).toBe(3);

    service.setActiveSlide(Number.NaN);
    expect(Number.isNaN(service.activeSlideIndex())).toBe(false);
    expect(service.activeSlideIndex()).toBe(3);

    service.setActiveSlide(-Infinity);
    expect(service.activeSlideIndex()).toBe(0);

    service.setActiveSlide(Infinity);
    expect(service.activeSlideIndex()).toBe(3);
  });

  it('should clamp nextSlide and prevSlide at presentation boundaries', () => {
    service.setPresentation(makePresentation(3));

    expect(service.activeSlideIndex()).toBe(0);
    service.prevSlide();
    expect(service.activeSlideIndex()).toBe(0);

    service.nextSlide();
    expect(service.activeSlideIndex()).toBe(1);
    service.nextSlide();
    expect(service.activeSlideIndex()).toBe(2);
    service.nextSlide();
    expect(service.activeSlideIndex()).toBe(2);

    service.prevSlide();
    expect(service.activeSlideIndex()).toBe(1);
  });

  it('preserves source-backed chart data and image provenance while mapping generated slides', () => {
    const rawSlide: Slide = {
      slideNumber: 1,
      title: 'پێداچوونەوەی توێژینەوەکان',
      points: ['یەکەم خاڵی زانستی', 'دووەم خاڵی زانستی'],
      speakerNotes: 'تێبینی بۆ ڕوونکردنەوەی چارت',
      visualSuggestion: 'چارتی ڕەوتی توێژینەوەکان',
      imageUrl: 'https://upload.wikimedia.org/example.jpg',
      visualData: {
        layout: 'chart-insight',
        transition: 'fade',
        chart: {
          type: 'line',
          title: 'توێژینەوە بەپێی ساڵ',
          labels: ['2022', '2023', '2024'],
          datasets: [{ label: 'OpenAlex works', data: [10, 14, 19] }]
        },
        image: {
          url: 'https://upload.wikimedia.org/example.jpg',
          searchQuery: 'research',
          alt: 'Research image',
          position: 'right',
          sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
          license: 'CC BY-SA 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
          attribution: 'Example Photographer'
        }
      }
    };
    const mapper = (service as unknown as {
      mapServerSlideToClientSlide: (slide: Slide, index: number, isQuantitative: boolean) => Slide;
    }).mapServerSlideToClientSlide;
    const mapped = mapper.call(service, rawSlide, 0, true);

    expect(mapped.visualData?.chart?.datasets[0].data).toEqual([10, 14, 19]);
    expect(mapped.visualData?.image?.attribution).toBe('Example Photographer');
    expect(mapped.visualData?.image?.license).toBe('CC BY-SA 4.0');
  });

  it('should propagate 429 DAILY_QUOTA_EXCEEDED without falling back to client bypass', async () => {
    vi.spyOn(authService, 'getIdToken').mockResolvedValueOnce('mock-id-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: async () => ({
        error: 'سنووری ڕۆژانە تەواو بووە',
        code: 'DAILY_QUOTA_EXCEEDED',
        quota: { dailyGenerationsCount: 5, dailyLimit: 5, isPremiumUser: false }
      })
    } as Response);

    await expect(service.generatePresentation('تاقیکردنەوەی سنوور', 'bachelor', 5)).rejects.toThrow();
    expect(authService.getTrialStatus().dailyGenerationsCount).toBe(5);
  });

  it('should reject 401 API_KEY_INVALID without replacing the active presentation with fallback slides', async () => {
    const existing = makePresentation(3);
    service.setPresentation(existing);
    vi.spyOn(authService, 'getIdToken').mockResolvedValueOnce('mock-id-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({
        error: 'کلیلی GEMINI_API_KEY نادروستە یان پشتگیری نەکراوە.',
        code: 'API_KEY_INVALID'
      })
    } as Response);

    await expect(service.generatePresentation('سەفەرنامە', 'postgrad', 10)).rejects.toMatchObject({
      code: 'API_KEY_INVALID',
      status: 401
    });
    expect(service.currentPresentation()?.id).toBe(existing.id);
    expect(service.lastError()).toContain('GEMINI_API_KEY');
  });

  it('should compute exact cumulative slide timing schedules matching target speaking duration', () => {
    const pres = makePresentation(4);
    pres.slides[1].points = [
      'خاڵی یەکەمی درێژ بۆ شیکردنەوەی تیۆری و بەراوردکاری نێوان قوتابخانەکان',
      'خاڵی دووەمی شیکاری لەسەر بنەمای سەرچاوە زانستییەکان',
      'خاڵی سێیەمی وردەکاری میتۆدۆلۆژی و پۆلێنکاری'
    ];
    pres.slides[1].speakerNotes = Array.from({ length: 120 }, () => 'وشە').join(' ');
    pres.slides[1].table = { headers: ['A', 'B'], rows: [['1', '2']] };

    const schedule = service.buildPresentationTimingSchedule(pres, 20, 5);
    expect(schedule.totalTargetMinutes).toBe(20);
    expect(schedule.qaBufferMinutes).toBe(5);
    expect(schedule.slideSpeakingMinutes).toBe(15);
    expect(schedule.totalAllocatedSeconds).toBe(900);
    expect(schedule.entries.length).toBe(4);

    const sumSeconds = schedule.entries.reduce((acc, e) => acc + e.allocatedSeconds, 0);
    expect(sumSeconds).toBe(900);
    expect(schedule.entries[0].startTime).toBe('00:00');
    expect(schedule.entries[3].endTime).toBe('15:00');
    expect(schedule.entries[1].allocatedSeconds).toBeGreaterThan(schedule.entries[0].allocatedSeconds);
  });

  it('should handle empty presentations gracefully in buildPresentationTimingSchedule', () => {
    const emptySchedule = service.buildPresentationTimingSchedule(null, 15, 0);
    expect(emptySchedule.entries).toEqual([]);
    expect(emptySchedule.totalAllocatedSeconds).toBe(0);
  });

  it('should fetch, cache, and return real tough audience Q&A without fake fallbacks on failure', async () => {
    const pres = makePresentation(3);
    vi.spyOn(authService, 'getIdToken').mockResolvedValue('mock-token-qa');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        preparationAdvice: 'هێمن بە و بە بەڵگەوە وەڵام بدەرەوە.',
        questions: [
          {
            question: 'سنوورداری میتۆدۆلۆژیی ئەم توێژینەوەیە چییە؟',
            category: 'میتۆدۆلۆژی',
            intent: 'پشکنینی ئاگاداری توێژەر لە سنووری داتاکان',
            scientificAnswer: 'سنووری سەرەکی پەیوەستە بە قەبارەی نموونە و کاتی کۆکردنەوەی زانیاری.',
            evidenceTip: 'ئاماژە بە سلایدی ٢ بکە.',
            relatedSlideNumber: 2
          }
        ]
      })
    } as Response);

    const bundle = await service.generateAudienceQa(pres, 'میتۆدۆلۆژی');
    expect(bundle.questions.length).toBe(1);
    expect(bundle.questions[0].category).toBe('میتۆدۆلۆژی');
    expect(service.getAssociatedAudienceQa(pres.id)?.questions.length).toBe(1);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ error: 'سێرڤەر بەردەست نییە' })
    } as Response);

    await expect(service.generateAudienceQa(pres)).rejects.toThrow('سێرڤەر بەردەست نییە');
  });

  it('should compute per-point timing estimates summing strictly to slide allocatedSeconds', () => {
    const pres = makePresentation(3);
    pres.slides[0].points = [
      'خاڵی یەکەمی کورت',
      'خاڵی دووەمی درێژتر کە شیکردنەوەیەکی وردتر و زیاتر پێویست دەکات بۆ ڕوونکردنەوەی چەمکەکان',
      'خاڵی سێیەم بۆ کۆبەندی'
    ];

    const schedule = service.buildPresentationTimingSchedule(pres, 9, 0);
    for (const entry of schedule.entries) {
      expect(entry.pointTimings.length).toBeGreaterThan(0);
      const ptsSum = entry.pointTimings.reduce((acc, pt) => acc + pt.allocatedSeconds, 0);
      expect(ptsSum).toBe(entry.allocatedSeconds);
      for (const pt of entry.pointTimings) {
        expect(pt.formattedDuration).toMatch(/^\d{2}:\d{2}$/);
      }
    }
    expect(schedule.entries[0].pointTimings[1].allocatedSeconds)
      .toBeGreaterThanOrEqual(schedule.entries[0].pointTimings[0].allocatedSeconds);
  });

  it('should create localized closing Q&A and gratitude slides and addClosingQaSlide without duplicating', () => {
    const school = service.createClosingQaSlide('گەرمبوونی زەوی', 'qutabxana', 5);
    const bachelor = service.createClosingQaSlide('گەرمبوونی زەوی', 'bachelor', 5);
    const postgrad = service.createClosingQaSlide('گەرمبوونی زەوی', 'postgrad', 5);

    expect(service.isClosingQaSlide(school)).toBe(true);
    expect(service.isClosingQaSlide(bachelor)).toBe(true);
    expect(service.isClosingQaSlide(postgrad)).toBe(true);
    expect(school.title).toContain('سوپاس');
    expect(postgrad.speakerNotes).toContain('لیژنە');

    const pres = makePresentation(3);
    service.setPresentation(pres);
    expect(service.hasClosingQaSlide()).toBe(false);

    service.addClosingQaSlide();
    expect(service.totalSlidesCount()).toBe(4);
    expect(service.hasClosingQaSlide()).toBe(true);
    expect(service.activeSlideIndex()).toBe(3);

    // Calling again jumps to existing closing slide instead of duplicating it
    service.setActiveSlide(0);
    service.addClosingQaSlide();
    expect(service.totalSlidesCount()).toBe(4);
    expect(service.activeSlideIndex()).toBe(3);
  });

  it('should format suggested minutes clearly and insert/update timing schedule slide before closing Q&A', () => {
    expect(service.formatSuggestedMinutes(0)).toBe('0 خولەک');
    expect(service.formatSuggestedMinutes(90)).toBe('1.5 خولەک');
    expect(service.formatSuggestedMinutes(120)).toBe('2 خولەک');

    const pres = makePresentation(3);
    service.setPresentation(pres);
    service.addClosingQaSlide(); // now 4 slides, index 3 is Q&A
    expect(service.hasTimingScheduleSlide()).toBe(false);

    service.addTimingScheduleSlide();
    expect(service.totalSlidesCount()).toBe(5);
    expect(service.hasTimingScheduleSlide()).toBe(true);
    expect(service.activeSlideIndex()).toBe(3); // inserted before closing Q&A at index 4
    expect(service.isTimingScheduleSlide(service.slides()[3])).toBe(true);
    expect(service.isClosingQaSlide(service.slides()[4])).toBe(true);

    // Calling again updates in-place instead of duplicating
    service.addTimingScheduleSlide();
    expect(service.totalSlidesCount()).toBe(5);
  });

  it('should insert predicted top-5 audience Q&A slide before closing Q&A without colliding with isClosingQaSlide', () => {
    const pres = makePresentation(3);
    service.setPresentation(pres);
    service.addClosingQaSlide(); // index 3

    const qaBundle = {
      presentationId: pres.id,
      generatedAt: new Date().toISOString(),
      preparationAdvice: 'پشت بە داتای سەرچاوەکان ببەستە.',
      questions: Array.from({ length: 6 }, (_, i) => ({
        id: `q${i + 1}`,
        question: `پرسیاری پێشبینیکراوی ژمارە ${i + 1}؟`,
        category: 'شیکاری' as const,
        intent: 'هەڵسەنگاندن',
        scientificAnswer: `نموونەی وەڵامی زانستی ${i + 1}.`,
        evidenceTip: '',
        relatedSlideNumber: 1
      }))
    };

    const inserted = service.addAudienceQaSlide(qaBundle);
    expect(inserted).toBe(true);
    expect(service.totalSlidesCount()).toBe(5);
    expect(service.activeSlideIndex()).toBe(3);
    expect(service.hasAudienceQaSlide()).toBe(true);

    const qaSlide = service.slides()[3];
    const closingSlide = service.slides()[4];
    expect(service.isAudienceQaPredictionSlide(qaSlide)).toBe(true);
    expect(service.isClosingQaSlide(qaSlide)).toBe(false);
    expect(service.isClosingQaSlide(closingSlide)).toBe(true);
    expect(qaSlide.points.length).toBe(5);

    // Calling again updates in-place instead of duplicating
    const updated = service.addAudienceQaSlide(qaBundle);
    expect(updated).toBe(true);
    expect(service.totalSlidesCount()).toBe(5);
  });

  it('should support Undo/Redo, duplicateSlide, bounds-safe move/delete, and immutable annotations', () => {
    const pres = makePresentation(2);
    service.setPresentation(pres);
    expect(service.canUndo()).toBe(false);
    expect(service.canRedo()).toBe(false);

    // Duplicate slide 0
    expect(service.duplicateSlide(0)).toBe(true);
    expect(service.totalSlidesCount()).toBe(3);
    expect(service.activeSlideIndex()).toBe(1);
    expect(service.slides()[1].title).toContain('(کۆپی)');
    expect(service.canUndo()).toBe(true);

    // Undo restores 2 slides
    expect(service.undo()).toBe(true);
    expect(service.totalSlidesCount()).toBe(2);
    expect(service.canRedo()).toBe(true);

    // Redo restores 3 slides
    expect(service.redo()).toBe(true);
    expect(service.totalSlidesCount()).toBe(3);

    // Bounds-safe invalid calls do not mutate or throw
    expect(service.duplicateSlide(-1)).toBe(false);
    expect(service.duplicateSlide(99)).toBe(false);
    service.moveSlide(-1, 5);
    service.deleteSlide(99);
    expect(service.totalSlidesCount()).toBe(3);

    // Immutable annotation update
    const beforePres = service.currentPresentation()!;
    service.updateSlideAnnotation(0, 'تێبینی پێداچوونەوە');
    const afterPres = service.currentPresentation()!;
    expect(afterPres).not.toBe(beforePres);
    expect(afterPres.annotations?.[0]).toBe('تێبینی پێداچوونەوە');
    service.updateSlideAnnotation(0, '   ');
    expect(service.currentPresentation()?.annotations?.[0]).toBeUndefined();
  });
});
