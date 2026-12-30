import { describe, expect, it } from 'vitest';
import { PptxExportFidelityService } from './pptx-export-fidelity.service';
import { EditablePresentationModel } from './editable-pptx-object-model.service';

function makeModel(fontFace?: string, rtl = false, text = 'سڵاو، ئەمە تاقیکردنەوەیە'): EditablePresentationModel {
  return {
    title: 'تاقیکردنەوەی RTL',
    slides: [{
      slideNumber: 1,
      title: 'سلایدی یەکەم',
      speakerNotes: '',
      objects: [{
        id: 'text-1',
        type: 'text',
        isNativeEditable: true,
        properties: {
          xPct: 5,
          yPct: 5,
          wPct: 90,
          hPct: 20,
          text,
          fontFace,
          rtl
        }
      }]
    }]
  };
}

describe('PptxExportFidelityService', () => {
  const service = new PptxExportFidelityService();

  it('preserves Noto Sans Arabic and Vazirmatn fonts for Kurdish/Arabic text', () => {
    const noto = service.validateAndRepair(makeModel('Noto Sans Arabic'));
    const vazirmatn = service.validateAndRepair(makeModel('Vazirmatn'));

    expect(noto.slides[0].objects[0].properties.fontFace).toBe('Noto Sans Arabic');
    expect(vazirmatn.slides[0].objects[0].properties.fontFace).toBe('Vazirmatn');
  });

  it('uses Noto Sans Arabic instead of silently falling back to Calibri', () => {
    const repaired = service.validateAndRepair(makeModel('Unsupported Arabic Font'));
    expect(repaired.slides[0].objects[0].properties.fontFace).toBe('Noto Sans Arabic');
  });

  it('keeps English-only text left-to-right even in an RTL-first presentation', () => {
    const repaired = service.validateAndRepair(makeModel('Noto Sans Arabic', true, 'An English-only paragraph'));
    expect(repaired.slides[0].objects[0].properties.rtl).toBe(false);
  });

  it('marks Arabic-script text as right-to-left while retaining mixed-script text', () => {
    const repaired = service.validateAndRepair(makeModel('Noto Sans Arabic', false, 'Kurdish کوردی and English'));
    expect(repaired.slides[0].objects[0].properties.rtl).toBe(true);
    expect(repaired.slides[0].objects[0].properties.text).toBe('Kurdish کوردی and English');
  });
});
