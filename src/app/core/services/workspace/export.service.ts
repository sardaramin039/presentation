import { Injectable, inject, signal } from '@angular/core';
import { EditablePptxObjectModelService } from './editable-pptx-object-model.service';
import { AuthService } from './auth.service';
import { PdfExportService } from './pdf-export.service';
import { PptxExportFidelityService } from './pptx-export-fidelity.service';
import { SlideSnapshotService } from '../slide-snapshot.service';
import {
  AudienceQaBundle,
  ExportTheme,
  Presentation,
  PresentationTimingSchedule
} from '../../models/presentation.model';
import {
  buildPresentationTimingSchedule,
  formatSuggestedMinutes
} from '../../utils/presentation-timing.util';
import {
  getCachedAudienceQa,
  isAudienceQaPredictionSlide
} from '../../utils/presenter-prep.util';
import {
  downloadBlobFile,
  formatPresentationMarkdown,
  sanitizeExportFilename
} from '../../utils/presentation-extras.util';
import {
  buildPresenterScriptDocx,
  presenterScriptDocxMimeType
} from '../../utils/presenter-script-docx.util';

/**
 * Download openly licensed Commons thumbnails before export so the PPTX/PDF
 * contains the actual image bytes instead of a remote URL placeholder.
 * Live presentation state is never mutated. Failed downloads do not abort export.
 */
async function embedLicensedImagesForExport(presentation: Presentation): Promise<Presentation> {
  const slides = await Promise.all((presentation.slides || []).map(async slide => {
    if (slide.aiImage) return slide;
    const imageUrl = slide.visualData?.image?.url || slide.imageUrl;
    if (!imageUrl) return slide;
    try {
      const url = new URL(imageUrl);
      if (url.protocol !== 'https:' || url.hostname !== 'upload.wikimedia.org') return slide;
      const response = await fetch(url.toString(), { mode: 'cors', credentials: 'omit' });
      if (!response.ok) return slide;
      const mime = response.headers.get('content-type')?.split(';')[0].trim() || '';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) return slide;
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength === 0 || buffer.byteLength > 3 * 1024 * 1024) return slide;
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      return { ...slide, aiImage: `data:${mime};base64,${btoa(binary)}` };
    } catch {
      return slide;
    }
  }));
  return { ...presentation, slides };
}

@Injectable({
  providedIn: 'root'
})
export class ExportService {
  private readonly pptxModelService = inject(EditablePptxObjectModelService);
  private readonly fidelityService = inject(PptxExportFidelityService);
  private readonly pdfExportService = inject(PdfExportService);
  private readonly authService = inject(AuthService);
  private readonly slideSnapshots = inject(SlideSnapshotService);

  private get currentUserId(): string | null {
    return this.authService.currentUser()?.uid ?? null;
  }

  readonly isExporting = signal<boolean>(false);
  readonly lastExportWarning = signal<string>('');

  /**
   * هەناردەکردنی سیمینار بۆ فایلی PowerPoint (.pptx)
   * جێگرەوەی تەواوی فایلی src/app/pptx-export.ts
   */
  async exportToPptx(
    presentation: Presentation,
    exportTheme: ExportTheme = 'professional',
    summary = '',
    getKurdishLevelName?: (level: string) => string
  ): Promise<void> {
    if (this.isExporting()) return;
    this.isExporting.set(true);
    this.lastExportWarning.set('');
    try {
      // Raster only the advanced visual canvas; native text and speaker notes
      // remain untouched. A browser/CORS failure never blocks the editable PPTX.
      let visualSnapshots: Record<number, string> | undefined;
      try {
        const snapshotResult = await this.slideSnapshots.captureAdvancedVisuals();
        visualSnapshots = Object.fromEntries(snapshotResult.images);
        if (snapshotResult.warnings.length) {
          this.lastExportWarning.set(snapshotResult.warnings.map(item => item.message).join(' '));
        }
      } catch {
        this.lastExportWarning.set('هەندێک دیمەنی پێشکەوتوو وێنە نەکرا؛ دەقی دەستکاریکراو و سەرچاوەکان هەروا هەناردە کران.');
      }

      // ١. دروستکردنی مۆدێلی شیاوی دەستکاریکردن بۆ سلایدەکان
      const presentationForExport = await embedLicensedImagesForExport(presentation);
      const pptxObjectModel = this.pptxModelService.buildEditableModel(presentationForExport, {
        exportTheme,
        summary,
        getKurdishLevelName,
        userId: this.currentUserId,
        visualSnapshots
      });

      // ٢. پشکنینی کوالێتی و ڕێکخستنی فۆنت و ڕەنگەکان (Fidelity Check)
      const validatedModel = this.fidelityService.validateAndRepair(pptxObjectModel);

      // ٣. دروستکردن و دابەزاندنی فایلەکە
      await this.pptxModelService.generateAndDownloadFile(validatedModel, presentation.title);
    } finally {
      this.isExporting.set(false);
    }
  }

