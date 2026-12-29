import { Injectable } from '@angular/core';
import {
  Slide,
  SlidePlan,
  DesignFinding,
  VisualElement
} from '../../models/presentation.model';

export interface CognitiveLoadAnalysis {
  slideNumber: number;
  wordCount: number;
  bulletCount: number;
  visualElementCount: number;
  status: 'balanced' | 'overloaded' | 'underutilized';
  reasons: string[];
  recommendations: string[];
}

export interface DensityEvaluationResult {
  densityScore: number; // 0..100
  status: 'optimal' | 'spacious' | 'overloaded';
  warningMessage?: string;
  wordCount: number;
  bulletCount: number;
}

@Injectable({
  providedIn: 'root'
})
export class InformationDensityService {
  /**
   * Analyzes slide text and element density without deleting content.
   */
  analyzeDensity(slide: SlidePlan): {
    densityStatus: 'optimal' | 'spacious' | 'overloaded';
    findings: DesignFinding[];
  } {
    const findings: DesignFinding[] = [];
    const totalWords = slide.contentPlan.blocks.reduce((sum, b) => sum + b.text.split(/\s+/).length, 0);
    const bulletCount = slide.contentPlan.blocks.filter(b => b.type === 'bullet').length;
    const citationCount = slide.citationMaps.length;
    const evidenceCount = slide.evidenceMaps.length;

    let isOverloaded = false;

    if (totalWords > 180) {
      isOverloaded = true;
      findings.push({
        id: `density_words_${slide.slideNumber}`,
        slideNumber: slide.slideNumber,
        category: 'density',
        severity: 'major',
        message: `سڵایدی ${slide.slideNumber} زیاتر لە ۱۸۰ وشەی تێدایە (${totalWords} وشە).`,
        location: 'سەردێر و جەستەی سڵاید',
        rationale: 'ڕێژەی بەرزی وشەکان دەبێتە هۆی شڵەژانی بینراو و کەمبوونەوەی سەرنجی بینەر.',
        recommendation: 'ناوەڕۆک بە شێوەی کارتی جیاواز یاخود ناوەڕۆکی کورتکراوە ڕێکبخەرەوە.'
      });
    }

    if (bulletCount > 6) {
      isOverloaded = true;
      findings.push({
        id: `density_bullets_${slide.slideNumber}`,
        slideNumber: slide.slideNumber,
        category: 'density',
        severity: 'moderate',
        message: `سڵایدی ${slide.slideNumber} زیاتر لە ٦ خاڵی خستۆتەڕوو (${bulletCount} خاڵ).`,
        location: 'لیستی خاڵبەندی',
        rationale: 'خاڵی زۆر بینەر ماندوو دەکات.',
        recommendation: 'خاڵەکان بۆ ۲ یان ۳ گرووپی سەرەکی دابەش بپۆلێنە.'
      });
    }

    if (citationCount > 4) {
      findings.push({
        id: `density_citations_${slide.slideNumber}`,
        slideNumber: slide.slideNumber,
        category: 'citation_visibility',
        severity: 'minor',
        message: `سڵایدی ${slide.slideNumber} ژمارەیەکی زۆری ژێدەرەکان تێدا تۆمارکراوە (${citationCount} ژێدەر).`,
        location: 'بەشی ژێدەرەکان',
        rationale: 'پەیوەندی ژێدەرەکان لە ژێرەوە دەبێتە هۆی کەمبوونەوەی شوێنی سپی (Whitespace).',
        recommendation: 'تەنها ژێدەرە سەرەکییەکان لەسەر سڵاید بهێڵەرەوە و باقیاکەی بگوێزەرەوە بۆ سەرچاوەکان.'
      });
    }

    let status: 'optimal' | 'spacious' | 'overloaded' = 'optimal';
    if (isOverloaded) {
      status = 'overloaded';
    } else if (totalWords < 40 && bulletCount <= 2 && evidenceCount <= 1) {
      status = 'spacious';
    }

    return {
      densityStatus: status,
      findings
    };
  }

