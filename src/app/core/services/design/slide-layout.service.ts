import { Injectable } from '@angular/core';
import {
  Slide,
  SlideLayoutType,
  SlidePlan,
  SlideLayoutSpec,
  LayoutType,
  LayoutZone
} from '../../models/presentation.model';
import { LayoutCategory, VisualLayout } from '../../models/slide-design.model';

@Injectable({
  providedIn: 'root'
})
export class SlideLayoutService {
  /**
   * Generates a complete layout specification for a slide based on SlidePlan.
   */
  generateLayoutSpec(slide: SlidePlan, isRtl = true): SlideLayoutSpec {
    const layoutType = this.determineLayoutType(slide);
    const zones = this.buildZonesForLayout(layoutType, slide, isRtl);
    const columnCount = this.determineColumnCount(layoutType);
    const visualEmphasisZone = this.determineEmphasisZone(layoutType, zones);
    const capacityScore = this.calculateCapacityScore(slide, zones);

    return {
      layoutType,
      zones,
      alignment: isRtl ? 'right' : 'left',
      columnCount,
      contentCapacityScore: capacityScore,
      visualEmphasisZone,
      rtl: isRtl
    };
  }

  /**
   * Selects an explainable VisualLayout based on SlidePlan characteristics.
   */
  selectLayout(slide: SlidePlan, isRtl = true): { layout: VisualLayout; rationale: string } {
    let category: LayoutCategory = 'two_column';
    let rationale = '';

    const slideType = slide.slideType?.toLowerCase() || '';
    const purpose = slide.purpose?.toLowerCase() || '';
    const dataVizType = slide.dataVizType?.toLowerCase() || 'none';

    if (slideType === 'title' || purpose === 'introduce') {
      category = 'title';
      rationale = 'هەڵبژێردرا بۆ سلایدی سەرەتایی و ناساندن (Title Slide) بۆ دروستکردنی سەرنجی سەرەکی.';
    } else if (slideType === 'agenda' || slideType === 'context' || slideType === 'appendix') {
      category = 'section_divider';
      rationale = 'هەڵبژێردرا بۆ دابەشکردنی بەشەکان یان پێڕستی بەشەکان (Section Divider).';
    } else if (slideType === 'reference' || purpose === 'citesources') {
      category = 'references';
      rationale = 'هەڵبژێردرا بۆ پیشاندانی سەرچاوە زانستییەکان بە ڕێکی و پێوانەی ئەکادیمی (Academic References).';
    } else if (slideType === 'methodology') {
      category = 'methodology';
      rationale = 'هەڵبژێردرا بۆ ڕوونکردنەوەی قۆناغەکانی میتۆدۆلۆژی و ڕێکاری توێژینەوە (Methodology Layout).';
    } else if (slideType === 'conclusion' || purpose === 'conclude' || purpose === 'recommend') {
      category = 'conclusion';
      rationale = 'هەڵبژێردرا بۆ دەرئەنجام و ڕاهێنانی بەهێزی کۆتایی (Conclusion & Recommendations).';
    } else if (purpose === 'presentfinding' || slideType === 'finding') {
      category = 'key_finding';
      rationale = 'هەڵبژێردرا بۆ جەختکردنەوە لەسەر دۆزینەوەی سەرەکی توێژینەوەکە (Key Finding Highlight).';
    } else if (slide.visualIntentHints.includes('temporal') || slide.visualIntentHints.includes('timeline')) {
      category = 'timeline';
      rationale = 'هەڵبژێردرا بەهۆی بوونی زنجیرەی کاتی یان مێژوویی لە ناوەڕۆکدا (Temporal Timeline).';
    } else if (slide.visualIntentHints.includes('comparison') || slideType === 'comparison' || purpose === 'compare') {
      category = 'comparison';
      rationale = 'هەڵبژێردرا بەهۆی بەراوردکاری نێوان دوو یان زیاتر لە گۆڕاوەکان (Comparison Layout).';
    } else if (slide.visualIntentHints.includes('process') || purpose === 'demonstrate') {
      category = 'process';
      rationale = 'هەڵبژێردرا بۆ پیشاندانی قۆناغەکانی پڕۆسەیەک یان لۆجیکی ڕەوتەکە (Process Diagram).';
    } else if (slide.visualIntentHints.includes('hierarchy')) {
      category = 'hierarchy';
      rationale = 'هەڵبژێردرا بەهۆی پەیوەندی پلەبەند و پەیکەربەندی ناوەڕۆک (Hierarchy Layout).';
    } else if (dataVizType === 'table') {
      category = 'table';
      rationale = 'هەڵبژێردرا بۆ ڕێکخستنی خشتەی داتای ووردی بەڵگەدار (Table Layout).';
    } else if (dataVizType !== 'none' && dataVizType !== '') {
      category = 'chart';
      rationale = 'هەڵبژێردرا بۆ دراماتیکردنی چارت و داتای چەندایەتی (Chart Layout).';
    } else if (slide.visualIntentHints.includes('quote')) {
      category = 'quote';
      rationale = 'هەڵبژێردرا بۆ پیشاندانی وتەی زانستی یان دەقی بەڵگەیی بە شێوازێکی بڵند (Quote Layout).';
    } else if (slide.imageRequired || slide.imageDescription) {
      category = 'text_image';
      rationale = 'هەڵبژێردرا بۆ ڕێکخستنی دەق لەگەڵ وێنەی بەڵگەنامەیی یان دیاگرام (Text + Image Layout).';
    } else if (slide.contentPlan?.blocks?.length >= 5) {
      category = 'three_column';
      rationale = 'هەڵبژێردرا بۆ دروستکردنی سێ کۆڵۆمی جیاواز بۆ دابەشکردنی چڕیی ناوەڕۆک (Three Column).';
    } else {
      category = 'two_column';
      rationale = 'هەڵبژێردرا وەک دیزاینی هاوسەنگی ستاندارد بۆ دەق و بەڵگەنامەکان (Two Column Standard).';
    }

    const layout = this.buildVisualLayoutZones(category, isRtl, rationale);
    return { layout, rationale };
  }

