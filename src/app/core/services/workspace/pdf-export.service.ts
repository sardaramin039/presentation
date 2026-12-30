import { Injectable } from '@angular/core';
import { EditablePresentationModel, EditableSlideModel, EditablePptxObject } from './editable-pptx-object-model.service';
import { sanitizeExportFilename } from '../../utils/presentation-extras.util';

const IMAGE_LOAD_TIMEOUT_MS = 10_000;
const DOWNLOAD_URL_REVOKE_DELAY_MS = 1_000;

@Injectable({
  providedIn: 'root'
})
export class PdfExportService {
  private readonly canvasWidth = 1280;
  private readonly canvasHeight = 720;
  private readonly pdfPageWidthPt = 720;
  private readonly pdfPageHeightPt = 405;

  /**
   * دروستکردن و داگرتنی فایلی PDF (.pdf) لە مۆدێلی سلایدەکانەوە
   * بە پاراستنی تەواوی فۆنت و ڕێنووسی کوردی (RTL) و دیزاینی ١٦:٩
   */
  async generateAndDownloadPdf(
    model: EditablePresentationModel,
    presentationTitle?: string
  ): Promise<Uint8Array> {
    const slides = model.slides && model.slides.length > 0
      ? model.slides
      : [
          {
            slideNumber: 1,
            title: model.title || presentationTitle || 'پێشکەشکردنی ئەکادیمی',
            objects: [],
            speakerNotes: '',
            backgroundColorHex: '1E293B'
          }
        ];

    const slideJpegs: (Uint8Array | null)[] = [];
    for (const slide of slides) {
      const jpegBytes = await this.renderSlideToJpegBytes(slide);
      if (!jpegBytes) {
        // Never silently export a blank/partial PDF page when Canvas is unavailable
        // or a slide cannot be rendered. Keep the original presentation untouched.
        throw new Error(
          'PDF_EXPORT_RENDER_FAILED: سلایدی ' + slide.slideNumber +
          ' نەیتوانرا بۆ PDF وێنەبکرێت؛ هیچ فایلێکی PDF ـی ناقس دابەزێنرا.'
        );
      }
      slideJpegs.push(jpegBytes);
    }

    const title = presentationTitle || model.title || 'پێشکەشکردن';
    const pdfBytes = this.buildPdfBinary(slides, slideJpegs, title, model.topic);

    if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${sanitizeExportFilename(title, 'presentation')}_سەکۆ.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Revoking immediately can interrupt downloads in some browsers, especially on mobile.
      setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_REVOKE_DELAY_MS);
    }

    return pdfBytes;
  }

  /**
   * وێنەکێشانی سلاید لەسەر HTML5 Canvas بە کوالێتی HD بۆ پاراستنی پیتە کوردییەکان
   */
  private async renderSlideToJpegBytes(slide: EditableSlideModel): Promise<Uint8Array | null> {
    if (typeof document === 'undefined') {
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = this.canvasWidth;
    canvas.height = this.canvasHeight;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }

    if (!ctx) {
      return null;
    }

    // ١. ڕەنگی پاشبنەمای سلاید
    const bgHex = (slide.backgroundColorHex || 'F8FAFC').replace('#', '');
    ctx.fillStyle = `#${bgHex}`;
    ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);

    // ٢. وێنەکێشانی هەموو توخمەکانی ناو سلایدەکە
    for (const obj of slide.objects || []) {
      await this.drawSlideObject(ctx, obj);
    }

    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      const prefix = 'data:image/jpeg;base64,';
      if (!dataUrl || !dataUrl.startsWith(prefix)) {
        return null;
      }
      const base64 = dataUrl.slice(prefix.length);
      return this.base64ToUint8Array(base64);
    } catch {
      return null;
    }
  }

  private async drawSlideObject(ctx: CanvasRenderingContext2D, obj: EditablePptxObject): Promise<void> {
    const p = obj.properties;
    const x = (p.xPct / 100) * this.canvasWidth;
    const y = (p.yPct / 100) * this.canvasHeight;
    const w = (p.wPct / 100) * this.canvasWidth;
    const h = (p.hPct / 100) * this.canvasHeight;

    if (obj.type === 'shape') {
      ctx.save();
      ctx.fillStyle = `#${(p.fillHex || '4F46E5').replace('#', '')}`;
      if (p.shapeType === 'roundRect') {
        this.drawRoundedRect(ctx, x, y, w, h, 14);
        ctx.fill();
        if (p.borderHex) {
          ctx.strokeStyle = `#${p.borderHex.replace('#', '')}`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else {
        ctx.fillRect(x, y, w, h);
        if (p.borderHex) {
          ctx.strokeStyle = `#${p.borderHex.replace('#', '')}`;
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, w, h);
        }
      }
      ctx.restore();
      return;
    }

    if (obj.type === 'image' && p.base64Image) {
      await this.drawBase64Image(ctx, p.base64Image, x, y, w, h);
      return;
    }

    if (obj.type === 'table' && p.headers && p.rows) {
      this.drawTable(ctx, p.headers, p.rows, x, y, w, h);
      return;
    }

    if (obj.type === 'chart' && p.series && p.labels) {
      this.drawChart(ctx, p.labels, p.series, x, y, w, h);
      return;
    }

    if ((obj.type === 'text' || obj.type === 'citation') && p.text) {
      ctx.save();
      const fontPt = p.fontPt || 14;
      const fontPx = Math.round(fontPt * 1.45);
      const fontWeight = p.bold ? 'bold' : 'normal';
      const fontFamily = `${p.fontFace || 'Calibri'}, Tahoma, Arial, sans-serif`;
      ctx.font = `${fontWeight} ${fontPx}px ${fontFamily}`;
      ctx.fillStyle = `#${(p.colorHex || '0F172A').replace('#', '')}`;
      ctx.textBaseline = 'top';

      const isRtl = p.rtl !== false;
      ctx.direction = isRtl ? 'rtl' : 'ltr';

      const align = p.align || (isRtl ? 'right' : 'left');
      let anchorX = x;
      if (align === 'right') {
        ctx.textAlign = 'right';
        anchorX = x + w;
      } else if (align === 'center') {
        ctx.textAlign = 'center';
        anchorX = x + w / 2;
      } else {
        ctx.textAlign = 'left';
        anchorX = x;
      }

      const lineHeight = p.lineSpacing ? Math.round(p.lineSpacing * 1.55) : Math.round(fontPx * 1.45);
      const lines = this.wrapTextLines(ctx, p.text, w);

      let currentY = y;
      for (const line of lines) {
        if (currentY + fontPx > y + h + lineHeight) {
          break;
        }
        ctx.fillText(line, anchorX, currentY);
        currentY += lineHeight;
      }
      ctx.restore();
    }
  }

  private wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
    const paragraphs = text.split('\n');
    const wrapped: string[] = [];

    for (const para of paragraphs) {
      if (!para.trim()) {
        wrapped.push('');
        continue;
      }
      const words = para.split(/\s+/);
      let currentLine = '';

      for (const word of words) {
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        const measured = ctx.measureText ? ctx.measureText(testLine).width : testLine.length * 10;
        if (measured > maxWidth && currentLine) {
          wrapped.push(currentLine);
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }
      if (currentLine) {
        wrapped.push(currentLine);
      }
    }

    return wrapped;
  }

  private drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  private drawBase64Image(
    ctx: CanvasRenderingContext2D,
    base64Data: string,
    x: number,
    y: number,
    w: number,
    h: number
  ): Promise<void> {
    if (typeof Image === 'undefined') {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const img = new Image();
      let settled = false;
      const timeout = setTimeout(() => {
        settled = true;
        resolve();
      }, IMAGE_LOAD_TIMEOUT_MS);

      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve();
      };
      img.onload = () => {
        if (settled) return;
        try {
          ctx.drawImage(img, x, y, w, h);
        } catch {
          // Ignore image drawing errors without failing the whole PDF export.
        }
        finish();
      };
      img.onerror = finish;
      img.src = base64Data.startsWith('data:') ? base64Data : `data:image/jpeg;base64,${base64Data}`;
    });
  }

  private drawTable(
    ctx: CanvasRenderingContext2D,
    headers: string[],
    rows: (string | number)[][],
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    ctx.save();
    const totalRows = rows.length + 1;
    const colCount = Math.max(1, headers.length);
    const colW = w / colCount;
    const rowH = Math.min(48, Math.max(30, h / Math.max(1, totalRows)));

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Header Row
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(x, y, w, rowH);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 14px Tahoma, Arial, sans-serif';
    headers.forEach((header, cIdx) => {
      ctx.fillText(String(header), x + cIdx * colW + colW / 2, y + rowH / 2, colW - 10);
    });

    // Data Rows
    ctx.font = '13px Tahoma, Arial, sans-serif';
    rows.forEach((row, rIdx) => {
      const rowY = y + (rIdx + 1) * rowH;
      ctx.fillStyle = rIdx % 2 === 0 ? '#FFFFFF' : '#F1F5F9';
      ctx.fillRect(x, rowY, w, rowH);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, rowY, w, rowH);
      ctx.fillStyle = '#1E293B';
      row.forEach((cell, cIdx) => {
        if (cIdx < colCount) {
          ctx.fillText(String(cell ?? ''), x + cIdx * colW + colW / 2, rowY + rowH / 2, Math.max(10, colW - 10));
        }
      });
    });
    ctx.restore();
  }

  private drawChart(
    ctx: CanvasRenderingContext2D,
    labels: string[],
    series: { name: string; values: number[] }[],
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#CBD5E1';
    ctx.strokeRect(x, y, w, h);

    const values = series[0]?.values || [];
    const maxVal = Math.max(1, ...values.map(v => Math.max(0, Number(v) || 0)));
    const count = Math.max(1, labels.length);
    const barSlot = (w - 40) / count;
    const barWidth = Math.max(12, barSlot * 0.6);

    values.forEach((val, idx) => {
      if (idx >= count) return;
      const ratio = Math.max(0, Number(val) || 0) / maxVal;
      const barH = Math.max(4, ratio * (h - 60));
      const barX = x + 20 + idx * barSlot + (barSlot - barWidth) / 2;
      const barY = y + h - 35 - barH;
      ctx.fillStyle = '#4F46E5';
      ctx.fillRect(barX, barY, barWidth, barH);
    });
    ctx.restore();
  }

  /**
   * پێکهێنانی فایلی باینەری ستانداردی PDF 1.4 بە قەبارەی پانۆرامای ١٦:٩
   */
  private buildPdfBinary(
    slides: EditableSlideModel[],
    slideJpegs: (Uint8Array | null)[],
    title: string,
    topic?: string
  ): Uint8Array {
    const encoder = new TextEncoder();
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [0]; // Object 0 is at offset 0
    let currentLength = 0;

    const pushBytes = (bytes: Uint8Array): void => {
      chunks.push(bytes);
      currentLength += bytes.length;
    };

    const pushText = (str: string): void => {
      pushBytes(encoder.encode(str));
    };

    // PDF Header
    pushText('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

    // Object 1: Catalog
    offsets[1] = currentLength;
    pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    // Object 3: Fallback Font for non-canvas environments
    const fontObjId = 3;
    // Object 4: Info Metadata
    const infoObjId = 4;

    const pageObjIds: number[] = [];
    let nextObjId = 5;

    const slideDescriptors = slides.map((slide, idx) => {
      const pageObjId = nextObjId++;
      const contentObjId = nextObjId++;
      const jpegBytes = slideJpegs[idx];
      const imageObjId = jpegBytes ? nextObjId++ : null;
      pageObjIds.push(pageObjId);
      return { slide, pageObjId, contentObjId, imageObjId, jpegBytes };
    });

    // Object 2: Pages Root
    offsets[2] = currentLength;
    const kidsRefs = pageObjIds.map(id => `${id} 0 R`).join(' ');
    pushText(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${pageObjIds.length} >>\nendobj\n`);

    // Object 3: Standard Font
    offsets[fontObjId] = currentLength;
    pushText(`${fontObjId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);

    // Object 4: Document Info
    offsets[infoObjId] = currentLength;
    const safeTitle = this.escapePdfString(title);
    const safeSubject = this.escapePdfString(topic || title);
    pushText(
      `${infoObjId} 0 obj\n<< /Title (${safeTitle}) /Subject (${safeSubject}) /Creator (Aso Academic Presentation Engine) /Producer (Aso PDF Exporter) >>\nendobj\n`
    );

    // Slide Pages, Content Streams, and Image XObjects
    for (const desc of slideDescriptors) {
      const { slide, pageObjId, contentObjId, imageObjId, jpegBytes } = desc;

      if (jpegBytes && imageObjId !== null) {
        // Page Object referencing Image XObject
        offsets[pageObjId] = currentLength;
        pushText(
          `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pdfPageWidthPt} ${this.pdfPageHeightPt}] /Resources << /XObject << /Im0 ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
        );

        // Content Stream drawing full-page 16:9 slide image
        const streamCmd = `q\n${this.pdfPageWidthPt} 0 0 ${this.pdfPageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
        const streamBytes = encoder.encode(streamCmd);
        offsets[contentObjId] = currentLength;
        pushText(`${contentObjId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
        pushBytes(streamBytes);
        pushText('\nendstream\nendobj\n');

        // Image XObject with raw JPEG bytes (/DCTDecode)
        offsets[imageObjId] = currentLength;
        pushText(
          `${imageObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${this.canvasWidth} /Height ${this.canvasHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
        );
        pushBytes(jpegBytes);
        pushText('\nendstream\nendobj\n');
      } else {
        // Vector Fallback Page (e.g. headless test environments)
        offsets[pageObjId] = currentLength;
        pushText(
          `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pdfPageWidthPt} ${this.pdfPageHeightPt}] /Resources << /Font << /F1 ${fontObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
        );

        const rgb = this.hexToPdfRgb(slide.backgroundColorHex || 'F8FAFC');
        const safeSlideLabel = this.escapePdfString(`Slide ${slide.slideNumber}`);
        const fallbackStream = [
          'q',
          `${rgb} rg`,
          `0 0 ${this.pdfPageWidthPt} ${this.pdfPageHeightPt} re f`,
          '0.31 0.27 0.90 rg',
          `36 330 ${this.pdfPageWidthPt - 72} 3 re f`,
          'BT',
          '/F1 18 Tf',
          '0.15 0.20 0.30 rg',
          `36 355 Td (${safeSlideLabel}) Tj`,
          'ET',
          'Q\n'
        ].join('\n');
        const streamBytes = encoder.encode(fallbackStream);

        offsets[contentObjId] = currentLength;
        pushText(`${contentObjId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
        pushBytes(streamBytes);
        pushText('\nendstream\nendobj\n');
      }
    }

    // Cross-Reference Table (xref)
    const xrefOffset = currentLength;
    const totalObjects = nextObjId;
    pushText(`xref\n0 ${totalObjects}\n`);
    pushText('0000000000 65535 f \n');
    for (let i = 1; i < totalObjects; i++) {
      const offsetStr = String(offsets[i] || 0).padStart(10, '0');
      pushText(`${offsetStr} 00000 n \n`);
    }

    // Trailer
    pushText(
      `trailer\n<< /Size ${totalObjects} /Root 1 0 R /Info ${infoObjId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    );

    // Combine all chunks into a single Uint8Array
    const result = new Uint8Array(currentLength);
    let pos = 0;
    for (const chunk of chunks) {
      result.set(chunk, pos);
      pos += chunk.length;
    }
    return result;
  }

  private escapePdfString(input: string): string {
    return (input || '')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/[^\x20-\x7E]/g, '?');
  }

  private hexToPdfRgb(hex: string): string {
    let clean = (hex || 'F8FAFC').replace(/[^0-9A-Fa-f]/g, '');
    if (clean.length === 3) {
      clean = clean.split('').map(c => c + c).join('');
    }
    if (clean.length !== 6) {
      return '0.97 0.98 0.99';
    }
    const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(2);
    const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(2);
    const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(2);
    return `${r} ${g} ${b}`;
  }

  private base64ToUint8Array(base64: string): Uint8Array {
    if (typeof atob === 'function' && base64) {
      try {
        const binaryString = atob(base64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        return bytes;
      } catch {
        return new Uint8Array(0);
      }
    }
    return new Uint8Array(0);
  }
}
