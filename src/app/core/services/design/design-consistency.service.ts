import { Injectable } from '@angular/core';
import {
  Slide,
  SlideDesignSpec,
  DesignFinding
} from '../../models/presentation.model';
import {
  SlideDesignSpec as ExportSlideDesignSpec,
  ThemeSpec,
  DesignFinding as ExportDesignFinding
} from '../../models/slide-design.model';

@Injectable({
  providedIn: 'root'
})
export class DesignConsistencyService {
  /**
   * Evaluates overall design consistency across all slides in a presentation.
   */
  evaluateConsistency(slides: SlideDesignSpec[]): {
    consistencyScore: number;
    findings: DesignFinding[];
  } {
    const findings: DesignFinding[] = [];
    if (slides.length <= 1) {
      return { consistencyScore: 100, findings: [] };
    }

    const firstSlide = slides[0];
    const targetLanguage = firstSlide.typography.language;
    const targetDirection = firstSlide.typography.direction;
    const targetTheme = firstSlide.colorPalette.theme;
    const targetTitleFont = firstSlide.typography.slideTitle.fontFamily;

    let mismatchCount = 0;

    slides.forEach((slide) => {
      if (slide.colorPalette.theme !== targetTheme) {
        mismatchCount++;
        findings.push({
          id: `inconsistent_theme_${slide.slideNumber}`,
          slideNumber: slide.slideNumber,
          category: 'consistency',
          severity: 'major',
          message: `تیمی ڕەنگی سڵایدی ${slide.slideNumber} (${slide.colorPalette.theme}) جیاوازە لە سڵایدی سەرەتا (${targetTheme}).`,
          location: 'پالێتی ڕەنگەکان',
          rationale: 'تێکچوونی تیمی ڕەنگەکان لە ناو یەک پڕێزەنتەیشن ڕێکپۆشی کەم دەکاتەوە.',
          recommendation: 'تیمی ڕەنگەکان بۆ هەموو سڵایدەکان یەکخستن بکە.'
        });
      }

      if (slide.typography.slideTitle.fontFamily !== targetTitleFont) {
        mismatchCount++;
        findings.push({
          id: `inconsistent_font_${slide.slideNumber}`,
          slideNumber: slide.slideNumber,
          category: 'consistency',
          severity: 'moderate',
          message: `فۆنتی سەردێڕی سڵایدی ${slide.slideNumber} لەگەڵ سڵایدەکانی تر یەکناگرێتەوە.`,
          location: 'تایپۆگرافی سەردێڕ',
          rationale: 'بەکارهێنانی فۆنتی جیاواز تێکچوونی تایپۆگرافی دروست دەکات.',
          recommendation: `فۆنتی سەردێڕەکان بکە بە ${targetTitleFont}.`
        });
      }

      if (slide.typography.direction !== targetDirection || slide.typography.language !== targetLanguage) {
        mismatchCount++;
        findings.push({
          id: `inconsistent_dir_${slide.slideNumber}`,
          slideNumber: slide.slideNumber,
          category: 'alignment',
          severity: 'critical',
          message: `ئاراستەی دەقی سڵایدی ${slide.slideNumber} (${slide.typography.direction}) لەگەڵ زمانی گشتی (${targetLanguage}) ناگونجێت.`,
          location: 'ئاراستەی دەق (RTL/LTR)',
          rationale: 'ئاراستەی هەڵەی دەق خوێندنەوە تێکدەدات.',
          recommendation: 'ئاراستەی دەق لەگەڵ زمانی دیاریکراو ڕێکبخەرەوە.'
        });
      }
    });

    const penalty = Math.min(60, mismatchCount * 15);
    return {
      consistencyScore: 100 - penalty,
      findings
    };
  }

  /**
   * Enforces global design system consistency across export slide design specs.
   */
  normalizePresentationDesign(slides: ExportSlideDesignSpec[], globalTheme: ThemeSpec): {
    slides: ExportSlideDesignSpec[];
    consistencyScore: number;
    findings: ExportDesignFinding[];
  } {
    const findings: ExportDesignFinding[] = [];
    let mismatchedThemes = 0;

    const updatedSlides = slides.map(slide => {
      if (slide.theme.id !== globalTheme.id) {
        mismatchedThemes++;
        slide.theme = globalTheme;
      }

      slide.typography.titleFont = globalTheme.fontFamilyTitle;
      slide.typography.bodyFont = globalTheme.fontFamilyBody;

      const hasFootnote = slide.elements.some(e => e.kind === 'text' && e.data.type === 'caption');
      if (!hasFootnote) {
        slide.elements.push({
          kind: 'text',
          data: {
            id: `page_num_${slide.slideNumber}`,
            type: 'caption',
            text: `${slide.slideNumber} / ${slides.length}`,
            direction: 'ltr',
            fontPt: 9,
            fontWeight: 'normal',
            colorHex: globalTheme.mutedTextColor.hex,
            align: 'left',
            bounds: { xPct: 5, yPct: 92, wPct: 15, hPct: 4 }
          }
        });
      }

      return slide;
    });

    if (mismatchedThemes > 0) {
      findings.push({
        id: 'consist_theme_mismatch',
        severity: 'info',
        category: 'consistency',
        message: `${mismatchedThemes} سلاید کە خاوەنی تیمی نایەکسان بوون بۆ ڕێکخستنی جێگیر گۆڕدران.`,
        slideNumber: 0,
        autoRepaired: true
      });
    }

    return {
      slides: updatedSlides,
      consistencyScore: Math.max(0, 100 - mismatchedThemes * 10),
      findings
    };
  }

  /**
   * Enforces sequential numbering, transition uniformity, and point alignment on live slides.
   */
  enforceDeckConsistency(slides: Slide[]): Slide[] {
    const baseTransition = slides[0]?.visualData?.transition || 'fade';
    return slides.map((slide, idx) => {
      const points = Array.isArray(slide.points) ? slide.points : [];
      return {
        ...slide,
        slideNumber: idx + 1,
        points,
        bulletPoints: points,
        visualData: {
          ...slide.visualData,
          layout: slide.visualData?.layout || 'bento-grid',
          transition: slide.visualData?.transition || baseTransition
        }
      };
    });
  }
}
