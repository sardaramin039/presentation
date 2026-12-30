import { Injectable, signal, computed, effect, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  AcademicProject,
  AcademicProjectVersion,
  AcademicComment,
  ProjectDashboardStats,
  UserRole
} from '../../models/project-workspace.model';
import { Source, Claim, Evidence, Citation } from '../../models/research.model';
import { AcademicDocument } from '../../models/academic-writing.model';
import { PresentationPlan } from '../../models/presentation.model';
import { AuthService } from './auth.service';
import { CloudDbService } from './cloud-db.service';

type ProjectSyncState = 'loading' | 'local' | 'syncing' | 'synced' | 'error';

@Injectable({
  providedIn: 'root'
})
export class ProjectWorkspaceService {
  private readonly STORAGE_KEY = 'ai_academic_projects_v26';
  private readonly authService = inject(AuthService);
  private readonly cloudDb = inject(CloudDbService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  public projects = signal<AcademicProject[]>([]);
  public activeProjectId = signal<string | null>(null);
  readonly syncState = signal<ProjectSyncState>('loading');
  readonly syncError = signal<string | null>(null);

  private activeUid: string | null = null;
  private activeEmail = '';
  private authReady = false;
  private cloudSyncReady = false;
  private userSwitchSequence = 0;
  private readonly pendingSaves = new Map<string, Promise<void>>();

  public activeProject = computed(() => {
    const id = this.activeProjectId();
    if (!id) return this.projects()[0] || null;
    return this.projects().find(p => p.id === id) || null;
  });

  public dashboardStats = computed<ProjectDashboardStats>(() => {
    const list = this.projects();
    let totalSources = 0;
    let verifiedSourcesCount = 0;
    let totalEvidenceCount = 0;
    let totalClaimsCount = 0;
    let unverifiedClaimsCount = 0;
    let reviewPendingCount = 0;

    list.forEach(p => {
      totalSources += p.sources.length;
      verifiedSourcesCount += p.sources.filter(s => s.verificationResult?.status === 'verified').length;
      totalEvidenceCount += p.evidenceList.length;
      totalClaimsCount += p.claims.length;
      unverifiedClaimsCount += p.claims.filter(c => c.status !== 'supported').length;
      if (p.workflowSteps.some(step => step.status === 'pending' || step.status === 'in_review')) {
        reviewPendingCount++;
      }
    });

    return {
      totalProjects: list.length,
      totalSources,
      verifiedSourcesCount,
      totalEvidenceCount,
      totalClaimsCount,
      unverifiedClaimsCount,
      reviewPendingCount,
      exportReadyCount: list.filter(p => Boolean(p.currentDocument || p.currentPresentation)).length
    };
  });

  private readonly authStateEffect = effect(() => {
    const loading = this.authService.isLoading();
    const user = this.authService.currentUser();
    if (!this.isBrowser || loading) return;

    const uid = user?.uid ?? null;
    if (this.authReady && uid === this.activeUid) return;
    void this.switchUser(uid, user?.email ?? '');
  });

  constructor() {
    if (!this.isBrowser) this.syncState.set('local');
  }

  /**
   * Switches local storage and cloud data atomically when Firebase Auth changes.
   * Legacy unscoped data is retained as guest data and is never copied into a
   * newly signed-in account, preventing accidental cross-account disclosure.
   */
  private async switchUser(uid: string | null, email: string): Promise<void> {
    const sequence = ++this.userSwitchSequence;
    this.activeUid = uid;
    this.activeEmail = email;
    this.authReady = true;
    this.cloudSyncReady = false;
    this.projects.set([]);
    this.activeProjectId.set(null);
    this.syncError.set(null);
    this.syncState.set(uid ? 'loading' : 'local');

    // Capture local data before the network request, then re-read after it
    // resolves. Users may edit while cloud loading is in progress.
    let localProjects = this.loadFromStorage(uid);
    let cloudProjects: AcademicProject[] = [];
    let cloudLoaded = !uid;

    if (uid) {
      try {
        cloudProjects = await this.cloudDb.loadAcademicProjects(uid);
        cloudLoaded = true;
      } catch (error) {
        if (sequence !== this.userSwitchSequence) return;
        this.syncError.set(this.toSyncError(error));
        this.syncState.set('error');
      }
    }

    if (sequence !== this.userSwitchSequence) return;

    // Re-read the UID-scoped local store so edits made during the asynchronous
    // Firestore fetch participate in conflict resolution instead of being lost.
    localProjects = this.loadFromStorage(uid);
    this.cloudSyncReady = Boolean(uid && cloudLoaded);
    const merged = this.mergeProjects(localProjects, cloudProjects);
    this.projects.set(merged);
    this.activeProjectId.set(merged[0]?.id ?? null);
    this.saveToStorage();

    if (merged.length === 0) {
      this.createInitialDefaultProject(email);
      if (!uid) this.syncState.set('local');
      return;
    }

    if (!uid) {
      this.syncState.set('local');
      return;
    }

    if (!cloudLoaded) {
      this.syncState.set('error');
      return;
    }

    const remoteById = new Map(cloudProjects.map(project => [project.id, project]));
    for (const localProject of localProjects) {
      const remoteProject = remoteById.get(localProject.id);
      if (!remoteProject || this.getUpdatedAt(localProject) > this.getUpdatedAt(remoteProject)) {
        const mergedProject = merged.find(project => project.id === localProject.id);
        if (mergedProject) this.queueCloudSave(uid, mergedProject);
      }
    }

    if (this.syncState() !== 'syncing') this.syncState.set('synced');
  }

  /** Re-reads the remote state before retrying local-to-cloud synchronization. */
  async retryCloudSync(): Promise<void> {
    if (!this.isBrowser || !this.authReady) return;
    await this.switchUser(this.activeUid, this.activeEmail);
  }

  public createProject(
    title: string,
    topic: string,
    academicLevel: 'qutabxana' | 'bachelor' | 'postgrad' = 'bachelor',
    projectType: 'thesis' | 'dissertation' | 'seminar' | 'journal_article' | 'research_paper' | 'presentation' = 'thesis',
    userRole: UserRole = 'researcher',
    ownerEmail = this.activeEmail
  ): AcademicProject {
    const now = new Date().toISOString();
    const newProj: AcademicProject = {
      id: this.createProjectId(),
      title: String(title || 'پڕۆژەی نوێ').trim().slice(0, 300),
      topic: String(topic || '').trim().slice(0, 1000),
      academicLevel,
      projectType,
      ownerEmail: String(ownerEmail || '').slice(0, 256),
      userRole,
      sources: [],
      evidenceList: [],
      claims: [],
      citations: [],
      comments: [],
      workflowSteps: [
        {
          stepId: 'step-1',
          stageName: 'ڕەشنووسی سەرەتایی (Initial Draft)',
          reviewerRole: 'student',
          status: 'approved',
          comments: 'ڕەشنووسی سەرەتایی بونیاد نرا.'
        },
        {
          stepId: 'step-2',
          stageName: 'پێداچوونەوەی سەرپەرشتیار (Supervisor Review)',
          reviewerRole: 'supervisor',
          status: 'pending',
          comments: 'چاودێری و پێداچوونەوەی ئەکادیمی.'
        },
        {
          stepId: 'step-3',
          stageName: 'هەڵسەنگاندنی زانستیی کۆتایی (Academic Review)',
          reviewerRole: 'reviewer',
          status: 'pending',
          comments: 'پشکنینی سەرچاوە و بەڵگەکان.'
        }
      ],
      versions: [],
      createdAt: now,
      updatedAt: now
    };

    this.addVersionSnapshot(newProj, 'وەشانی سەرەتایی (Initial Version)', 'بونیادنانی پڕۆژە');
    this.projects.update(list => [newProj, ...list]);
    this.activeProjectId.set(newProj.id);
    this.persistProject(newProj);
    return newProj;
  }

  public setActiveProject(id: string): void {
    if (this.projects().some(project => project.id === id)) {
      this.activeProjectId.set(id);
    }
  }

  public updateActiveProjectData(
    sources?: Source[],
    evidenceList?: Evidence[],
    claims?: Claim[],
    citations?: Citation[],
    document?: AcademicDocument,
    presentation?: PresentationPlan
  ): void {
    const current = this.activeProject();
    if (!current) return;

    const updated: AcademicProject = {
      ...current,
      sources: sources ?? current.sources,
      evidenceList: evidenceList ?? current.evidenceList,
      claims: claims ?? current.claims,
      citations: citations ?? current.citations,
      currentDocument: document ?? current.currentDocument,
      currentPresentation: presentation ?? current.currentPresentation,
      updatedAt: new Date().toISOString()
    };

    this.projects.update(list => list.map(p => p.id === updated.id ? updated : p));
    this.persistProject(updated);
  }

  public createVersionSnapshot(versionLabel: string, summaryOfChanges: string): void {
    const current = this.activeProject();
    if (!current) return;

    const updated: AcademicProject = { ...current, versions: [...current.versions] };
    this.addVersionSnapshot(updated, versionLabel, summaryOfChanges);
    updated.updatedAt = new Date().toISOString();
    this.projects.update(list => list.map(p => p.id === updated.id ? updated : p));
    this.persistProject(updated);
  }

  public addComment(
    sectionTarget: string,
    commentText: string,
    authorRole: UserRole = 'supervisor',
    authorName = 'سەرپەرشتیاری ئەکادیمی'
  ): AcademicComment {
    const current = this.activeProject();
    const comment: AcademicComment = {
      id: this.createProjectId().replace('proj_', 'comment_'),
      projectId: current?.id || 'default',
      authorName,
      authorRole,
      sectionTarget,
      commentText,
      createdAt: new Date().toISOString(),
      resolved: false
    };

    if (current) {
      const updatedProject: AcademicProject = {
        ...current,
        comments: [...current.comments, comment],
        updatedAt: new Date().toISOString()
      };
      this.projects.update(list => list.map(p => p.id === current.id ? updatedProject : p));
      this.persistProject(updatedProject);
    }

    return comment;
  }

  public updateWorkflowStep(
    stepId: string,
    status: 'pending' | 'in_review' | 'approved' | 'revision_requested',
    comments: string
  ): void {
    const current = this.activeProject();
    if (!current) return;

    const hasStep = current.workflowSteps.some(s => s.stepId === stepId);
    if (hasStep) {
      const updatedProject: AcademicProject = {
        ...current,
        workflowSteps: current.workflowSteps.map(s =>
          s.stepId === stepId
            ? { ...s, status, comments, reviewedAt: new Date().toISOString() }
            : s
        ),
        updatedAt: new Date().toISOString()
      };
      this.projects.update(list => list.map(p => p.id === current.id ? updatedProject : p));
      this.persistProject(updatedProject);
    }
  }

  private createProjectId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return 'proj_' + crypto.randomUUID();
    }
    return 'proj_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  private createInitialDefaultProject(ownerEmail: string): void {
    this.createProject('پڕۆژەی نوێ', '', 'bachelor', 'thesis', 'researcher', ownerEmail);
  }

  private getStorageKey(uid: string | null): string {
    return this.STORAGE_KEY + '_' + (uid || 'guest');
  }

  private loadFromStorage(uid: string | null): AcademicProject[] {
    if (!this.isBrowser || typeof localStorage === 'undefined') return [];
    try {
      const scopedKey = this.getStorageKey(uid);
      let raw = localStorage.getItem(scopedKey);
      // Migrate the old unscoped key to guest storage only; never attach it to a user.
      if (!raw && !uid) {
        raw = localStorage.getItem(this.STORAGE_KEY);
        if (raw) localStorage.setItem(scopedKey, raw);
      }
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(this.isAcademicProject) : [];
    } catch {
      return [];
    }
  }

  private isAcademicProject(value: unknown): value is AcademicProject {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const project = value as Partial<AcademicProject>;
    return typeof project.id === 'string' &&
      /^[A-Za-z0-9_-]{1,128}$/.test(project.id) &&
      typeof project.title === 'string' &&
      typeof project.topic === 'string' &&
      Array.isArray(project.sources) &&
      Array.isArray(project.evidenceList) &&
      Array.isArray(project.claims) &&
      Array.isArray(project.citations) &&
      Array.isArray(project.comments) &&
      Array.isArray(project.workflowSteps) &&
      Array.isArray(project.versions);
  }

  private mergeProjects(local: AcademicProject[], remote: AcademicProject[]): AcademicProject[] {
    const merged = new Map<string, AcademicProject>();
    for (const project of remote) merged.set(project.id, project);
    for (const project of local) {
      const remoteProject = merged.get(project.id);
      if (!remoteProject || this.getUpdatedAt(project) > this.getUpdatedAt(remoteProject)) {
        merged.set(project.id, project);
      }
    }
    return [...merged.values()].sort((a, b) => this.getUpdatedAt(b) - this.getUpdatedAt(a));
  }

  private getUpdatedAt(project: AcademicProject): number {
    const value = Date.parse(project.updatedAt || project.createdAt || '');
    return Number.isFinite(value) ? value : 0;
  }

  private saveToStorage(): void {
    if (!this.isBrowser || !this.authReady || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(this.getStorageKey(this.activeUid), JSON.stringify(this.projects()));
    } catch {
      this.syncError.set('پاشەکەوتکردنی خۆجێیی سەرکەوتوو نەبوو؛ ڕەنگە بیرگەی وێب پڕ بووبێت.');
      this.syncState.set('error');
    }
  }

  private persistProject(project: AcademicProject): void {
    this.saveToStorage();
    if (this.activeUid && this.cloudSyncReady) this.queueCloudSave(this.activeUid, project);
    else if (!this.activeUid && this.authReady) this.syncState.set('local');
  }

  private queueCloudSave(uid: string, project: AcademicProject): void {
    const key = uid + ':' + project.id;
    const previous = this.pendingSaves.get(key) ?? Promise.resolve();
    this.syncState.set('syncing');
    const pending = previous
      .catch(() => undefined)
      .then(() => this.cloudDb.saveAcademicProject(uid, project))
      .then(() => {
        if (this.activeUid === uid) this.syncError.set(null);
      })
      .catch(error => {
        if (this.activeUid === uid) {
          this.syncError.set(this.toSyncError(error));
          this.syncState.set('error');
        }
      });
    this.pendingSaves.set(key, pending);
    void pending.then(() => {
      if (this.pendingSaves.get(key) === pending) this.pendingSaves.delete(key);
      const hasPendingForUser = [...this.pendingSaves.keys()].some(item => item.startsWith(uid + ':'));
      if (this.activeUid === uid && !hasPendingForUser && !this.syncError()) {
        this.syncState.set('synced');
      }
    });
  }

  private toSyncError(error: unknown): string {
    const code = error instanceof Error ? error.message : '';
    if (code === 'FIRESTORE_DOCUMENT_TOO_LARGE') {
      return 'قەبارەی پڕۆژەکە لە سنووری پاشەکەوتکردنی کلاود زیاترە؛ ناوەڕۆکەکە بەش بەش بکە.';
    }
    if (code === 'FIRESTORE_VERIFIED_EMAIL_REQUIRED') {
      return 'بۆ هاوکاتکردنی کلاود پێویستە هەژماری Google پشتڕاستکراو بێت.';
    }
    if (code === 'FIRESTORE_UNAVAILABLE') {
      return 'خزمەتگوزاری Firestore لە ئێستادا بەردەست نییە.';
    }
    return 'هاوکاتکردنی پڕۆژە لەگەڵ کلاود سەرکەوتوو نەبوو؛ داتاکە لە ئامێرەکەت پارێزراوە.';
  }

  private addVersionSnapshot(proj: AcademicProject, label: string, summary: string): void {
    const nextVer = (proj.versions.length || 0) + 1;
    const version: AcademicProjectVersion = {
      versionNumber: nextVer,
      versionLabel: label,
      timestamp: new Date().toISOString(),
      author: proj.ownerEmail,
      summaryOfChanges: summary,
      documentSnapshot: proj.currentDocument ? JSON.parse(JSON.stringify(proj.currentDocument)) : undefined,
      presentationSnapshot: proj.currentPresentation ? JSON.parse(JSON.stringify(proj.currentPresentation)) : undefined
    };
    proj.versions.unshift(version);
  }
}