import { Injectable, inject, ProviderToken } from '@angular/core';
import {
  Slide,
  SlidePlan,
  VisualComposition,
  VisualElement,
  LayoutBounds,
  VisualDesignRequest,
  VisualDesignPlan,
  CompositionLayoutType,
  AcademicLevel
} from '../../models/presentation.model';
import { VisualIntentService } from '../visualization/visual-intent.service';
import { VisualNecessityService } from '../visualization/visual-necessity.service';
import { DataVisualizationService } from '../visualization/data-visualization.service';
import { ChartRecommendationService } from '../visualization/chart-recommendation.service';
import { TableRecommendationService } from '../visualization/table-recommendation.service';
import { ImageIntentService } from '../visualization/image-intent.service';
import { VisualDesignSystemService } from './visual-design-system.service';
import { VisualDesignValidationService } from '../validation/visual-design-validation.service';

@Injectable({
  providedIn: 'root'
})
export class SlideCompositionService {
  private intentService = this.safeInject(VisualIntentService, () => new VisualIntentService());
  private necessityService = this.safeInject(VisualNecessityService, () => new VisualNecessityService());
  private dataVizService = this.safeInject(DataVisualizationService, () => new DataVisualizationService());
  private chartRecService = this.safeInject(ChartRecommendationService, () => new ChartRecommendationService());
  private tableRecService = this.safeInject(TableRecommendationService, () => new TableRecommendationService());
  private imageIntentService = this.safeInject(ImageIntentService, () => new ImageIntentService());
  private designSystemService = this.safeInject(VisualDesignSystemService, () => new VisualDesignSystemService());
  private validationService = this.safeInject(VisualDesignValidationService, () => new VisualDesignValidationService());

  private safeInject<T>(token: ProviderToken<T>, fallback: () => T): T {
    try {
      return inject(token, { optional: true }) || fallback();
    } catch {
      return fallback();
    }
  }

  /**
   * Plans the visual composition and spatial layout regions of a slide dynamically based on content.
   */
  planComposition(slide: SlidePlan, visualElements: VisualElement[] = []): VisualComposition {
    const layoutPattern = this.determineLayoutPattern(slide, visualElements);
    const regions = this.calculateRegions(layoutPattern, visualElements.length > 0);

    const totalTextLength = (
      slide.title +
      ' ' +
      (slide.contentPlan?.explanation || '') +
      ' ' +
      slide.contentPlan?.blocks.map(b => b.text).join(' ')
    ).length;
    const whitespacePct = visualElements.length > 0 ? 30 : 45;

    let cognitiveLoadStatus: VisualComposition['cognitiveLoadStatus'] = 'balanced';
    if (totalTextLength > 400 && visualElements.length >= 2) {
      cognitiveLoadStatus = 'overloaded';
    } else if (totalTextLength < 80 && visualElements.length === 0 && slide.slideType !== 'title') {
      cognitiveLoadStatus = 'underutilized';
    }

    return {
      slideNumber: slide.slideNumber,
      layoutPattern,
      titleRegion: regions.title,
      contentRegion: regions.content,
      visualRegion: regions.visual,
      evidenceRegion: regions.evidence,
      footerRegion: regions.footer,
      visualElements,
      whitespacePct,
      cognitiveLoadStatus
    };
  }

  /**
   * Generates a complete VisualDesignPlan for a full presentation request.
   */
  generateDesignPlan(request: VisualDesignRequest): VisualDesignPlan {
    const aspectRatio = request.aspectRatio || '16:9';
    const designSystem = this.designSystemService.getDesignSystem(request.academicLevel, aspectRatio);

    const slideCompositions: VisualComposition[] = [];
    const explainableDecisions: VisualDesignPlan['explainableDecisions'] = [];

    let overallValid = true;
    const allWarnings: string[] = [];

    for (const slide of request.slidePlans) {
      const { composition, rationale, layoutChosen } = this.processSlideComposition(
        slide,
        request.topic,
        request.academicLevel
      );

      slideCompositions.push(composition);
      explainableDecisions.push({
        slideNumber: slide.slideNumber,
        layoutChosen,
        rationale,
        evidenceLinked: slide.evidenceMaps.length > 0
      });

      const val = this.validationService.validateComposition(composition, slide);
      if (!val.valid) {
        overallValid = false;
      }
      allWarnings.push(...val.warnings);
    }

    return {
      presentationId: `design_plan_${Date.now()}`,
      aspectRatio,
      designSystem,
      slideCompositions,
      validation: {
        valid: overallValid,
        status: overallValid ? (allWarnings.length > 0 ? 'warning' : 'valid') : 'invalid',
        overflowDetected: false,
        collisionDetected: false,
        densityStatus: 'balanced',
        citationVisibilityPass: true,
        evidenceVisibilityPass: true,
        academicIntegrityPass: true,
        contentChangeRequired: false,
        warnings: allWarnings,
        errors: [],
        recommendations: []
      },
      explainableDecisions
    };
  }

