import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ExportService } from './export.service';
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
