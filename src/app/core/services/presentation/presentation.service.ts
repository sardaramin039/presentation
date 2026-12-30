import { Injectable, inject, signal, computed } from '@angular/core';
import {
  AcademicLevel,
  AudienceQaBundle,
  Presentation,
  PresentationTimingSchedule,
  Slide,
  SlideLayoutType,
  SlideTimingEntry,
  PresentationRequest,
  PresentationContext,
  PresentationPlan,
  SlideTheme,
  ExportTheme
} from '../../models/presentation.model';
import { validatePresentationResponse, validateSlide } from '../../validators/presentation.validator';
import { STORAGE_KEYS } from '../../constants/app.constants';
import { PresentationArchitectureEngineService } from './presentation-architecture-engine.service';
import { classifyAcademicTopic } from '../../utils/academic-topic-classifier.util';
import { MAX_PRESENTATION_SLIDES } from '../../utils/cloud-persistence-limits.util';
import {
  buildPresentationTimingSchedule as buildTimingScheduleUtil,
  createTimingScheduleSlide,
  formatSecondsToClock as formatSecondsToClockUtil,
  formatSuggestedMinutes as formatSuggestedMinutesUtil,
  getSavedTimingSettings as getSavedTimingSettingsUtil,
  isTimingScheduleSlide as isTimingScheduleSlideUtil,
  saveTimingSettings as saveTimingSettingsUtil
} from '../../utils/presentation-timing.util';
import {
  cacheAudienceQa,
  createAudienceQaPredictionSlide,
  getCachedAudienceQa,
  isAudienceQaPredictionSlide as isAudienceQaPredictionSlideUtil
} from '../../utils/presenter-prep.util';
import { SlideLayoutService } from '../design/slide-layout.service';
import { SlideCompositionService } from '../design/slide-composition.service';
import { DesignConsistencyService } from '../design/design-consistency.service';
import { InformationDensityService } from '../design/information-density.service';
import { DataVisualizationService } from '../visualization/data-visualization.service';
import { AuthService } from '../workspace/auth.service';
import { TrialStatus } from '../../models/auth.model';

interface RawServerSlide extends Slide {
  visualLayout?: SlideLayoutType;
  comparisonTable?: { headers: string[]; rows: string[][] };
  imageUrl?: string;
}

@Injectable({
  providedIn: 'root'
})
export class PresentationService {
  private architectureEngine = inject(PresentationArchitectureEngineService);
  private slideLayoutService = inject(SlideLayoutService);
  private slideCompositionService = inject(SlideCompositionService);
  private designConsistencyService = inject(DesignConsistencyService);
  private informationDensityService = inject(InformationDensityService);
  private dataVisualizationService = inject(DataVisualizationService);
  private authService = inject(AuthService);

  // Reactive State Signals for Slides & Presentation
  public readonly currentPresentation = signal<Presentation | null>(null);
  public readonly activeSlideIndex = signal<number>(0);
  public readonly slideTheme = signal<SlideTheme>('cosmic');
  public readonly exportTheme = signal<ExportTheme>('professional');
  public readonly isFullscreenMode = signal<boolean>(false);
  public readonly lastError = signal<string | null>(null);
  private readonly timingSettingsVersion = signal<number>(0);

  // Undo / Redo history stacks (max 25 snapshots)
  private readonly maxUndoDepth = 25;
  private readonly undoStack = signal<Presentation[]>([]);
  private readonly redoStack = signal<Presentation[]>([]);
  public readonly canUndo = computed<boolean>(() => this.undoStack().length > 0);
  public readonly canRedo = computed<boolean>(() => this.redoStack().length > 0);

  // Computed Derived State
  public readonly slides = computed<Slide[]>(() => this.currentPresentation()?.slides || []);

  public readonly activeTimingSchedule = computed<PresentationTimingSchedule>(() => {
    this.timingSettingsVersion();
    return this.buildPresentationTimingSchedule(this.currentPresentation());
  });

  public readonly activeSlideTiming = computed<SlideTimingEntry | null>(() => {
    const entries = this.activeTimingSchedule().entries;
    if (entries.length === 0) return null;
    const idx = Math.max(0, Math.min(this.activeSlideIndex(), entries.length - 1));
    return entries[idx] ?? null;
  });

  public readonly hasClosingQaSlide = computed<boolean>(() => {
    const slides = this.slides();
    return slides.length > 0 && this.isClosingQaSlide(slides[slides.length - 1]);
  });

  public readonly hasTimingScheduleSlide = computed<boolean>(() => {
    return this.slides().some(slide => this.isTimingScheduleSlide(slide));
  });

  public readonly hasAudienceQaSlide = computed<boolean>(() => {
    return this.slides().some(slide => this.isAudienceQaPredictionSlide(slide));
  });

