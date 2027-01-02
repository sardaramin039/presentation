import { Injectable } from '@angular/core';
import { AudienceQaBundle, Presentation, PresentationTimingSchedule, Slide, ExportTheme } from '../../models/presentation.model';
import { SlideDesignSpec } from '../../models/slide-design.model';
import {
  buildPresentationTimingSchedule,
  buildTimingScheduleTableData,
  formatSuggestedMinutes,
  isTimingScheduleSlide
} from '../../utils/presentation-timing.util';
import {
  getCachedAudienceQa,
  isAudienceQaPredictionSlide
} from '../../utils/presenter-prep.util';

export interface EditablePptxObject {
  id: string;
  type: 'text' | 'shape' | 'image' | 'chart' | 'table' | 'citation' | 'speaker_notes';
  isNativeEditable: boolean;
  properties: {
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    text?: string;
    fontPt?: number;
    colorHex?: string;
    bold?: boolean;
    align?: 'left' | 'center' | 'right' | 'justify';
    rtl?: boolean;
    fillHex?: string;
    borderHex?: string;
    chartType?: string;
    chartTitle?: string;
    labels?: string[];
    series?: { name: string; values: number[] }[];
    headers?: string[];
    rows?: (string | number)[][];
    base64Image?: string;
    speakerNotes?: string;
    lineSpacing?: number;
    fontFace?: string;
    shapeType?: string;
  };
}

export interface EditableSlideModel {
  slideNumber: number;
  title: string;
  objects: EditablePptxObject[];
  speakerNotes: string;
  backgroundColorHex?: string;
}

export interface EditablePresentationModel {
  title: string;
  topic?: string;
  academicLevel?: string;
  slides: EditableSlideModel[];
  theme?: string;
  executiveSummary?: string;
  createdAt?: string;
}

@Injectable({
  providedIn: 'root'
})
export class EditablePptxObjectModelService {
  private readonly themePalettes: Record<string, { bg: string; slideBg: string; titleText: string; headText: string; bodyText: string; accent: string; font: string }> = {
    professional: {
      bg: '1E293B',
      slideBg: 'F8FAFC',
      titleText: 'FFFFFF',
      headText: '0F172A',
      bodyText: '334155',
      accent: '4F46E5',
      font: 'Noto Sans Arabic'
    },
    academic: {
      bg: '1E1B4B',
      slideBg: 'FFFDF9',
      titleText: 'FAFAF9',
      headText: '111827',
      bodyText: '2E2B2A',
      accent: '991B1B',
      font: 'Noto Sans Arabic'
    },
    creative: {
      bg: '581C87',
      slideBg: 'FDF4FF',
      titleText: 'FDF4FF',
      headText: '581C87',
      bodyText: '1E1B4B',
      accent: 'EA580C',
      font: 'Noto Sans Arabic'
    }
  };

