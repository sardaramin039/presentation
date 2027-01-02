import { Injectable, inject, signal } from '@angular/core';
import { Presentation } from '../models/presentation.model';
import { SlideSnapshotService } from './slide-snapshot.service';
import { sanitizeExportFilename } from '../utils/presentation-extras.util';

@Injectable({ providedIn: 'root' })
export class SlideSnapshotExportService {
  private readonly snapshots = inject(SlideSnapshotService);
  readonly isExporting = signal(false);
  readonly warning = signal('');

  async exportRasterPptx(presentation: Presentation): Promise<void> {
    if (this.isExporting() || !presentation.slides.length) return;
    this.isExporting.set(true);
    this.warning.set('');
    try {
      const result = await this.snapshots.captureFullSlides();
      if (result.images.size !== presentation.slides.length) {
        const missing = presentation.slides.length - result.images.size;
        throw new Error(`وێنەی ${missing} سلاید نەگیرا؛ تکایە هەر سلایدێک لە دەستکاریدا پشکنە.`);
      }

      const { default: PptxGenJS } = await import('pptxgenjs');
      const pptx = new PptxGenJS();
      pptx.layout = 'LAYOUT_WIDE';
      pptx.rtlMode = true;
      pptx.title = presentation.title;
      pptx.subject = presentation.topic;
      pptx.author = 'Aso Presentation Studio';
      pptx.theme = { headFontFace: 'Noto Sans Arabic', bodyFontFace: 'Noto Sans Arabic' };

      presentation.slides.forEach((slideModel, index) => {
        const slide = pptx.addSlide();
        slide.background = { color: 'FFFFFF' };
        const image = result.images.get(index);
        if (image) slide.addImage({ data: image, x: 0, y: 0, w: 13.333, h: 7.5 });
        if (slideModel.speakerNotes?.trim()) slide.addNotes(slideModel.speakerNotes);
      });

      const filename = sanitizeExportFilename(presentation.title, 'presentation') + '_پارێزراوی_ڕووکار.pptx';
      await pptx.writeFile({ fileName: filename });
      if (result.warnings.length) this.warning.set(result.warnings.map(item => item.message).join(' '));
    } catch (error: unknown) {
      this.warning.set(error instanceof Error
        ? error.message
        : 'هەناردەکردنی وێنەیی سەرکەوتوو نەبوو. هەناردەی دەستکاریکراو هێشتا بەردەستە.');
      throw error;
    } finally {
      this.isExporting.set(false);
    }
  }
}