  public readonly currentSlide = computed<Slide | null>(() => {
    const pres = this.currentPresentation();
    if (!pres || !pres.slides || pres.slides.length === 0) return null;
    const idx = Math.max(0, Math.min(this.activeSlideIndex(), pres.slides.length - 1));
    return pres.slides[idx] || null;
  });

  public readonly activeSlide = this.currentSlide;

  public readonly totalSlidesCount = computed<number>(() => {
    return this.currentPresentation()?.slides?.length || 0;
  });

  public setActiveSlide(index: number): void {
    const total = this.totalSlidesCount();
    if (total === 0) {
      this.activeSlideIndex.set(0);
      return;
    }
    if (Number.isNaN(index)) {
      const current = this.activeSlideIndex();
      this.activeSlideIndex.set(Math.max(0, Math.min(Number.isFinite(current) ? Math.trunc(current) : 0, total - 1)));
      return;
    }
    if (index === Infinity) {
      this.activeSlideIndex.set(total - 1);
      return;
    }
    if (index === -Infinity) {
      this.activeSlideIndex.set(0);
      return;
    }
    const clamped = Math.max(0, Math.min(Math.trunc(index), total - 1));
    this.activeSlideIndex.set(clamped);
  }

  public nextSlide(): void {
    const total = this.totalSlidesCount();
    if (total === 0) {
      this.activeSlideIndex.set(0);
      return;
    }
    this.setActiveSlide(this.activeSlideIndex() + 1);
  }

  public prevSlide(): void {
    const total = this.totalSlidesCount();
    if (total === 0) {
      this.activeSlideIndex.set(0);
      return;
    }
    this.setActiveSlide(this.activeSlideIndex() - 1);
  }

  public setPresentation(presentation: Presentation | null): void {
    this.undoStack.set([]);
    this.redoStack.set([]);
    this.currentPresentation.set(presentation);
    this.activeSlideIndex.set(0);
  }

  private clonePresentationSnapshot(pres: Presentation): Presentation {
    try {
      return structuredClone(pres);
    } catch {
      return JSON.parse(JSON.stringify(pres)) as Presentation;
    }
  }

  private pushUndoSnapshot(pres: Presentation): void {
    const snapshot = this.clonePresentationSnapshot(pres);
    this.undoStack.update(stack => [...stack.slice(-(this.maxUndoDepth - 1)), snapshot]);
    this.redoStack.set([]);
  }

  public undo(): boolean {
    const stack = this.undoStack();
    const current = this.currentPresentation();
    if (stack.length === 0 || !current) return false;

    const previous = stack[stack.length - 1];
    this.undoStack.set(stack.slice(0, -1));
    this.redoStack.update(r => [...r.slice(-(this.maxUndoDepth - 1)), this.clonePresentationSnapshot(current)]);
    this.currentPresentation.set(previous);
    this.setActiveSlide(this.activeSlideIndex());
    return true;
  }

  public redo(): boolean {
    const stack = this.redoStack();
    const current = this.currentPresentation();
    if (stack.length === 0 || !current) return false;

    const next = stack[stack.length - 1];
    this.redoStack.set(stack.slice(0, -1));
    this.undoStack.update(u => [...u.slice(-(this.maxUndoDepth - 1)), this.clonePresentationSnapshot(current)]);
    this.currentPresentation.set(next);
    this.setActiveSlide(this.activeSlideIndex());
    return true;
  }

  public applyArchitecturalPolish(slides: Slide[]): Slide[] {
    if (!slides || slides.length === 0) return [];

    const polished = slides.map((slide, idx) => {
      const densityNormalized = this.informationDensityService.normalizeLiveSlideDensity(slide);
      const layout = this.slideLayoutService.recommendSlideLayout(densityNormalized, idx);
      const withLayout: Slide = {
        ...densityNormalized,
        visualData: {
          ...densityNormalized.visualData,
          layout,
          transition: densityNormalized.visualData?.transition ?? 'fade'
        }
      };
      const withViz = this.dataVisualizationService.polishLiveSlideVisualization(withLayout);
      return this.slideCompositionService.composeLiveSlide(withViz);
    });

    return this.designConsistencyService.enforceDeckConsistency(polished);
  }

  public updateSlide(index: number, updatedSlide: Partial<Slide>): void {
    const pres = this.currentPresentation();
    if (!pres || index < 0 || index >= pres.slides.length || !pres.slides[index]) return;

    this.pushUndoSnapshot(pres);
    const newSlides = [...pres.slides];
    newSlides[index] = {
      ...newSlides[index],
      ...updatedSlide
    };

    this.currentPresentation.set({
      ...pres,
      slides: this.applyArchitecturalPolish(newSlides)
    });
  }

