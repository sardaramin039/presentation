import { beforeEach, describe, expect, it } from 'vitest';
import { AutosaveService } from './autosave.service';
import { Presentation } from '../../models/presentation.model';

function makePresentation(id: string, title: string, slideCount = 1): Presentation {
  return {
    id,
    title,
    topic: title,
    academicLevel: 'bachelor',
    slides: Array.from({ length: slideCount }, (_, index) => ({
      slideNumber: index + 1,
      title: `Slide ${index + 1}`,
      points: ['First point', 'Second point'],
      speakerNotes: 'Complete presenter narration for the autosave test.',
      visualSuggestion: 'A clear visual'
    })),
    createdAt: new Date().toISOString()
  };
}

describe('AutosaveService', () => {
  let service: AutosaveService;

  beforeEach(() => {
    localStorage.clear();
    service = new AutosaveService();
  });

  it('persists a timestamped draft and restores it for the same account', () => {
    const presentation = makePresentation('pres-a', 'Draft A');
    const savedTime = service.saveDraft(presentation, 'sand', 'academic', 'slide', 'user-a');
    const restored = service.loadDraft('user-a');

    expect(savedTime).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(restored?.presentation).toEqual(presentation);
    expect(restored?.slideTheme).toBe('sand');
    expect(restored?.exportTheme).toBe('academic');
    expect(restored?.transitionStyle).toBe('slide');
    expect(Date.parse(restored?.savedAt || '')).toBeGreaterThan(0);
  });

  it('keeps autosaved drafts isolated between guest and signed-in accounts', () => {
    const userDraft = makePresentation('pres-user', 'Private user draft');
    const guestDraft = makePresentation('pres-guest', 'Guest draft');

    service.saveDraft(userDraft, 'cosmic', 'professional', 'fade', 'user-a');
    service.saveDraft(guestDraft, 'emerald', 'creative', 'push');

    expect(service.loadDraft('user-a')?.presentation.id).toBe('pres-user');
    expect(service.loadDraft('user-b')).toBeNull();
    expect(service.loadDraft()?.presentation.id).toBe('pres-guest');
  });

  it('restores decks up to the 60-slide application and cloud persistence limit', () => {
    const deck = makePresentation('pres-60', 'Sixty slide deck', 60);
    service.saveDraft(deck, 'cosmic', 'professional', 'fade', 'user-a');

    expect(service.loadDraft('user-a')?.presentation.slides).toHaveLength(60);
  });

  it('refuses to autosave empty or over-limit presentations', () => {
    const empty = { ...makePresentation('pres-empty', 'Empty deck'), slides: [] };
    const oversized = makePresentation('pres-61', 'Oversized deck', 61);

    expect(service.saveDraft(empty, 'cosmic', 'professional', 'fade', 'user-a')).toBe('');
    expect(service.saveDraft(oversized, 'cosmic', 'professional', 'fade', 'user-a')).toBe('');
    expect(service.loadDraft('user-a')).toBeNull();
  });

  it('rejects malformed draft structures and unsupported theme values', () => {
    localStorage.setItem('kurdish_pres_autosave_user-a', JSON.stringify({
      presentation: { id: 'bad', slides: [] },
      slideTheme: 'untrusted-theme',
      exportTheme: 'professional',
      transitionStyle: 'fade'
    }));

    expect(service.loadDraft('user-a')).toBeNull();
  });
});
