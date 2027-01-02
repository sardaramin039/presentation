import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class QrCodeService {
  async renderToCanvas(canvas: HTMLCanvasElement, value: string, scale = 2): Promise<void> {
    const clean = value.trim();
    if (!clean) throw new Error('بەستەر یان دەقی QR بنووسە.');
    if (clean.length > 2000) throw new Error('دەقی QR زۆر درێژە؛ تکایە کورتتری بکەرەوە.');
    const qr = await import('qrcode');
    const width = Math.max(256, Math.min(1024, Math.round(256 * Math.max(1, Math.min(4, scale)))));
    await qr.default.toCanvas(canvas, clean, {
      width,
      margin: 2,
      errorCorrectionLevel: 'Q',
      color: { dark: '#111827', light: '#FFFFFF' }
    });
  }

  async toPngDataUrl(value: string, scale = 2): Promise<string> {
    const canvas = document.createElement('canvas');
    await this.renderToCanvas(canvas, value, scale);
    return canvas.toDataURL('image/png');
  }
}
