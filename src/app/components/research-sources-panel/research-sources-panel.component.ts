import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ProjectWorkspaceService } from '../../core/services/workspace/project-workspace.service';
import { Source, SourceVerificationStatus } from '../../core/models/research.model';
import { SourceDiscoveryService } from '../../core/services/academic/source-discovery.service';
import { SourceVerificationService } from '../../core/services/academic/source-verification.service';

@Component({
  selector: 'app-research-sources-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule],
  templateUrl: './research-sources-panel.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResearchSourcesPanelComponent {
  readonly workspaceService = inject(ProjectWorkspaceService);
  private readonly sourceDiscovery = inject(SourceDiscoveryService);
  private readonly sourceVerification = inject(SourceVerificationService);

  readonly isAddingSource = signal<boolean>(false);
  readonly formError = signal<string>('');
  readonly isSearchingSources = signal<boolean>(false);
  readonly searchError = signal<string>('');
  readonly searchResults = signal<Source[]>([]);
  readonly verifyingSourceIds = signal<string[]>([]);
  readonly addingSourceIds = signal<string[]>([]);

  searchQuery = '';
  sourceTitle = '';
  sourceAuthors = '';
  sourceYear: number | null = null;
  sourceDoi = '';

  toggleAddSource(): void {
    this.formError.set('');
    this.isAddingSource.update(value => !value);
  }

  async searchSources(): Promise<void> {
    const query = this.searchQuery.trim();
    const projectId = this.workspaceService.activeProject()?.id;
    if (!query || !projectId || this.isSearchingSources()) return;

    this.isSearchingSources.set(true);
    this.searchError.set('');
    this.searchResults.set([]);

    try {
      const result = await this.sourceDiscovery.searchWithResilience(query, {
        limit: 10,
        page: 1,
        // Search results are displayed quickly; verification runs when the user adds a record.
        autoVerify: false
      });
      if (this.workspaceService.activeProject()?.id !== projectId) {
        this.searchError.set('پڕۆژەی چالاک گۆڕاوە؛ ئەنجامی گەڕان بۆ پڕۆژەی چالاکی نوێ نیشان نەدرا.');
        return;
      }
      this.searchResults.set(result.results);
      if (result.results.length === 0) {
        this.searchError.set(result.providerErrors?.length
          ? 'دابینکەرە دەرەکییەکان وەڵامی دروستیان نەگەڕاندەوە. دواتر هەوڵ بدەرەوە.'
          : 'هیچ تۆمارێکی گونجاو لە Crossref یان OpenAlex نەدۆزرایەوە.');
      } else if (result.providerErrors?.length) {
        this.searchError.set(`هەندێک دابینکەر وەڵامی نەدا؛ ئەنجامە بەردەستەکان نیشان دراون (${result.providerErrors.length}).`);
      }
    } catch (error: unknown) {
      this.searchError.set(error instanceof Error ? error.message : 'گەڕانی سەرچاوە سەرکەوتوو نەبوو.');
    } finally {
      this.isSearchingSources.set(false);
    }
  }

  async addDiscoveredSource(source: Source): Promise<void> {
    const project = this.workspaceService.activeProject();
    if (!project) {
      this.searchError.set('هیچ پڕۆژەیەکی چالاک نییە.');
      return;
    }

    const sourceDoi = source.metadata.doi?.toLowerCase();
    const duplicate = project.sources.some(existing =>
      existing.id === source.id ||
      Boolean(sourceDoi && existing.metadata.doi?.toLowerCase() === sourceDoi)
    );
    if (duplicate) {
      this.searchResults.update(results => results.filter(result => result.id !== source.id));
      this.searchError.set('ئەم سەرچاوەیە پێشتر لە پڕۆژەکەدا هەیە.');
      return;
    }

    this.addingSourceIds.update(ids => [...ids, source.id]);
    let sourceToSave = source;
    try {
      const verification = await this.sourceVerification.verifySource(source);
      sourceToSave = {
        ...source,
        metadata: { ...source.metadata, verificationStatus: verification.status },
        verificationResult: verification,
        provenance: {
          ...source.provenance,
          verificationTimestamp: verification.verifiedAt,
          verificationProvider: verification.verificationProvider
        }
      };
    } catch {
      // Preserve the registry result, but never upgrade it when verification fails.
      sourceToSave = {
        ...source,
        metadata: { ...source.metadata, verificationStatus: 'unverified' },
        verificationResult: undefined
      };
    } finally {
      this.addingSourceIds.update(ids => ids.filter(id => id !== source.id));
    }

    if (this.workspaceService.activeProject()?.id !== project.id) {
      this.searchError.set('پڕۆژەی چالاک گۆڕاوە؛ سەرچاوەکە بۆ پڕۆژەی پێشوو زیاد نەکرا.');
      return;
    }

    const latestProject = this.workspaceService.activeProject();
    if (!latestProject) return;
    const latestDuplicate = latestProject.sources.some(existing =>
      existing.id === sourceToSave.id ||
      Boolean(sourceDoi && existing.metadata.doi?.toLowerCase() === sourceDoi)
    );
    if (latestDuplicate) {
      this.searchError.set('ئەم سەرچاوەیە لە کاتی پشکنین زیاد کراوە.');
      return;
    }

    this.workspaceService.updateActiveProjectData([sourceToSave, ...latestProject.sources]);
    this.searchResults.update(results => results.filter(result => result.id !== source.id));
    this.searchError.set(sourceToSave.metadata.verificationStatus === 'verified'
      ? 'سەرچاوە زیاد کرا و ناسنامەی بیبلیۆگرافی لە تۆمارە دەرەکییەکاندا پشتڕاست کرایەوە.'
      : sourceToSave.metadata.verificationStatus === 'partially_verified'
        ? 'سەرچاوە زیاد کرا؛ هەندێک خانەی بیبلیۆگرافی هێشتا بەشەکییە.'
        : 'سەرچاوە زیاد کرا، بەڵام پشتڕاستکردنەوەی دەرەکی تەواو نەبوو.');
  }

  async verifySavedSource(source: Source): Promise<void> {
    const project = this.workspaceService.activeProject();
    if (!project || this.verifyingSourceIds().includes(source.id)) return;

    this.verifyingSourceIds.update(ids => [...ids, source.id]);
    try {
      const result = await this.sourceVerification.verifySource(source);
      if (this.workspaceService.activeProject()?.id !== project.id) return;
      const latestProject = this.workspaceService.activeProject();
      if (!latestProject || latestProject.id !== project.id) return;
      const updatedSources = latestProject.sources.map(existing => existing.id === source.id
        ? {
            ...existing,
            metadata: { ...existing.metadata, verificationStatus: result.status },
            verificationResult: result,
            provenance: {
              ...existing.provenance,
              verificationTimestamp: result.verifiedAt,
              verificationProvider: result.verificationProvider
            }
          }
        : existing
      );
      this.workspaceService.updateActiveProjectData(updatedSources);
      this.searchError.set(this.getVerificationLabel(result.status));
    } catch (error: unknown) {
      this.searchError.set(error instanceof Error ? error.message : 'پشتڕاستکردنەوە سەرکەوتوو نەبوو.');
    } finally {
      this.verifyingSourceIds.update(ids => ids.filter(id => id !== source.id));
    }
  }

  addSource(): void {
    const title = this.sourceTitle.trim();
    if (!title) {
      this.formError.set('تکایە ناونیشانی سەرچاوە بنووسە.');
      return;
    }

    const currentProject = this.workspaceService.activeProject();
    if (!currentProject) {
      this.formError.set('هیچ پڕۆژەیەکی چالاک نەدۆزرایەوە.');
      return;
    }

    const parsedYear = this.sourceYear === null || this.sourceYear === undefined
      ? undefined
      : Number(this.sourceYear);
    const currentYear = new Date().getFullYear();
    if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1500 || parsedYear > currentYear + 1)) {
      this.formError.set(`ساڵی بڵاوبوونەوە دەبێت لە نێوان 1500 و ${currentYear + 1} بێت، یان بەتاڵ بهێڵرێتەوە.`);
      return;
    }

    const cleanDoiOrUrl = this.sourceDoi.trim();
    const isDoi = /^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i.test(cleanDoiOrUrl);
    const isUrl = /^https?:\/\//i.test(cleanDoiOrUrl);
    if (cleanDoiOrUrl && !isDoi && !isUrl) {
      this.formError.set('فۆرماتی DOI یان بەستەر نادروستە (نموونە: 10.1000/xyz یان https://...).');
      return;
    }

    const authors = this.sourceAuthors
      .split(/[،؛;]/)
      .map(author => author.trim())
      .filter(author => author.length > 0);
    const sourceId = `manual-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const doiUrlMatch = cleanDoiOrUrl.match(/^https?:\/\/(?:dx\.)?doi\.org\/(.+)$/i);
    let doiFromUrl: string | undefined;
    if (doiUrlMatch?.[1]) {
      try { doiFromUrl = decodeURIComponent(doiUrlMatch[1]); } catch { doiFromUrl = doiUrlMatch[1]; }
    }
    const doi = isDoi ? cleanDoiOrUrl : doiFromUrl;
    const url = isUrl ? cleanDoiOrUrl : (doi ? `https://doi.org/${doi}` : undefined);

    const newSource: Source = {
      id: sourceId,
      metadata: {
        title,
        authors,
        publicationYear: parsedYear,
        doi,
        url,
        sourceType: 'journal_article',
        verificationStatus: 'unverified'
      },
      addedAt: nowIso,
      provenance: {
        sourceProvider: 'user_input',
        retrievalTimestamp: nowIso,
        transformationHistory: []
      },
      verificationResult: {
        sourceId,
        status: 'unverified',
        verifiedAt: nowIso,
        verificationProvider: 'Awaiting Crossref/OpenAlex lookup',
        checks: [],
        fieldVerifications: [],
        confidence: 0,
        warnings: ['تۆمارکراوە لەلایەن بەکارهێنەرەوە؛ هێشتا لە تۆماری دەرەکی پشتڕاست نەکراوەتەوە.'],
        errors: []
      }
    };

    this.workspaceService.updateActiveProjectData([newSource, ...currentProject.sources]);
    this.sourceTitle = '';
    this.sourceAuthors = '';
    this.sourceYear = null;
    this.sourceDoi = '';
    this.formError.set('');
    this.isAddingSource.set(false);
  }

  getVerificationLabel(status: SourceVerificationStatus | undefined): string {
    switch (status) {
      case 'verified': return 'پشتڕاستکراو لە تۆمار';
      case 'partially_verified': return 'پشتڕاستکردنەوەی بەشەکی';
      case 'rejected': return 'ناسنامە ناگونجێت';
      default: return 'پشتڕاست نەکراوە';
    }
  }

  getVerificationClass(status: SourceVerificationStatus | undefined): string {
    switch (status) {
      case 'verified': return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      case 'partially_verified': return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'rejected': return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      default: return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  }

  getClaimStatusClass(status: string): string {
    switch (status) {
      case 'supported': return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
      case 'contradicted': return 'bg-rose-500/15 text-rose-300 border border-rose-500/30';
      default: return 'bg-slate-800 text-slate-300 border border-slate-700';
    }
  }

  getClaimStatusLabel(status: string): string {
    switch (status) {
      case 'supported': return 'پشتگیریکراو ✓';
      case 'contradicted': return 'دژبەیەک ⚠';
      default: return 'پشتڕاست نەکراوە';
    }
  }
}
