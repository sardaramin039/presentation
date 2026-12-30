import { Injectable, OnDestroy } from '@angular/core';
import { AutosaveState, ExportTheme, Presentation, SlideTheme, TransitionStyle } from '../../models/presentation.model';
import { STORAGE_KEYS } from '../../constants/app.constants';
import { MAX_PRESENTATION_SLIDES } from '../../utils/cloud-persistence-limits.util';

@Injectable({
  providedIn: 'root'
})
export class AutosaveService implements OnDestroy {
  private autoSaveInterval: ReturnType<typeof setInterval> | null = null;

  startAutoSave(callback: () => void, intervalMs = 10000) {
    this.stopAutoSave();
    if (typeof window === 'undefined') return;
    const safeInterval = Number.isFinite(intervalMs) ? Math.max(1000, intervalMs) : 10000;
    this.autoSaveInterval = setInterval(() => {
      callback();
    }, safeInterval);
  }

  stopAutoSave() {
    if (this.autoSaveInterval) {
      clearInterval(this.autoSaveInterval);
      this.autoSaveInterval = null;
    }
  }

  private getStorageKey(userId?: string | null): string {
    return userId ? `${STORAGE_KEYS.AUTOSAVE}_${userId}` : `${STORAGE_KEYS.AUTOSAVE}_guest`;
  }

  saveDraft(
    presentation: Presentation,
    slideTheme: SlideTheme,
    exportTheme: ExportTheme,
    transitionStyle: TransitionStyle,
    userId?: string | null
  ): string {
    if (typeof window === 'undefined') return '';
    if (
      !Array.isArray(presentation?.slides) ||
      presentation.slides.length < 1 ||
      presentation.slides.length > MAX_PRESENTATION_SLIDES
    ) return '';
    try {
      const state: AutosaveState = {
        presentation,
        slideTheme,
        exportTheme,
        transitionStyle,
        savedAt: new Date().toISOString()
      };
      const key = this.getStorageKey(userId);
      localStorage.setItem(key, JSON.stringify(state));
      const now = new Date();
      return `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
    } catch (e) {
      console.error('Failed to autosave draft:', e);
      return '';
    }
  }

  clearDraft(userId?: string | null): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem(this.getStorageKey(userId));
    } catch {
      // Storage may be unavailable in private browsing or hardened contexts.
    }
  }

  loadDraft(userId?: string | null): AutosaveState | null {
    if (typeof window === 'undefined') return null;
    try {
      const key = this.getStorageKey(userId);
      const stored = localStorage.getItem(key);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        const candidate = parsed as Partial<AutosaveState>;
        const validTheme = ['cosmic', 'sand', 'emerald', 'charcoal'].includes(candidate.slideTheme || '');
        const validExportTheme = ['professional', 'academic', 'creative'].includes(candidate.exportTheme || '');
        const validTransition = ['fade', 'slide', 'push'].includes(candidate.transitionStyle || '');
        const validPresentation =
          Boolean(candidate.presentation) &&
          typeof candidate.presentation?.id === 'string' &&
          Array.isArray(candidate.presentation?.slides) &&
          candidate.presentation.slides.length >= 1 &&
          candidate.presentation.slides.length <= MAX_PRESENTATION_SLIDES;
        if (!validPresentation || !validTheme || !validExportTheme || !validTransition) return null;

        const savedAt = typeof candidate.savedAt === 'string' && Number.isFinite(Date.parse(candidate.savedAt))
          ? candidate.savedAt
          : candidate.presentation?.createdAt;

        return {
          presentation: candidate.presentation as Presentation,
          slideTheme: candidate.slideTheme as SlideTheme,
          exportTheme: candidate.exportTheme as ExportTheme,
          transitionStyle: candidate.transitionStyle as TransitionStyle,
          ...(savedAt ? { savedAt } : {})
        };
      }
    } catch (e) {
      console.error('Failed to parse autosave data:', e);
    }
    return null;
  }

  ngOnDestroy() {
    this.stopAutoSave();
  }
}
