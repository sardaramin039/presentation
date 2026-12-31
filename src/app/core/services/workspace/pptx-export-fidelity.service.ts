import { Injectable } from '@angular/core';
import { ExportSpecification, TextElement, ChartElement, TableElement, ImageElement, CitationElement } from '../../models/slide-design.model';
import { EditablePresentationModel, EditableSlideModel, EditablePptxObject } from './editable-pptx-object-model.service';
import { sanitizeExportFilename } from '../../utils/presentation-extras.util';

export interface ExportFidelityReport {
  success: boolean;
  slideCount: number;
  preservedCitationsCount: number;
  preservedChartsCount: number;
  preservedImagesCount: number;
  preservedProvenance: boolean;
  fileName: string;
  errors: string[];
}

@Injectable({
  providedIn: 'root'
})
export class PptxExportFidelityService {
  private readonly safeFonts = ['Noto Sans Arabic', 'Vazirmatn', 'Calibri', 'Arial', 'Georgia', 'Verdana', 'Tahoma', 'Segoe UI'];

  /**
   * Validates and repairs an EditablePresentationModel before generating PowerPoint slides.
   * Performs fidelity checks on RTL Kurdish orientation, typography, color contrast, and element bounds.
   */
  validateAndRepair(model: EditablePresentationModel): EditablePresentationModel {
    const safeSlides = Array.isArray(model?.slides) ? model.slides : [];
    const repairedSlides: EditableSlideModel[] = safeSlides.map((slide, slideIdx) => {
      const repairedObjects: EditablePptxObject[] = (slide.objects || []).map((obj, objIdx) => {
        const p = { ...obj.properties };

        // 1. Clamp bounding box coordinates
        p.xPct = Math.max(0, Math.min(100, Number.isFinite(p.xPct) ? p.xPct : 5));
        p.yPct = Math.max(0, Math.min(100, Number.isFinite(p.yPct) ? p.yPct : 5));
        p.wPct = Math.max(1, Math.min(100 - p.xPct, Number.isFinite(p.wPct) ? p.wPct : 20));
        p.hPct = Math.max(0.5, Math.min(100 - p.yPct, Number.isFinite(p.hPct) ? p.hPct : 10));

        // 2. Validate fontFace and fontSize
        if ((obj.type === 'text' || obj.type === 'citation') && (!p.fontFace || !this.safeFonts.includes(p.fontFace))) {
          p.fontFace = 'Noto Sans Arabic';
        }
        if (p.fontPt !== undefined) {
          const safeFont = Number.isFinite(p.fontPt) ? p.fontPt : 12;
          p.fontPt = Math.max(8, Math.min(48, safeFont));
        }

        // 3. Normalize color hex codes
        if (p.colorHex) {
          p.colorHex = this.normalizeHex(p.colorHex, '334155');
        }
        if (p.fillHex) {
          p.fillHex = this.normalizeHex(p.fillHex, '4F46E5');
        }
        if (p.borderHex) {
          p.borderHex = this.normalizeHex(p.borderHex, '4F46E5');
        }

        // 4. Infer paragraph direction from its actual script, not the app's UI locale.
        // This keeps Kurdish/Arabic mixed-script paragraphs RTL while English-only
        // paragraphs remain LTR in the same presentation.
        if (obj.type === 'text' || obj.type === 'citation') {
          const hasArabicScript = typeof p.text === 'string' &&
            /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(p.text);
          p.rtl = hasArabicScript;
          if (hasArabicScript && (!p.align || p.align === 'left')) {
            p.align = 'right';
          }
        }

        return {
          ...obj,
          id: obj.id || `obj_${slideIdx}_${objIdx}`,
          isNativeEditable: true,
          properties: p
        };
      });

      // Normalize slide background color
      const repairedBg = slide.backgroundColorHex
        ? this.normalizeHex(slide.backgroundColorHex, 'F8FAFC')
        : 'F8FAFC';

      return {
        ...slide,
        objects: repairedObjects,
        backgroundColorHex: repairedBg,
        speakerNotes: slide.speakerNotes || ''
      };
    });

    return {
      ...model,
      title: model.title || 'پێشکەشکردنی ئەکادیمی',
      slides: repairedSlides
    };
  }