  public updateSlideAnnotation(index: number, note: string): void {
    const pres = this.currentPresentation();
    if (!pres || index < 0 || index >= pres.slides.length) return;
    const nextAnnotations = { ...(pres.annotations || {}) };
    if (note.trim()) {
      nextAnnotations[index] = note;
    } else {
      delete nextAnnotations[index];
    }
    this.currentPresentation.set({
      ...pres,
      annotations: nextAnnotations
    });
  }

  public canAddSlide(): boolean {
    return this.slides().length < MAX_PRESENTATION_SLIDES;
  }

  public addSlide(afterIndex?: number): void {
    let pres = this.currentPresentation();
    if (pres && pres.slides.length >= MAX_PRESENTATION_SLIDES) return;
    if (!pres) {
      pres = {
        id: 'pres_' + Date.now(),
        title: 'پێشکەشکردنی نوێ',
        topic: 'تەوەری سەرەکی',
        academicLevel: 'bachelor',
        slides: [],
        createdAt: new Date().toISOString()
      };
      this.currentPresentation.set(pres);
    } else {
      this.pushUndoSnapshot(pres);
    }

    const rawTarget = afterIndex !== undefined ? afterIndex + 1 : pres.slides.length;
    const targetIdx = Math.max(0, Math.min(rawTarget, pres.slides.length));
    const newSlide: Slide = {
      slideNumber: targetIdx + 1,
      title: 'تەوەری لێکۆڵینەوە: پێناسە و چوارچێوەی تیۆری',
      points: [
        'پێناسەی زاراوەیی و شیکردنەوەی چەمکسازیی بابەتەکە لە دیدی سەرچاوە زانستییەکانەوە.',
        'لێکۆڵینەوە لە ڕەهەندە تیۆری و کردارییەکان لەگەڵ دەستنیشانکردنی لێکەوتە زانستییەکان.'
      ],
      speakerNotes: 'لەم بەشەدا تیشک دەخەینە سەر بنەما زانستی و میتۆدۆلۆژییەکان بۆ تێگەیشتنی قووڵ لە تەوەرەکە.',
      visualSuggestion: 'خشتەی بەراوردکاریی چەمکەکان یان هێڵکاریی ڕەهەندەکان'
    };

    const newSlides = [...pres.slides];
    newSlides.splice(targetIdx, 0, newSlide);
    const polished = this.applyArchitecturalPolish(newSlides);

    this.currentPresentation.set({
      ...pres,
      slides: polished
    });
    this.setActiveSlide(targetIdx);
  }

  public duplicateSlide(index: number): boolean {
    const pres = this.currentPresentation();
    if (!pres || pres.slides.length >= MAX_PRESENTATION_SLIDES || index < 0 || index >= pres.slides.length) return false;

    this.pushUndoSnapshot(pres);
    const source = pres.slides[index];
    const clonedPoints = [...(source.points || source.bulletPoints || [])];
    const cloned: Slide = {
      ...this.clonePresentationSnapshot({ ...pres, slides: [source] }).slides[0],
      title: source.title ? `${source.title} (کۆپی)` : `سلایدی ${index + 2} (کۆپی)`,
      points: clonedPoints,
      bulletPoints: clonedPoints,
      slideNumber: index + 2
    };

    const newSlides = [...pres.slides];
    newSlides.splice(index + 1, 0, cloned);
    const polished = this.applyArchitecturalPolish(newSlides);

    this.currentPresentation.set({
      ...pres,
      slides: polished
    });
    this.setActiveSlide(index + 1);
    return true;
  }

  public deleteSlide(index: number): void {
    const pres = this.currentPresentation();
    if (!pres || pres.slides.length <= 1 || index < 0 || index >= pres.slides.length) return;

    this.pushUndoSnapshot(pres);
    const newSlides = pres.slides.filter((_, idx) => idx !== index);
    const polished = this.applyArchitecturalPolish(newSlides);

    this.currentPresentation.set({
      ...pres,
      slides: polished
    });

    const newIdx = Math.max(0, Math.min(this.activeSlideIndex(), polished.length - 1));
    this.setActiveSlide(newIdx);
  }

  public moveSlide(fromIndex: number, toIndex: number): void {
    const pres = this.currentPresentation();
    if (
      !pres ||
      fromIndex === toIndex ||
      fromIndex < 0 ||
      fromIndex >= pres.slides.length ||
      toIndex < 0 ||
      toIndex >= pres.slides.length
    ) {
      return;
    }

    this.pushUndoSnapshot(pres);
    const newSlides = [...pres.slides];
    const [moved] = newSlides.splice(fromIndex, 1);
    newSlides.splice(toIndex, 0, moved);

    const polished = this.applyArchitecturalPolish(newSlides);
    this.currentPresentation.set({
      ...pres,
      slides: polished
    });
    this.setActiveSlide(toIndex);
  }

