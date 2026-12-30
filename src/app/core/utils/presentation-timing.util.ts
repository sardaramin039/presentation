import { STORAGE_KEYS } from '../constants/app.constants';
import {
  PointTimingEntry,
  Presentation,
  PresentationTimingSchedule,
  Slide,
  SlideTimingEntry,
  TimingPacing
} from '../models/presentation.model';

export interface TimingSettings {
  totalMinutes: number;
  qaBufferMinutes: number;
}

export function formatSecondsToClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSuggestedMinutes(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  if (safe === 0) return '0 خولەک';
  const mins = Math.max(0.1, Math.round((safe / 60) * 10) / 10);
  const formatted = Number.isInteger(mins) ? String(mins) : mins.toFixed(1);
  return `${formatted} خولەک`;
}

export function getSavedTimingSettings(
  presentation: Presentation | null,
  userId?: string | null
): TimingSettings {
  const slideCount = Array.isArray(presentation?.slides) ? presentation.slides.length : 0;
  const defaultTotal = presentation ? Math.max(5, slideCount * 2) : 15;
  if (typeof window === 'undefined' || !presentation?.id) {
    return { totalMinutes: defaultTotal, qaBufferMinutes: 0 };
  }
  try {
    const key = `${STORAGE_KEYS.TIMING_PREFIX}${userId || 'guest'}_${presentation.id}`;
    let raw = localStorage.getItem(key);
    // Migrate old unscoped entries into guest mode only.
    if (!raw && !userId) raw = localStorage.getItem(`${STORAGE_KEYS.TIMING_PREFIX}${presentation.id}`);
    if (!raw) return { totalMinutes: defaultTotal, qaBufferMinutes: 0 };
    const parsed = JSON.parse(raw) as { totalMinutes?: number; qaBufferMinutes?: number };
    const totalMinutes = typeof parsed.totalMinutes === 'number' && Number.isFinite(parsed.totalMinutes)
      ? Math.max(3, Math.min(120, Math.round(parsed.totalMinutes)))
      : defaultTotal;
    const qaBufferMinutes = typeof parsed.qaBufferMinutes === 'number' && Number.isFinite(parsed.qaBufferMinutes)
      ? Math.max(0, Math.min(totalMinutes - 1, Math.round(parsed.qaBufferMinutes)))
      : 0;
    return { totalMinutes, qaBufferMinutes };
  } catch {
    return { totalMinutes: defaultTotal, qaBufferMinutes: 0 };
  }
}