  /**
   * Resolves the best SlideLayoutType for a live UI Slide when none is explicitly assigned.
   */
  recommendSlideLayout(slide: Slide, idx: number): SlideLayoutType {
    if (slide.visualData?.layout) {
      return slide.visualData.layout;
    }
    if (slide.visualData?.table || slide.table) {
      return 'comparison-table';
    }
    if (slide.visualData?.chart) {
      return 'chart-insight';
    }
    if ((slide.dataStats && slide.dataStats.length > 0) || (slide.visualData?.stats && slide.visualData.stats.length > 0)) {
      return 'stat-kpi-dashboard';
    }
    if (slide.visualData?.image?.url || slide.imageUrl || slide.aiImage) {
      return 'hero-split-image';
    }
    const hint = `${slide.title || ''} ${slide.visualSuggestion || ''}`.toLowerCase();
    if (/قۆناغ|هەنگاو|هێڵی کاتی|timeline|process|step/.test(hint)) {
      return 'process-timeline';
    }

    const fallbackCycle: SlideLayoutType[] = [
      'bento-grid',
      'comparison-table',
      'process-timeline',
      'hero-split-image'
    ];
    return fallbackCycle[idx % fallbackCycle.length];
  }

  private determineLayoutType(slide: SlidePlan): LayoutType {
    if (slide.slideType === 'title') return 'title_only';
    if (slide.slideType === 'reference') return 'references';
    if (slide.slideType === 'conclusion') return 'conclusion';
    if (slide.slideType === 'methodology') return 'methodology';

    if (slide.dataVizType === 'line_chart' || slide.dataVizType === 'bar_chart' || slide.dataVizType === 'pie_chart') {
      return 'chart';
    }
    if (slide.dataVizType === 'table') return 'table';
    if (slide.dataVizType === 'timeline') return 'timeline';
    if (slide.dataVizType === 'comparison_matrix') return 'comparison';

    if (slide.layoutIntent === 'two_column') return 'two_column';
    if (slide.layoutIntent === 'three_column') return 'three_column';
    if (slide.layoutIntent === 'quote_highlight') return 'quote';
    if (slide.imageRequired) return 'image_text';

    if (slide.contentPlan.blocks.some(b => b.type === 'statistic')) return 'statistic';

    return 'title_content';
  }

  private determineColumnCount(layoutType: LayoutType): number {
    switch (layoutType) {
      case 'two_column':
      case 'comparison':
      case 'image_text':
        return 2;
      case 'three_column':
        return 3;
      default:
        return 1;
    }
  }

  private determineEmphasisZone(_layoutType: LayoutType, zones: LayoutZone[]): string {
    const visualZone = zones.find(z => z.type === 'visual_container');
    if (visualZone) return visualZone.id;
    const mainZone = zones.find(z => z.type === 'main_content');
    if (mainZone) return mainZone.id;
    return zones[0]?.id || 'header_zone';
  }