  public addVerifiedReference(referenceText: string): boolean {
    const cleanRef = referenceText.trim();
    if (!cleanRef) return false;

    const pres = this.currentPresentation();
    if (!pres) return false;

    const existingRefs = pres.verifiedReferences || [];
    const nextRefs = existingRefs.includes(cleanRef)
      ? existingRefs
      : [...existingRefs, cleanRef];

    const activeIdx = this.activeSlideIndex();
    const updatedSlides = pres.slides.map((slide, idx) => {
      if (idx !== activeIdx) return slide;
      const slideSources = slide.sources || [];
      if (slideSources.includes(cleanRef)) return slide;
      return {
        ...slide,
        sources: [...slideSources, cleanRef]
      };
    });

    this.currentPresentation.set({
      ...pres,
      verifiedReferences: nextRefs,
      slides: this.applyArchitecturalPolish(updatedSlides)
    });
    return true;
  }

  public generatePresentationPlan(
    request: PresentationRequest,
    context?: Partial<PresentationContext>
  ): PresentationPlan {
    return this.architectureEngine.buildPresentationPlan(request, context);
  }

  public convertPlanToPresentation(plan: PresentationPlan): Presentation {
    const slides: Slide[] = plan.slides.map((s, idx) => {
      const points = s.contentPlan.blocks.map(b => b.text);
      const layout = (s.layoutIntent as SlideLayoutType) || 'bento-grid';
      return {
        slideNumber: s.slideNumber || idx + 1,
        title: s.title,
        points: points.length > 0 ? points : [s.contentPlan.explanation],
        speakerNotes: s.speakerNotes,
        visualSuggestion: s.dataVizDescription || s.imageDescription || `شێوازی نەخشە: ${layout}`,
        visualData: {
          layout,
          transition: 'fade'
        }
      };
    });

    const levelMap: Record<string, AcademicLevel> = {
      school: 'qutabxana',
      undergraduate: 'bachelor',
      postgraduate: 'postgrad',
      master: 'postgrad',
      doctoral: 'postgrad'
    };

    const resolvedLevel = levelMap[plan.request.targetAudience] || 'bachelor';
    const withClosing = this.ensureClosingQaSlide(slides, plan.request.topic, resolvedLevel);

    return {
      id: plan.id || 'pres_' + Date.now(),
      title: plan.title,
      topic: plan.request.topic,
      academicLevel: resolvedLevel,
      slides: this.applyArchitecturalPolish(withClosing),
      createdAt: new Date().toISOString()
    };
  }

  public isClosingQaSlide(slide: Slide | undefined | null): boolean {
    if (!slide || this.isAudienceQaPredictionSlide(slide)) return false;
    const hay = `${slide.title || ''} ${slide.subtitle || ''}`.toLowerCase();
    return /سوپاس|پرسیار\s*و\s*وەڵام|q\s*&\s*a|گفتوگۆی\s*کۆتایی/.test(hay);
  }

  public isAudienceQaPredictionSlide(slide: Slide | undefined | null): boolean {
    return isAudienceQaPredictionSlideUtil(slide);
  }