  /**
   * Processes a single slide through the automatic visual design composition pipeline.
   */
  processSlideComposition(
    slide: SlidePlan,
    topic = '',
    academicLevel: AcademicLevel = 'bachelor'
  ): {
    composition: VisualComposition;
    layoutChosen: CompositionLayoutType;
    rationale: string;
  } {
    this.designSystemService.getDesignSystem(academicLevel);

    const intent = this.intentService.analyzeVisualIntent(slide);
    const necessity = this.necessityService.evaluateNecessity(slide, intent);

    const chartRec = this.chartRecService.recommendChart(slide);
    const tableRec = this.tableRecService.recommendTable(slide);
    const imageIntent = this.imageIntentService.evaluateImageIntent(slide, topic);

    const layoutChosen = this.selectOptimalLayout(
      slide,
      intent.informationType,
      chartRec.chartType,
      tableRec.tableRecommended,
      imageIntent.status
    );

    const visualElements: VisualElement[] = [];

    if (chartRec.chartType !== 'chartNotRecommended' && chartRec.dataPresent) {
      const chartSpec = this.dataVizService.generateChartSpecification(slide);
      const evidenceLink = this.dataVizService.createEvidenceLink(`chart_${slide.slideNumber}`, slide);
      visualElements.push({
        id: `vis_chart_${slide.slideNumber}`,
        type: necessity.primaryVisualType,
        title: slide.title,
        chartSpec,
        evidenceLinks: evidenceLink ? [evidenceLink] : [],
        altText: `چارتی ${chartRec.chartType} بۆ سلایدی ${slide.title}`,
        semanticDescription: chartRec.rationale,
        accessibilityNotes: 'پیشاندانی داتای ڕاستەقینەی بەڵگەنامەیی بە شێوەی چارت'
      });
    } else if (imageIntent.status === 'imageRequired' && imageIntent.imageSpec) {
      visualElements.push({
        id: `vis_img_${slide.slideNumber}`,
        type: 'image',
        title: slide.title,
        imageSpec: imageIntent.imageSpec,
        evidenceLinks: [],
        altText: `وێنەی ڕوونکردنەوەیی بۆ ${slide.title}`,
        semanticDescription: imageIntent.rationale,
        accessibilityNotes: 'وێنەی بەڵگەنامەیی زانستی'
      });
    }

    const composition = this.planComposition(slide, visualElements);
    composition.layoutPattern = layoutChosen;

    const rationale = `دیزاینی سلاید بە شێوەی ${layoutChosen} ڕێکخراوە: ${necessity.reason}`;

    return {
      composition,
      layoutChosen,
      rationale
    };
  }

  /**
   * Composes clean visual metadata and spatial defaults on a live UI Slide.
   */
  composeLiveSlide(slide: Slide): Slide {
    const layout = slide.visualData?.layout || 'bento-grid';
    const visualSuggestion = slide.visualSuggestion?.trim()
      ? slide.visualSuggestion
      : `نەخشەی ڕێکخستنی زانیاری بە شێوازی ${layout}`;

    return {
      ...slide,
      visualSuggestion,
      visualData: {
        ...slide.visualData,
        layout,
        transition: slide.visualData?.transition || 'fade'
      }
    };
  }

  private selectOptimalLayout(
    slide: SlidePlan,
    infoType: string,
    chartType: string,
    isTable: boolean,
    imageStatus: string
  ): CompositionLayoutType {
    if (slide.slideType === 'title') return 'title';
    if (slide.slideType === 'reference') return 'title-content';
    if (slide.slideType === 'comparison' || infoType === 'comparison') return 'comparison';
    if (infoType === 'temporal') return 'timeline';
    if (infoType === 'sequential_process') return 'process';
    if (isTable) return 'table-focused';
    if (chartType !== 'chartNotRecommended') return 'chart-focused';
    if (imageStatus === 'imageRequired') return 'image-text';

    return 'title-content';
  }

  private determineLayoutPattern(slide: SlidePlan, visualElements: VisualElement[]): string {
    if (slide.slideType === 'title') return 'title_only';
    if (slide.slideType === 'reference') return 'references';
    if (slide.slideType === 'comparison') return 'two_column';

    if (visualElements.some(v => v.type === 'timeline')) return 'timeline';
    if (visualElements.some(v => v.type === 'process' || v.type === 'flowchart')) return 'process';
    if (visualElements.some(v => v.type === 'bar_chart' || v.type === 'line_chart' || v.type === 'pie_chart')) return 'chart';
    if (visualElements.some(v => v.type === 'table')) return 'table';
    if (visualElements.some(v => v.type === 'image')) return 'image_text';

    return 'title_content';
  }

  private calculateRegions(pattern: string, hasVisual: boolean): {
    title: LayoutBounds;
    content: LayoutBounds;
    visual: LayoutBounds;
    evidence: LayoutBounds;
    footer: LayoutBounds;
  } {
    const footer: LayoutBounds = { topPct: 92, leftPct: 5, widthPct: 90, heightPct: 6 };
    const evidence: LayoutBounds = { topPct: 82, leftPct: 5, widthPct: 90, heightPct: 9 };

    if (pattern === 'title_only') {
      return {
        title: { topPct: 30, leftPct: 10, widthPct: 80, heightPct: 35 },
        content: { topPct: 65, leftPct: 15, widthPct: 70, heightPct: 20 },
        visual: { topPct: 0, leftPct: 0, widthPct: 0, heightPct: 0 },
        evidence,
        footer
      };
    }

    if (hasVisual || pattern === 'chart' || pattern === 'image_text' || pattern === 'two_column') {
      return {
        title: { topPct: 6, leftPct: 5, widthPct: 90, heightPct: 14 },
        content: { topPct: 22, leftPct: 5, widthPct: 43, heightPct: 58 },
        visual: { topPct: 22, leftPct: 51, widthPct: 44, heightPct: 58 },
        evidence,
        footer
      };
    }

    return {
      title: { topPct: 6, leftPct: 5, widthPct: 90, heightPct: 14 },
      content: { topPct: 22, leftPct: 8, widthPct: 84, heightPct: 58 },
      visual: { topPct: 0, leftPct: 0, widthPct: 0, heightPct: 0 },
      evidence,
      footer
    };
  }
}
