import { describe, expect, it } from 'vitest';
import {
  MAX_PRESENTATION_SLIDES,
  normalizePresentationSlidesForCloud
} from './cloud-persistence-limits.util';

describe('cloud persistence slide limits', () => {
  it('matches the application import limit and Firestore rules', () => {
    expect(MAX_PRESENTATION_SLIDES).toBe(60);
  });

  it('preserves all slides in a 31-slide deck', () => {
    const slides = Array.from({ length: 31 }, (_, index) => ({ slideNumber: index + 1 }));
    expect(normalizePresentationSlidesForCloud(slides)).toEqual(slides);
  });

  it('accepts the maximum 60-slide deck without truncation', () => {
    const slides = Array.from({ length: 60 }, (_, index) => ({ slideNumber: index + 1 }));
    expect(normalizePresentationSlidesForCloud(slides)).toEqual(slides);
  });

  it('rejects empty, non-array, and over-limit decks before network writes', () => {
    expect(() => normalizePresentationSlidesForCloud([])).toThrow('FIRESTORE_INVALID_PRESENTATION');
    expect(() => normalizePresentationSlidesForCloud(null)).toThrow('FIRESTORE_INVALID_PRESENTATION');
    expect(() => normalizePresentationSlidesForCloud(Array.from({ length: 61 })))
      .toThrow('FIRESTORE_INVALID_PRESENTATION');
  });
});
