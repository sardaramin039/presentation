import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  effect,
  untracked,
  HostListener,
  OnInit,
  OnDestroy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

// کۆمپۆنێنتە هەبووەکان
import { SidebarControlsComponent } from './components/sidebar-controls';
import { PresentationModalsComponent } from './components/presentation-modals';

// کۆمپۆنێنتە نوێیەکانی قۆناغی ٣
import { HeaderToolbarComponent } from './components/header-toolbar/header-toolbar.component';
import { SlideThumbnailsComponent } from './components/slide-thumbnails/slide-thumbnails.component';
import { SlideCanvasComponent } from './components/slide-canvas/slide-canvas.component';
import { AcademicReviewPanelComponent } from './components/academic-review-panel/academic-review-panel.component';
import { ResearchSourcesPanelComponent } from './components/research-sources-panel/research-sources-panel.component';
import { SlideAuthoringPanelComponent } from './components/slide-authoring-panel/slide-authoring-panel.component';
import { SpeakerNotesVoiceComponent } from './components/speaker-notes-voice/speaker-notes-voice.component';
import { RefsSearchPanelComponent } from './components/refs-search-panel/refs-search-panel.component';
import { LivePresenterComponent } from './components/live-presenter/live-presenter.component';

// سێرڤسە سەرەکییەکان
import { PresentationService } from './core/services/presentation/presentation.service';
import { ProjectWorkspaceService } from './core/services/workspace/project-workspace.service';
import { AuthService } from './core/services/workspace/auth.service';
import { ExportService } from './core/services/workspace/export.service';
import { HistoryService } from './core/services/workspace/history.service';
import { AutosaveService } from './core/services/workspace/autosave.service';

// مۆدێلەکان و نەگۆڕەکان
import {
  AcademicLevel,
  DetailTab,
  ExportTheme,
  Presentation,
  SampleTopic,
  Slide,
  SlideLayoutType,
  SlideTheme,
  TransitionStyle
} from './core/models/presentation.model';
import { SAMPLE_TOPICS } from './core/constants/app.constants';
import { buildPresentationSourceContext } from './core/utils/presentation-source-context.util';

// کۆمپۆنێنتی پڕۆژەکان و سەرچاوەکان
import { MamLibraryDashboardComponent } from './components/mam-library-dashboard/mam-library-dashboard.component';
import {
  downloadBlobFile,
  parseImportedPresentationJson,
  sanitizeExportFilename
} from './core/utils/presentation-extras.util';

