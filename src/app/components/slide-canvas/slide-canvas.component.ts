import { Component, ChangeDetectionStrategy, inject, computed, signal, effect, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { SlideLayoutService } from '../../core/services/design/slide-layout.service';
import { TypographyService } from '../../core/services/design/typography.service';
import { ColorSystemService } from '../../core/services/design/color-system.service';
import { AutosaveService } from '../../core/services/workspace/autosave.service';
import { AuthService } from '../../core/services/workspace/auth.service';
import { Slide, SlideLayoutType, SlideTheme, SlideVisualData } from '../../core/models/presentation.model';
import { computeSlideReadiness, isSafeMediaUrl } from '../../core/utils/presentation-extras.util';
import { SlideEnhancedVisualComponent } from '../slide-enhanced-visual/slide-enhanced-visual.component';

@Component({
  selector: 'app-slide-canvas',
  standalone: true,
  imports: [CommonModule, MatIconModule, SlideEnhancedVisualComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './slide-canvas.component.html',
  styleUrl: './slide-canvas.component.css'
})
export class SlideCanvasComponent {
  private readonly presentationService = inject(PresentationService);
  private readonly layoutService = inject(SlideLayoutService);
  private readonly typographyService = inject(TypographyService);
  private readonly colorService = inject(ColorSystemService);
  private readonly autosaveService = inject(AutosaveService);
  private readonly authService = inject(AuthService);

  readonly availableThemes: SlideTheme[] = ['cosmic', 'sand', 'emerald', 'charcoal'];
  readonly isRefiningSlide = signal<boolean>(false);
  readonly isGeneratingVisual = signal<boolean>(false);
  readonly actionError = signal<string>('');
  readonly requiresSignIn = signal<boolean>(false);
  readonly slideTasks = [
    { id: 'define', label: 'پێناسەکردن' },
    { id: 'explain', label: 'ڕوونکردنەوە' },
    { id: 'example', label: 'نموونە' },
    { id: 'analyze', label: 'شیکردنەوە' },
    { id: 'summarize', label: 'کورتکردنەوە' },
    { id: 'improve', label: 'چاکسازی' }
  ] as const;

  private readonly clearErrorOnSlideChange = effect(() => {
    this.presentationService.activeSlideIndex?.();
    untracked(() => {
      this.actionError.set('');
      this.requiresSignIn.set(false);
    });
  });

  dismissActionError(): void {
    this.actionError.set('');
    this.requiresSignIn.set(false);
  }

  async signIn(): Promise<void> {
    try {
      await this.authService.signInWithGoogle();
      this.dismissActionError();
    } catch (err) {
      console.warn('Google sign-in canceled or failed:', err);
    }
  }

  // وەرگرتنی سلایدی چالاک لە PresentationServiceـەوە بەبێ هیچ داتا یان وێنەیەکی ساختە
  readonly activeSlide = computed<Slide | null>(() => {
    const slide = this.presentationService.activeSlide?.() ?? null;
    if (!slide) return null;

    const bulletPoints = slide.bulletPoints && slide.bulletPoints.length > 0
      ? slide.bulletPoints
      : (slide.points || []);

    const defaultLayout: SlideLayoutType = slide.visualData?.layout || 'bento-grid';
    const existingImage = slide.visualData?.image;
    const safeImage = existingImage && isSafeMediaUrl(existingImage.url)
      ? existingImage
      : undefined;

    const mappedStats = slide.visualData?.stats && slide.visualData.stats.length > 0
      ? slide.visualData.stats
      : (slide.dataStats && slide.dataStats.length > 0
        ? slide.dataStats.map(d => ({
            value: d.value,
            label: d.label,
            trend: (d.change?.startsWith('-') ? 'down' : d.change?.startsWith('+') ? 'up' : 'neutral') as 'up' | 'down' | 'neutral'
          }))
        : undefined);

    const visualData: SlideVisualData = {
      layout: slide.visualData?.layout ?? defaultLayout,
      transition: slide.visualData?.transition ?? 'fade',
      ...(safeImage ? { image: safeImage } : {}),
      ...(mappedStats ? { stats: mappedStats } : {}),
      ...(slide.visualData?.chart ? { chart: slide.visualData.chart } : {}),
      ...(slide.visualData?.table ? { table: slide.visualData.table } : slide.table ? { table: slide.table } : {})
    };

    return {
      ...slide,
      bulletPoints,
      visualData
    };
  });

  readonly activeSlideIndex = computed(() => this.presentationService.activeSlideIndex?.() ?? 0);
  readonly totalSlidesCount = computed(() => this.presentationService.totalSlidesCount?.() ?? 0);
  readonly presentationTitle = computed(() => this.presentationService.currentPresentation?.()?.title ?? '');
  readonly currentTheme = computed<SlideTheme>(() => this.presentationService.slideTheme?.() ?? 'cosmic');
  readonly activeSlideTiming = computed(() => this.presentationService.activeSlideTiming?.() ?? null);
  readonly totalPresentationMinutes = computed(() => this.presentationService.activeTimingSchedule?.()?.totalTargetMinutes ?? 0);
  readonly hasClosingQaSlide = computed(() => this.presentationService.hasClosingQaSlide?.() ?? false);
  readonly isCurrentSlideClosingQa = computed(() => this.presentationService.isClosingQaSlide?.(this.activeSlide()) ?? false);
  readonly isCurrentSlideAudienceQa = computed(() => this.presentationService.isAudienceQaPredictionSlide?.(this.activeSlide()) ?? false);
  readonly slideReadiness = computed(() => computeSlideReadiness(this.activeSlide()));

  formatSuggestedMinutes(seconds: number): string {
    return this.presentationService.formatSuggestedMinutes(seconds);
  }

  getPointDuration(index: number): string {
    return this.activeSlideTiming()?.pointTimings?.[index]?.formattedDuration ?? '';
  }

  addOrJumpClosingQaSlide(): void {
    this.presentationService.addClosingQaSlide?.();
    this.triggerAutosave();
  }

  // حسابکردنی ستایلەکان بە شێوەی کارلێکەر (Reactive)
  readonly slideStyles = computed(() => {
    const theme = this.presentationService.slideTheme?.() ?? 'cosmic';
    const palette = this.colorService.getPaletteForTheme(theme);
    const font = this.typographyService.getFontFamilyForLanguage('ckb');
    const hasLayout = !!this.layoutService;

    return {
      backgroundColor: '#1e293b',
      color: '#f8fafc',
      fontFamily: font || 'inherit',
      borderColor: palette?.border || 'rgba(255, 255, 255, 0.1)',
      opacity: hasLayout ? '1' : '0.99'
    };
  });

  getValidVisualUrl(slide: Slide): string | null {
    if (isSafeMediaUrl(slide.imageUrl)) {
      return slide.imageUrl as string;
    }
    if (slide.aiImage) {
      const candidate = slide.aiImage.startsWith('data:') ? slide.aiImage : `data:image/jpeg;base64,${slide.aiImage}`;
      return isSafeMediaUrl(candidate) ? candidate : null;
    }
    if (isSafeMediaUrl(slide.visualData?.image?.url)) {
      return slide.visualData!.image!.url;
    }
    if (slide.svgDiagram && slide.svgDiagram.includes('<svg')) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(slide.svgDiagram)}`;
    }
    return null;
  }

  hasRealStats(slide: Slide): boolean {
    const stats = slide.visualData?.stats;
    return Array.isArray(stats) && stats.length > 0 && stats.some(s => Boolean(s?.value?.trim()));
  }

  hasRealChart(slide: Slide): boolean {
    const chart = slide.visualData?.chart;
    if (!chart || !Array.isArray(chart.labels) || chart.labels.length === 0) return false;
    const firstDataset = chart.datasets?.[0];
    return Boolean(
      firstDataset &&
      Array.isArray(firstDataset.data) &&
      firstDataset.data.length > 0 &&
      firstDataset.data.some(val => typeof val === 'number' && Number.isFinite(val))
    );
  }

  hasRealTable(slide: Slide): boolean {
    const table = slide.visualData?.table || slide.table;
    return Boolean(table && Array.isArray(table.rows) && table.rows.length > 0);
  }

  getChartBarWidth(slide: Slide, idx: number): number {
    const data = slide.visualData?.chart?.datasets?.[0]?.data || [];
    const val = data[idx];
    if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
    const max = Math.max(100, ...data.filter(n => typeof n === 'number' && Number.isFinite(n)));
    return Math.max(0, Math.min(100, Math.round((val / max) * 100)));
  }

  // گۆڕینی نەخشەی سلاید (Cycle Layout)
  cycleLayout(slide: Slide): void {
    const layouts: SlideLayoutType[] = [
      'bento-grid',
      'hero-split-image',
      'stat-kpi-dashboard',
      'chart-insight',
      'comparison-table',
      'process-timeline'
    ];

    const currentLayout = slide.visualData?.layout ?? 'bento-grid';
    const currentIndex = layouts.indexOf(currentLayout);
    const nextLayout = layouts[(currentIndex + 1) % layouts.length];

    const updatedVisualData: SlideVisualData = {
      ...(slide.visualData ?? {
        transition: 'fade'
      }),
      layout: nextLayout
    };

    this.presentationService.updateSlide(this.activeSlideIndex(), {
      visualData: updatedVisualData
    });
    this.triggerAutosave();
  }

  // زیادکردنی خاڵێکی نوێ (Add Bullet Point)
  addPoint(slide: Slide): void {
    const currentPoints = [...(slide.points || slide.bulletPoints || [])];
    currentPoints.push('خاڵی شیکاری و بەڵگەی نوێ...');

    this.presentationService.updateSlide(this.activeSlideIndex(), {
      points: currentPoints,
      bulletPoints: currentPoints
    });
    this.triggerAutosave();
  }

  // گۆڕینی ڕەنگی تیمی سلاید (Cycle Theme)
  cycleTheme(): void {
    const currentTheme = this.presentationService.slideTheme();
    const idx = this.availableThemes.indexOf(currentTheme);
    const nextTheme = this.availableThemes[(idx + 1) % this.availableThemes.length];
    this.presentationService.slideTheme.set(nextTheme);
    this.triggerAutosave();
  }

  // چوون بۆ سلایدی پێشوو
  prevSlide(): void {
    if (this.activeSlideIndex() > 0) {
      this.presentationService.setActiveSlide(this.activeSlideIndex() - 1);
    }
  }

  // چوون بۆ سلایدی دواتر
  nextSlide(): void {
    if (this.activeSlideIndex() < this.totalSlidesCount() - 1) {
      this.presentationService.setActiveSlide(this.activeSlideIndex() + 1);
    }
  }

  // دروستکردنی هێڵکاری یان وێنەی زانستیی گونجاو لە ڕێگەی Gemini API
  async generateContextualVisual(slide: Slide): Promise<void> {
    if (this.isGeneratingVisual()) return;
    const pres = this.presentationService.currentPresentation();

    try {
      this.isGeneratingVisual.set(true);
      this.dismissActionError();

      const idToken = await this.authService.getIdToken();
      if (!idToken) {
        this.requiresSignIn.set(true);
        this.actionError.set('بۆ دروستکردنی وێنەی زانستی بە ژیریی دەستکرد، تکایە سەرەتا بە هەژماری Google بچۆ ژوورەوە.');
        return;
      }

      const response = await fetch('/api/ai/generate-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          title: slide.title,
          points: slide.bulletPoints || slide.points || [],
          visualSuggestion: slide.visualSuggestion,
          academicLevel: pres?.academicLevel || 'bachelor'
        })
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        if (response.status === 401 || String(errBody?.code || '').startsWith('UNAUTHORIZED_')) {
          this.requiresSignIn.set(true);
          this.actionError.set('بۆ دروستکردنی وێنەی زانستی بە ژیریی دەستکرد، تکایە سەرەتا بە هەژماری Google بچۆ ژوورەوە.');
          return;
        }
        throw new Error(errBody?.error || 'دروستکردنی وێنە یان هێڵکاریی زانستی سەرکەوتوو نەبوو.');
      }

      const data = (await response.json()) as {
        svgDiagram?: string;
        imageUrl?: string;
        alt?: string;
      };

      const imageUrl = data.imageUrl || (data.svgDiagram
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.svgDiagram)}`
        : '');

      if (!imageUrl && !data.svgDiagram) {
        throw new Error('هیچ وێنە یان هێڵکارییەکی گونجاو نەگەڕایەوە.');
      }

      const updatedVisualData: SlideVisualData = {
        ...(slide.visualData ?? { transition: 'fade', layout: 'hero-split-image' }),
        layout: 'hero-split-image',
        image: {
          url: imageUrl,
          searchQuery: slide.title,
          alt: data.alt || slide.title,
          position: 'right'
        }
      };

      this.presentationService.updateSlide(this.activeSlideIndex(), {
        svgDiagram: data.svgDiagram,
        imageUrl,
        visualData: updatedVisualData
      });
      this.triggerAutosave();
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message ? err.message : '';
      if (msg.includes('Missing Bearer Token') || msg.includes('لۆگین بکەیت')) {
        this.requiresSignIn.set(true);
        this.actionError.set('بۆ دروستکردنی وێنەی زانستی بە ژیریی دەستکرد، تکایە سەرەتا بە هەژماری Google بچۆ ژوورەوە.');
        console.warn('Contextual visual generation requires sign-in.');
      } else {
        console.warn('Contextual visual generation failed:', err);
        this.actionError.set(msg || 'دروستکردنی وێنەی زانستی بە ژیری دەستکرد سەرکەوتوو نەبوو.');
      }
    } finally {
      this.isGeneratingVisual.set(false);
    }
  }

  // باشترکردنی دەق و ناوەڕۆکی سلاید بە ڕاستەوخۆ لە ڕێگەی Gemini
  async enhanceWithAi(slide: Slide, instruction?: string): Promise<void> {
    if (this.isRefiningSlide()) return;
    const pres = this.presentationService.currentPresentation();
    const academicLevel = pres?.academicLevel || 'bachelor';
    const task = instruction?.trim() ||
      'ناونیشان، خاڵە سەرەکییەکان و وتەی پێشکەشکاری ئەم سلایدە بە شێوازێکی ئەکادیمی باڵاتر و ڕوونتر دابڕێژەرەوە، بەبێ زیادکردنی هیچ ئامار یان سەرچاوەیەکی ساختە.';

    try {
      this.isRefiningSlide.set(true);
      this.dismissActionError();

      const refined = await this.presentationService.refineSlide(slide, task, academicLevel);
      this.presentationService.updateSlide(this.activeSlideIndex(), refined);
      this.triggerAutosave();
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message ? err.message : '';
      if (msg.includes('Missing Bearer Token') || msg.includes('لۆگین بکەیت')) {
        this.requiresSignIn.set(true);
        this.actionError.set('بۆ باشترکردنی سلاید بە ژیریی دەستکرد، تکایە سەرەتا بە هەژماری Google بچۆ ژوورەوە.');
        console.warn('On-slide AI refinement requires sign-in.');
      } else {
        console.warn('On-slide AI refinement error:', err);
        this.actionError.set(msg || 'باشترکردنی سلاید بە ژیری دەستکرد سەرکەوتوو نەبوو؛ تکایە دووبارە هەوڵ بدەرەوە.');
      }
    } finally {
      this.isRefiningSlide.set(false);
    }
  }

  async executeSlideTask(slide: Slide, task: 'define' | 'explain' | 'example' | 'analyze' | 'summarize' | 'improve'): Promise<void> {
    const tasks: Record<typeof task, string> = {
      define: 'چەمک و زاراوە سەرەکییەکانی ئەم سلایدە بە پێناسەی زانستیی ورد بناسێنە. پێناسەکان بە دەقی تەواو لە points دابنێ، نموونەی پێویست زیاد بکە، و speakerNotes بە ڕوونکردنەوەی مامۆستایانە پڕبکەرەوە.',
      explain: 'ناوەڕۆکی ئەم سلایدە بە هەنگاوی لۆژیکی ڕوونی بکەرەوە؛ هۆکار، چۆنیەتی کارکردن و ئەنجامی چەمکەکان ڕوون بکەرەوە. خاڵەکان و speakerNotes بە دەقی جێبەجێکراو و پڕمانا نوێ بکەرەوە.',
      example: 'بۆ هەر چەمکێکی گرنگی ئەم سلایدە نموونەیەکی ڕاستەقینە و گونجاو زیاد بکە و پەیوەندیی نموونەکە بە تیۆرییەکە ڕوون بکەرەوە. نموونەی ساختەی ڕووداو یان داتا وەک ڕاستی مەخەرەڕوو.',
      analyze: 'شیکارییەکی ڕەخنەگرانەی ئەم سلایدە ئەنجام بدە: پەیوەندیی هۆکار و ئەنجام، بەهێزی و لاوازییەکان، سنوورەکان و دەرئەنجامی لۆژیکی بخەرەڕوو. ناوەڕۆک و speakerNotes بە شیکاریی جێبەجێکراو نوێ بکەرەوە.',
      summarize: 'ناوەڕۆکی ئەم سلایدە بە شێوەیەکی کورت، ورد و بێ لەدەستدانی بیرۆکە سەرەکییەکان کورت بکەرەوە؛ خاڵە دووبارەکان بسڕەوە و دەرئەنجامی سەرەکی دیاری بکە.',
      improve: 'ئەم سلایدە بە تەواوی چاک بکە: ناونیشانی ورد، ڕیزبەندیی لۆژیکی، خاڵە زانستییە بەهێزەکان و speakerNotes ـی پڕۆفیشناڵ دابنێ. هیچ سەرچاوە، DOI یان ئاماری ساختە زیاد مەکە.'
    };
    await this.enhanceWithAi(slide, tasks[task]);
  }

  // ڕێگری لە دانانی HTML و ستایلی دەرەکی لە کاتی Paste کردن لە ناو دەقە دەستکاریکراوەکاندا
  onPlainTextPaste(event: ClipboardEvent): void {
    event.preventDefault();
    const plainText = event.clipboardData?.getData('text/plain') ?? '';
    if (!plainText) return;

    const selection = typeof window !== 'undefined' ? window.getSelection() : null;
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const textNode = document.createTextNode(plainText);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      const target = event.target as HTMLElement | null;
      if (target) {
        target.textContent = `${target.textContent ?? ''}${plainText}`;
      }
    }
  }

  // نوێکردنەوەی ناونیشانی سلاید لە کاتی دەستکاریکردن
  updateSlideTitle(slide: Slide, event: Event): void {
    const target = event.target as HTMLElement | null;
    const newTitle = (target?.innerText || target?.textContent || '').trim();
    if (newTitle && newTitle !== slide.title && this.activeSlideIndex() >= 0) {
      this.presentationService.updateSlide(this.activeSlideIndex(), {
        title: newTitle
      });
      this.triggerAutosave();
    }
  }

  // نوێکردنەوەی ژێرناونیشان (بە پاراستنی بەتاڵبوونی ڕاستەقینە)
  updateSubtitle(slide: Slide, event: Event): void {
    const target = event.target as HTMLElement | null;
    const newSubtitle = (target?.innerText || target?.textContent || '').trim();
    if (newSubtitle !== (slide.subtitle ?? '') && this.activeSlideIndex() >= 0) {
      this.presentationService.updateSlide(this.activeSlideIndex(), {
        subtitle: newSubtitle
      });
      this.triggerAutosave();
    }
  }

  // نوێکردنەوەی خاڵبەندی لە کاتی دەستکاریکردن
  updateBullet(slide: Slide, index: number, event: Event): void {
    const target = event.target as HTMLElement | null;
    const newText = (target?.innerText || target?.textContent || '').trim();
    const currentPoints = [...(slide.points || slide.bulletPoints || [])];

    if (index >= 0 && index < currentPoints.length && currentPoints[index] !== newText) {
      currentPoints[index] = newText;
      this.presentationService.updateSlide(this.activeSlideIndex(), {
        points: currentPoints,
        bulletPoints: currentPoints
      });
      this.triggerAutosave();
    }
  }

  // نوێکردنەوەی ژمارەی KPI
  updateKpiValue(slide: Slide, index: number, event: Event): void {
    const target = event.target as HTMLElement | null;
    const val = (target?.innerText || target?.textContent || '').trim();
    if (!slide.visualData?.stats || !val) return;

    const stats = [...slide.visualData.stats];
    if (stats[index]) {
      stats[index] = { ...stats[index], value: val };
      this.presentationService.updateSlide(this.activeSlideIndex(), {
        visualData: { ...slide.visualData, stats }
      });
      this.triggerAutosave();
    }
  }

  // نوێکردنەوەی ناوی پێوەری KPI
  updateKpiLabel(slide: Slide, index: number, event: Event): void {
    const target = event.target as HTMLElement | null;
    const label = (target?.innerText || target?.textContent || '').trim();
    if (!slide.visualData?.stats || !label) return;

    const stats = [...slide.visualData.stats];
    if (stats[index]) {
      stats[index] = { ...stats[index], label };
      this.presentationService.updateSlide(this.activeSlideIndex(), {
        visualData: { ...slide.visualData, stats }
      });
      this.triggerAutosave();
    }
  }

  // پاشەکەوتکردنی ئۆتۆماتیکی
  private triggerAutosave(): void {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;
    const user = this.authService.currentUser();
    this.autosaveService.saveDraft(
      pres,
      this.presentationService.slideTheme(),
      this.presentationService.exportTheme(),
      'fade',
      user?.uid
    );
  }
}
