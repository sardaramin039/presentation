import { STORAGE_KEYS } from '../constants/app.constants';
import { AudienceQaBundle, Slide } from '../models/presentation.model';

export function getCachedAudienceQa(presentationId: string): AudienceQaBundle | null {
  if (typeof window === 'undefined' || !presentationId) return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_KEYS.QA_PREFIX}${presentationId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AudienceQaBundle;
    if (!parsed || !Array.isArray(parsed.questions)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isAudienceQaPredictionSlide(slide: Slide | undefined | null): boolean {
  if (!slide) return false;
  const hay = `${slide.title || ''} ${slide.subtitle || ''}`.toLowerCase();
  return /پرسیاری\s*چاوەڕوانکراو|پرسیارەکانی\s*ئامادەبووان|پێشبینیی?\s*(?:٥|5)\s*پرسیار|نموو?نەی\s*وەڵام/.test(hay);
}

/**
 * Builds a clean end-of-presentation slide presenting the top 5 predicted audience
 * questions with concise sample answers sourced strictly from real Gemini output.
 */
export function createAudienceQaPredictionSlide(
  bundle: AudienceQaBundle,
  slideNumber: number
): Slide {
  const topFive = (bundle.questions || []).slice(0, 5);
  const points = topFive.map((item, idx) => {
    const qText = (item.question || '').trim();
    const aText = (item.scientificAnswer || '').trim();
    return `پرسیاری ${idx + 1}: ${qText}\nنموونەی وەڵام: ${aText}`;
  });

  const speakerNotes = [
    bundle.preparationAdvice
      ? `ڕێنمایی ئامادەکاری بۆ گفتوگۆ: ${bundle.preparationAdvice}`
      : 'ئەم بەشە پێنج گرنگترین پرسیاری پێشبینیکراوی ئامادەبووان لەخۆدەگرێت لەگەڵ نموونەی وەڵام بۆیان.',
    ...topFive.map((item, idx) => {
      const tip = item.evidenceTip ? `\n   خاڵی بەرگری: ${item.evidenceTip}` : '';
      return `${idx + 1}. [${item.category}] ${item.question}\n   وەڵام: ${item.scientificAnswer}${tip}`;
    })
  ].join('\n\n');

  return {
    slideNumber,
    title: 'پێشبینیی ٥ پرسیاری گرنگی ئامادەبووان و نموونەی وەڵام',
    subtitle: 'بەشی ئامادەکاری بۆ پرسیار و وەڵامی کۆتایی پرێزێنتەیشن',
    points,
    bulletPoints: points,
    speakerNotes,
    visualSuggestion: 'لیستی ٥ پرسیاری چاوەڕوانکراو لەگەڵ وەڵامی کورت و زانستی',
    sources: [],
    visualData: {
      layout: 'bento-grid',
      transition: 'fade'
    }
  };
}