  /**
   * Converts Presentation domain model into an editable PowerPoint object model.
   * Ensures all elements (text, shapes, citations, notes, visuals) are native and editable.
   */
  buildEditableModel(
    presentation: Presentation,
    options?: {
      exportTheme?: ExportTheme;
      summary?: string;
      getKurdishLevelName?: (level: string) => string;
      timingSchedule?: PresentationTimingSchedule;
      qaBundle?: AudienceQaBundle | null;
      userId?: string | null;
      visualSnapshots?: Record<number, string>;
    }
  ): EditablePresentationModel {
    const themeKey = options?.exportTheme || 'professional';
    const theme = this.themePalettes[themeKey] || this.themePalettes['professional'];
    const getLevelName = options?.getKurdishLevelName || ((lvl: string) => lvl);
    const summary = options?.summary || '';
    const timingSchedule = options?.timingSchedule || buildPresentationTimingSchedule(presentation, undefined, undefined, options?.userId);
    const hasCustomTimingSlide = (presentation.slides || []).some(s => isTimingScheduleSlide(s));
    const hasCustomQaSlide = (presentation.slides || []).some(s => isAudienceQaPredictionSlide(s));
    const resolvedQaBundle = options?.qaBundle !== undefined
      ? options.qaBundle
      : getCachedAudienceQa(presentation.id, options?.userId);

    const slideModels: EditableSlideModel[] = [];

    // 1. Cover Slide
    const coverObjects: EditablePptxObject[] = [
      {
        id: 'cover_title',
        type: 'text',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 25,
          wPct: 90,
          hPct: 20,
          text: presentation.title,
          fontPt: 32,
          bold: true,
          colorHex: theme.titleText,
          fontFace: theme.font,
          align: 'right',
          rtl: true
        }
      },
      {
        id: 'cover_separator',
        type: 'shape',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 48,
          wPct: 90,
          hPct: 0.8,
          fillHex: theme.accent,
          shapeType: 'rect'
        }
      },
      {
        id: 'cover_meta',
        type: 'text',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 54,
          wPct: 90,
          hPct: 15,
          text: timingSchedule.entries.length > 0
            ? `بابەت: ${presentation.topic || presentation.title}\nئاستی ئەکادیمی: ${getLevelName(presentation.academicLevel)}\nکۆی کاتی پێشنیارکراو: ${timingSchedule.totalTargetMinutes} خولەک (${timingSchedule.entries.length} سلاید)`
            : `بابەت: ${presentation.topic || presentation.title}\nئاستی ئەکادیمی: ${getLevelName(presentation.academicLevel)}`,
          fontPt: 16,
          colorHex: theme.titleText,
          fontFace: theme.font,
          align: 'right',
          rtl: true
        }
      },
      {
        id: 'cover_branding',
        type: 'text',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 80,
          wPct: 90,
          hPct: 10,
          text: 'دروستکراوە بە بزوێنەری ئاسۆ (کوردیش پرێزێنتس)',
          fontPt: 11,
          colorHex: theme.titleText,
          fontFace: theme.font,
          align: 'center',
          rtl: true
        }
      }
    ];

    slideModels.push({
      slideNumber: 1,
      title: presentation.title,
      objects: coverObjects,
      speakerNotes: `دەستپێکی پرێزێنتەیشن لەسەر بابەت: ${presentation.topic || presentation.title}`,
      backgroundColorHex: theme.bg
    });

    // 2. Executive Summary Slide (if present)
    if (summary) {
      const summaryObjects: EditablePptxObject[] = [
        {
          id: 'summary_title',
          type: 'text',
          isNativeEditable: true,
          properties: {
            xPct: 5,
            yPct: 8,
            wPct: 90,
            hPct: 10,
            text: 'کورتەی جێبەجێکار / Executive Summary',
            fontPt: 22,
            bold: true,
            colorHex: theme.headText,
            fontFace: theme.font,
            align: 'right',
            rtl: true
          }
        },
        {
          id: 'summary_separator',
          type: 'shape',
          isNativeEditable: true,
          properties: {
            xPct: 5,
            yPct: 18,
            wPct: 90,
            hPct: 0.6,
            fillHex: theme.accent,
            shapeType: 'rect'
          }
        },
        {
          id: 'summary_body',
          type: 'text',
          isNativeEditable: true,
          properties: {
            xPct: 8,
            yPct: 24,
            wPct: 84,
            hPct: 65,
            text: summary,
            fontPt: 13,
            colorHex: theme.bodyText,
            fontFace: theme.font,
            align: 'right',
            rtl: true,
            lineSpacing: 22
          }
        }
      ];

      slideModels.push({
        slideNumber: slideModels.length + 1,
        title: 'کورتەی جێبەجێکار',
        objects: summaryObjects,
        speakerNotes: `کورتەی جێبەجێکاری پرێزێنتەیشن: ${summary}`,
        backgroundColorHex: theme.slideBg
      });
    }

    // 3. Content Slides
    (presentation.slides || []).forEach((slide: Slide, index: number) => {
      const slideObjects: EditablePptxObject[] = [];

      // Title
      slideObjects.push({
        id: `slide_${index}_title`,
        type: 'text',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 8,
          wPct: 90,
          hPct: 10,
          text: slide.title,
          fontPt: 22,
          bold: true,
          colorHex: theme.headText,
          fontFace: theme.font,
          align: 'right',
          rtl: true
        }
      });

      // Horizontal separator
      slideObjects.push({
        id: `slide_${index}_sep`,
        type: 'shape',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 17,
          wPct: 90,
          hPct: 0.6,
          fillHex: theme.accent,
          shapeType: 'rect'
        }
      });

      // Points block
      const bulletLines = (slide.points || []).map(p => `• ${p}`).join('\n\n');
      slideObjects.push({
        id: `slide_${index}_bullets`,
        type: 'text',
        isNativeEditable: true,
        properties: {
          xPct: 38,
          yPct: 22,
          wPct: 57,
          hPct: slide.visualData?.chart ? 27 : 68,
          text: bulletLines,
          fontPt: 13,
          colorHex: theme.bodyText,
          fontFace: theme.font,
          align: 'right',
          rtl: true,
          lineSpacing: 20
        }
      });

      // Rasterized visual blocks preserve Mermaid/KaTeX/Chart.js/QR fidelity.
      // The surrounding text remains native/editable and notes stay independent.
      const visualSnapshot = options?.visualSnapshots?.[index];
      const chart = slide.visualData?.chart;
      if (visualSnapshot) {
        slideObjects.push({
          id: `slide_${index}_visual_snapshot`,
          type: 'image',
          isNativeEditable: false,
          properties: {
            xPct: 5,
            yPct: 22,
            wPct: 30,
            hPct: 58,
            base64Image: visualSnapshot
          }
        });
      } else if (chart && chart.labels.length > 1 && chart.datasets.length > 0) {
        const supportedChartType = chart.type === 'line' ? 'line' : chart.type === 'doughnut' ? 'donut' : 'column';
        slideObjects.push({
          id: `slide_${index}_research_chart`,
          type: 'chart',
          isNativeEditable: true,
          properties: {
            xPct: 5,
            yPct: 52,
            wPct: 90,
            hPct: 36,
            chartType: supportedChartType,
            chartTitle: chart.title,
            labels: chart.labels,
            series: chart.datasets.map(dataset => ({
              name: dataset.label,
              values: dataset.data
            }))
          }
        });
      } else if (slide.aiImage) {
        slideObjects.push({
          id: `slide_${index}_image`,
          type: 'image',
          isNativeEditable: true,
          properties: {
            xPct: 5,
            yPct: 22,
            wPct: 30,
            hPct: 58,
            base64Image: slide.aiImage
          }
        });
      } else {
        slideObjects.push({
          id: `slide_${index}_visual_card`,
          type: 'shape',
          isNativeEditable: true,
          properties: {
            xPct: 5,
            yPct: 22,
            wPct: 30,
            hPct: 58,
            fillHex: theme.bg,
            borderHex: theme.accent,
            shapeType: 'roundRect'
          }
        });

        slideObjects.push({
          id: `slide_${index}_visual_text`,
          type: 'text',
          isNativeEditable: true,
          properties: {
            xPct: 6,
            yPct: 25,
            wPct: 28,
            hPct: 52,
            text: `[بینراوی سلاید ${index + 1}]\n\n${slide.visualSuggestion || ''}`,
            fontPt: 10,
            colorHex: theme.titleText,
            fontFace: theme.font,
            align: 'center',
            rtl: true
          }
        });
      }

      const imageCredit = slide.visualData?.image;
      if (imageCredit?.attribution && imageCredit.license && imageCredit.sourceUrl) {
        slideObjects.push({
          id: `slide_${index}_image_credit`,
          type: 'citation',
          isNativeEditable: true,
          properties: {
            xPct: 5,
            yPct: 81,
            wPct: 30,
            hPct: 8,
            text: `وێنە: ${imageCredit.attribution} — ${imageCredit.license} — ${imageCredit.sourceUrl}`,
            fontPt: 7,
            colorHex: theme.bodyText,
            fontFace: theme.font,
            align: 'right',
            rtl: true
          }
        });
      }

      const slideTiming = timingSchedule.entries[index];
      const suggestedMinutesText = slideTiming
        ? `کاتی پێشنیارکراو: ${formatSuggestedMinutes(slideTiming.allocatedSeconds)} (${slideTiming.formattedDuration})`
        : '';

      // Academic Sources citation (and slide suggested timing)
      if (slide.sources && slide.sources.length > 0) {
        slideObjects.push({
          id: `slide_${index}_sources`,
          type: 'citation',
          isNativeEditable: true,
          properties: {
            xPct: 39,
            yPct: 91,
            wPct: 56,
            hPct: 5,
            text: `📚 سەرچاوە: ${slide.sources.join(' | ')}`,
            fontPt: 8,
            colorHex: theme.bodyText,
            fontFace: theme.font,
            align: 'right',
            rtl: true
          }
        });
      }

      if (slideTiming) {
        slideObjects.push({
          id: `slide_${index}_timing`,
          type: 'text',
          isNativeEditable: true,
          properties: {
            xPct: 15,
            yPct: 91,
            wPct: 22,
            hPct: 5,
            text: `⏱ ${formatSuggestedMinutes(slideTiming.allocatedSeconds)} (${slideTiming.formattedDuration})`,
            fontPt: 8,
            colorHex: theme.accent,
            fontFace: theme.font,
            align: 'left',
            rtl: true
          }
        });
      }

      // Slide indicator footnote
      slideObjects.push({
        id: `slide_${index}_num`,
        type: 'text',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 91,
          wPct: 9,
          hPct: 5,
          text: `${index + 1} / ${presentation.slides.length}`,
          fontPt: 9,
          colorHex: theme.bodyText,
          fontFace: theme.font,
          align: 'left'
        }
      });

      // Complete speaker notes (with suggested duration and per-point breakdown)
      let completeNotes = slide.speakerNotes || '';
      if (slideTiming) {
        const ptLines = slideTiming.pointTimings
          .map(pt => `  - خاڵی ${pt.index + 1}: ${pt.formattedDuration}`)
          .join('\n');
        completeNotes += `\n\n[${suggestedMinutesText} | پەنجەرەی کات: ${slideTiming.startTime}–${slideTiming.endTime} | خێرایی: ${slideTiming.pacing}]`;
        if (ptLines) {
          completeNotes += `\n${ptLines}`;
        }
      }
      if (slide.sources && slide.sources.length > 0) {
        completeNotes += `\n\n[سەرچاوەی ئەکادیمی (کتێب/توێژینەوە/گۆڤار)]:\n${slide.sources.map(s => `• ${s}`).join('\n')}`;
      }

      slideModels.push({
        slideNumber: slideModels.length + 1,
        title: slide.title,
        objects: slideObjects,
        speakerNotes: completeNotes,
        backgroundColorHex: theme.slideBg
      });
    });

    // 4. Dedicated Timing Schedule Table Slide(s) in final presentation (paginated up to 8 rows per slide)
    if (timingSchedule.entries.length > 0 && !hasCustomTimingSlide) {
      const rowsPerPage = 8;
      const totalPages = Math.ceil(timingSchedule.entries.length / rowsPerPage);

      for (let page = 0; page < totalPages; page++) {
        const slice = timingSchedule.entries.slice(page * rowsPerPage, (page + 1) * rowsPerPage);
        const tableData = buildTimingScheduleTableData(slice);
        const pageSuffix = totalPages > 1 ? ` (${page + 1}/${totalPages})` : '';
        const qaSummary = timingSchedule.qaBufferMinutes > 0
          ? ` | کاتی پرسیار و وەڵام (Q&A): ${timingSchedule.qaBufferMinutes} خولەک`
          : '';

        const timingObjects: EditablePptxObject[] = [
          {
            id: `timing_title_${page}`,
            type: 'text',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 7,
              wPct: 90,
              hPct: 10,
              text: `خشتەی کاتی پێشنیارکراو بۆ پێشکەشکردنی سلایدەکان${pageSuffix}`,
              fontPt: 21,
              bold: true,
              colorHex: theme.headText,
              fontFace: theme.font,
              align: 'right',
              rtl: true
            }
          },
          {
            id: `timing_sep_${page}`,
            type: 'shape',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 16,
              wPct: 90,
              hPct: 0.6,
              fillHex: theme.accent,
              shapeType: 'rect'
            }
          },
          {
            id: `timing_summary_${page}`,
            type: 'text',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 18.5,
              wPct: 90,
              hPct: 6,
              text: `کۆی کاتی سیمینار: ${timingSchedule.totalTargetMinutes} خولەک | قسەکردن لەسەر سلایدەکان: ${timingSchedule.slideSpeakingMinutes} خولەک${qaSummary}`,
              fontPt: 11,
              colorHex: theme.bodyText,
              fontFace: theme.font,
              align: 'right',
              rtl: true
            }
          },
          {
            id: `timing_table_${page}`,
            type: 'table',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 26,
              wPct: 90,
              hPct: 60,
              headers: tableData.headers,
              rows: tableData.rows
            }
          },
          {
            id: `timing_note_${page}`,
            type: 'text',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 89,
              wPct: 90,
              hPct: 6,
              text: 'ئەم خشتەیە بەپێی قەبارەی ناوەڕۆک، ژمارەی خاڵەکان و تێبینی پێشکەشکاری هەر سلایدێک حیساب کراوە.',
              fontPt: 9,
              colorHex: theme.bodyText,
              fontFace: theme.font,
              align: 'center',
              rtl: true
            }
          }
        ];

        const notesText = [
          `خشتەی کاتی پێشنیارکراوی سلایدەکان — کۆی کات: ${timingSchedule.totalTargetMinutes} خولەک.`,
          ...slice.map(e => `• سلایدی ${e.slideNumber} (${e.title}): ${formatSuggestedMinutes(e.allocatedSeconds)} [${e.startTime}–${e.endTime}] — ${e.pacing}`)
        ].join('\n');

        slideModels.push({
          slideNumber: slideModels.length + 1,
          title: `خشتەی کاتی پێشنیارکراو${pageSuffix}`,
          objects: timingObjects,
          speakerNotes: notesText,
          backgroundColorHex: theme.slideBg
        });
      }
    }

    // 5. Predicted Top-5 Audience Q&A Slide(s) (sourced strictly from real Gemini output)
    if (resolvedQaBundle?.questions?.length && !hasCustomQaSlide) {
      const topFive = resolvedQaBundle.questions.slice(0, 5);
      const totalChars = topFive.reduce(
        (sum, q) => sum + (q.question?.length || 0) + (q.scientificAnswer?.length || 0),
        0
      );
      const chunkSize = totalChars > 750 ? 3 : 5;
      const qaPages: typeof topFive[] = [];
      for (let i = 0; i < topFive.length; i += chunkSize) {
        qaPages.push(topFive.slice(i, i + chunkSize));
      }

      qaPages.forEach((pageItems, pageIdx) => {
        const startNum = pageIdx * chunkSize + 1;
        const pageSuffix = qaPages.length > 1 ? ` (${pageIdx + 1}/${qaPages.length})` : '';
        const bodyLines = pageItems.map((item, idx) => {
          const num = startNum + idx;
          const catTag = item.category ? ` [${item.category}]` : '';
          return `${num}.${catTag} پرسیار: ${item.question}\n   نموونەی وەڵام: ${item.scientificAnswer}`;
        }).join('\n\n');

        const qaObjects: EditablePptxObject[] = [
          {
            id: `qa_title_${pageIdx}`,
            type: 'text',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 7,
              wPct: 90,
              hPct: 10,
              text: `پێشبینیی ٥ پرسیاری گرنگی ئامادەبووان و نموونەی وەڵام${pageSuffix}`,
              fontPt: 20,
              bold: true,
              colorHex: theme.headText,
              fontFace: theme.font,
              align: 'right',
              rtl: true
            }
          },
          {
            id: `qa_sep_${pageIdx}`,
            type: 'shape',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 16,
              wPct: 90,
              hPct: 0.6,
              fillHex: theme.accent,
              shapeType: 'rect'
            }
          },
          {
            id: `qa_body_${pageIdx}`,
            type: 'text',
            isNativeEditable: true,
            properties: {
              xPct: 6,
              yPct: 20,
              wPct: 88,
              hPct: 68,
              text: bodyLines,
              fontPt: totalChars > 750 ? 11 : 10,
              colorHex: theme.bodyText,
              fontFace: theme.font,
              align: 'right',
              rtl: true,
              lineSpacing: 16
            }
          },
          {
            id: `qa_note_${pageIdx}`,
            type: 'text',
            isNativeEditable: true,
            properties: {
              xPct: 5,
              yPct: 90,
              wPct: 90,
              hPct: 5,
              text: 'بەشی ئامادەکاری بۆ پرسیار و وەڵامی کۆتایی پرێزێنتەیشن',
              fontPt: 9,
              colorHex: theme.accent,
              fontFace: theme.font,
              align: 'center',
              rtl: true
            }
          }
        ];

        const qaSpeakerNotes = [
          resolvedQaBundle.preparationAdvice
            ? `ڕێنمایی ئامادەکاری: ${resolvedQaBundle.preparationAdvice}`
            : 'پێنج گرنگترین پرسیاری پێشبینیکراوی ئامادەبووان و نموونەی وەڵامی زانستی.',
          ...pageItems.map((item, idx) => {
            const tip = item.evidenceTip ? `\n   خاڵی بەرگری: ${item.evidenceTip}` : '';
            return `${startNum + idx}. [${item.category}] ${item.question}\n   وەڵام: ${item.scientificAnswer}${tip}`;
          })
        ].join('\n\n');

        slideModels.push({
          slideNumber: slideModels.length + 1,
          title: `پێشبینیی ٥ پرسیاری گرنگی ئامادەبووان و نموونەی وەڵام${pageSuffix}`,
          objects: qaObjects,
          speakerNotes: qaSpeakerNotes,
          backgroundColorHex: theme.slideBg
        });
      });
    }

    return {
      title: presentation.title,
      topic: presentation.topic,
      academicLevel: presentation.academicLevel,
      slides: slideModels,
      theme: themeKey,
      executiveSummary: summary,
      createdAt: presentation.createdAt
    };
  }

  /**
   * Converts SlideDesignSpec into native editable PowerPoint objects.
   * Guarantees texts, tables, shapes, notes, and charts remain natively editable in PPTX export.
   */
  buildEditableSlideModel(slideDesign: SlideDesignSpec): EditableSlideModel {
    const objects: EditablePptxObject[] = [];

    for (const el of slideDesign.elements) {
      if (el.kind === 'text') {
        objects.push({
          id: el.data.id,
          type: 'text',
          isNativeEditable: true,
          properties: {
            xPct: el.data.bounds.xPct,
            yPct: el.data.bounds.yPct,
            wPct: el.data.bounds.wPct,
            hPct: el.data.bounds.hPct,
            text: el.data.text,
            fontPt: el.data.fontPt,
            colorHex: el.data.colorHex,
            align: el.data.align as 'left' | 'center' | 'right' | 'justify',
            rtl: el.data.direction === 'rtl'
          }
        });
      } else if (el.kind === 'chart') {
        objects.push({
          id: el.data.id,
          type: 'chart',
          isNativeEditable: true,
          properties: {
            xPct: el.data.bounds.xPct,
            yPct: el.data.bounds.yPct,
            wPct: el.data.bounds.wPct,
            hPct: el.data.bounds.hPct,
            chartType: el.data.chartType,
            labels: el.data.labels,
            series: el.data.series
          }
        });
      } else if (el.kind === 'table') {
        objects.push({
          id: el.data.id,
          type: 'table',
          isNativeEditable: true,
          properties: {
            xPct: el.data.bounds.xPct,
            yPct: el.data.bounds.yPct,
            wPct: el.data.bounds.wPct,
            hPct: el.data.bounds.hPct,
            headers: el.data.headers,
            rows: el.data.rows
          }
        });
      } else if (el.kind === 'shape') {
        objects.push({
          id: el.data.id,
          type: 'shape',
          isNativeEditable: true,
          properties: {
            xPct: el.data.bounds.xPct,
            yPct: el.data.bounds.yPct,
            wPct: el.data.bounds.wPct,
            hPct: el.data.bounds.hPct,
            fillHex: el.data.fillColorHex,
            borderHex: el.data.borderColorHex,
            shapeType: 'rect'
          }
        });
      } else if (el.kind === 'image') {
        objects.push({
          id: el.data.id,
          type: 'image',
          isNativeEditable: true,
          properties: {
            xPct: el.data.bounds.xPct,
            yPct: el.data.bounds.yPct,
            wPct: el.data.bounds.wPct,
            hPct: el.data.bounds.hPct,
            base64Image: el.data.base64Data
          }
        });
      } else if (el.kind === 'citation') {
        objects.push({
          id: el.data.id,
          type: 'citation',
          isNativeEditable: true,
          properties: {
            xPct: el.data.bounds.xPct,
            yPct: el.data.bounds.yPct,
            wPct: el.data.bounds.wPct,
            hPct: el.data.bounds.hPct,
            text: `سەرچاوە: ${el.data.inTextCitation} — ${el.data.fullReference}`,
            fontPt: 9,
            colorHex: '#64748B',
            align: 'right',
            rtl: true
          }
        });
      }
    }

    return {
      slideNumber: slideDesign.slideNumber,
      title: slideDesign.title,
      objects,
      speakerNotes: slideDesign.speakerNotes?.notes || ''
    };
  }

  /**
   * Generates and downloads the native editable PowerPoint (.pptx) file using pptxgenjs.
   */
  async generateAndDownloadFile(model: EditablePresentationModel, presentationTitle?: string): Promise<void> {
    // PowerPoint generation is an on-demand workflow. Keep pptxgenjs and its
    // ZIP dependencies out of the initial editor bundle until the user exports.
    const { default: PptxGenJS } = await import('pptxgenjs');
    const pptx = new PptxGenJS();

    pptx.title = model.title || presentationTitle || 'پێشکەشکردنی ئەکادیمی';
    pptx.subject = model.topic || model.title;
    pptx.author = 'ڕاهێنەری پرێزێنتەیشنی کوردی - بزوێنەری ئاسۆ';
    pptx.layout = 'LAYOUT_16x9';
    pptx.theme = {
      headFontFace: 'Noto Sans Arabic',
      bodyFontFace: 'Noto Sans Arabic'
    };
    pptx.rtlMode = true;

    for (const slideModel of model.slides) {
      const slide = pptx.addSlide();
      if (slideModel.backgroundColorHex) {
        slide.background = { color: slideModel.backgroundColorHex.replace('#', '') };
      }

      for (const obj of slideModel.objects) {
        const p = obj.properties;

        if (obj.type === 'text' || obj.type === 'citation') {
          if (p.text) {
            slide.addText(p.text, {
              x: `${p.xPct}%`,
              y: `${p.yPct}%`,
              w: `${p.wPct}%`,
              h: `${p.hPct}%`,
              fontSize: p.fontPt || 14,
              bold: !!p.bold,
              color: (p.colorHex || '000000').replace('#', ''),
              fontFace: p.fontFace || 'Noto Sans Arabic',
              align: p.align || (p.rtl ? 'right' : 'left'),
              rtlMode: p.rtl === true,
              lineSpacing: p.lineSpacing
            });
          }
        } else if (obj.type === 'shape') {
          const shapeTypeEnum = p.shapeType === 'roundRect' ? pptx.ShapeType.roundRect : pptx.ShapeType.rect;
          slide.addShape(shapeTypeEnum, {
            x: `${p.xPct}%`,
            y: `${p.yPct}%`,
            w: `${p.wPct}%`,
            h: `${p.hPct}%`,
            fill: { color: (p.fillHex || '4F46E5').replace('#', '') },
            ...(p.borderHex ? { line: { color: p.borderHex.replace('#', ''), width: 1.5 } } : {})
          });
        } else if (obj.type === 'image') {
          if (p.base64Image) {
            slide.addImage({
              data: p.base64Image.startsWith('data:') ? p.base64Image : `image/jpeg;base64,${p.base64Image}`,
              x: `${p.xPct}%`,
              y: `${p.yPct}%`,
              w: `${p.wPct}%`,
              h: `${p.hPct}%`
            });
          }
        } else if (obj.type === 'chart') {
          if (p.series && p.labels) {
            const chartData = p.series.map(s => ({
              name: s.name,
              labels: p.labels || [],
              values: s.values
            }));
            let chartTypeEnum = pptx.ChartType.bar;
            if (p.chartType === 'line') chartTypeEnum = pptx.ChartType.line;
            if (p.chartType === 'pie') chartTypeEnum = pptx.ChartType.pie;
            if (p.chartType === 'donut') chartTypeEnum = pptx.ChartType.doughnut;

            slide.addChart(chartTypeEnum, chartData, {
              x: `${p.xPct}%`,
              y: `${p.yPct}%`,
              w: `${p.wPct}%`,
              h: `${p.hPct}%`,
              showTitle: true,
              title: p.chartTitle || '',
              showLegend: true,
              catAxisLabelFontFace: 'Noto Sans Arabic',
              valAxisLabelFontFace: 'Noto Sans Arabic',
              legendFontFace: 'Noto Sans Arabic'
            });
          }
        } else if (obj.type === 'table') {
          if (p.headers && p.rows) {
            const tableRows = [
              p.headers.map(h => ({ text: h, options: { bold: true, fill: '1E293B', color: 'FFFFFF', fontFace: 'Noto Sans Arabic', rtlMode: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(h), align: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(h) ? 'right' as const : 'left' as const } })),
              ...p.rows.map(row => row.map(cell => ({ text: String(cell), options: { color: '334155', fontFace: 'Noto Sans Arabic', rtlMode: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(cell)), align: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(cell)) ? 'right' as const : 'left' as const } })))
            ];
            slide.addTable(tableRows, {
              x: `${p.xPct}%`,
              y: `${p.yPct}%`,
              w: `${p.wPct}%`,
              h: `${p.hPct}%`
            });
          }
        }
      }

      // Speaker Notes
      if (slideModel.speakerNotes) {
        slide.addNotes(slideModel.speakerNotes);
      }
    }

    const title = presentationTitle || model.title || 'پێشکەشکردن';
    const finalFileName = `${title.replace(/\s+/g, '_')}_سەکۆ.pptx`;
    await pptx.writeFile({ fileName: finalFileName });
  }
}