  public createClosingQaSlide(topic: string, level: AcademicLevel, slideNumber: number): Slide {
    const cleanTopic = topic.trim() || 'تەوەری سیمینار';

    if (level === 'qutabxana') {
      return {
        slideNumber,
        title: 'سوپاس بۆ گوێگرتنتان — کاتی پرسیار و وەڵام (Q&A)',
        subtitle: `پوختەی کۆتایی و گفتوگۆ دەربارەی: ${cleanTopic}`,
        points: [
          'سوپاسگوزاری: زۆر سوپاس بۆ مامۆستای بەڕێز و هاوڕێیان بۆ سەرنج و گوێگرتنی بەردەوامتان.',
          `گفتوگۆی کراوە: ئێستا دەرگای پرسیار، تێبینی و پێشنیارەکانتان کراوەیە دەربارەی «${cleanTopic}».`,
          'پەیامی کۆتایی: هیوادارم ئەم زانیارییانە ببنە هۆی سوود و تێگەیشتنێکی باشتر بۆ هەمووان.'
        ],
        speakerNotes: `لە کۆتاییدا زۆر سوپاسی مامۆستا و هەموو هاوڕێیان دەکەم بۆ کات و سەرنجتان. ئێستا بە خۆشحاڵییەوە وەڵامی پرسیارەکانتان دەدەمەوە دەربارەی «${cleanTopic}».`,
        visualSuggestion: 'لاپەڕەی کۆتایی سوپاسگوزاری و بانگهێشت بۆ پرسیار و وەڵام',
        sources: [],
        visualData: {
          layout: 'bento-grid',
          transition: 'fade'
        }
      };
    }

    if (level === 'postgrad') {
      return {
        slideNumber,
        title: 'کۆتایی: سوپاسگوزاری و گفتوگۆی زانستی (Q&A)',
        subtitle: `پێشوازی لە پرسیار و سەرنجە ڕەخنەگرانەکانی لیژنەی زانستی دەربارەی: ${cleanTopic}`,
        points: [
          'ڕێز و پێزانین: سوپاسی قووڵ بۆ سەرۆک و ئەندامانی بەڕێزی لیژنەی زانستی، سەرپەرشتیار و توێژەران بۆ سەرنجە بەنرخەکانتان.',
          `بەرگری و تاوتوێکردنی میتۆدۆلۆژی: بە تەواوی ئامادەم بۆ وەڵامدانەوەی پرسیارە تیۆری، شیکاری و میتۆدۆلۆژییەکان لەسەر «${cleanTopic}».`,
          'ئاسۆی داهاتوو: ڕاسپاردە و تێبینییەکانتان دەبنە بنەمای دەوڵەمەندکردنی توێژینەوەکانی داهاتوو.'
        ],
        speakerNotes: `لە کۆتاییدا سوپاس و پێزانینی زۆرم بۆ لیژنەی بەڕێز و ئامادەبووان. ئێستا بە خۆشحاڵی و وردبینیی زانستییەوە ئامادەم بۆ تاوتوێکردن و وەڵامدانەوەی پرسیارەکانتان دەربارەی «${cleanTopic}».`,
        visualSuggestion: 'پەڕەی کۆتایی بەرگریی ئەکادیمی بۆ پرسیار و وەڵام',
        sources: [],
        visualData: {
          layout: 'bento-grid',
          transition: 'fade'
        }
      };
    }

    return {
      slideNumber,
      title: 'پرسیار و وەڵام (Q&A) و سوپاسگوزاری',
      subtitle: `دەرگای گفتوگۆی زانستی دەربارەی: ${cleanTopic}`,
      points: [
        'سوپاس و پێزانین: سوپاس بۆ سەرپەرشتیار، مامۆستایانی بەش و ئامادەبووانی بەڕێز بۆ گوێگرتن و سەرنجەکانتان.',
        `کاتی پرسیار و وەڵام: خۆشحاڵ دەبم بە وەڵامدانەوەی پرسیارەکان و بیستنی تێبینییە زانستییەکانتان دەربارەی «${cleanTopic}».`,
        'کۆتایی سیمینار: بە هیوای ئەوەی ئەنجام و شیکردنەوەکان سوودبەخش بووبن.'
      ],
      speakerNotes: `زۆر سوپاس بۆ گوێگرتن و سەرنجتان. ئێستا بە خۆشحاڵییەوە دەرگای پرسیار و وەڵام دەکەینەوە بۆ هەر پرسیار یان ڕوونکردنەوەیەک دەربارەی «${cleanTopic}».`,
      visualSuggestion: 'شێوازی کۆتایی سوپاسگوزاری و گفتوگۆی پرسیار و وەڵام',
      sources: [],
      visualData: {
        layout: 'bento-grid',
        transition: 'fade'
      }
    };
  }

  private ensureClosingQaSlide(slides: Slide[], topic: string, level: AcademicLevel): Slide[] {
    if (!slides || slides.length === 0) {
      return [this.createClosingQaSlide(topic, level, 1)];
    }
    if (this.isClosingQaSlide(slides[slides.length - 1])) {
      return slides;
    }
    return [...slides, this.createClosingQaSlide(topic, level, slides.length + 1)];
  }

  public addClosingQaSlide(): void {
    const pres = this.currentPresentation();
    if (!pres) return;

    if (pres.slides.length > 0 && this.isClosingQaSlide(pres.slides[pres.slides.length - 1])) {
      this.setActiveSlide(pres.slides.length - 1);
      return;
    }
    if (pres.slides.length >= MAX_PRESENTATION_SLIDES) return;

    this.pushUndoSnapshot(pres);
    const closingSlide = this.createClosingQaSlide(
      pres.topic || pres.title,
      pres.academicLevel,
      pres.slides.length + 1
    );
    const polished = this.applyArchitecturalPolish([...pres.slides, closingSlide]);
    this.currentPresentation.set({
      ...pres,
      slides: polished
    });
    this.setActiveSlide(polished.length - 1);
  }

  public isTimingScheduleSlide(slide: Slide | undefined | null): boolean {
    return isTimingScheduleSlideUtil(slide);
  }