  /**
   * Evaluates cognitive load, text density, and visual density for a slide.
   */
  analyzeCognitiveLoad(slide: SlidePlan, visualElements: VisualElement[] = []): CognitiveLoadAnalysis {
    const textContent = (
      slide.title +
      ' ' +
      (slide.contentPlan?.explanation || '') +
      ' ' +
      slide.contentPlan?.blocks.map(b => b.text).join(' ')
    );

    const words = textContent.trim().split(/\s+/).filter(w => w.length > 0);
    const wordCount = words.length;
    const bulletCount = slide.contentPlan?.blocks.filter(b => b.type === 'bullet').length || 0;
    const visualElementCount = visualElements.length;

    const reasons: string[] = [];
    const recommendations: string[] = [];
    let status: CognitiveLoadAnalysis['status'] = 'balanced';

    if (wordCount > 130) {
      status = 'overloaded';
      reasons.push(`ژمارەی وشەکان (${wordCount}) زۆر بەرزە بۆ یەک سلاید (مەکسیمەم 120)`);
      recommendations.push('کەمکردنەوەی درێژدادی دەق و زەقکردنەوەی خاڵە جەوهەرییەکان');
    }

    if (bulletCount > 6) {
      status = 'overloaded';
      reasons.push(`ژمارەی خاڵەکان (${bulletCount}) لە سنووری دیاریکراوی ٦ لایداوە`);
      recommendations.push('دابەشکردنی خاڵەکان بۆ دوو سلاید یان بەکار هێنانی ماتریس');
    }

    if (visualElementCount > 2) {
      status = 'overloaded';
      reasons.push('زیاتر لە ٢ توخمی بینراو بەکارهاتووە کە دەبێتە هۆی شڵەژانی سەرنجی بینەر');
      recommendations.push('هەڵبژاردنی تەنها یەک توخمی بینراوی سەرەکی');
    }

    if (wordCount < 15 && visualElementCount === 0 && slide.slideType !== 'title' && slide.slideType !== 'agenda') {
      status = 'underutilized';
      reasons.push('ناوەڕۆکی سلایدەکە زۆر کەمە و رووبەری بەتاڵ بەهەدەردراوە');
      recommendations.push('زیادکردنی بەڵگەی پشتیوان یان ئارگومێنتی ئەکادیمی');
    }

    return {
      slideNumber: slide.slideNumber,
      wordCount,
      bulletCount,
      visualElementCount,
      status,
      reasons,
      recommendations
    };
  }

  /**
   * Evaluates slide information density based on academic level and presentation duration.
   * NEVER deletes user/academic content automatically when overloaded.
   */
  evaluateDensity(
    slide: SlidePlan,
    academicLevel = 'bachelor',
    presentationDurationMinutes = 15
  ): DensityEvaluationResult {
    const points = slide.contentPlan?.blocks?.map(b => b.text) || slide.points || [];
    const bulletCount = points.length;
    const fullText = `${slide.title} ${points.join(' ')} ${slide.contentPlan?.explanation || ''}`;
    const wordCount = fullText.split(/\s+/).filter(w => w.trim().length > 0).length;

    let maxWordsThreshold = 90;
    let maxBulletsThreshold = 6;

    if (academicLevel === 'qutabxana' || academicLevel === 'school') {
      maxWordsThreshold = 60;
      maxBulletsThreshold = 4;
    } else if (academicLevel === 'postgrad' || academicLevel === 'doctoral' || academicLevel === 'master') {
      maxWordsThreshold = 120;
      maxBulletsThreshold = 8;
    }

    if (presentationDurationMinutes <= 5) {
      maxWordsThreshold = Math.floor(maxWordsThreshold * 0.7);
    }

    const wordDensityRatio = wordCount / maxWordsThreshold;
    const bulletDensityRatio = bulletCount / maxBulletsThreshold;
    const maxRatio = Math.max(wordDensityRatio, bulletDensityRatio);
    const densityScore = Math.min(100, Math.round(maxRatio * 50));

    if (maxRatio > 1.2) {
      return {
        densityScore,
        status: 'overloaded',
        wordCount,
        bulletCount,
        warningMessage: `چڕیی ناوەڕۆکی سلایدی ${slide.slideNumber} بەرزە (${wordCount} وشە، ${bulletCount} خاڵ). ئامۆژگاری دەکرێت ناوەڕۆکەکە بەش بکرێت بۆ ڕوونی زیاتر، بەڵام هیچ داتایەک نەسرایەوە.`
      };
    }

    if (maxRatio < 0.3 && wordCount < 15 && slide.slideType !== 'title') {
      return {
        densityScore,
        status: 'spacious',
        wordCount,
        bulletCount,
        warningMessage: `سلایدی ${slide.slideNumber} زۆر بەتاڵ دەردەکەوێت (${wordCount} وشە).`
      };
    }

    return {
      densityScore,
      status: 'optimal',
      wordCount,
      bulletCount
    };
  }

  /**
   * Normalizes whitespace in live UI slides without dropping any academic points.
   */
  normalizeLiveSlideDensity(slide: Slide): Slide {
    const cleanedPoints = (slide.points || [])
      .map(p => p.replace(/\s+/g, ' ').trim())
      .filter(p => p.length > 0);

    return {
      ...slide,
      title: (slide.title || '').replace(/\s+/g, ' ').trim(),
      points: cleanedPoints,
      bulletPoints: cleanedPoints
    };
  }
}
