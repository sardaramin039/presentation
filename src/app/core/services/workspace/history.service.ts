import { Injectable, inject, signal } from '@angular/core';
import { Presentation, SlideTheme, ExportTheme, TransitionStyle } from '../../models/presentation.model';
import { STORAGE_KEYS } from '../../constants/app.constants';
import { CloudDbService, FirebasePresentation, FirebasePresentationDeletion } from './cloud-db.service';

export type PresentationCloudSyncState = 'idle' | 'pending' | 'synced' | 'error';

@Injectable({
  providedIn: 'root'
})
export class HistoryService {
  private readonly cloudDb = inject(CloudDbService);
  private activeCloudUserId: string | null = null;
  private readonly pendingCloudSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly inFlightCloudSaves = new Map<string, Promise<void>>();
  private readonly lastSavedCloudFingerprints = new Map<string, string>();
  private readonly queuedCloudFingerprints = new Map<string, string>();

  readonly cloudSyncState = signal<PresentationCloudSyncState>('idle');

  private getStorageKey(userId?: string | null): string {
    return userId ? `${STORAGE_KEYS.HISTORY}_${userId}` : `${STORAGE_KEYS.HISTORY}_guest`;
  }

  setActiveCloudUser(userId: string | null): void {
    this.activeCloudUserId = userId;
    for (const [key, timer] of this.pendingCloudSaveTimers) {
      if (!userId || !key.startsWith(`${userId}:`)) {
        clearTimeout(timer);
        this.pendingCloudSaveTimers.delete(key);
        this.queuedCloudFingerprints.delete(key);
      }
    }
    this.cloudSyncState.set('idle');
  }

