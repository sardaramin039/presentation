import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { MamLibraryDashboardComponent } from './mam-library-dashboard.component';
import { ProjectWorkspaceService } from '../../core/services/workspace/project-workspace.service';
import { PresentationService } from '../../core/services/presentation/presentation.service';
import { Source } from '../../core/models/research.model';

describe('MamLibraryDashboardComponent (Simplified Local Hub)', () => {
  let component: MamLibraryDashboardComponent;
  let workspaceService: ProjectWorkspaceService;
  let presentationService: PresentationService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ProjectWorkspaceService, PresentationService]
    });

    workspaceService = TestBed.inject(ProjectWorkspaceService);
    presentationService = TestBed.inject(PresentationService);
    component = TestBed.runInInjectionContext(() => new MamLibraryDashboardComponent());
  });

  it('should create cleanly without external search API dependencies', () => {
    expect(component).toBeTruthy();
    expect(component.activeTab()).toBe('presentations');
  });

  it('should format local workspace sources into APA7 and insert into active presentation', () => {
    const project = workspaceService.createProject('توێژینەوەی نموونەیی', 'bachelor');
    const localSource: Source = {
      id: 'local_src_1',
      addedAt: new Date().toISOString(),
      metadata: {
        title: 'Foundations of Modern Pedagogy',
        authors: ['Smith, John'],
        publicationYear: 2024,
        journal: 'Education Quarterly',
        doi: '10.1000/test-local',
        sourceType: 'journal_article',
        verificationStatus: 'unverified'
      },
      provenance: {
        sourceProvider: 'user_input',
        retrievalTimestamp: new Date().toISOString(),
        transformationHistory: []
      }
    };
    workspaceService.updateActiveProjectData([localSource]);

    presentationService.setPresentation({
      id: 'pres_local_1',
      title: 'نموونە',
      topic: 'پەروەردە',
      academicLevel: 'bachelor',
      createdAt: new Date().toISOString(),
      slides: [
        { slideNumber: 1, title: 'پێشەکی', points: ['خاڵ'], speakerNotes: '', visualSuggestion: '' }
      ]
    });

    expect(project).toBeTruthy();
    expect(component.localArticles().length).toBe(1);
    expect(component.formattedCitation()).toContain('Smith');

    component.insertReferenceToPresentation(component.localArticles()[0]);
    expect(presentationService.currentPresentation()?.verifiedReferences?.length).toBe(1);
  });
});
