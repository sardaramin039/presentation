import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { SlideCanvasComponent } from './slide-canvas.component';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { AuthService } from '../../core/services/workspace/auth.service';
import { Slide } from '../../core/models/presentation.model';

describe('SlideCanvasComponent', () => {
  let component: SlideCanvasComponent;
  let presentationService: PresentationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    presentationService = TestBed.inject(PresentationService);

    const mockSlide: Slide = {
      slideNumber: 1,
      title: 'بونیادی لێکۆڵینەوە',
      points: ['خاڵی سەرەکی دەستپێک', 'شیکردنەوەی تیۆری'],
      speakerNotes: 'تێبینی بۆ پێشکەشکار',
      visualSuggestion: 'چارت'
    };

    presentationService.setPresentation({
      id: 'test-pres',
      title: 'پێشکەشکردنی تاقیکاری',
      topic: 'تەوەری سەرەکی',
      academicLevel: 'bachelor',
      slides: [mockSlide],
      createdAt: new Date().toISOString()
    });

    TestBed.runInInjectionContext(() => {
      component = new SlideCanvasComponent();
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should be created without fake picsum images or hardcoded KPI stats', () => {
    expect(component).toBeDefined();
    const active = component.activeSlide()!;
    expect(active.title).toBe('بونیادی لێکۆڵینەوە');
    expect(active.bulletPoints?.length).toBe(2);
    expect(component.getValidVisualUrl(active)).toBeNull();
    expect(component.hasRealStats(active)).toBe(false);
    expect(component.hasRealChart(active)).toBe(false);
  });

  it('should cycle layout from bento-grid to hero-split-image', () => {
    const active = component.activeSlide()!;
    component.cycleLayout(active);

    const updated = component.activeSlide()!;
    expect(updated.visualData?.layout).toBe('hero-split-image');
  });

  it('should generate a contextual visual via /api/ai/generate-image without picsum URLs', async () => {
    const authService = TestBed.inject(AuthService);
    vi.spyOn(authService, 'getIdToken').mockResolvedValueOnce('mock-id-token');
    const fakeSvg = '<svg viewBox="0 0 800 450" xmlns="http://www.w3.org/2000/svg"><rect width="800" height="450"/></svg>';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        svgDiagram: fakeSvg,
        imageUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fakeSvg)}`,
        alt: 'هێڵکاری زانستی'
      })
    } as Response);

    const active = component.activeSlide()!;
    await component.generateContextualVisual(active);

    const updated = component.activeSlide()!;
    expect(updated.svgDiagram).toContain('<svg');
    expect(component.getValidVisualUrl(updated)).toContain('data:image/svg+xml');
    expect(component.getValidVisualUrl(updated)).not.toContain('picsum.photos');
  });

  it('should prompt for sign-in without sending an unauthenticated /api/ai/generate-image request', async () => {
    const authService = TestBed.inject(AuthService);
    vi.spyOn(authService, 'getIdToken').mockResolvedValueOnce(null);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await component.generateContextualVisual(component.activeSlide()!);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(component.requiresSignIn()).toBe(true);
    expect(component.actionError()).toContain('بچۆ ژوورەوە');
  });

  it('should enhance slide content using PresentationService.refineSlide and update loading state', async () => {
    const refinedSlide: Slide = {
      slideNumber: 1,
      title: 'بونیادی لێکۆڵینەوەی زانستی هاوچەرخ',
      points: ['پێناسەی مێتۆدۆلۆژیا', 'شیکردنەوەی ڕەخنەگرانە'],
      speakerNotes: 'دەقی باشترکراو لە لایەن Gemini',
      visualSuggestion: 'هێڵکاری'
    };
    const refineSpy = vi.spyOn(presentationService, 'refineSlide').mockResolvedValueOnce(refinedSlide);

    const active = component.activeSlide()!;
    await component.enhanceWithAi(active);

    expect(refineSpy).toHaveBeenCalledOnce();
    expect(component.isRefiningSlide()).toBe(false);
    expect(component.activeSlide()?.title).toBe('بونیادی لێکۆڵینەوەی زانستی هاوچەرخ');
  });

  it('should execute a selected academic task and apply the returned slide content', async () => {
    const refined: Slide = {
      slideNumber: 1,
      title: 'پێناسەی زانستیی چەمک',
      points: ['پێناسەی ورد و فەرمی', 'سنوری چەمک و تایبەتمەندییەکان'],
      speakerNotes: 'ڕوونکردنەوەی تەواوی چەمک بە زمانی مامۆستایانە',
      visualSuggestion: 'نەخشەی چەمکسازی'
    };
    const refineSpy = vi.spyOn(presentationService, 'refineSlide').mockResolvedValueOnce(refined);

    await component.executeSlideTask(component.activeSlide()!, 'define');

    expect(refineSpy).toHaveBeenCalledOnce();
    expect(refineSpy.mock.calls[0][1]).toContain('پێناسەی زانستیی ورد');
    expect(component.activeSlide()?.title).toBe(refined.title);
    expect(component.activeSlide()?.points).toEqual(refined.points);
    expect(component.isRefiningSlide()).toBe(false);
  });

  it('should sanitize pasted clipboard content to plain text only', () => {
    const target = document.createElement('p');
    target.textContent = '';

    const preventDefault = vi.fn();
    const fakeClipboardEvent = {
      preventDefault,
      target,
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? 'دەقی سادەی پێشکەوتوو' : '<b style="color:red">HTML</b>')
      }
    } as unknown as ClipboardEvent;

    component.onPlainTextPaste(fakeClipboardEvent);

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(target.textContent).toBe('دەقی سادەی پێشکەوتوو');
    expect(target.innerHTML).not.toContain('<b');
  });

  it('should keep empty subtitle truly empty on blur without injecting fallback text', () => {
    const active = component.activeSlide()!;
    const el = document.createElement('p');
    el.textContent = '   ';

    component.updateSubtitle(active, { target: el } as unknown as Event);

    expect(component.activeSlide()?.subtitle ?? '').toBe('');
  });

  it('should cycle through all 4 themes and expose WCAG AA contrast tokens in CSS for sand and dark themes', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const cssContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/components/slide-canvas/slide-canvas.component.css'),
      'utf8'
    );

    const expectedThemes = ['cosmic', 'sand', 'emerald', 'charcoal'] as const;
    for (const theme of expectedThemes) {
      expect(cssContent).toContain(`[data-slide-theme='${theme}']`);
      presentationService.slideTheme.set(theme);
      expect(component.currentTheme()).toBe(theme);
    }

    expect(cssContent).toContain('--slide-text-primary: #1c1917');
    expect(cssContent).toContain('--slide-text-secondary: #44403c');
    expect(cssContent).toContain('--slide-card-bg');
    expect(cssContent).toContain('--slide-border');

    // Cycling 4 times wraps back to charcoal -> cosmic -> sand -> emerald -> charcoal
    presentationService.slideTheme.set('cosmic');
    component.cycleTheme();
    expect(component.currentTheme()).toBe('sand');
    component.cycleTheme();
    expect(component.currentTheme()).toBe('emerald');
    component.cycleTheme();
    expect(component.currentTheme()).toBe('charcoal');
    component.cycleTheme();
    expect(component.currentTheme()).toBe('cosmic');
  });
});
