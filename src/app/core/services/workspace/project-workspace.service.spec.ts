import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectWorkspaceService } from './project-workspace.service';
import { AuthService } from './auth.service';
import { CloudDbService } from './cloud-db.service';
import { AcademicProject } from '../../models/project-workspace.model';

describe('ProjectWorkspaceService', () => {
  let service: ProjectWorkspaceService;
  let authLoading: ReturnType<typeof signal<boolean>>;
  let authUser: ReturnType<typeof signal<{ uid: string; email: string; emailVerified: boolean } | null>>;
  let cloudDb: {
    loadAcademicProjects: ReturnType<typeof vi.fn>;
    saveAcademicProject: ReturnType<typeof vi.fn>;
    deleteAcademicProject: ReturnType<typeof vi.fn>;
  };
  let failCloudRead = false;
  const projectsByUser = new Map<string, AcademicProject[]>();

  async function settleEffects(): Promise<void> {
    TestBed.tick();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    TestBed.tick();
    await Promise.resolve();
  }

  beforeEach(async () => {
    localStorage.clear();
    projectsByUser.clear();
    failCloudRead = false;
    authLoading = signal(false);
    authUser = signal({
      uid: 'user-a',
      email: 'a@example.test',
      emailVerified: true
    });
    cloudDb = {
      loadAcademicProjects: vi.fn(async (uid: string) => {
        if (failCloudRead) throw new Error('Firestore unavailable');
        return projectsByUser.get(uid) ?? [];
      }),
      saveAcademicProject: vi.fn(async () => undefined),
      deleteAcademicProject: vi.fn(async () => undefined)
    };

    TestBed.configureTestingModule({
      providers: [
        ProjectWorkspaceService,
        {
          provide: AuthService,
          useValue: {
            isLoading: authLoading,
            currentUser: authUser
          }
        },
        { provide: CloudDbService, useValue: cloudDb }
      ]
    });

    service = TestBed.inject(ProjectWorkspaceService);
    await settleEffects();
  });

  it('constructs and loads an account-scoped initial workspace', () => {
    expect(service).toBeTruthy();
    expect(service.projects().length).toBe(1);
    expect(service.projects()[0].title).toBe('پڕۆژەی نوێ');
    expect(service.projects()[0].ownerEmail).toBe('a@example.test');
    expect(service.syncState()).toBe('synced');
  });

  it('creates projects and queues an owner-scoped cloud save', async () => {
    const initialProjectsCount = service.projects().length;
    const newProject = service.createProject(
      'سیمیناری ژیری دەستکرد',
      'تەوەرێکی ئەکادیمی',
      'bachelor'
    );

    expect(service.projects().length).toBe(initialProjectsCount + 1);
    expect(newProject.title).toBe('سیمیناری ژیری دەستکرد');
    expect(service.activeProjectId()).toBe(newProject.id);

    await settleEffects();
    expect(cloudDb.saveAcademicProject).toHaveBeenCalledWith('user-a', newProject);
    expect(localStorage.getItem('ai_academic_projects_v26_user-a')).not.toBeNull();
  });

  it('never exposes projects from a previous account after an account switch', async () => {
    const firstUserProject = service.createProject(
      'پڕۆژەی تایبەتی هەژماری یەکەم',
      'بابەتی یەکەم',
      'bachelor'
    );
    await settleEffects();

    authUser.set({
      uid: 'user-b',
      email: 'b@example.test',
      emailVerified: true
    });
    await settleEffects();

    expect(service.projects().every(project => !project.id.includes(firstUserProject.id))).toBe(true);
    expect(service.projects().every(project => project.ownerEmail === 'b@example.test')).toBe(true);

    const firstUserStorage = JSON.parse(
      localStorage.getItem('ai_academic_projects_v26_user-a') || '[]'
    ) as AcademicProject[];
    const secondUserStorage = JSON.parse(
      localStorage.getItem('ai_academic_projects_v26_user-b') || '[]'
    ) as AcademicProject[];

    expect(firstUserStorage.some(project => project.id === firstUserProject.id)).toBe(true);
    expect(secondUserStorage.some(project => project.id === firstUserProject.id)).toBe(false);
  });

  it('keeps local data and can retry synchronization after a temporary cloud read failure', async () => {
    failCloudRead = true;
    authUser.set({
      uid: 'user-c',
      email: 'c@example.test',
      emailVerified: true
    });
    await settleEffects();

    expect(service.syncState()).toBe('error');
    const localProject = service.createProject('پڕۆژەی ئۆفلاین', 'بابەتی تاقیکردنەوە');
    expect(localStorage.getItem('ai_academic_projects_v26_user-c')).not.toBeNull();

    failCloudRead = false;
    await service.retryCloudSync();
    await settleEffects();

    expect(service.projects().some(project => project.id === localProject.id)).toBe(true);
    expect(cloudDb.saveAcademicProject).toHaveBeenCalledWith('user-c', localProject);
  });

  it('calculates dashboard metrics from project evidence and output readiness', async () => {
    const stats = service.dashboardStats();
    expect(stats.totalProjects).toBeGreaterThanOrEqual(1);
    expect(stats.exportReadyCount).toBe(0);

    service.updateActiveProjectData(undefined, undefined, undefined, undefined, {
      id: 'doc-1',
      title: 'Test document',
      academicLevel: 'bachelor',
      language: 'ckb',
      citationStyle: 'APA7',
      sections: [],
      sources: [],
      claims: [],
      citations: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    expect(service.dashboardStats().exportReadyCount).toBe(1);
  });
});
