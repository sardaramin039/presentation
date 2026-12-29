import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ProjectWorkspaceService } from '../../core/services/workspace/project-workspace.service';
import { Source } from '../../core/models/research.model';

@Component({
  selector: 'app-research-sources-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule],
  templateUrl: './research-sources-panel.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResearchSourcesPanelComponent {
  readonly workspaceService = inject(ProjectWorkspaceService);

  readonly isAddingSource = signal<boolean>(false);
  readonly formError = signal<string>('');

  sourceTitle = '';
  sourceAuthors = '';
  sourceYear = new Date().getFullYear();
  sourceDoi = '';

  toggleAddSource(): void {
    this.formError.set('');
    this.isAddingSource.update(v => !v);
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

    const currentYear = new Date().getFullYear();
    const parsedYear = Number(this.sourceYear);
    if (!Number.isFinite(parsedYear) || parsedYear < 1800 || parsedYear > currentYear + 1) {
      this.formError.set(`ساڵی بڵاوبوونەوە دەبێت لە نێوان 1800 و ${currentYear + 1} بێت.`);
      return;
    }

    const cleanDoi = this.sourceDoi.trim();
    if (cleanDoi && !/^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i.test(cleanDoi) && !/^https?:\/\//i.test(cleanDoi)) {
      this.formError.set('فۆرماتی DOI یان بەستەر نادروستە (نموونە: 10.1000/xyz یان https://...).');
      return;
    }

    const authors = this.sourceAuthors
      .split(/[،,]/)
      .map(a => a.trim())
      .filter(a => a.length > 0);
    const sourceId = `src-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const newSource: Source = {
      id: sourceId,
      metadata: {
        title,
        authors: authors.length > 0 ? authors : ['نووسەری تۆمارنەکراو'],
        publicationYear: Math.trunc(parsedYear),
        doi: /^10\./i.test(cleanDoi) ? cleanDoi : undefined,
        url: /^https?:\/\//i.test(cleanDoi) ? cleanDoi : undefined,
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
        verificationProvider: 'user_input',
        checks: [],
        fieldVerifications: [],
        confidence: 0.5,
        warnings: ['تۆمارکراوە لەلایەن بەکارهێنەرەوە؛ هێشتا لە سەرچاوەی دەرەکیدا پشتڕاست نەکراوەتەوە.'],
        errors: []
      }
    };

    const updatedSources = [newSource, ...currentProject.sources];
    this.workspaceService.updateActiveProjectData(updatedSources);

    // Reset Form
    this.sourceTitle = '';
    this.sourceAuthors = '';
    this.sourceYear = currentYear;
    this.sourceDoi = '';
    this.formError.set('');
    this.isAddingSource.set(false);
  }

  getClaimStatusClass(status: string): string {
    switch (status) {
      case 'supported':
        return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
      case 'contradicted':
        return 'bg-rose-500/15 text-rose-300 border border-rose-500/30';
      case 'unverified':
      default:
        return 'bg-slate-800 text-slate-300 border border-slate-700';
    }
  }

  getClaimStatusLabel(status: string): string {
    switch (status) {
      case 'supported':
        return 'سەلمێنراو ✓';
      case 'contradicted':
        return 'دژبەیەک ⚠';
      case 'unverified':
      default:
        return 'سەلمێننەکراو';
    }
  }
}
