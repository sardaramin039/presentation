import { afterEach, describe, expect, it, vi } from 'vitest';
import { PdfExportService } from './pdf-export.service';

describe('PdfExportService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fails safely instead of downloading a blank PDF when Canvas is unavailable', async () => {
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: vi.fn(() => null)
      }))
    });

    const service = new PdfExportService();
    const model = {
      title: 'تاقیکردنەوەی PDF',
      topic: 'Canvas fallback',
      slides: [{
        slideNumber: 1,
        title: 'سلایدی تاقیکردنەوە',
        objects: [],
        speakerNotes: 'وتەی پێشکەشکار',
        backgroundColorHex: 'FFFFFF'
      }]
    };

    await expect(
      service.generateAndDownloadPdf(model as never, 'تاقیکردنەوەی PDF')
    ).rejects.toThrow('PDF_EXPORT_RENDER_FAILED');
  });
});