  /**
   * پشتیوانی لە پەیوەندی پێشوو (Backward Compatibility) بۆ exportToPPTX
   */
  async exportToPPTX(
    presentation: Presentation,
    exportTheme: ExportTheme = 'professional',
    summary = '',
    getKurdishLevelName?: (level: string) => string
  ): Promise<void> {
    return this.exportToPptx(presentation, exportTheme, summary, getKurdishLevelName);
  }

  /**
   * هەناردەکردنی سیمینار بۆ فایلی PDF (.pdf) بۆ گواستنەوە و خوێندنەوەی ئاسانتر
   */
  async exportToPdf(
    presentation: Presentation,
    exportTheme: ExportTheme = 'professional',
    summary = '',
    getKurdishLevelName?: (level: string) => string
  ): Promise<void> {
    if (this.isExporting()) return;
    this.isExporting.set(true);
    try {
      // ١. دروستکردنی مۆدێلی ستانداردی سلایدەکان
      const presentationForExport = await embedLicensedImagesForExport(presentation);
      const pptxObjectModel = this.pptxModelService.buildEditableModel(presentationForExport, {
        exportTheme,
        summary,
        getKurdishLevelName,
        userId: this.currentUserId
      });

      // ٢. پشکنینی کوالێتی و ڕێکخستنی فۆنت و ڕەنگەکان (Fidelity Check)
      const validatedModel = this.fidelityService.validateAndRepair(pptxObjectModel);

      // ٣. دروستکردن و دابەزاندنی فایلی PDF
      await this.pdfExportService.generateAndDownloadPdf(validatedModel, presentation.title);
    } finally {
      this.isExporting.set(false);
    }
  }

  /**
   * پشتیوانی لە پەیوەندی هاوتا بۆ exportToPDF
   */
  async exportToPDF(
    presentation: Presentation,
    exportTheme: ExportTheme = 'professional',
    summary = '',
    getKurdishLevelName?: (level: string) => string
  ): Promise<void> {
    return this.exportToPdf(presentation, exportTheme, summary, getKurdishLevelName);
  }

  /**
   * هەناردەکردنی پێشکەشکردن بۆ فۆرماتی JSON
   */
  exportToJson(presentation: Presentation): string {
    const jsonStr = JSON.stringify(presentation, null, 2);
    downloadBlobFile(jsonStr, `${sanitizeExportFilename(presentation.title, 'presentation')}.json`, 'application/json;charset=utf-8');
    return jsonStr;
  }

  exportToMarkdownFile(presentation: Presentation, summary: string, getKurdishLevelName: (level: string) => string): string {
    const schedule = buildPresentationTimingSchedule(presentation, undefined, undefined, this.currentUserId);
    const md = formatPresentationMarkdown(presentation, summary, schedule, getKurdishLevelName, this.currentUserId);
    downloadBlobFile('\ufeff' + md, `${sanitizeExportFilename(presentation.title, 'presentation')}.md`, 'text/markdown;charset=utf-8');
    return md;
  }

  /**
   * هەناردەکردنی پوختە بۆ فایلی دەقی کوردی (.txt)
   */
  exportToTextFile(presentation: Presentation, summary: string, getKurdishLevelName: (level: string) => string): void {
    const title = presentation.title || 'presentation';
    let txtContent = `===========================================================\n`;
    txtContent += `       پێشکەشکردنی فەرمی: ${title}\n`;
    txtContent += `       ئاستی ئەکادیمی: ${getKurdishLevelName(presentation.academicLevel)}\n`;
    txtContent += `       ڕێکەوتی دروستکردن: ${presentation.createdAt}\n`;
    txtContent += `===========================================================\n\n`;

    if (summary) {
      txtContent += `[کورتەی جێبەجێکار / Abstract]\n`;
      txtContent += `${summary}\n\n`;
      txtContent += `===========================================================\n\n`;
    }

    const schedule = buildPresentationTimingSchedule(presentation, undefined, undefined, this.currentUserId);

    (presentation.slides || []).forEach((s, index) => {
      const entry = schedule.entries[index];
      const timeLabel = entry
        ? ` — ⏱ ${formatSuggestedMinutes(entry.allocatedSeconds)} (${entry.startTime}–${entry.endTime})`
        : '';
      txtContent += `[سلایدی ${index + 1}: ${s.title}${timeLabel}]\n`;
      (s.points || []).forEach(p => {
        txtContent += ` - ${p}\n`;
      });
      if (s.sources && s.sources.length > 0) {
        txtContent += `\n📚 سەرچاوە زانستییەکان (کتێب / توێژینەوە / گۆڤار):\n`;
        s.sources.forEach(src => {
          txtContent += `   • ${src}\n`;
        });
      }
      txtContent += `\n* تێبینییەکانی پێشکەشکار:\n${s.speakerNotes || ''}\n`;
      txtContent += `\n* پێشنیاری بینراو:\n${s.visualSuggestion || ''}\n`;
      txtContent += `\n-----------------------------------------------------------\n\n`;
    });

    if (schedule.entries.length > 0) {
      txtContent += `\n${this.formatTimingScheduleText(schedule)}\n`;
    }

    const cachedQa = getCachedAudienceQa(presentation.id, this.currentUserId);
    const hasQaSlide = (presentation.slides || []).some(s => isAudienceQaPredictionSlide(s));
    if (cachedQa?.questions?.length && !hasQaSlide) {
      txtContent += `\n${this.formatAudienceQaText({ ...cachedQa, questions: cachedQa.questions.slice(0, 5) })}\n`;
    }

    downloadBlobFile('\ufeff' + txtContent, `${sanitizeExportFilename(title, 'presentation')}_پێشکەشکردن.txt`, 'text/plain;charset=utf-8');
  }

