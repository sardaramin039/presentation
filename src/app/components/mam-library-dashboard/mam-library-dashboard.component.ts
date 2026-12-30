import { Component, ChangeDetectionStrategy, inject, signal, computed, output, OnDestroy, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { ProjectWorkspaceService } from '../../core/services/workspace/project-workspace.service';
import { HistoryService } from '../../core/services/workspace/history.service';
import { AuthService } from '../../core/services/workspace/auth.service';
import { APA7Formatter } from '../../core/formatters/apa7-formatter';
import { IEEEFormatter } from '../../core/formatters/ieee-formatter';
import { MLA9Formatter } from '../../core/formatters/mla9-formatter';
import { ChicagoAuthorDateFormatter as ChicagoFormatter } from '../../core/formatters/chicago-author-date-formatter';
import { HarvardFormatter } from '../../core/formatters/harvard-formatter';
import { CitationFormatter } from '../../core/formatters/citation-formatter.interface';
import { AcademicLevel, Presentation } from '../../core/models/presentation.model';
import { Source } from '../../core/models/research.model';
import { ResearchArticle, NavItem } from './mam-library-dashboard.model';
import { isSafeMediaUrl } from '../../core/utils/presentation-extras.util';

export type DashboardCitationStyle = 'APA7' | 'IEEE' | 'MLA9' | 'Chicago' | 'Harvard';

@Component({
  selector: 'app-mam-library-dashboard',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  templateUrl: './mam-library-dashboard.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MamLibraryDashboardComponent implements OnDestroy {
  readonly presentationService = inject(PresentationService);
  readonly workspaceService = inject(ProjectWorkspaceService);
  private readonly historyService = inject(HistoryService);
  private readonly authService = inject(AuthService);

  private readonly formatters: Record<DashboardCitationStyle, CitationFormatter> = {
    APA7: new APA7Formatter(),
    IEEE: new IEEEFormatter(),
    MLA9: new MLA9Formatter(),
    Chicago: new ChicagoFormatter(),
    Harvard: new HarvardFormatter()
  };

  readonly openEditor = output<{ topic?: string; level?: AcademicLevel }>();

  readonly activeTab = signal<'presentations' | 'sources'>('presentations');
  readonly searchQuery = signal<string>('');
  readonly selectedArticle = signal<ResearchArticle | null>(null);
  readonly citationStyle = signal<DashboardCitationStyle>('APA7');
  readonly copiedCitation = signal<boolean>(false);
  readonly referenceFeedback = signal<string>('');
  readonly savedPresentations = signal<Presentation[]>([]);

  private readonly userHistoryEffect = effect(() => {
    const loading = this.authService.isLoading();
    const user = this.authService.currentUser();
    if (!loading) this.savedPresentations.set(this.historyService.loadHistory(user?.uid));
  });

  private feedbackTimer: ReturnType<typeof setTimeout> | null = null;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  readonly citationStyles: DashboardCitationStyle[] = ['APA7', 'IEEE', 'MLA9', 'Chicago', 'Harvard'];

  readonly navItems: NavItem[] = [
    { id: 'presentations', label: 'پڕۆژەکانم', icon: 'slideshow' },
    { id: 'sources', label: 'سەرچاوەکانم', icon: 'menu_book' }
  ];

  readonly localArticles = computed<ResearchArticle[]>(() => {
    const project = this.workspaceService.activeProject();
    if (!project) return [];
    const query = this.searchQuery().trim().toLowerCase();

    return project.sources
      .map(src => this.mapSourceToResearchArticle(src))
      .filter(art => {
        if (!query) return true;
        return (
          art.title.toLowerCase().includes(query) ||
          art.author.toLowerCase().includes(query) ||
          (art.doi?.toLowerCase().includes(query) ?? false)
        );
      });
  });

  readonly filteredPresentations = computed<Presentation[]>(() => {
    const query = this.searchQuery().trim().toLowerCase();
    return this.savedPresentations().filter(pres => {
      if (!query) return true;
      return (
        pres.title.toLowerCase().includes(query) ||
        pres.topic.toLowerCase().includes(query)
      );
    });
  });

  readonly citationTargetArticle = computed<ResearchArticle | null>(() => {
    return this.selectedArticle() || this.localArticles()[0] || null;
  });

  readonly formattedCitation = computed<string>(() => {
    const art = this.citationTargetArticle();
    if (!art) return '';
    const formatter = this.formatters[this.citationStyle()] || this.formatters.APA7;
    return formatter.formatReference({ source: art.source, citationNumber: 1 });
  });

  private mapSourceToResearchArticle(source: Source): ResearchArticle {
    const meta = source.metadata;
    const authors = meta.authors && meta.authors.length > 0 ? meta.authors : [];
    return {
      id: source.id,
      title: meta.title || 'سەرچاوەی بێ ناونیشان',
      author: authors.length > 0 ? authors.join('، ') : 'نووسەری تۆمارنەکراو',
      authors,
      journal: meta.journal,
      year: meta.publicationYear,
      academicLevel: 'bachelor',
      abstract: meta.abstract ? meta.abstract.replace(/<[^>]+>/g, '').trim() : '',
      doi: meta.doi,
      url: isSafeMediaUrl(meta.url) ? meta.url : undefined,
      source
    };
  }

  insertReferenceToPresentation(article: ResearchArticle): void {
    const formatter = this.formatters[this.citationStyle()] || this.formatters.APA7;
    const formattedRef = formatter.formatReference({ source: article.source, citationNumber: 1 });
    const added = this.presentationService.addVerifiedReference(formattedRef);
    this.showFeedback(
      added
        ? 'سەرچاوەکە بۆ پێشکەشکردنی چالاک زیادکرا.'
        : 'سەرچاوەکە پێشتر تۆمارکراوە یان هیچ پێشکەشکردنێک کراوە نییە.'
    );
  }

  openPresentation(pres: Presentation): void {
    this.presentationService.setPresentation(pres);
    this.openEditor.emit({});
  }

  deletePresentation(id: string, event: Event): void {
    event.stopPropagation();
    const user = this.authService.currentUser();
    this.savedPresentations.set(
      this.historyService.deleteFromHistory(this.savedPresentations(), id, user?.uid)
    );
  }

  launchStudio(): void {
    this.openEditor.emit({});
  }

  getLevelLabel(level: AcademicLevel): string {
    switch (level) {
      case 'qutabxana': return 'قوتابخانە';
      case 'bachelor': return 'بەکالۆریۆس';
      case 'postgrad': return 'ماستەر و دکتۆرا';
      default: return level;
    }
  }

  copyCitation(): void {
    const text = this.formattedCitation();
    if (!text) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => undefined);
    }
    this.copiedCitation.set(true);
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => this.copiedCitation.set(false), 2000);
  }

  private showFeedback(message: string): void {
    this.referenceFeedback.set(message);
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => this.referenceFeedback.set(''), 3000);
  }

  ngOnDestroy(): void {
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    if (this.copyTimer) clearTimeout(this.copyTimer);
  }
}