export function saveTimingSettings(
  presentationId: string,
  totalMinutes: number,
  qaBufferMinutes: number,
  userId?: string | null
): void {
  if (typeof window !== 'undefined' && presentationId) {
    const safeTotal = Number.isFinite(totalMinutes) ? Math.max(3, Math.min(120, Math.round(totalMinutes))) : 15;
    const safeBuffer = Number.isFinite(qaBufferMinutes) ? Math.max(0, Math.min(safeTotal - 1, Math.round(qaBufferMinutes))) : 0;
    try {
      localStorage.setItem(
        `${STORAGE_KEYS.TIMING_PREFIX}${userId || 'guest'}_${presentationId}`,
        JSON.stringify({ totalMinutes: safeTotal, qaBufferMinutes: safeBuffer })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}

function buildPointTimings(points: string[], slideAllocatedSeconds: number): PointTimingEntry[] {
  if (!Array.isArray(points) || points.length === 0 || slideAllocatedSeconds <= 0) {
    return [];
  }

  const weights = points.map(p => {
    const safePoint = typeof p === 'string' ? p.trim() : String(p ?? '').trim();
    const words = safePoint ? safePoint.split(/\s+/).length : 0;
    return Math.max(0.6, 1 + words / 18);
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const minPointSeconds = slideAllocatedSeconds >= points.length * 8
    ? 8
    : Math.max(1, Math.floor(slideAllocatedSeconds / points.length));

  const exact = weights.map(w => (w / totalWeight) * slideAllocatedSeconds);
  const allocated = exact.map(v => Math.max(minPointSeconds, Math.floor(v)));
  let diff = slideAllocatedSeconds - allocated.reduce((a, b) => a + b, 0);

  const ordered = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v), weight: weights[i] }))
    .sort((a, b) => (diff >= 0 ? b.frac - a.frac : b.weight - a.weight));

  let cursor = 0;
  while (diff !== 0 && ordered.length > 0) {
    const targetIdx = ordered[cursor % ordered.length].i;
    if (diff > 0) {
      allocated[targetIdx] += 1;
      diff -= 1;
    } else if (allocated[targetIdx] > 1) {
      allocated[targetIdx] -= 1;
      diff += 1;
    } else {
      cursor++;
      if (cursor > ordered.length * 10) break;
      continue;
    }
    cursor++;
  }

  return points.map((text, idx) => ({
    index: idx,
    text,
    allocatedSeconds: allocated[idx],
    formattedDuration: formatSecondsToClock(allocated[idx])
  }));
}

export function buildPresentationTimingSchedule(
  presentation: Presentation | null,
  requestedMinutes?: number,
  requestedQaBufferMinutes?: number,
  userId?: string | null
): PresentationTimingSchedule {
  const slides = presentation?.slides || [];
  const saved = getSavedTimingSettings(presentation, userId);
  const rawTotal = requestedMinutes ?? saved.totalMinutes;
  const totalTargetMinutes = Math.max(3, Math.min(120, Math.round(Number.isFinite(rawTotal) ? rawTotal : 15)));

  const maxBuffer = Math.max(0, totalTargetMinutes - Math.max(1, Math.ceil(slides.length * 0.25)));
  const rawBuffer = requestedQaBufferMinutes ?? saved.qaBufferMinutes;
  const qaBufferMinutes = Math.max(0, Math.min(maxBuffer, Math.round(Number.isFinite(rawBuffer) ? rawBuffer : 0)));
  const slideSpeakingMinutes = Math.max(1, totalTargetMinutes - qaBufferMinutes);

  if (slides.length === 0) {
    return {
      presentationId: presentation?.id || '',
      totalTargetMinutes,
      totalAllocatedSeconds: 0,
      qaBufferMinutes,
      slideSpeakingMinutes,
      entries: []
    };
  }

  const totalAllocatedSeconds = slideSpeakingMinutes * 60;

  const slideMeta = slides.map((slide, idx) => {
    const combinedText = [
      slide.title || '',
      slide.subtitle || '',
      ...(slide.points || []),
      slide.speakerNotes || ''
    ]
      .join(' ')
      .trim();
    const wordCount = combinedText ? combinedText.split(/\s+/).length : 0;
    const pointsCount = (slide.points || []).length;
    const hasVisualData = Boolean(
      slide.table ||
      slide.visualData?.table ||
      (slide.dataStats && slide.dataStats.length > 0) ||
      slide.svgDiagram ||
      slide.imageUrl ||
      slide.aiImage
    );

    let weight = 0.85 + Math.min(2.2, wordCount / 85) + pointsCount * 0.14 + (hasVisualData ? 0.35 : 0);
    if (idx === 0 && pointsCount <= 3) {
      weight *= 0.82;
    } else if (idx === slides.length - 1 && pointsCount <= 3) {
      weight *= 0.88;
    }

    return { slide, idx, wordCount, pointsCount, hasVisualData, weight: Math.max(0.5, weight) };
  });

  const totalWeight = slideMeta.reduce((acc, item) => acc + item.weight, 0);
  const minPerSlide = totalAllocatedSeconds >= slides.length * 20
    ? 20
    : Math.max(5, Math.floor(totalAllocatedSeconds / slides.length));

  const exactSeconds = slideMeta.map(item => (item.weight / totalWeight) * totalAllocatedSeconds);
  const allocated = exactSeconds.map(val => Math.max(minPerSlide, Math.floor(val)));
  let diff = totalAllocatedSeconds - allocated.reduce((a, b) => a + b, 0);

  const orderByWeight = [...slideMeta]
    .map((item, i) => ({ i, frac: exactSeconds[i] - Math.floor(exactSeconds[i]), weight: item.weight }))
    .sort((a, b) => (diff >= 0 ? b.frac - a.frac : b.weight - a.weight));

  let cursor = 0;
  while (diff !== 0 && orderByWeight.length > 0) {
    const targetIdx = orderByWeight[cursor % orderByWeight.length].i;
    if (diff > 0) {
      allocated[targetIdx] += 1;
      diff -= 1;
    } else if (allocated[targetIdx] > 5) {
      allocated[targetIdx] -= 1;
      diff += 1;
    } else {
      cursor++;
      if (cursor > orderByWeight.length * 10) break;
      continue;
    }
    cursor++;
  }

  let elapsedSeconds = 0;
  const entries: SlideTimingEntry[] = slideMeta.map((meta, idx) => {
    const sec = allocated[idx];
    const startSeconds = elapsedSeconds;
    const endSeconds = elapsedSeconds + sec;
    elapsedSeconds = endSeconds;

    let pacing: TimingPacing = 'هاوسەنگ';
    let pacingNote = 'خێرایی مامناوەند؛ کاتی گونجاو بۆ ڕوونکردنەوەی خاڵەکان و جەختکردنەوە.';
    if (sec < 75) {
      pacing = 'خێرا';
      pacingNote = 'خستنەڕووی کورت و چڕ؛ تەنها بیرۆکە سەرەکییەکان بگەیەنە و بەخێرایی تێپەڕە.';
    } else if (sec > 150) {
      pacing = 'قووڵ';
      pacingNote = 'تەوەری قووڵ و شیکاری؛ هەناسەی تەواو بدە بۆ ڕوونکردنەوەی وردەکاری و بەڵگەکان.';
    }

    const points = meta.slide.points || meta.slide.bulletPoints || [];
    return {
      slideNumber: meta.slide.slideNumber || idx + 1,
      title: meta.slide.title,
      allocatedSeconds: sec,
      formattedDuration: formatSecondsToClock(sec),
      startTime: formatSecondsToClock(startSeconds),
      endTime: formatSecondsToClock(endSeconds),
      wordCount: meta.wordCount,
      pointsCount: meta.pointsCount,
      hasVisualData: meta.hasVisualData,
      pacing,
      pacingNote,
      pointTimings: buildPointTimings(points, sec)
    };
  });

  return {
    presentationId: presentation?.id || '',
    totalTargetMinutes,
    totalAllocatedSeconds: elapsedSeconds,
    qaBufferMinutes,
    slideSpeakingMinutes,
    entries
  };
}

export function isTimingScheduleSlide(slide: Slide | undefined | null): boolean {
  if (!slide) return false;
  const title = (slide.title || '').toLowerCase();
  return /خشتەی\s*کاتی|کاتی\s*پێشنیارکراو/.test(title);
}

/**
 * Returns RTL-ordered table headers and rows (index 0 renders on the left, last column on the right).
 */
export function buildTimingScheduleTableData(
  entries: SlideTimingEntry[]
): { headers: string[]; rows: string[][] } {
  const headers = [
    'خێرایی',
    'پەنجەرەی کات',
    'ماوەی پێشنیارکراو',
    'ناونیشانی سلاید',
    '#'
  ];

  const rows = entries.map(entry => {
    const cleanTitle = (entry.title || `سلایدی ${entry.slideNumber}`).trim();
    const shortTitle = cleanTitle.length > 42 ? `${cleanTitle.slice(0, 39)}...` : cleanTitle;
    return [
      entry.pacing,
      `${entry.startTime} – ${entry.endTime}`,
      `${formatSuggestedMinutes(entry.allocatedSeconds)} (${entry.formattedDuration})`,
      shortTitle,
      String(entry.slideNumber)
    ];
  });

  return { headers, rows };
}

export function createTimingScheduleSlide(
  schedule: PresentationTimingSchedule,
  slideNumber: number
): Slide {
  const table = buildTimingScheduleTableData(schedule.entries);
  const qaNote = schedule.qaBufferMinutes > 0
    ? ` · کاتی پرسیار و وەڵام: ${schedule.qaBufferMinutes} خولەک`
    : '';
  const summarySubtitle = `کۆی کاتی سیمینار: ${schedule.totalTargetMinutes} خولەک · قسەکردن: ${schedule.slideSpeakingMinutes} خولەک${qaNote}`;
  const points = schedule.entries.slice(0, 6).map(entry =>
    `سلایدی ${entry.slideNumber} (${entry.title}): ${formatSuggestedMinutes(entry.allocatedSeconds)} (${entry.startTime}–${entry.endTime}) — ${entry.pacing}`
  );
  const speakerNotes = [
    `ئەم سلایدە خشتەی کاتی پێشنیارکراوە بۆ تەواوی سیمینارەکە بە کۆی گشتی ${schedule.totalTargetMinutes} خولەک.`,
    ...schedule.entries.map(
      entry => `• سلایدی ${entry.slideNumber} (${entry.title}): ${formatSuggestedMinutes(entry.allocatedSeconds)} [${entry.startTime}–${entry.endTime}]`
    )
  ].join('\n');

  return {
    slideNumber,
    title: 'خشتەی کاتی پێشنیارکراو بۆ پێشکەشکردنی سلایدەکان',
    subtitle: summarySubtitle,
    points,
    bulletPoints: points,
    speakerNotes,
    visualSuggestion: 'خشتەی دابەشکردنی کات بۆ هەر سلایدێک',
    sources: [],
    table,
    visualData: {
      layout: 'comparison-table',
      transition: 'fade',
      table
    }
  };
}