  public addTimingScheduleSlide(): void {
    const pres = this.currentPresentation();
    if (!pres) return;

    const existingIdx = pres.slides.findIndex(s => this.isTimingScheduleSlide(s));
    if (existingIdx < 0 && pres.slides.length >= MAX_PRESENTATION_SLIDES) return;
    const schedule = this.buildPresentationTimingSchedule(pres);
    const updatedTimingSlide = createTimingScheduleSlide(schedule, 1);

    this.pushUndoSnapshot(pres);
    if (existingIdx >= 0) {
      const nextSlides = [...pres.slides];
      nextSlides[existingIdx] = {
        ...updatedTimingSlide,
        slideNumber: existingIdx + 1
      };
      const polished = this.applyArchitecturalPolish(nextSlides);
      this.currentPresentation.set({ ...pres, slides: polished });
      this.setActiveSlide(existingIdx);
      return;
    }

    const insertIdx = pres.slides.length > 0 && this.isClosingQaSlide(pres.slides[pres.slides.length - 1])
      ? pres.slides.length - 1
      : pres.slides.length;
    const nextSlides = [...pres.slides];
    nextSlides.splice(insertIdx, 0, {
      ...updatedTimingSlide,
      slideNumber: insertIdx + 1
    });
    const polished = this.applyArchitecturalPolish(nextSlides);
    this.currentPresentation.set({ ...pres, slides: polished });
    this.setActiveSlide(insertIdx);
  }

  public addAudienceQaSlide(bundle?: AudienceQaBundle | null): boolean {
    const pres = this.currentPresentation();
    if (!pres) return false;

    const resolvedBundle = bundle ?? this.getAssociatedAudienceQa(pres.id);
    if (!resolvedBundle || !Array.isArray(resolvedBundle.questions) || resolvedBundle.questions.length === 0) {
      return false;
    }

    const existingIdx = pres.slides.findIndex(s => this.isAudienceQaPredictionSlide(s));
    if (existingIdx < 0 && pres.slides.length >= MAX_PRESENTATION_SLIDES) return false;
    const qaSlide = createAudienceQaPredictionSlide(resolvedBundle, 1);

    this.pushUndoSnapshot(pres);
    if (existingIdx >= 0) {
      const nextSlides = [...pres.slides];
      nextSlides[existingIdx] = {
        ...qaSlide,
        slideNumber: existingIdx + 1
      };
      const polished = this.applyArchitecturalPolish(nextSlides);
      this.currentPresentation.set({ ...pres, slides: polished });
      this.setActiveSlide(existingIdx);
      return true;
    }

    // Insert right before closing Thank-you/Q&A slide if present, otherwise at the end
    const insertIdx = pres.slides.length > 0 && this.isClosingQaSlide(pres.slides[pres.slides.length - 1])
      ? pres.slides.length - 1
      : pres.slides.length;
    const nextSlides = [...pres.slides];
    nextSlides.splice(insertIdx, 0, {
      ...qaSlide,
      slideNumber: insertIdx + 1
    });
    const polished = this.applyArchitecturalPolish(nextSlides);
    this.currentPresentation.set({ ...pres, slides: polished });
    this.setActiveSlide(insertIdx);
    return true;
  }

  /**
   * یەکخستنی داتای گەڕاوە لە سێرڤەرەوە لەگەڵ مۆدێلی فرۆنت-ئێند (Schema Unification)
   */
  private mapServerSlideToClientSlide(rawSlide: RawServerSlide, idx: number, isQuantitative: boolean): Slide {
    const qualitativeLayouts: SlideLayoutType[] = [
      'bento-grid',
      'comparison-table',
      'process-timeline',
      'hero-split-image'
    ];
    const defaultLayout = qualitativeLayouts[idx % qualitativeLayouts.length];
    const resolvedLayout: SlideLayoutType =
      rawSlide.visualData?.layout || rawSlide.visualLayout || defaultLayout;

    const resolvedTable = rawSlide.visualData?.table || rawSlide.comparisonTable;

    return {
      ...rawSlide,
      slideNumber: idx + 1,
      bulletPoints: rawSlide.points,
      // پاککردنەوەی هەر ئامارێکی زیادە ئەگەر بابەتەکە چەندێتی نەبوو
      dataStats: isQuantitative ? rawSlide.dataStats : undefined,
      visualData: {
        layout: resolvedLayout,
        transition: rawSlide.visualData?.transition || 'fade',
        table: resolvedTable,
        chart: rawSlide.visualData?.chart,
        image: rawSlide.visualData?.image || (rawSlide.imageUrl ? {
          url: rawSlide.imageUrl,
          searchQuery: rawSlide.title,
          alt: rawSlide.title,
          position: 'right'
        } : undefined)
      }
    };
  }

  private getScopedPresentationCacheKey(prefix: string, presentationId: string): string {
    return prefix + (this.authService.currentUser()?.uid || 'guest') + '_' + presentationId;
  }

