import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryService } from './history.service';
import { CloudDbService, FirebasePresentation } from './cloud-db.service';
import { Presentation } from '../../models/presentation.model';

const mockPresentation = (title = 'Kurdish seminar'): Presentation => ({
  id: 'presentation-1',
  title,
  topic: title,
  academicLevel: 'bachelor',
  createdAt: '2026-12-30T10:00:00.000Z',
  slides: [{
    slideNumber: 1,
    title,
    points: ['خاڵی یەکەم', 'خاڵی دووەم'],
    speakerNotes: 'تێبینی پێشکەشکاریی زانستی',
    visualSuggestion: 'خشتەی ڕوونکەرەوە'
  }]
});

describe('HistoryService cloud presentation sync', () => {
  let service: HistoryService;
  const cloudDb = {
    savePresentation: vi.fn<CloudDbService['savePresentation']>(),
    loadPresentations: vi.fn<CloudDbService['loadPresentations']>(),
    loadPresentationDeletions: vi.fn<CloudDbService['loadPresentationDeletions']>(),
    deletePresentation: vi.fn<CloudDbService['deletePresentation']>()
  };

  beforeEach(() => {
    vi.useFakeTimers();
    cloudDb.savePresentation.mockReset().mockResolvedValue(undefined);
    cloudDb.loadPresentations.mockReset().mockResolvedValue([]);
    cloudDb.loadPresentationDeletions.mockReset().mockResolvedValue([]);
    cloudDb.deletePresentation.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        HistoryService,
        { provide: CloudDbService, useValue: cloudDb }
      ]
    });
    service = TestBed.inject(HistoryService);
    service.setActiveCloudUser('user-1');
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('moves an updated presentation to the top of local history', () => {
    const first = mockPresentation('First');
    const second = { ...mockPresentation('Second'), id: 'presentation-2' };
    const updated = service.updateInHistory([first, second], {
      ...second,
      title: 'Updated second'
    }, 'user-1');

    expect(updated[0].id).toBe('presentation-2');
    expect(updated[0].title).toBe('Updated second');
    expect(updated[1].id).toBe('presentation-1');
    expect(updated[0].updatedAt).toBeTruthy();
  });

  it('debounces cloud saves and persists the newest presentation snapshot', async () => {
    service.queueCloudSave('user-1', mockPresentation('First version'), {
      slideTheme: 'cosmic',
      exportTheme: 'professional',
      transitionStyle: 'fade'
    });
    service.queueCloudSave('user-1', mockPresentation('Latest version'), {
      slideTheme: 'sand',
      exportTheme: 'academic',
      transitionStyle: 'fade'
    });

    await vi.advanceTimersByTimeAsync(1200);

    expect(cloudDb.savePresentation).toHaveBeenCalledTimes(1);
    expect(cloudDb.savePresentation).toHaveBeenCalledWith('user-1', expect.objectContaining({
      title: 'Latest version',
      slideTheme: 'sand',
      exportTheme: 'academic',
      updatedAt: expect.any(String)
    }));
    expect(service.cloudSyncState()).toBe('synced');
  });

  it('does not write the same presentation snapshot repeatedly', async () => {
    const presentation = mockPresentation();
    const metadata = {
      slideTheme: 'cosmic' as const,
      exportTheme: 'professional' as const,
      transitionStyle: 'fade' as const
    };

    service.queueCloudSave('user-1', presentation, metadata);
    await vi.advanceTimersByTimeAsync(1200);
    service.queueCloudSave('user-1', presentation, metadata);
    await vi.advanceTimersByTimeAsync(1200);

    expect(cloudDb.savePresentation).toHaveBeenCalledTimes(1);
    expect(service.cloudSyncState()).toBe('synced');
  });

  it('cancels a stale pending snapshot when content reverts to the last saved version', async () => {
    const metadata = {
      slideTheme: 'cosmic' as const,
      exportTheme: 'professional' as const,
      transitionStyle: 'fade' as const
    };
    const savedVersion = mockPresentation('Saved version');

    service.queueCloudSave('user-1', savedVersion, metadata);
    await vi.advanceTimersByTimeAsync(1200);

    service.queueCloudSave('user-1', mockPresentation('Temporary edit'), metadata);
    service.queueCloudSave('user-1', savedVersion, metadata);
    await vi.advanceTimersByTimeAsync(1200);

    expect(cloudDb.savePresentation).toHaveBeenCalledTimes(1);
    expect(cloudDb.savePresentation).toHaveBeenLastCalledWith('user-1', expect.objectContaining({
      title: 'Saved version'
    }));
    expect(service.cloudSyncState()).toBe('synced');
  });

  it('cancels pending writes when the authenticated account changes', async () => {
    service.queueCloudSave('user-1', mockPresentation(), {
      slideTheme: 'cosmic',
      exportTheme: 'professional',
      transitionStyle: 'fade'
    });
    service.setActiveCloudUser('user-2');

    await vi.advanceTimersByTimeAsync(1200);

    expect(cloudDb.savePresentation).not.toHaveBeenCalled();
    expect(service.cloudSyncState()).toBe('idle');
  });

  it('loads cloud presentations for the active account and refuses stale account context', async () => {
    const cloudPresentation: FirebasePresentation = {
      ...mockPresentation(),
      userId: 'user-1',
      updatedAt: '2026-12-30T11:00:00.000Z'
    };
    cloudDb.loadPresentations.mockResolvedValue([cloudPresentation]);

    await expect(service.loadCloudPresentations('user-1')).resolves.toEqual([cloudPresentation]);
    expect(service.cloudSyncState()).toBe('synced');
    await expect(service.loadCloudPresentations('user-2')).rejects.toThrow('CLOUD_USER_CONTEXT_CHANGED');
  });

  it('loads owner-scoped cloud deletion markers for cross-device history cleanup', async () => {
    const deletion = {
      id: 'presentation-1',
      userId: 'user-1',
      deletedAt: '2026-12-30T12:00:00.000Z'
    };
    cloudDb.loadPresentationDeletions.mockResolvedValue([deletion]);

    await expect(service.loadCloudPresentationDeletions('user-1')).resolves.toEqual([deletion]);
    expect(cloudDb.loadPresentationDeletions).toHaveBeenCalledWith('user-1');
    await expect(service.loadCloudPresentationDeletions('user-2')).rejects.toThrow('CLOUD_USER_CONTEXT_CHANGED');
  });

  it('waits for a pending write before deleting the cloud presentation', async () => {
    service.queueCloudSave('user-1', mockPresentation(), {
      slideTheme: 'cosmic',
      exportTheme: 'professional',
      transitionStyle: 'fade'
    });
    await vi.advanceTimersByTimeAsync(1200);
    await Promise.resolve();

    await service.deleteCloudPresentation('user-1', 'presentation-1');

    expect(cloudDb.savePresentation).toHaveBeenCalledTimes(1);
    expect(cloudDb.deletePresentation).toHaveBeenCalledWith('user-1', 'presentation-1');
  });
});
