export const MAX_PRESENTATION_SLIDES = 60;

/**
 * Keeps client persistence limits aligned with the editor's 60-slide import
 * ceiling and the Firestore rules. Empty and oversized decks fail before
 * attempting a network write.
 */
export function normalizePresentationSlidesForCloud(slides: unknown): unknown[] {
  if (!Array.isArray(slides) || slides.length < 1 || slides.length > MAX_PRESENTATION_SLIDES) {
    throw new Error('FIRESTORE_INVALID_PRESENTATION');
  }
  return slides.slice(0, MAX_PRESENTATION_SLIDES);
}