  private async buildAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await this.authService.getIdToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  public async generatePresentation(
    topic: string,
    academicLevel: AcademicLevel,
    slideCount: number,
    sources: string[] = []
  ): Promise<Presentation> {
    this.lastError.set(null);
    const domainAnalysis = classifyAcademicTopic(topic);

    try {
      const headers = await this.buildAuthHeaders();
      const response = await fetch('/api/generate-presentation', {
        method: 'POST',
        headers,
        body: JSON.stringify({ topic, academicLevel, slideCount, sources })
      });

      if (response.ok) {
        const rawData = await response.json();
        if (rawData && typeof rawData === 'object' && 'quota' in rawData) {
          this.authService.applyServerQuota((rawData as { quota?: Partial<TrialStatus> }).quota);
        }
        const validated = validatePresentationResponse(rawData);

        const enrichedSlides = (validated.slides as RawServerSlide[]).map((s, idx) =>
          this.mapServerSlideToClientSlide(s, idx, domainAnalysis.isQuantitative)
        );
        const withClosingSlide = this.ensureClosingQaSlide(enrichedSlides, validated.topic || topic, validated.academicLevel);
        const polishedSlides = this.applyArchitecturalPolish(withClosingSlide);

        const newPresentation: Presentation = {
          id: 'pres_' + Date.now(),
          title: validated.title,
          topic: validated.topic,
          academicLevel: validated.academicLevel,
          slides: polishedSlides,
          createdAt: new Date().toISOString()
        };

        this.setPresentation(newPresentation);
        return newPresentation;
      }

      const errBody = await response.json().catch(() => ({}));
      if (response.status === 429 || errBody?.code === 'DAILY_QUOTA_EXCEEDED') {
        this.authService.applyServerQuota(errBody?.quota);
        const quotaMsg = errBody?.error || 'سنووری ڕۆژانەی دروستکردنی پێشکەشکردن تەواو بووە.';
        this.lastError.set(quotaMsg);
        const quotaErr = new Error(quotaMsg) as Error & { code?: string };
        quotaErr.code = 'DAILY_QUOTA_EXCEEDED';
        throw quotaErr;
      }

      const upstreamMsg = errBody?.error || `کێشە لە وەڵامی سێرڤەری Gemini (${response.status}).`;
      this.lastError.set(upstreamMsg);
      const upstreamErr = new Error(upstreamMsg) as Error & { code?: string; status?: number };
      upstreamErr.code = errBody?.code || 'UPSTREAM_AI_ERROR';
      upstreamErr.status = response.status;
      throw upstreamErr;
    } catch (fetchErr) {
      const typedErr = fetchErr as Error & { code?: string; status?: number };
      if (
        typedErr?.code === 'DAILY_QUOTA_EXCEEDED' ||
        typedErr?.code === 'UPSTREAM_AI_ERROR' ||
        typeof typedErr?.status === 'number'
      ) {
        throw typedErr;
      }
      const networkMsg = 'پەیوەندی لەگەڵ سێرڤەری ژیریی دەستکرد (Gemini) پچڕا. تکایە دووبارە هەوڵ بدەرەوە.';
      this.lastError.set(networkMsg);
      console.warn('API /api/generate-presentation fetch error:', fetchErr);
      const netErr = new Error(networkMsg) as Error & { code?: string };
      netErr.code = 'NETWORK_ERROR';
      throw netErr;
    }
  }

