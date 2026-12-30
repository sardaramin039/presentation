import { AcademicLevel, Presentation, PresentationTimingSchedule, Slide } from '../models/presentation.model';
import { formatSuggestedMinutes } from './presentation-timing.util';
import { getCachedAudienceQa, isAudienceQaPredictionSlide } from './presenter-prep.util';
import { MAX_PRESENTATION_SLIDES } from './cloud-persistence-limits.util';

export interface SlideReadinessReport {
  hasTitle: boolean;
  pointsCount: number;
  wordCount: number;
  hasSpeakerNotes: boolean;
  hasSources: boolean;
  hasVisual: boolean;
  score: number;
  missingItems: string[];
}

const VALID_ACADEMIC_LEVELS: readonly AcademicLevel[] = ['qutabxana', 'bachelor', 'postgrad'];

/**
 * Removes illegal filesystem characters and limits length for safe cross-platform downloads.
 */
export function sanitizeExportFilename(rawName: string | null | undefined, fallback = 'presentation'): string {
  const withoutControls = Array.from(rawName || '')
    .filter(ch => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('');
  const cleaned = withoutControls
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

/**
 * Rejects dangerous URI schemes (javascript:, vbscript:) and known fake placeholder domains.
 */
export function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;

  const trimmed = url.trim();
  if (!trimmed) return false;
  const containsControlCharacter = Array.from(trimmed).some(character => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 0x20 || codePoint === 0x7f;
  });
  if (containsControlCharacter) return false;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' &&
        Boolean(parsed.hostname) &&
        !parsed.username &&
        !parsed.password &&
        parsed.hostname !== 'picsum.photos' &&
        !parsed.hostname.endsWith('.picsum.photos');
    } catch {
      return false;
    }
  }

  if (lower.startsWith('data:image/')) {
    return /^data:image\/[a-z0-9.+-]+(?:;|,)/i.test(trimmed);
  }

  if (lower.startsWith('blob:')) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'blob:' &&
        (typeof window === 'undefined' || parsed.origin === window.location.origin);
    } catch {
      return false;
    }
  }

  // Only same-origin absolute paths are accepted. Network-path references such
  // as //third-party.example/image are external URLs and must not pass this guard.
  return /^\/(?![\\/])/.test(trimmed);
}

/**
 * Downloads a text/binary blob safely with deferred URL revocation to avoid aborted downloads.
 */
