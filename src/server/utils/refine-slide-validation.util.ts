import { PromptInjectionDefense } from '../../app/core/utils/prompt-injection-defense.utils';

export interface PreparedSlideRefinement {
  slideNumber: number;
  title: string;
  subtitle: string;
  points: string[];
  speakerNotes: string;
  visualSuggestion: string;
  sources: string[];
  canonicalSources: string[];
}

export type SlideRefinementPreparation =
  | { ok: true; value: PreparedSlideRefinement }
  | { ok: false; code: string; message: string };

export interface ValidatedSlideRefinement {
  slideNumber: number;
  title: string;
  subtitle?: string;
  points: string[];
  speakerNotes: string;
  visualSuggestion: string;
  sources: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function prepareUntrustedText(
  value: unknown,
  maxLength: number,
  label: string,
  required = false
): { blocked: boolean; value: string } {
  if (value === undefined || value === null) {
    return { blocked: false, value: '' };
  }
  if (typeof value !== 'string') return { blocked: true, value: '' };

  const bounded = value.trim().slice(0, maxLength);
  if (required && !bounded) return { blocked: true, value: '' };
  const inspection = PromptInjectionDefense.inspectAndSanitize(bounded);
  if (inspection.action === 'block') return { blocked: true, value: '' };
  return {
    blocked: false,
    value: PromptInjectionDefense.wrapUntrustedContent(inspection.sanitizedText, label)
  };
}

/** Validates and contains every client-controlled text field before it enters the model prompt. */
export function prepareSlideRefinementInput(raw: unknown): SlideRefinementPreparation {
  if (!isRecord(raw)) {
    return {
      ok: false,
      code: 'INVALID_SLIDE',
      message: 'پێکهاتەی سلایدەکە نادروستە.'
    };
  }

  const rawNumber = raw['slideNumber'];
  const slideNumber = typeof rawNumber === 'number' && Number.isSafeInteger(rawNumber)
    ? rawNumber
    : 0;
  if (slideNumber < 1 || slideNumber > 1000) {
    return {
      ok: false,
      code: 'INVALID_SLIDE_NUMBER',
      message: 'ژمارەی سلایدەکە نادروستە.'
    };
  }

  const title = prepareUntrustedText(raw['title'], 200, 'slide_title', true);
  const subtitle = prepareUntrustedText(raw['subtitle'], 200, 'slide_subtitle');
  const speakerNotes = prepareUntrustedText(raw['speakerNotes'], 12_000, 'slide_speaker_notes');
  const visualSuggestion = prepareUntrustedText(raw['visualSuggestion'], 300, 'slide_visual_suggestion');
  if ([title, subtitle, speakerNotes, visualSuggestion].some(item => item.blocked)) {
    return {
      ok: false,
      code: 'PROMPT_INJECTION_BLOCKED',
      message: 'ناوەڕۆکی سلایدەکە بەندەکانی ئاسایشی پشکنینی شکاندووە یان پێکهاتەی نادروستی هەیە.'
    };
  }

  const rawPoints = raw['points'] === undefined ? [] : raw['points'];
  if (!Array.isArray(rawPoints) || rawPoints.length > 8) {
    return {
      ok: false,
      code: 'INVALID_SLIDE_POINTS',
      message: 'خاڵەکانی سلایدەکە پێکهاتەی نادروستیان هەیە.'
    };
  }
  const points: string[] = [];
  for (let index = 0; index < rawPoints.length; index++) {
    const item = prepareUntrustedText(rawPoints[index], 400, 'slide_point_' + (index + 1));
    if (item.blocked) {
      return {
        ok: false,
        code: 'PROMPT_INJECTION_BLOCKED',
        message: 'یەکێک لە خاڵەکانی سلاید بەندەکانی ئاسایشی شکاندووە.'
      };
    }
    if (item.value) points.push(item.value);
  }

  const rawSources = raw['sources'] === undefined ? [] : raw['sources'];
  if (!Array.isArray(rawSources) || rawSources.length > 5) {
    return {
      ok: false,
      code: 'INVALID_SLIDE_SOURCES',
      message: 'سەرچاوەکانی سلایدەکە پێکهاتەی نادروستیان هەیە.'
    };
  }
  const canonicalSources: string[] = [];
  const sources: string[] = [];
  for (let index = 0; index < rawSources.length; index++) {
    const rawSource = rawSources[index];
    if (typeof rawSource !== 'string') continue;
    const canonical = rawSource.trim().slice(0, 1_200);
    if (!canonical) continue;
    const item = prepareUntrustedText(canonical, 1_200, 'slide_source_' + (index + 1));
    if (item.blocked) {
      return {
        ok: false,
        code: 'PROMPT_INJECTION_BLOCKED',
        message: 'زانیاریی سەرچاوەیەک بەندەکانی ئاسایشی شکاندووە.'
      };
    }
    canonicalSources.push(canonical);
    sources.push(item.value);
  }

  return {
    ok: true,
    value: {
      slideNumber,
      title: title.value,
      subtitle: subtitle.value,
      points,
      speakerNotes: speakerNotes.value,
      visualSuggestion: visualSuggestion.value,
      sources,
      canonicalSources
    }
  };
}

/** Keeps AI output to a strict field allowlist and restores the original source records. */
export function validateSlideRefinementOutput(
  raw: unknown,
  original: PreparedSlideRefinement
): ValidatedSlideRefinement | null {
  if (!isRecord(raw)) return null;

  const slideNumber = raw['slideNumber'];
  if (slideNumber !== original.slideNumber) return null;

  const title = typeof raw['title'] === 'string' ? raw['title'].trim().slice(0, 200) : '';
  const subtitle = typeof raw['subtitle'] === 'string' ? raw['subtitle'].trim().slice(0, 200) : '';
  const speakerNotes = typeof raw['speakerNotes'] === 'string' ? raw['speakerNotes'].trim().slice(0, 12_000) : '';
  const visualSuggestion = typeof raw['visualSuggestion'] === 'string'
    ? raw['visualSuggestion'].trim().slice(0, 300)
    : '';
  const points = Array.isArray(raw['points'])
    ? raw['points'].filter((item): item is string => typeof item === 'string')
      .map(item => item.trim().slice(0, 400)).filter(Boolean).slice(0, 8)
    : [];

  if (!title || points.length === 0 || !speakerNotes || !visualSuggestion) return null;

  const closingSlide = /سوپاس|پرسیار\\s*و\\s*وەڵام|q\\s*&\\s*a|گفتوگۆی\\s*کۆتایی/i.test(title + ' ' + subtitle);
  const minimumSpeakerWords = closingSlide ? 60 : original.slideNumber === 1 ? 40 : 80;
  const speakerWordCount = speakerNotes.split(/\\s+/u).filter(Boolean).length;
  if (speakerWordCount < minimumSpeakerWords) return null;

  return {
    slideNumber: original.slideNumber,
    title,
    ...(subtitle ? { subtitle } : {}),
    points,
    speakerNotes,
    visualSuggestion,
    sources: original.canonicalSources
  };
}