  public async refineSlide(
    slide: Slide,
    instruction: string,
    academicLevel: AcademicLevel
  ): Promise<Slide> {
    this.lastError.set(null);
    const headers = await this.buildAuthHeaders();
    const response = await fetch('/api/refine-slide', {
      method: 'POST',
      headers,
      body: JSON.stringify({ slide, instruction, academicLevel })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const msg = errData?.error || 'چاکسازیی سلایدەکە سەرکەوتوو نەبوو، تکایە دووبارە هەوڵ بدەرەوە.';
      this.lastError.set(msg);
      throw new Error(msg);
    }

    const rawSlide = await response.json();
    const validatedSlide = validateSlide(rawSlide, slide.slideNumber);

    // Refinement changes text and notes, not the user's existing visual assets,
    // table/chart data, provenance, or citations. Preserve those source fields.
    const mergedSlide: Slide = {
      ...slide,
      ...validatedSlide,
      slideNumber: slide.slideNumber,
      bulletPoints: validatedSlide.points,
      sources: slide.sources || [],
      citations: slide.citations || [],
      aiImage: slide.aiImage,
      imageUrl: slide.imageUrl,
      svgDiagram: slide.svgDiagram,
      visualData: slide.visualData,
      dataStats: slide.dataStats,
      table: slide.table
    };

    return this.applyArchitecturalPolish([mergedSlide])[0];
  }

  public async generateSummary(
    topic: string,
    academicLevel: AcademicLevel,
    presentationId: string
  ): Promise<string> {
    this.lastError.set(null);
    const headers = await this.buildAuthHeaders();
    const response = await fetch('/api/generate-summary', {
      method: 'POST',
      headers,
      body: JSON.stringify({ topic, academicLevel })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const msg = errData?.error || 'دروستکردنی کورتەی زانستی سەرکەوتوو نەبوو.';
      this.lastError.set(msg);
      throw new Error(msg);
    }

    const data = (await response.json()) as { summary: string };
    const summaryText = data.summary || '';

    if (typeof window !== 'undefined' && presentationId && summaryText) {
      try {
        localStorage.setItem(this.getScopedPresentationCacheKey(STORAGE_KEYS.SUMMARY_PREFIX, presentationId), summaryText);
      } catch (e) {
        console.error('Failed to save summary to localStorage:', e);
      }
    }

    return summaryText;
  }

  public getAssociatedSummary(presentationId: string): string {
    if (typeof window === 'undefined' || !presentationId) return '';
    try {
      const scopedKey = this.getScopedPresentationCacheKey(STORAGE_KEYS.SUMMARY_PREFIX, presentationId);
      const scopedValue = localStorage.getItem(scopedKey);
      if (scopedValue) return scopedValue;
      // Legacy unscoped summaries belong to guest mode only.
      if (!this.authService.currentUser()?.uid) {
        return localStorage.getItem(`${STORAGE_KEYS.SUMMARY_PREFIX}${presentationId}`) || '';
      }
      return '';
    } catch {
      return '';
    }
  }

  public formatSecondsToClock(totalSeconds: number): string {
    return formatSecondsToClockUtil(totalSeconds);
  }

  public formatSuggestedMinutes(totalSeconds: number): string {
    return formatSuggestedMinutesUtil(totalSeconds);
  }

  public getSavedTimingSettings(presentation: Presentation | null): { totalMinutes: number; qaBufferMinutes: number } {
    return getSavedTimingSettingsUtil(presentation, this.authService.currentUser()?.uid);
  }

  public saveTimingSettings(presentationId: string, totalMinutes: number, qaBufferMinutes: number): void {
    saveTimingSettingsUtil(presentationId, totalMinutes, qaBufferMinutes, this.authService.currentUser()?.uid);
    this.timingSettingsVersion.update(v => v + 1);
  }

  public buildPresentationTimingSchedule(
    presentation: Presentation | null,
    requestedMinutes?: number,
    requestedQaBufferMinutes?: number
  ): PresentationTimingSchedule {
    return buildTimingScheduleUtil(presentation, requestedMinutes, requestedQaBufferMinutes, this.authService.currentUser()?.uid);
  }

  public async generateAudienceQa(
    presentation: Presentation,
    focusArea = ''
  ): Promise<AudienceQaBundle> {
    this.lastError.set(null);
    const headers = await this.buildAuthHeaders();
    const allSources = Array.from(
      new Set([
        ...(presentation.verifiedReferences || []),
        ...presentation.slides.flatMap(s => s.sources || [])
      ])
    ).slice(0, 12);

    const response = await fetch('/api/ai/generate-audience-qa', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        topic: presentation.topic || presentation.title,
        title: presentation.title,
        academicLevel: presentation.academicLevel,
        focusArea: focusArea.trim(),
        slidesSummary: presentation.slides.map((s, idx) => ({
          slideNumber: s.slideNumber || idx + 1,
          title: s.title,
          points: (s.points || []).slice(0, 4)
        })),
        sources: allSources
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const msg = errData?.error || 'دروستکردنی پرسیار و وەڵامە زانستییەکان سەرکەوتوو نەبوو.';
      this.lastError.set(msg);
      throw new Error(msg);
    }

    const data = (await response.json()) as {
      preparationAdvice?: string;
      questions?: AudienceQaBundle['questions'];
    };

    const bundle: AudienceQaBundle = {
      presentationId: presentation.id,
      generatedAt: new Date().toISOString(),
      preparationAdvice: data.preparationAdvice || '',
      questions: Array.isArray(data.questions) ? data.questions : []
    };

    if (typeof window !== 'undefined' && presentation.id && bundle.questions.length > 0) {
      try {
        cacheAudienceQa(bundle, this.authService.currentUser()?.uid);
      } catch (e) {
        console.error('Failed to save audience Q&A to localStorage:', e);
      }
    }

    return bundle;
  }

  public getAssociatedAudienceQa(presentationId: string): AudienceQaBundle | null {
    return getCachedAudienceQa(presentationId, this.authService.currentUser()?.uid);
  }
}