  getFormattedFullText(presentation: Presentation, getKurdishLevelName: (level: string) => string): string {
    const schedule = buildPresentationTimingSchedule(presentation, undefined, undefined, this.currentUserId);
    let fullText = `=== ناونیشانی سەرەکی: ${presentation.title} ===\n`;
    fullText += `ئاستی ئەکادیمی: ${getKurdishLevelName(presentation.academicLevel)}\n`;
    if (schedule.entries.length > 0) {
      fullText += `کۆی کاتی پێشنیارکراو: ${schedule.totalTargetMinutes} خولەک\n`;
    }
    fullText += `\n`;

    (presentation.slides || []).forEach((slide, idx) => {
      const entry = schedule.entries[idx];
      fullText += `--------------------------------------------------\n`;
      fullText += `سلایدی ${slide.slideNumber}: ${slide.title}\n`;
      if (entry) {
        fullText += `⏱ کاتی پێشنیارکراو: ${formatSuggestedMinutes(entry.allocatedSeconds)} (${entry.formattedDuration}) | پەنجەرەی کات: ${entry.startTime}–${entry.endTime}\n`;
      }
      fullText += `--------------------------------------------------\n`;
      fullText += `● خاڵەکانی سەر شاشە:\n`;
      (slide.points || []).forEach(p => {
        fullText += `   - ${p}\n`;
      });
      if (slide.sources && slide.sources.length > 0) {
        fullText += `\n📚 سەرچاوە زانستییەکان (کتێب / توێژینەوە / گۆڤار):\n`;
        slide.sources.forEach(src => {
          fullText += `   • ${src}\n`;
        });
      }
      fullText += `\n📝 تێبینییەکانی پێشکەشکار (Speaker Notes):\n`;
      fullText += `${slide.speakerNotes || ''}\n\n`;
      fullText += `👁️ پێشنیاری بینراو (Visual Suggestion):\n`;
      fullText += `${slide.visualSuggestion || ''}\n\n`;
    });

    if (schedule.entries.length > 0) {
      fullText += `\n${this.formatTimingScheduleText(schedule)}\n`;
    }

    const cachedQa = getCachedAudienceQa(presentation.id, this.currentUserId);
    const hasQaSlide = (presentation.slides || []).some(s => isAudienceQaPredictionSlide(s));
    if (cachedQa?.questions?.length && !hasQaSlide) {
      fullText += `\n${this.formatAudienceQaText({ ...cachedQa, questions: cachedQa.questions.slice(0, 5) })}\n`;
    }

    return fullText;
  }

  copyToClipboard(text: string): void {
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(text).catch(() => undefined);
  }

  formatTimingScheduleText(schedule: PresentationTimingSchedule): string {
    let out = `=== خشتەی کاتی پێشنیارکراو بۆ سلایدەکان ===\n`;
    out += `کۆی کاتی سیمینار: ${schedule.totalTargetMinutes} خولەک`;
    if (schedule.qaBufferMinutes > 0) {
      out += ` (کاتی قسەکردن: ${schedule.slideSpeakingMinutes} خولەک | کاتی پرسیار و وەڵام: ${schedule.qaBufferMinutes} خولەک)`;
    }
    out += `\n\n`;
    for (const entry of schedule.entries) {
      out += `سلایدی ${entry.slideNumber}: ${entry.title}\n`;
      out += `   • ماوەی پێشنیارکراو: ${formatSuggestedMinutes(entry.allocatedSeconds)} (${entry.formattedDuration}) | کاتی تێپەڕبوو: ${entry.startTime} – ${entry.endTime} | خێرایی: ${entry.pacing}\n`;
      if (entry.pointTimings && entry.pointTimings.length > 0) {
        const ptSummary = entry.pointTimings
          .map(pt => `خاڵی ${pt.index + 1}: ${pt.formattedDuration}`)
          .join(' · ');
        out += `   • دابەشکردنی کات بۆ هەر خاڵێک: ${ptSummary}\n`;
      }
      out += `   • ڕێنمایی: ${entry.pacingNote}\n`;
    }
    return out;
  }