export function downloadBlobFile(content: string | Uint8Array, filename: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const part: BlobPart = typeof content === 'string' ? content : (content.buffer as ArrayBuffer);
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Computes objective completeness metrics for a slide using strictly real slide fields.
 */
export function computeSlideReadiness(slide: Slide | null | undefined): SlideReadinessReport {
  if (!slide) {
    return {
      hasTitle: false,
      pointsCount: 0,
      wordCount: 0,
      hasSpeakerNotes: false,
      hasSources: false,
      hasVisual: false,
      score: 0,
      missingItems: ['سلاید']
    };
  }

  const hasTitle = Boolean(slide.title && slide.title.trim().length > 0);
  const points = Array.isArray(slide.points) && slide.points.length > 0
    ? slide.points
    : (Array.isArray(slide.bulletPoints) ? slide.bulletPoints : []);
  const pointsCount = points.filter(p => typeof p === 'string' && p.trim().length > 0).length;
  const combined = [slide.title || '', slide.subtitle || '', ...points, slide.speakerNotes || ''].join(' ').trim();
  const wordCount = combined ? combined.split(/\s+/).length : 0;
  const hasSpeakerNotes = Boolean(slide.speakerNotes && slide.speakerNotes.trim().length >= 10);
  const hasSources = Boolean(
    (Array.isArray(slide.sources) && slide.sources.length > 0) ||
    (Array.isArray(slide.citations) && slide.citations.length > 0)
  );
  const hasVisual = Boolean(
    slide.aiImage ||
    slide.svgDiagram ||
    isSafeMediaUrl(slide.imageUrl) ||
    isSafeMediaUrl(slide.visualData?.image?.url) ||
    (slide.visualData?.table?.rows?.length ?? 0) > 0 ||
    (slide.table?.rows?.length ?? 0) > 0 ||
    (slide.visualData?.chart?.labels?.length ?? 0) > 0 ||
    (slide.visualData?.stats?.length ?? 0) > 0
  );

  const checks: [boolean, string][] = [
    [hasTitle, 'ناونیشان'],
    [pointsCount >= 2, 'خاڵی سەرەکی'],
    [hasSpeakerNotes, 'وتەی پێشکەشکار'],
    [hasVisual, 'بینراو یان خشتە'],
    [hasSources, 'سەرچاوە']
  ];
  const passed = checks.filter(([ok]) => ok).length;
  const missingItems = checks.filter(([ok]) => !ok).map(([, label]) => label);

  return {
    hasTitle,
    pointsCount,
    wordCount,
    hasSpeakerNotes,
    hasSources,
    hasVisual,
    score: Math.round((passed / checks.length) * 100),
    missingItems
  };
}

/**
 * Formats a presentation into a clean RTL Markdown handout including timing and cached Q&A.
 */
export function formatPresentationMarkdown(
  presentation: Presentation,
  summary: string,
  schedule: PresentationTimingSchedule,
  getKurdishLevelName: (level: string) => string,
  userId?: string | null
): string {
  const lines: string[] = [
    `# ${presentation.title || 'پێشکەشکردنی ئەکادیمی'}`,
    '',
    `- **بابەت:** ${presentation.topic || presentation.title}`,
    `- **ئاستی ئەکادیمی:** ${getKurdishLevelName(presentation.academicLevel)}`,
    `- **ژمارەی سلایدەکان:** ${(presentation.slides || []).length}`,
    ...(schedule.entries.length > 0
      ? [`- **کۆی کاتی پێشنیارکراو:** ${schedule.totalTargetMinutes} خولەک`]
      : []),
    ''
  ];

  if (summary && summary.trim()) {
    lines.push('## کورتەی جێبەجێکار', '', summary.trim(), '');
  }

  (presentation.slides || []).forEach((slide, idx) => {
    const entry = schedule.entries[idx];
    const timeSuffix = entry
      ? ` — _${formatSuggestedMinutes(entry.allocatedSeconds)} (${entry.startTime}–${entry.endTime})_`
      : '';
    lines.push(`## ${idx + 1}. ${slide.title || 'سلایدی بێ ناونیشان'}${timeSuffix}`);
    if (slide.subtitle && slide.subtitle.trim()) {
      lines.push('', `> ${slide.subtitle.trim()}`);
    }
    const pts = slide.points || slide.bulletPoints || [];
    if (pts.length > 0) {
      lines.push('');
      pts.forEach(p => lines.push(`- ${p}`));
    }
    if (slide.speakerNotes && slide.speakerNotes.trim()) {
      lines.push('', `**وتەی پێشکەشکار:** ${slide.speakerNotes.trim()}`);
    }
    if (Array.isArray(slide.sources) && slide.sources.length > 0) {
      lines.push('', '**سەرچاوەکان:**');
      slide.sources.forEach(src => lines.push(`- ${src}`));
    }
    lines.push('');
  });

  if (schedule.entries.length > 0) {
    lines.push('## خشتەی کاتی پێشنیارکراو', '');
    lines.push('| # | سلاید | ماوە | پەنجەرەی کات | خێرایی |');
    lines.push('| --- | --- | --- | --- | --- |');
    schedule.entries.forEach(e => {
      lines.push(`| ${e.slideNumber} | ${e.title} | ${formatSuggestedMinutes(e.allocatedSeconds)} | ${e.startTime}–${e.endTime} | ${e.pacing} |`);
    });
    lines.push('');
  }

  const cachedQa = getCachedAudienceQa(presentation.id, userId);
  const hasQaSlide = (presentation.slides || []).some(s => isAudienceQaPredictionSlide(s));
  if (cachedQa?.questions?.length && !hasQaSlide) {
    lines.push('## پێشبینیی ٥ پرسیاری گرنگی ئامادەبووان و نموونەی وەڵام', '');
    cachedQa.questions.slice(0, 5).forEach((q, idx) => {
      lines.push(`### ${idx + 1}. ${q.question}`);
      lines.push('', `**نموونەی وەڵام:** ${q.scientificAnswer}`, '');
    });
  }

  return lines.join('\n');
}

/**
 * Validates and normalizes an imported JSON presentation file without trusting arbitrary payloads.
 */
export function parseImportedPresentationJson(rawJson: string): Presentation {
  if (!rawJson || typeof rawJson !== 'string' || rawJson.length > 5 * 1024 * 1024) {
    throw new Error('قەبارەی فایلی JSON نادروستە یان لە سنوور زیاترە.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('فایلی JSON بە دروستی ناخوێندرێتەوە.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('پێکهاتەی فایلی پێشکەشکردن نادروستە.');
  }

  const obj = parsed as Record<string, unknown>;
  const rawSlides = Array.isArray(obj['slides']) ? obj['slides'] : [];
  if (rawSlides.length === 0) {
    throw new Error('هیچ سلایدێک لەناو ئەم فایلەدا نەدۆزرایەوە.');
  }
  if (rawSlides.length > MAX_PRESENTATION_SLIDES) {
    throw new Error('ئەم پێشکەشکردنە زیاتر لە ٦٠ سلایدی تێدایە؛ بۆ پاراستنی هەموو ناوەڕۆکەکە، فایلەکە بە بێ بڕینەوە هاوردە نەکرا.');
  }

  const rawLevel = typeof obj['academicLevel'] === 'string' ? obj['academicLevel'] : 'bachelor';
  const academicLevel: AcademicLevel = VALID_ACADEMIC_LEVELS.includes(rawLevel as AcademicLevel)
    ? (rawLevel as AcademicLevel)
    : 'bachelor';

  const slides: Slide[] = rawSlides.map((item, idx) => {
    const s = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const pointsSource = Array.isArray(s['points']) ? s['points'] : (Array.isArray(s['bulletPoints']) ? s['bulletPoints'] : []);
    const points = pointsSource
      .filter((p): p is string => typeof p === 'string')
      .map(p => p.trim())
      .filter(Boolean);

    const safeImg = typeof s['imageUrl'] === 'string' && isSafeMediaUrl(s['imageUrl']) ? s['imageUrl'] : undefined;
    const sources = Array.isArray(s['sources'])
      ? s['sources'].filter((src): src is string => typeof src === 'string' && src.trim().length > 0)
      : [];

    return {
      slideNumber: idx + 1,
      title: typeof s['title'] === 'string' && s['title'].trim() ? s['title'].trim() : `سلایدی ${idx + 1}`,
      subtitle: typeof s['subtitle'] === 'string' ? s['subtitle'].trim() : undefined,
      points: points.length > 0 ? points : ['خاڵی سەرەکی'],
      bulletPoints: points.length > 0 ? points : ['خاڵی سەرەکی'],
      speakerNotes: typeof s['speakerNotes'] === 'string' ? s['speakerNotes'] : '',
      visualSuggestion: typeof s['visualSuggestion'] === 'string' ? s['visualSuggestion'] : '',
      sources,
      ...(safeImg ? { imageUrl: safeImg } : {})
    };
  });

  const title = typeof obj['title'] === 'string' && obj['title'].trim()
    ? obj['title'].trim()
    : 'پێشکەشکردنی هاوردەکراو';

  return {
    id: `imported_${Date.now()}`,
    title,
    topic: typeof obj['topic'] === 'string' && obj['topic'].trim() ? obj['topic'].trim() : title,
    academicLevel,
    createdAt: new Date().toISOString(),
    slides
  };
}
