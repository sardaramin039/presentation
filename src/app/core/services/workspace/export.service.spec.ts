import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ExportService } from './export.service';
import { Presentation } from '../../models/presentation.model';
import { EditablePptxObjectModelService } from './editable-pptx-object-model.service';
import { PdfExportService } from './pdf-export.service';
import { PptxExportFidelityService } from './pptx-export-fidelity.service';

describe('ExportService', () => {
  let service: ExportService;

  const mockPptxModelService = {
    buildEditableModel: vi.fn().mockReturnValue({ slides: [] }),
    generateAndDownloadFile: vi.fn().mockResolvedValue(undefined)
  };

  const mockFidelityService = {
    validateAndRepair: vi.fn().mockImplementation((model) => model)
  };

  const mockPdfExportService = {
    generateAndDownloadPdf: vi.fn().mockResolvedValue(new Uint8Array())
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        ExportService,
        { provide: EditablePptxObjectModelService, useValue: mockPptxModelService },
        { provide: PptxExportFidelityService, useValue: mockFidelityService },
        { provide: PdfExportService, useValue: mockPdfExportService }
      ]
    });

    service = TestBed.inject(ExportService);
  });

  it('پێویستە پێش دابەزاندنی فایلی PPTX پشکنینی Fidelity ئەنجام بدات', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dummyPresentation: any = { id: 'p1', title: 'Academic Seminar', slides: [] };

    await service.exportToPptx(dummyPresentation);

    expect(mockPptxModelService.buildEditableModel).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', title: 'Academic Seminar', slides: [] }), {
      exportTheme: 'professional', summary: '', getKurdishLevelName: undefined, userId: null
    });
    expect(mockFidelityService.validateAndRepair).toHaveBeenCalled();
    expect(mockPptxModelService.generateAndDownloadFile).toHaveBeenCalled();
    expect(service.isExporting()).toBe(false);
  });

  it('پێویستە پێش دابەزاندنی فایلی PDF پشکنینی Fidelity ئەنجام بدات و فایلەکە دروست بکات', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dummyPresentation: any = { id: 'p2', title: 'Kurdish Research PDF', slides: [] };

    await service.exportToPdf(dummyPresentation);

    expect(mockPptxModelService.buildEditableModel).toHaveBeenCalledWith(expect.objectContaining({ id: 'p2', title: 'Kurdish Research PDF', slides: [] }), {
      exportTheme: 'professional', summary: '', getKurdishLevelName: undefined, userId: null
    });
    expect(mockFidelityService.validateAndRepair).toHaveBeenCalled();
    expect(mockPdfExportService.generateAndDownloadPdf).toHaveBeenCalledWith(
      expect.anything(),
      'Kurdish Research PDF'
    );
    expect(service.isExporting()).toBe(false);
  });

  it('waits for a delayed embedded image before finishing PDF slide rendering', async () => {
    vi.useFakeTimers();

    class DelayedImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        setTimeout(() => this.onload?.(), 750);
      }
    }

    vi.stubGlobal('Image', DelayedImage);

    try {
      const pdfService = new PdfExportService();
      const drawImage = vi.fn();
      const context = { drawImage } as unknown as CanvasRenderingContext2D;
      const drawBase64Image = (pdfService as unknown as {
        drawBase64Image: (
          context: CanvasRenderingContext2D,
          data: string,
          x: number,
          y: number,
          width: number,
          height: number
        ) => Promise<void>
      }).drawBase64Image.bind(pdfService);

      let settled = false;
      const pending = drawBase64Image(context, 'data:image/png;base64,dGVzdA==', 0, 0, 100, 100)
        .then(() => { settled = true; });

      await vi.advanceTimersByTimeAsync(500);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(250);
      await pending;
      expect(drawImage).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('creates a DOCX presenter script export from the active slide notes', () => {
    const presentation: Presentation = {
      id: 'speaker-docx',
      title: 'Academic Seminar',
      topic: 'Academic presenter script export',
      academicLevel: 'postgrad',
      createdAt: '2026-12-30T00:00:00.000Z',
      slides: [{
        slideNumber: 1,
        title: 'Research background',
        points: ['First point', 'Second point'],
        speakerNotes: 'A complete presenter script for the first slide.',
        visualSuggestion: ''
      }]
    };

    const bytes = service.exportSpeakerNotesToDocx(presentation);

    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.length).toBeGreaterThan(300);
  });

  it('should enforce single-lock isExporting() and prevent duplicate concurrent PPTX or PDF downloads', async () => {
    let resolvePptx!: () => void;
    mockPptxModelService.generateAndDownloadFile.mockImplementationOnce(
      () => new Promise<void>(resolve => { resolvePptx = resolve; })
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pres: any = { id: 'p3', title: 'Concurrent Test', slides: [] };

    const firstExport = service.exportToPptx(pres);
    expect(service.isExporting()).toBe(true);

    // Concurrent calls while locked must be ignored immediately
    await service.exportToPptx(pres);
    await service.exportToPdf(pres);

    expect(mockPptxModelService.generateAndDownloadFile).toHaveBeenCalledTimes(1);
    expect(mockPdfExportService.generateAndDownloadPdf).not.toHaveBeenCalled();

    resolvePptx();
    await firstExport;
    expect(service.isExporting()).toBe(false);

    // Subsequent PDF export works cleanly once unlocked and resets isExporting on error
    mockPdfExportService.generateAndDownloadPdf.mockRejectedValueOnce(new Error('disk error'));
    await expect(service.exportToPdf(pres)).rejects.toThrow('disk error');
    expect(service.isExporting()).toBe(false);
  });
});