// Re-export models for backwards compatibility
export type { Slide, Presentation, SampleTopic, AcademicLevel, SlideTheme, ExportTheme, TransitionStyle, DetailTab };

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MamLibraryDashboardComponent,
    SidebarControlsComponent,
    PresentationModalsComponent,
    HeaderToolbarComponent,
    SlideThumbnailsComponent,
    SlideCanvasComponent,
    AcademicReviewPanelComponent,
    ResearchSourcesPanelComponent,
    SlideAuthoringPanelComponent,
    SpeakerNotesVoiceComponent,
    RefsSearchPanelComponent,
    LivePresenterComponent
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppComponent implements OnInit, OnDestroy {
  readonly presentationService = inject(PresentationService);
  readonly workspaceService = inject(ProjectWorkspaceService);
  readonly authService = inject(AuthService);
  readonly exportService = inject(ExportService);
  readonly historyService = inject(HistoryService);
  readonly autosaveService = inject(AutosaveService);

  private lastHistoryOwnerUid: string | null | undefined = undefined;
  private historyLoadSequence = 0;
  private readonly userScopedHistoryEffect = effect(() => {
    const loading = this.authService.isLoading();
    const user = this.authService.currentUser();
    if (!loading) void this.loadUserDataAndHistory(user?.uid ?? null);
  });

  // View Navigation: Opens directly into the clean Presentation Studio
  readonly currentView = signal<'dashboard' | 'editor'>('editor');
  readonly activeMobileView = signal<'canvas' | 'panels'>('canvas');
  readonly isMobileControlsOpen = signal<boolean>(false);
  readonly mobileDrawerMode = signal<'controls' | 'design'>('controls');

  // کۆنترۆڵکردنی پانێڵە لاوەکییەکان بە Angular Signals
  readonly activeRightTab = signal<'design' | 'research' | 'review' | null>('design');
  readonly designSubTab = signal<'style' | 'export'>('style');
  readonly activeModal = signal<string | null>(null);
  readonly isLivePresenterOpen = signal(false);

  // Direction State (RTL / LTR)
  readonly currentDir = signal<'rtl' | 'ltr'>('rtl');
  readonly isRtl = computed<boolean>(() => this.currentDir() === 'rtl');

  private readonly closeDrawerOnSlideSwitch = effect(() => {
    this.presentationService.activeSlideIndex();
    untracked(() => this.isMobileControlsOpen.set(false));
  });

  // Input & Generation State
  topic = '';
  academicLevel: AcademicLevel = 'bachelor';
  slideCount = 6;
  refineInstruction = '';
  readonly isLoading = signal<boolean>(false);
  readonly isRefining = signal<boolean>(false);
  readonly isGeneratingSummary = signal<boolean>(false);
  readonly executiveSummary = signal<string>('');
  readonly errorMessage = signal<string>('');
  readonly toastMessage = signal<string>('');
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly syncAnnotationOnSlideSwitch = effect(() => {
    const pres = this.presentationService.currentPresentation();
    const idx = this.presentationService.activeSlideIndex();
    untracked(() => {
      this.currentSlideAnnotation = pres?.annotations?.[idx] ?? '';
    });
  });

  // Sample Topics & History
  readonly sampleTopics = SAMPLE_TOPICS;
  readonly history = signal<Presentation[]>([]);

  // Theme & Layout Selectors
  readonly slideThemes: { id: SlideTheme; label: string; previewClass: string }[] = [
    { id: 'cosmic', label: 'گەردوونی (تاریک)', previewClass: 'bg-indigo-950 border-indigo-400' },
    { id: 'sand', label: 'لمی (ڕووناک)', previewClass: 'bg-amber-100 border-amber-400' },
    { id: 'emerald', label: 'زومڕوتی', previewClass: 'bg-emerald-950 border-emerald-400' },
    { id: 'charcoal', label: 'خەڵووزی', previewClass: 'bg-stone-900 border-stone-500' }
  ];

  readonly slideLayouts: { id: SlideLayoutType; label: string; icon: string }[] = [
    { id: 'bento-grid', label: 'کارتی مۆدێرن', icon: 'grid_view' },
    { id: 'comparison-table', label: 'خشتەی بەراورد', icon: 'table_chart' },
    { id: 'process-timeline', label: 'هێڵی کاتی', icon: 'timeline' },
    { id: 'hero-split-image', label: 'وێنە و دەق', icon: 'view_sidebar' },
    { id: 'stat-kpi-dashboard', label: 'پێوەری ئاماری', icon: 'analytics' },
    { id: 'chart-insight', label: 'شیکاری چارت', icon: 'bar_chart' }
  ];

  // Annotations & Share State
  currentSlideAnnotation = '';
  shareURL = '';

  // Server-authoritative Read-Only Trial & Subscription State
  readonly dailyGenerationsCount = computed<number>(() => this.authService.quotaStatus().dailyGenerationsCount);
  readonly dailyLimit = computed<number>(() => this.authService.quotaStatus().dailyLimit);
  readonly isPremiumUser = computed<boolean>(() => this.authService.quotaStatus().isPremiumUser);

  ngOnInit(): void {
    void this.authService.refreshQuotaFromServer();
    this.autosaveService.startAutoSave(() => this.autoSaveDraft());
  }

  ngOnDestroy(): void {
    this.autosaveService.stopAutoSave();
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  showToast(message: string, durationMs = 2600): void {
    this.toastMessage.set(message);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastMessage.set('');
      this.toastTimer = null;
    }, durationMs);
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyboardShortcut(event: KeyboardEvent): void {
    if (this.currentView() !== 'editor') return;

    const target = event.target as HTMLElement | null;
    const isTyping = Boolean(
      target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
    );
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (mod && key === 's') {
      event.preventDefault();
      if (this.presentationService.currentPresentation() && !this.exportService.isExporting()) {
        void this.exportToPPTX();
      }
      return;
    }

    if (isTyping) return;

    if (mod && key === 'z' && !event.shiftKey) {
      event.preventDefault();
      if (this.presentationService.undo()) {
        this.autoSaveDraft();
        this.showToast('کۆتا گۆڕانکاری گەڕێندرایەوە (Undo)');
      }
      return;
    }

    if ((mod && key === 'y') || (mod && key === 'z' && event.shiftKey)) {
      event.preventDefault();
      if (this.presentationService.redo()) {
        this.autoSaveDraft();
        this.showToast('گۆڕانکاری دووبارە کرایەوە (Redo)');
      }
      return;
    }

    if (mod && key === 'd') {
      event.preventDefault();
      if (this.presentationService.duplicateSlide(this.presentationService.activeSlideIndex())) {
        this.autoSaveDraft();
        this.showToast('سلایدی چالاک دووبارە کرایەوە');
      }
      return;
    }

    if (event.key === '?') {
      event.preventDefault();
      this.openModal('shortcuts');
      return;
    }

    if (this.activeModal() || this.presentationService.isFullscreenMode()) return;

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (this.isRtl()) {
        this.presentationService.nextSlide();
      } else {
        this.presentationService.prevSlide();
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (this.isRtl()) {
        this.presentationService.prevSlide();
      } else {
        this.presentationService.nextSlide();
      }
    }
  }

  toggleRightTab(tab: 'design' | 'research' | 'review'): void {
    this.activeRightTab.update(current => (current === tab ? null : tab));
  }

  toggleDirection(): void {
    this.currentDir.update(dir => (dir === 'rtl' ? 'ltr' : 'rtl'));
  }

  selectMobileView(view: 'canvas' | 'panels'): void {
    this.activeMobileView.set(view);
    this.closeMobileControls();
  }

  toggleMobileControls(): void {
    if (this.isMobileControlsOpen() && this.mobileDrawerMode() === 'controls') {
      this.isMobileControlsOpen.set(false);
      return;
    }
    this.mobileDrawerMode.set('controls');
    this.isMobileControlsOpen.set(true);
  }

  openMobileDesignControls(): void {
    if (this.isMobileControlsOpen() && this.mobileDrawerMode() === 'design') {
      this.isMobileControlsOpen.set(false);
      return;
    }
    this.mobileDrawerMode.set('design');
    this.isMobileControlsOpen.set(true);
  }

  closeMobileControls(): void {
    this.isMobileControlsOpen.set(false);
  }

  setSlideTheme(theme: SlideTheme): void {
    this.presentationService.slideTheme.set(theme);
    this.autoSaveDraft();
  }

  setSlideLayout(layout: SlideLayoutType): void {
    const activeSlide = this.presentationService.activeSlide();
    if (!activeSlide) return;
    const idx = this.presentationService.activeSlideIndex();
    this.presentationService.updateSlide(idx, {
      visualData: {
        ...(activeSlide.visualData || { transition: 'fade' }),
        layout
      }
    });
    this.autoSaveDraft();
  }

  onEnhancedVisualChanged(): void { this.autoSaveDraft(); }

  updateSpeakerNotes(notes: string): void {
    const idx = this.presentationService.activeSlideIndex();
    this.presentationService.updateSlide(idx, { speakerNotes: notes });
    this.autoSaveDraft();
  }

  async refineActiveSlide(): Promise<void> {
    const activeSlide = this.presentationService.activeSlide();
    const instruction = this.refineInstruction.trim();
    if (!activeSlide || !instruction) return;

    try {
      this.isRefining.set(true);
      this.errorMessage.set('');
      const pres = this.presentationService.currentPresentation();
      const refined = await this.presentationService.refineSlide(
        activeSlide,
        instruction,
        pres?.academicLevel || this.academicLevel
      );
      this.presentationService.updateSlide(this.presentationService.activeSlideIndex(), refined);
      this.refineInstruction = '';
      this.autoSaveDraft();
    } catch (err: unknown) {
      console.error('Slide refinement error:', err);
      this.errorMessage.set(err instanceof Error ? err.message : 'چاکسازیی سلاید سەرکەوتوو نەبوو.');
    } finally {
      this.isRefining.set(false);
    }
  }

  async generateExecutiveSummary(): Promise<void> {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;

    try {
      this.isGeneratingSummary.set(true);
      this.errorMessage.set('');
      const summary = await this.presentationService.generateSummary(
        pres.topic,
        pres.academicLevel,
        pres.id
      );
      this.executiveSummary.set(summary);
      const user = this.authService.currentUser();
      this.history.set(this.historyService.updateInHistory(this.history(), {
        ...pres,
        executiveSummary: summary,
        slideTheme: this.presentationService.slideTheme(),
        exportTheme: this.presentationService.exportTheme(),
        transitionStyle: pres.transitionStyle || 'fade'
      }, user?.uid));
      this.autoSaveDraft();
    } catch (err: unknown) {
      console.error('Executive summary error:', err);
      this.errorMessage.set(err instanceof Error ? err.message : 'دروستکردنی پوختەی زانستی سەرکەوتوو نەبوو.');
    } finally {
      this.isGeneratingSummary.set(false);
    }
  }

  openModal(modalName: string): void {
    if (modalName === 'live-presenter') {
      if (!this.presentationService.currentPresentation()) return;
      this.activeModal.set(null);
      this.isLivePresenterOpen.set(true);
      if (typeof document !== 'undefined' && document.fullscreenEnabled && !document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => undefined);
      }
      return;
    }
    this.isLivePresenterOpen.set(false);
    if (modalName === 'share') {
      this.shareURL = typeof window !== 'undefined' ? window.location.href : 'https://aso-presentations.krd';
    }
    this.activeModal.set(modalName);
  }

  closeModal(): void {
    this.activeModal.set(null);
    this.isLivePresenterOpen.set(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  }

  addOrOpenAudienceQaSlide(): void {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;
    const cachedQa = this.presentationService.getAssociatedAudienceQa(pres.id);
    if (cachedQa && cachedQa.questions.length > 0) {
      this.presentationService.addAudienceQaSlide(cachedQa);
      this.autoSaveDraft();
      return;
    }
    this.openModal('prep-qa');
  }


  async generatePresentation(): Promise<void> {
    if (!this.topic.trim()) {
      this.errorMessage.set('تکایە سەرەتا بابەتی سیمینار دیاری بکە.');
      return;
    }

    if (!this.isPremiumUser() && this.dailyGenerationsCount() >= this.dailyLimit()) {
      this.openModal('upgrade');
      return;
    }

    try {
      this.isLoading.set(true);
      this.errorMessage.set('');

      const sourceContext = buildPresentationSourceContext(
        this.workspaceService.activeProject(),
        this.topic.trim()
      );

      const pres = await this.presentationService.generatePresentation(
        this.topic.trim(),
        this.academicLevel,
        this.slideCount,
        sourceContext.sources
      );

      if (sourceContext.skipReason === 'topic_mismatch' && this.workspaceService.activeProject()?.sources.length) {
        this.showToast('بابەتی پڕۆژەی توێژینەوە جیاوازە؛ سەرچاوەکانی ئەو پڕۆژەیە بۆ ئەم پرێزنتەیشنە بەکارنەهێنران.');
      }

      const upstreamError = this.presentationService.lastError();
      if (upstreamError) {
        this.errorMessage.set(upstreamError);
      }

      // Update History
      const user = this.authService.currentUser();
      const updatedHistory = this.historyService.saveToHistory(this.history(), {
        ...pres,
        slideTheme: this.presentationService.slideTheme(),
        exportTheme: this.presentationService.exportTheme(),
        transitionStyle: pres.transitionStyle || 'fade'
      }, user?.uid);
      this.history.set(updatedHistory);

      // Update active workspace project data
      const plan = this.presentationService.generatePresentationPlan({
        topic: pres.topic,
        academicLevel: pres.academicLevel,
        targetAudience: 'undergraduate',
        presentationPurpose: 'thesis_defense',
        slideCount: pres.slides.length,
        presentationDuration: pres.slides.length * 2
      });
      this.workspaceService.updateActiveProjectData(
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        plan
      );

      const summary = this.presentationService.getAssociatedSummary(pres.id);
      this.executiveSummary.set(summary);
      if (summary) {
        this.history.set(this.historyService.updateInHistory(this.history(), {
          ...pres,
          executiveSummary: summary,
          slideTheme: this.presentationService.slideTheme(),
          exportTheme: this.presentationService.exportTheme(),
          transitionStyle: pres.transitionStyle || 'fade'
        }, user?.uid));
      }
      this.autoSaveDraft();
      this.activeMobileView.set('canvas');
      this.closeMobileControls();

    } catch (err: unknown) {
      const typedErr = err as { code?: string; message?: string };
      if (typedErr?.code === 'DAILY_QUOTA_EXCEEDED') {
        this.openModal('upgrade');
      } else {
        this.errorMessage.set(
          this.presentationService.lastError() ||
          typedErr?.message ||
          'هەڵەیەک لە دروستکردنی پێشکەشکردن ڕوویدا. تکایە دووبارە هەوڵ بدەرەوە.'
        );
      }
      this.closeMobileControls();
    } finally {
      this.isLoading.set(false);
    }
  }

  selectSample(sample: SampleTopic): void {
    this.topic = sample.topic;
    this.academicLevel = sample.level;
    this.slideCount = sample.slideCount;
    this.closeMobileControls();
    this.generatePresentation();
  }

  loadHistoryItem(item: Presentation): void {
    this.presentationService.setPresentation(item);
    if (item.slideTheme) this.presentationService.slideTheme.set(item.slideTheme);
    if (item.exportTheme) this.presentationService.exportTheme.set(item.exportTheme);
    this.topic = item.topic;
    this.academicLevel = item.academicLevel;
    this.slideCount = item.slides.length;
    this.executiveSummary.set(item.executiveSummary || this.presentationService.getAssociatedSummary(item.id));
    this.closeMobileControls();
  }

  async deleteHistoryItem(id: string, event?: Event): Promise<void> {
    if (event) event.stopPropagation();
    const user = this.authService.currentUser();
    const activePresentation = this.presentationService.currentPresentation();
    const activeSummary = this.executiveSummary();
    const isActivePresentation = activePresentation?.id === id;

    if (isActivePresentation) {
      this.presentationService.setPresentation(null);
      this.executiveSummary.set('');
      this.autosaveService.clearDraft(user?.uid);
    }

    if (user?.uid) {
      try {
        await this.historyService.deleteCloudPresentation(user.uid, id);
      } catch {
        if (isActivePresentation && activePresentation) {
          this.presentationService.setPresentation(activePresentation);
          this.executiveSummary.set(activeSummary);
          this.autoSaveDraft();
        }
        this.errorMessage.set('سڕینەوەی پێشکەشکردن لە کلاود سەرکەوتوو نەبوو؛ داتاکە لە مێژوودا پارێزرا.');
        return;
      }
    }

    const updated = this.historyService.deleteFromHistory(this.history(), id, user?.uid);
    this.history.set(updated);
  }

  async exportToPPTX(): Promise<void> {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;

    try {
      const summary = this.presentationService.getAssociatedSummary(pres.id);
      await this.exportService.exportToPptx(pres, this.presentationService.exportTheme(), summary);
    } catch (err) {
      console.error('PPTX export error:', err);
      this.errorMessage.set('هەڵەیەک لە هەناردەکردنی PowerPoint ڕوویدا.');
    }
  }

  async exportToPDF(): Promise<void> {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;

    try {
      const summary = this.presentationService.getAssociatedSummary(pres.id);
      await this.exportService.exportToPdf(pres, this.presentationService.exportTheme(), summary);
    } catch (err) {
      console.error('PDF export error:', err);
      this.errorMessage.set('هەڵەیەک لە هەناردەکردنی فایلی PDF ڕوویدا.');
    }
  }

  exportToTextFile(): void {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;
    const summary = this.executiveSummary() || this.presentationService.getAssociatedSummary(pres.id);
    this.exportService.exportToTextFile(pres, summary, level => this.getKurdishLevelName(level));
  }

  exportToJsonFile(): void {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;
    this.exportService.exportToJson(pres);
    this.showToast('فایلی JSON بە سەرکەوتوویی داگیرا');
  }

  exportToMarkdownFile(): void {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;
    const summary = this.executiveSummary() || this.presentationService.getAssociatedSummary(pres.id);
    this.exportService.exportToMarkdownFile(pres, summary, level => this.getKurdishLevelName(level));
    this.showToast('فایلی Markdown (.md) بە سەرکەوتوویی داگیرا');
  }

  async importPresentationFromJson(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseImportedPresentationJson(text);
      this.presentationService.setPresentation(imported);
      this.topic = imported.topic;
      this.academicLevel = imported.academicLevel;
      this.slideCount = imported.slides.length;
      const user = this.authService.currentUser();
      this.history.set(this.historyService.saveToHistory(this.history(), {
        ...imported,
        slideTheme: this.presentationService.slideTheme(),
        exportTheme: this.presentationService.exportTheme(),
        transitionStyle: imported.transitionStyle || 'fade'
      }, user?.uid));
      this.autoSaveDraft();
      this.showToast(`پێشکەشکردن بە ${imported.slides.length} سلایدەوە هاوردە کرا`);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'هاوردەکردنی فایلی JSON سەرکەوتوو نەبوو.');
    } finally {
      if (input) input.value = '';
    }
  }

  async downloadSlideAsPng(elementId: string): Promise<void> {
    if (typeof document === 'undefined') return;
    const target = document.getElementById(elementId);
    if (!target) {
      this.errorMessage.set('تەختەی سلاید بۆ وێنەگرتن نەدۆزرایەوە.');
      return;
    }

    try {
      const { toPng } = await import('html-to-image');
      const dataUrl = await toPng(target, { cacheBust: true, pixelRatio: 2 });
      const pres = this.presentationService.currentPresentation();
      const slideIdx = this.presentationService.activeSlideIndex() + 1;
      const fileName = `${sanitizeExportFilename(pres?.title, 'slide')}_سلایدی_${slideIdx}.png`;
      const res = await fetch(dataUrl);
      const blob = new Uint8Array(await res.arrayBuffer());
      downloadBlobFile(blob, fileName, 'image/png');
      this.showToast('وێنەی سلاید (PNG) داگیرا');
    } catch (err) {
      console.error('Slide PNG export error:', err);
      this.errorMessage.set('داگرتنی وێنەی سلاید سەرکەوتوو نەبوو.');
    }
  }

  private getKurdishLevelName(level: string): string {
    switch (level) {
      case 'qutabxana': return 'قوتابخانە';
      case 'bachelor': return 'زانکۆ (بەکالۆریۆس)';
      case 'postgrad': return 'ماستەر و دکتۆرا';
      default: return level;
    }
  }


  saveSlideAnnotation(annotation: string): void {
    this.currentSlideAnnotation = annotation;
    this.presentationService.updateSlideAnnotation(this.presentationService.activeSlideIndex(), annotation);
    this.autoSaveDraft();
  }

  copyShareLink(text?: string): void {
    this.exportService.copyToClipboard(text ?? this.shareURL);
    this.showToast('بە سەرکەوتوویی کۆپی کرا');
  }

  private async loadUserDataAndHistory(userId: string | null): Promise<void> {
    if (this.lastHistoryOwnerUid === userId) return;
    this.lastHistoryOwnerUid = userId;
    const loadSequence = ++this.historyLoadSequence;
    this.historyService.setActiveCloudUser(userId);

    // Clear the previous account's active presentation before loading the new
    // account's local and cloud history.
    this.presentationService.setPresentation(null);
    this.executiveSummary.set('');

    const localHistoryStored = this.historyService.loadHistory(userId);
    let cloudRecords: Awaited<ReturnType<HistoryService['loadCloudPresentations']>> = [];
    let cloudDeletions: Awaited<ReturnType<HistoryService['loadCloudPresentationDeletions']>> = [];
    let deletionMarkersLoaded = !userId;

    if (userId) {
      try {
        cloudRecords = await this.historyService.loadCloudPresentations(userId);
      } catch {
        // Keep the user's local history available when cloud access is unavailable.
      }
      try {
        cloudDeletions = await this.historyService.loadCloudPresentationDeletions(userId);
        deletionMarkersLoaded = true;
      } catch {
        // Do not discard local history if the deletion-marker collection is temporarily unavailable.
      }
    }
    if (loadSequence !== this.historyLoadSequence) return;

    const deletedPresentationIds = new Set(cloudDeletions.map(deletion => deletion.id));
    const localHistory = localHistoryStored.filter(item =>
      !deletionMarkersLoaded || !deletedPresentationIds.has(item.id)
    );
    const mergedById = new Map<string, Presentation>();
    for (const item of localHistory) mergedById.set(item.id, item);

    for (const cloud of cloudRecords) {
      if (deletionMarkersLoaded && deletedPresentationIds.has(cloud.id)) continue;
      const cloudPresentation: Presentation = {
        id: cloud.id,
        title: cloud.title,
        topic: cloud.topic,
        academicLevel: cloud.academicLevel,
        createdAt: cloud.createdAt,
        updatedAt: cloud.updatedAt,
        slides: cloud.slides,
        ...(cloud.executiveSummary ? { executiveSummary: cloud.executiveSummary } : {}),
        ...(cloud.slideTheme && ['cosmic', 'sand', 'emerald', 'charcoal'].includes(cloud.slideTheme)
          ? { slideTheme: cloud.slideTheme as SlideTheme }
          : {}),
        ...(cloud.exportTheme && ['professional', 'academic', 'creative'].includes(cloud.exportTheme)
          ? { exportTheme: cloud.exportTheme as ExportTheme }
          : {}),
        ...(cloud.transitionStyle && ['fade', 'slide', 'push'].includes(cloud.transitionStyle)
          ? { transitionStyle: cloud.transitionStyle as TransitionStyle }
          : {}),
        ...(cloud.annotations ? { annotations: cloud.annotations } : {}),
        ...(cloud.verifiedReferences ? { verifiedReferences: cloud.verifiedReferences } : {})
      };
      const existing = mergedById.get(cloud.id);
      const cloudTimestamp = Date.parse(cloud.updatedAt || cloud.createdAt);
      const localTimestamp = existing
        ? Date.parse(existing.updatedAt || existing.createdAt)
        : Number.NEGATIVE_INFINITY;
      if (!existing || (Number.isFinite(cloudTimestamp) && cloudTimestamp > localTimestamp)) {
        mergedById.set(cloud.id, cloudPresentation);
      }
    }

    const hist = [...mergedById.values()]
      .sort((a, b) => {
        const aTime = Date.parse(a.updatedAt || a.createdAt);
        const bTime = Date.parse(b.updatedAt || b.createdAt);
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
      })
      .slice(0, 10);

    this.historyService.replaceHistory(hist, userId);
    this.history.set(hist);

    const draft = this.autosaveService.loadDraft(userId);
    const draftIsDeleted = Boolean(
      draft &&
      deletionMarkersLoaded &&
      deletedPresentationIds.has(draft.presentation.id)
    );
    if (draftIsDeleted) this.autosaveService.clearDraft(userId);

    const draftTimestamp = draft?.savedAt
      ? Date.parse(draft.savedAt)
      : Date.parse(draft?.presentation.createdAt || '');
    const latestHistoryTimestamp = Date.parse(hist[0]?.updatedAt || hist[0]?.createdAt || '');
    const shouldRestoreDraft = Boolean(
      draft &&
      !draftIsDeleted &&
      (!hist[0] ||
        (Number.isFinite(draftTimestamp) &&
          (!Number.isFinite(latestHistoryTimestamp) || draftTimestamp >= latestHistoryTimestamp)))
    );
    if (draft && !shouldRestoreDraft && !draftIsDeleted) {
      // A newer cloud/history version won; remove the stale local draft so it
      // cannot unexpectedly reappear after a later account or network change.
      this.autosaveService.clearDraft(userId);
    }

    if (shouldRestoreDraft && draft) {
      this.presentationService.setPresentation(draft.presentation);
      this.presentationService.slideTheme.set(draft.slideTheme);
      this.presentationService.exportTheme.set(draft.exportTheme);
      this.executiveSummary.set(
        draft.presentation.executiveSummary || this.presentationService.getAssociatedSummary(draft.presentation.id)
      );
      // A newer local draft must be pushed to the cloud immediately after restore.
      this.autoSaveDraft();
    } else if (hist.length > 0) {
      const latest = hist[0];
      const cloudRecord = cloudRecords.find(record => record.id === latest.id);
      this.presentationService.setPresentation(latest);
      if (latest.slideTheme) this.presentationService.slideTheme.set(latest.slideTheme);
      else if (cloudRecord?.slideTheme && ['cosmic', 'sand', 'emerald', 'charcoal'].includes(cloudRecord.slideTheme)) {
        this.presentationService.slideTheme.set(cloudRecord.slideTheme as SlideTheme);
      }
      if (latest.exportTheme) this.presentationService.exportTheme.set(latest.exportTheme);
      else if (cloudRecord?.exportTheme && ['professional', 'academic', 'creative'].includes(cloudRecord.exportTheme)) {
        this.presentationService.exportTheme.set(cloudRecord.exportTheme as ExportTheme);
      }
      this.executiveSummary.set(
        latest.executiveSummary || cloudRecord?.executiveSummary || this.presentationService.getAssociatedSummary(latest.id)
      );

      const latestTimestamp = Date.parse(latest.updatedAt || latest.createdAt);
      const cloudTimestamp = cloudRecord ? Date.parse(cloudRecord.updatedAt || cloudRecord.createdAt) : Number.NEGATIVE_INFINITY;
      if (!cloudRecord || !Number.isFinite(cloudTimestamp) || cloudTimestamp < latestTimestamp) {
        // Local history wins the merge; queue it so another device receives it.
        this.autoSaveDraft();
      }
    }
  }

  onOpenEditor(params?: { topic?: string; level?: AcademicLevel }): void {
    if (params?.topic) {
      this.topic = params.topic;
    }
    if (params?.level) {
      this.academicLevel = params.level;
    }
    this.currentView.set('editor');
    this.activeMobileView.set('canvas');
    this.closeMobileControls();
    if (params?.topic && (!this.presentationService.currentPresentation() || this.presentationService.currentPresentation()?.title !== params.topic)) {
      this.generatePresentation();
    }
  }

  navigateToDashboard(): void {
    this.closeMobileControls();
    this.currentView.set('dashboard');
  }

  private autoSaveDraft(): void {
    const pres = this.presentationService.currentPresentation();
    if (!pres) return;
    const user = this.authService.currentUser();
    const slideTheme = this.presentationService.slideTheme();
    const exportTheme = this.presentationService.exportTheme();
    const executiveSummary = this.executiveSummary() || pres.executiveSummary || this.presentationService.getAssociatedSummary(pres.id);
    const transitionStyle = pres.transitionStyle || 'fade';
    const presentationSnapshot: Presentation = {
      ...pres,
      slideTheme,
      exportTheme,
      transitionStyle,
      ...(executiveSummary ? { executiveSummary } : {})
    };

    this.autosaveService.saveDraft(
      presentationSnapshot,
      slideTheme,
      exportTheme,
      transitionStyle,
      user?.uid
    );
    this.historyService.queueCloudSave(user?.uid ?? null, presentationSnapshot, {
      slideTheme,
      exportTheme,
      transitionStyle,
      ...(executiveSummary ? { executiveSummary } : {})
    });
  }
}

// بۆ هاوئاهەنگی تەواو لەگەڵ main.ts و main.server.ts:
export { AppComponent as App };