  private buildZonesForLayout(layoutType: LayoutType, slide: SlidePlan, isRtl: boolean): LayoutZone[] {
    const blockIds = slide.contentPlan.blocks.map(b => b.id);
    const citationIds = slide.citationMaps.map(c => c.citationId);

    const zones: LayoutZone[] = [
      {
        id: 'header_zone',
        name: 'Header Zone',
        type: 'header',
        bounds: { topPct: 5, leftPct: 5, widthPct: 90, heightPct: 15 },
        capacity: { maxWords: 20 },
        contentIds: []
      }
    ];

    if (layoutType === 'two_column' || layoutType === 'comparison') {
      const leftContentIds = blockIds.slice(0, Math.ceil(blockIds.length / 2));
      const rightContentIds = blockIds.slice(Math.ceil(blockIds.length / 2));

      zones.push({
        id: 'col_1_zone',
        name: isRtl ? 'ڕاست (کۆڵۆمی ۱)' : 'Left Column',
        type: 'main_content',
        bounds: isRtl
          ? { topPct: 22, leftPct: 52, widthPct: 43, heightPct: 65 }
          : { topPct: 22, leftPct: 5, widthPct: 43, heightPct: 65 },
        capacity: { maxWords: 120, maxBullets: 4 },
        contentIds: isRtl ? rightContentIds : leftContentIds
      });

      zones.push({
        id: 'col_2_zone',
        name: isRtl ? 'چەپ (کۆڵۆمی ۲)' : 'Right Column',
        type: 'secondary_content',
        bounds: isRtl
          ? { topPct: 22, leftPct: 5, widthPct: 43, heightPct: 65 }
          : { topPct: 22, leftPct: 52, widthPct: 43, heightPct: 65 },
        capacity: { maxWords: 120, maxBullets: 4 },
        contentIds: isRtl ? leftContentIds : rightContentIds
      });
    } else if (layoutType === 'three_column') {
      const third = Math.ceil(blockIds.length / 3);
      zones.push({
        id: 'col_1_zone',
        name: 'Column 1',
        type: 'main_content',
        bounds: { topPct: 22, leftPct: 5, widthPct: 28, heightPct: 65 },
        capacity: { maxWords: 80, maxBullets: 3 },
        contentIds: blockIds.slice(0, third)
      });
      zones.push({
        id: 'col_2_zone',
        name: 'Column 2',
        type: 'secondary_content',
        bounds: { topPct: 22, leftPct: 36, widthPct: 28, heightPct: 65 },
        capacity: { maxWords: 80, maxBullets: 3 },
        contentIds: blockIds.slice(third, third * 2)
      });
      zones.push({
        id: 'col_3_zone',
        name: 'Column 3',
        type: 'secondary_content',
        bounds: { topPct: 22, leftPct: 67, widthPct: 28, heightPct: 65 },
        capacity: { maxWords: 80, maxBullets: 3 },
        contentIds: blockIds.slice(third * 2)
      });
    } else if (layoutType === 'chart' || layoutType === 'table' || layoutType === 'timeline' || layoutType === 'image_text') {
      zones.push({
        id: 'text_zone',
        name: 'Text Content Zone',
        type: 'main_content',
        bounds: isRtl
          ? { topPct: 22, leftPct: 50, widthPct: 45, heightPct: 65 }
          : { topPct: 22, leftPct: 5, widthPct: 45, heightPct: 65 },
        capacity: { maxWords: 100, maxBullets: 4 },
        contentIds: blockIds
      });
      zones.push({
        id: 'visual_zone',
        name: 'Visual Asset Zone',
        type: 'visual_container',
        bounds: isRtl
          ? { topPct: 22, leftPct: 5, widthPct: 42, heightPct: 65 }
          : { topPct: 22, leftPct: 53, widthPct: 42, heightPct: 65 },
        capacity: { maxItems: 1 },
        contentIds: []
      });
    } else {
      zones.push({
        id: 'main_content_zone',
        name: 'Main Content Zone',
        type: 'main_content',
        bounds: { topPct: 22, leftPct: 5, widthPct: 90, heightPct: 65 },
        capacity: { maxWords: 200, maxBullets: 6 },
        contentIds: blockIds
      });
    }

    if (citationIds.length > 0 || slide.citationMaps.length > 0) {
      zones.push({
        id: 'citation_bar_zone',
        name: 'Citation Bar',
        type: 'citation_bar',
        bounds: { topPct: 88, leftPct: 5, widthPct: 90, heightPct: 8 },
        capacity: { maxWords: 40 },
        contentIds: citationIds
      });
    }

    return zones;
  }