  loadHistory(userId?: string | null): Presentation[] {
    if (typeof window === 'undefined') return [];
    try {
      const key = this.getStorageKey(userId);
      const stored = localStorage.getItem(key);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item): item is Presentation => Boolean(
              item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              Array.isArray(item.slides)
            )
          );
        }
      }
    } catch {
      // Never log stored presentation content or user-specific data.
    }
    return [];
  }

  replaceHistory(history: Presentation[], userId?: string | null): void {
    this.persistHistory(history.slice(0, 10), userId);
  }

  saveToHistory(history: Presentation[], pres: Presentation, userId?: string | null): Presentation[] {
    if (!pres || !pres.id) return history;
    const snapshot = { ...pres, updatedAt: new Date().toISOString() };
    const updatedHistory = [snapshot, ...history.filter(h => h.id !== pres.id)].slice(0, 10);
    this.persistHistory(updatedHistory, userId);
    return updatedHistory;
  }

  updateInHistory(history: Presentation[], updatedPres: Presentation, userId?: string | null): Presentation[] {
    if (!updatedPres || !updatedPres.id) return history;
    let clone: Presentation;
    try {
      clone = JSON.parse(JSON.stringify({
        ...updatedPres,
        updatedAt: new Date().toISOString()
      })) as Presentation;
    } catch {
      clone = { ...updatedPres, updatedAt: new Date().toISOString() };
    }
    const updatedHistory = [clone, ...history.filter(item => item.id !== updatedPres.id)].slice(0, 10);
    this.persistHistory(updatedHistory, userId);
    return updatedHistory;
  }

  deleteFromHistory(history: Presentation[], id: string, userId?: string | null): Presentation[] {
    const updatedHistory = history.filter(h => h.id !== id);
    this.persistHistory(updatedHistory, userId);
    return updatedHistory;
  }

  async loadCloudPresentations(userId: string): Promise<FirebasePresentation[]> {
    if (this.activeCloudUserId !== userId) throw new Error('CLOUD_USER_CONTEXT_CHANGED');
    try {
      const presentations = await this.cloudDb.loadPresentations(userId);
      if (this.activeCloudUserId === userId) this.cloudSyncState.set('synced');
      return presentations;
    } catch (error) {
      if (this.activeCloudUserId === userId) this.cloudSyncState.set('error');
      throw error;
    }
  }

  async loadCloudPresentationDeletions(userId: string): Promise<FirebasePresentationDeletion[]> {
    if (this.activeCloudUserId !== userId) throw new Error('CLOUD_USER_CONTEXT_CHANGED');
    try {
      return await this.cloudDb.loadPresentationDeletions(userId);
    } catch (error) {
      if (this.activeCloudUserId === userId) this.cloudSyncState.set('error');
      throw error;
    }
  }

  queueCloudSave(
    userId: string | null,
    presentation: Presentation,
    metadata: {
      slideTheme: SlideTheme;
      exportTheme: ExportTheme;
      transitionStyle: TransitionStyle;
      executiveSummary?: string;
    }
  ): void {
    if (
      typeof window === 'undefined' ||
      !userId ||
      this.activeCloudUserId !== userId ||
      !presentation?.id
    ) return;

    let snapshot: Presentation;
    try {
      snapshot = JSON.parse(JSON.stringify(presentation)) as Presentation;
    } catch {
      this.cloudSyncState.set('error');
      return;
    }

    const key = `${userId}:${presentation.id}`;
    const payload: FirebasePresentation = {
      id: snapshot.id,
      userId,
      title: snapshot.title,
      topic: snapshot.topic,
      academicLevel: snapshot.academicLevel,
      createdAt: snapshot.createdAt,
      updatedAt: new Date().toISOString(),
      slides: snapshot.slides,
      executiveSummary: metadata.executiveSummary ?? snapshot.executiveSummary ?? '',
      slideTheme: metadata.slideTheme,
      exportTheme: metadata.exportTheme,
      transitionStyle: metadata.transitionStyle,
      ...(snapshot.annotations ? { annotations: snapshot.annotations } : {}),
      ...(snapshot.verifiedReferences ? { verifiedReferences: snapshot.verifiedReferences } : {})
    };

    const fingerprint = JSON.stringify({
      id: payload.id,
      userId: payload.userId,
      title: payload.title,
      topic: payload.topic,
      academicLevel: payload.academicLevel,
      createdAt: payload.createdAt,
      slides: payload.slides,
      executiveSummary: payload.executiveSummary,
      slideTheme: payload.slideTheme,
      exportTheme: payload.exportTheme,
      transitionStyle: payload.transitionStyle,
      annotations: payload.annotations,
      verifiedReferences: payload.verifiedReferences
    });
    const existingTimer = this.pendingCloudSaveTimers.get(key);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.pendingCloudSaveTimers.delete(key);
    }

    const hasInFlightSave = this.inFlightCloudSaves.has(key);
    if (this.lastSavedCloudFingerprints.get(key) === fingerprint && !hasInFlightSave) {
      this.queuedCloudFingerprints.delete(key);
      this.cloudSyncState.set('synced');
      return;
    }
    if (this.queuedCloudFingerprints.get(key) === fingerprint) return;

    this.queuedCloudFingerprints.set(key, fingerprint);
    this.cloudSyncState.set('pending');

    const timer = setTimeout(() => {
      this.pendingCloudSaveTimers.delete(key);
      const previousSave = this.inFlightCloudSaves.get(key) || Promise.resolve();
      const save = previousSave
        .catch(() => undefined)
        .then(() => this.cloudDb.savePresentation(userId, payload));
      this.inFlightCloudSaves.set(key, save);

      void save
        .then(() => {
          if (this.activeCloudUserId === userId) {
            this.lastSavedCloudFingerprints.set(key, fingerprint);
            this.cloudSyncState.set('synced');
          }
        })
        .catch(() => {
          if (this.activeCloudUserId === userId) this.cloudSyncState.set('error');
        })
        .finally(() => {
          if (this.queuedCloudFingerprints.get(key) === fingerprint) {
            this.queuedCloudFingerprints.delete(key);
          }
          if (this.inFlightCloudSaves.get(key) === save) {
            this.inFlightCloudSaves.delete(key);
          }
        });
    }, 1200);

    this.pendingCloudSaveTimers.set(key, timer);
  }

  async deleteCloudPresentation(userId: string, presentationId: string): Promise<void> {
    if (this.activeCloudUserId !== userId) throw new Error('CLOUD_USER_CONTEXT_CHANGED');
    const key = `${userId}:${presentationId}`;
    const timer = this.pendingCloudSaveTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.pendingCloudSaveTimers.delete(key);
    }
    this.queuedCloudFingerprints.delete(key);

    const pendingSave = this.inFlightCloudSaves.get(key);
    if (pendingSave) {
      // A failed autosave must not prevent the user from deleting the record.
      try {
        await pendingSave;
      } catch {
        // Continue with the explicit delete operation.
      }
      if (this.inFlightCloudSaves.get(key) === pendingSave) {
        this.inFlightCloudSaves.delete(key);
      }
    }

    try {
      await this.cloudDb.deletePresentation(userId, presentationId);
      this.lastSavedCloudFingerprints.delete(key);
      this.queuedCloudFingerprints.delete(key);
      if (this.activeCloudUserId === userId) this.cloudSyncState.set('synced');
    } catch (error) {
      if (this.activeCloudUserId === userId) this.cloudSyncState.set('error');
      throw error;
    }
  }

  private persistHistory(history: Presentation[], userId?: string | null): void {
    if (typeof window === 'undefined') return;
    try {
      const key = this.getStorageKey(userId);
      localStorage.setItem(key, JSON.stringify(history));
    } catch {
      // Storage may be unavailable in private browsing or hardened contexts.
    }
  }
}