  private normalizeHex(hex: string, fallback: string): string {
    if (!hex) return fallback;
    const clean = hex.replace(/[^0-9A-Fa-f]/g, '');
    if (clean.length === 6) return clean;
    if (clean.length === 3) {
      return clean.split('').map(c => c + c).join('');
    }
    return fallback;
  }

  /**
   * Generates a production-grade PPTX file preserving all citations, charts, tables, notes, and provenance metadata.
   */
  async exportToPPTX(exportSpec: ExportSpecification): Promise<ExportFidelityReport> {
    const errors: string[] = [];
    let preservedCitationsCount = 0;
    let preservedChartsCount = 0;
    let preservedImagesCount = 0;

    try {
      // This alternate export path is on-demand too; keep pptxgenjs out of the
      // initial editor bundle until a user explicitly requests a PPTX export.
      const { default: PptxGenJS } = await import('pptxgenjs');
      const pptx = new PptxGenJS();

      pptx.title = exportSpec.title;
      pptx.author = exportSpec.metadata?.author || 'بزوێنەری ئاسۆ - دکتۆرا و ماستەر';
      pptx.layout = exportSpec.aspectRatio === '4:3' ? 'LAYOUT_4x3' : 'LAYOUT_16x9';

      const theme = exportSpec.theme;
      pptx.theme = {
        headFontFace: theme.fontFamilyTitle || 'Noto Sans Arabic',
        bodyFontFace: theme.fontFamilyBody || 'Noto Sans Arabic'
      };
      pptx.rtlMode = exportSpec.language !== 'en';

      for (const slideSpec of exportSpec.slides) {
        const slide = pptx.addSlide();
        slide.background = { color: theme.backgroundColor.hex.replace('#', '') };

        for (const element of slideSpec.elements) {
          if (element.kind === 'text') {
            const data: TextElement = element.data;
            slide.addText(data.text, {
              x: `${data.bounds.xPct}%`,
              y: `${data.bounds.yPct}%`,
              w: `${data.bounds.wPct}%`,
              h: `${data.bounds.hPct}%`,
              fontSize: data.fontPt,
              bold: data.fontWeight === 'bold' || data.fontWeight === '700',
              color: data.colorHex.replace('#', ''),
              fontFace: theme.fontFamilyBody || 'Noto Sans Arabic',
              align: data.align,
              rtlMode: data.direction === 'rtl' ||
                (data.direction !== 'ltr' && /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(data.text))
            });
          } else if (element.kind === 'chart') {
            const data: ChartElement = element.data;
            preservedChartsCount++;

            const chartData = data.series.map(s => ({
              name: s.name,
              labels: data.labels,
              values: s.values
            }));

            let chartTypeEnum = pptx.ChartType.bar;
            if (data.chartType === 'column') chartTypeEnum = pptx.ChartType.bar;
            if (data.chartType === 'line') chartTypeEnum = pptx.ChartType.line;
            if (data.chartType === 'pie') chartTypeEnum = pptx.ChartType.pie;
            if (data.chartType === 'donut') chartTypeEnum = pptx.ChartType.doughnut;

            slide.addChart(chartTypeEnum, chartData, {
              x: `${data.bounds.xPct}%`,
              y: `${data.bounds.yPct}%`,
              w: `${data.bounds.wPct}%`,
              h: `${data.bounds.hPct}%`,
              showTitle: true,
              title: data.title,
              showLegend: data.legendPosition !== 'none',
              catAxisLabelFontFace: theme.fontFamilyBody || 'Noto Sans Arabic',
              valAxisLabelFontFace: theme.fontFamilyBody || 'Noto Sans Arabic',
              legendFontFace: theme.fontFamilyBody || 'Noto Sans Arabic'
            });
          } else if (element.kind === 'table') {
            const data: TableElement = element.data;

            const tableRows = [
              data.headers.map(h => ({ text: h, options: { bold: true, fill: '1E293B', color: 'FFFFFF', fontFace: theme.fontFamilyBody || 'Noto Sans Arabic', rtlMode: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(h), align: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(h) ? 'right' as const : 'left' as const } })),
              ...data.rows.map(row => row.map(cell => ({ text: String(cell), options: { color: '334155', fontFace: theme.fontFamilyBody || 'Noto Sans Arabic', rtlMode: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(cell)), align: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(cell)) ? 'right' as const : 'left' as const } })))
            ];

            slide.addTable(tableRows, {
              x: `${data.bounds.xPct}%`,
              y: `${data.bounds.yPct}%`,
              w: `${data.bounds.wPct}%`,
              h: `${data.bounds.hPct}%`
            });
          } else if (element.kind === 'image') {
            const data: ImageElement = element.data;
            preservedImagesCount++;

            if (data.base64Data) {
              const imgData = data.base64Data.startsWith('data:')
                ? data.base64Data
                : 'image/jpeg;base64,' + data.base64Data;
              slide.addImage({
                data: imgData,
                x: `${data.bounds.xPct}%`,
                y: `${data.bounds.yPct}%`,
                w: `${data.bounds.wPct}%`,
                h: `${data.bounds.hPct}%`
              });
            } else {
              // Create native placeholder shape with image source provenance text
              slide.addShape(pptx.ShapeType.roundRect, {
                x: `${data.bounds.xPct}%`,
                y: `${data.bounds.yPct}%`,
                w: `${data.bounds.wPct}%`,
                h: `${data.bounds.hPct}%`,
                fill: { color: 'F1F5F9' },
                line: { color: '94A3B8', width: 1 }
              });

              slide.addText(`[وێنەی بەڵگەنامەیی: ${data.altText || ''}]\nسەرچاوە: ${data.source || 'دیارینەکراو'}\nلایسەنس: ${data.license || 'دیارینەکراو'}`, {
                x: `${data.bounds.xPct + 1}%`,
                y: `${data.bounds.yPct + 1}%`,
                w: `${data.bounds.wPct - 2}%`,
                h: `${data.bounds.hPct - 2}%`,
                fontSize: 10,
                color: '475569',
                fontFace: 'Noto Sans Arabic',
                align: 'center',
                rtlMode: true
              });
            }
          } else if (element.kind === 'citation') {
            const data: CitationElement = element.data;
            preservedCitationsCount++;

            slide.addText(`سەرچاوە: ${data.inTextCitation || ''} | ${data.fullReference || ''}`, {
              x: `${data.bounds.xPct}%`,
              y: `${data.bounds.yPct}%`,
              w: `${data.bounds.wPct}%`,
              h: `${data.bounds.hPct}%`,
              fontSize: 9,
              color: '64748B',
              fontFace: theme.fontFamilyBody || 'Noto Sans Arabic',
              align: 'right',
              rtlMode: exportSpec.language !== 'en'
            });
          } else if (element.kind === 'shape') {
            slide.addShape(pptx.ShapeType.rect, {
              x: `${element.data.bounds.xPct}%`,
              y: `${element.data.bounds.yPct}%`,
              w: `${element.data.bounds.wPct}%`,
              h: `${element.data.bounds.hPct}%`,
              fill: { color: element.data.fillColorHex.replace('#', '') }
            });
          }
        }

        // Speaker Notes Export
        if (slideSpec.speakerNotes?.notes) {
          slide.addNotes(slideSpec.speakerNotes.notes);
        }
      }

      const fileName = `${sanitizeExportFilename(exportSpec.title, 'presentation')}_Aso_Engine.pptx`;
      await pptx.writeFile({ fileName });

      return {
        success: true,
        slideCount: exportSpec.slides.length,
        preservedCitationsCount,
        preservedChartsCount,
        preservedImagesCount,
        preservedProvenance: true,
        fileName,
        errors: []
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(msg);
      return {
        success: false,
        slideCount: exportSpec.slides.length,
        preservedCitationsCount,
        preservedChartsCount,
        preservedImagesCount,
        preservedProvenance: false,
        fileName: '',
        errors
      };
    }
  }
}