  private buildVisualLayoutZones(category: LayoutCategory, rtl: boolean, rationale: string): VisualLayout {
    const zones: VisualLayout['zones'] = [
      { id: 'header', type: 'header', bounds: { xPct: 5, yPct: 5, wPct: 90, hPct: 15 } },
      { id: 'footnote', type: 'footnote', bounds: { xPct: 5, yPct: 90, wPct: 50, hPct: 5 } },
      { id: 'citation', type: 'citation', bounds: { xPct: 55, yPct: 90, wPct: 40, hPct: 5 } }
    ];

    let columnCount = 1;

    switch (category) {
      case 'title':
        zones.push({ id: 'main', type: 'main', bounds: { xPct: 10, yPct: 25, wPct: 80, hPct: 60 } });
        break;
      case 'section_divider':
        zones.push({ id: 'main', type: 'main', bounds: { xPct: 15, yPct: 30, wPct: 70, hPct: 50 } });
        break;
      case 'text_image':
        columnCount = 2;
        if (rtl) {
          zones.push({ id: 'main', type: 'main', bounds: { xPct: 45, yPct: 22, wPct: 50, hPct: 65 } });
          zones.push({ id: 'visual', type: 'visual', bounds: { xPct: 5, yPct: 22, wPct: 35, hPct: 65 } });
        } else {
          zones.push({ id: 'main', type: 'main', bounds: { xPct: 5, yPct: 22, wPct: 50, hPct: 65 } });
          zones.push({ id: 'visual', type: 'visual', bounds: { xPct: 60, yPct: 22, wPct: 35, hPct: 65 } });
        }
        break;
      case 'three_column':
        columnCount = 3;
        zones.push({ id: 'col1', type: 'main', bounds: { xPct: 5, yPct: 22, wPct: 28, hPct: 65 } });
        zones.push({ id: 'col2', type: 'secondary', bounds: { xPct: 36, yPct: 22, wPct: 28, hPct: 65 } });
        zones.push({ id: 'col3', type: 'visual', bounds: { xPct: 67, yPct: 22, wPct: 28, hPct: 65 } });
        break;
      case 'chart':
      case 'table':
      case 'timeline':
      case 'process':
      case 'hierarchy':
      case 'matrix':
        columnCount = 2;
        if (rtl) {
          zones.push({ id: 'main', type: 'main', bounds: { xPct: 50, yPct: 22, wPct: 45, hPct: 65 } });
          zones.push({ id: 'visual', type: 'visual', bounds: { xPct: 5, yPct: 22, wPct: 42, hPct: 65 } });
        } else {
          zones.push({ id: 'main', type: 'main', bounds: { xPct: 5, yPct: 22, wPct: 45, hPct: 65 } });
          zones.push({ id: 'visual', type: 'visual', bounds: { xPct: 53, yPct: 22, wPct: 42, hPct: 65 } });
        }
        break;
      case 'quote':
      case 'key_finding':
        zones.push({ id: 'main', type: 'main', bounds: { xPct: 10, yPct: 25, wPct: 80, hPct: 60 } });
        break;
      case 'references':
        zones.push({ id: 'main', type: 'main', bounds: { xPct: 5, yPct: 22, wPct: 90, hPct: 65 } });
        break;
      default:
        columnCount = 2;
        zones.push({ id: 'main', type: 'main', bounds: { xPct: 52, yPct: 22, wPct: 43, hPct: 65 } });
        zones.push({ id: 'secondary', type: 'secondary', bounds: { xPct: 5, yPct: 22, wPct: 43, hPct: 65 } });
        break;
    }

    return {
      layoutCategory: category,
      name: category.replace('_', ' ').toUpperCase(),
      explanation: rationale,
      columnCount,
      rtl,
      zones
    };
  }

  private calculateCapacityScore(slide: SlidePlan, zones: LayoutZone[]): number {
    const totalWords = slide.contentPlan.blocks.reduce((sum, b) => sum + b.text.split(/\s+/).length, 0);
    const maxCapacity = zones.reduce((sum, z) => sum + (z.capacity.maxWords || 150), 0);
    if (maxCapacity === 0) return 100;

    const ratio = totalWords / maxCapacity;
    if (ratio <= 0.8) return 100;
    if (ratio <= 1.0) return 85;
    if (ratio <= 1.2) return 65;
    return Math.max(20, Math.round(100 - (ratio - 1) * 100));
  }
}