  formatAudienceQaText(bundle: AudienceQaBundle): string {
    let out = `=== پرسیارە قورسەکانی بینەران و وەڵامە زانستییەکان ===\n`;
    if (bundle.preparationAdvice) {
      out += `ڕێنمایی ئامادەکاری: ${bundle.preparationAdvice}\n\n`;
    }
    bundle.questions.forEach((item, idx) => {
      out += `${idx + 1}. [${item.category}] ${item.question}\n`;
      if (item.relatedSlideNumber) {
        out += `   سلایدی پەیوەندیدار: ${item.relatedSlideNumber}\n`;
      }
      if (item.intent) {
        out += `   مەبەستی پرسیارکار: ${item.intent}\n`;
      }
      out += `   وەڵامی زانستی: ${item.scientificAnswer}\n`;
      if (item.evidenceTip) {
        out += `   خاڵی بەرگری و بەڵگە: ${item.evidenceTip}\n`;
      }
      out += `\n`;
    });
    return out;
  }

  /**
   * هەناردەکردنی وتەی پێشکەشکار بۆ DOCX؛ هەر سلایدێک لە لاپەڕەیەکی جیاواز.
   */
  exportSpeakerNotesToDocx(presentation: Presentation): Uint8Array {
    const bytes = buildPresenterScriptDocx(presentation);
    const filename = `${sanitizeExportFilename(presentation.title, 'presentation')}_وتەی_پێشکەشکار.docx`;
    downloadBlobFile(bytes, filename, presenterScriptDocxMimeType);
    return bytes;
  }

  exportPrepGuideToTextFile(
    presentation: Presentation,
    schedule: PresentationTimingSchedule,
    qaBundle?: AudienceQaBundle | null
  ): void {
    const title = presentation.title || 'presentation';
    let content = `===========================================================\n`;
    content += `   ڕێبەری ئامادەکاری پێشکەشکار: ${title}\n`;
    content += `===========================================================\n\n`;
    content += this.formatTimingScheduleText(schedule);
    if (qaBundle && qaBundle.questions.length > 0) {
      content += `\n-----------------------------------------------------------\n\n`;
      content += this.formatAudienceQaText(qaBundle);
    }

    downloadBlobFile('\ufeff' + content, `${sanitizeExportFilename(title, 'presentation')}_ڕێبەری_پێشکەشکار.txt`, 'text/plain;charset=utf-8');
  }
}

/**
 * فەنکشنی یاریدەدەری سەربەخۆ بۆ هاوئاهەنگی لەگەڵ جێبەجێکردنی پێشووی generatePPTXFile لە pptx-export.ts
 */
export async function generatePPTXFile(
  currentPresentation: Presentation,
  exportTheme: ExportTheme = 'professional',
  executiveSummary = '',
  getKurdishLevelName?: (level: string) => string
): Promise<void> {
  const modelService = new EditablePptxObjectModelService();
  const fidelityService = new PptxExportFidelityService();

  const presentationForExport = await embedLicensedImagesForExport(currentPresentation);
  const model = modelService.buildEditableModel(presentationForExport, {
    exportTheme,
    summary: executiveSummary,
    getKurdishLevelName
  });

  const validated = fidelityService.validateAndRepair(model);
  await modelService.generateAndDownloadFile(validated, currentPresentation.title);
}

/**
 * فەنکشنی یاریدەدەری سەربەخۆ بۆ دروستکردن و دابەزاندنی فایلی PDF (.pdf)
 */
export async function generatePDFFile(
  currentPresentation: Presentation,
  exportTheme: ExportTheme = 'professional',
  executiveSummary = '',
  getKurdishLevelName?: (level: string) => string
): Promise<void> {
  const modelService = new EditablePptxObjectModelService();
  const fidelityService = new PptxExportFidelityService();
  const pdfService = new PdfExportService();

  const presentationForExport = await embedLicensedImagesForExport(currentPresentation);
  const model = modelService.buildEditableModel(presentationForExport, {
    exportTheme,
    summary: executiveSummary,
    getKurdishLevelName
  });

  const validated = fidelityService.validateAndRepair(model);
  await pdfService.generateAndDownloadPdf(validated, currentPresentation.title);
}

