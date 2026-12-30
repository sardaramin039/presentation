import { beforeEach, describe, expect, it } from 'vitest';
import { AutosaveService } from './autosave.service';
import { Presentation } from '../../models/presentation.model';

function makePresentation(id: string, title: string): Presentation {
  return {
    id,
    title,
    topic: title,
    academicLevel: 'bachelor',
    slides: [],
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
