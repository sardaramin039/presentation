import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { VisualizationValidationService } from './visualization-validation.service';
import { DataIntegrityGuardService } from '../evidence/data-integrity-guard.service';
import { StatisticalIntegrityService } from '../evidence/statistical-integrity.service';
import { VisualComplexityService } from '../visualization/visual-complexity.service';
import { VisualizationAccessibilityService } from '../visualization/visualization-accessibility.service';
import { VisualizationDataset, VisualizationRecommendation, VisualizationProvenance } from '../../models/visual-intelligence.model';

describe('VisualizationValidationService — provenance integrity', () => {
  function createService(): VisualizationValidationService {
    TestBed.configureTestingModule({
      providers: [
        VisualizationValidationService,
        { provide: DataIntegrityGuardService, useValue: { inspectDataset: () => ({ isValid: true, issues: [] }) } },
        { provide: StatisticalIntegrityService, useValue: { auditDataset: () => ({ isSafe: true, violations: [] }) } },
        { provide: VisualComplexityService, useValue: { evaluateComplexity: () => ({ isOverloaded: false }) } },
        { provide: VisualizationAccessibilityService, useValue: { auditAccessibility: () => ({ isAccessible: true, recommendations: [] }) } }
      ]
    });
    return TestBed.inject(VisualizationValidationService);
  }

  const dataset: VisualizationDataset = {
    id: 'dataset-1',
    title: 'Sample dataset',
    fields: [],
    rows: []
  };

  const recommendation = {
    chartType: 'bar_chart',
    rationale: 'test',
    confidenceScore: 1,
    dataRequirementsSatisfied: true,
    limitations: [],
    mappings: []
  } as VisualizationRecommendation;

  it('fails provenance and citation gates when no external source/evidence trace is present', () => {
    const result = createService().validateVisualization(dataset, recommendation, []);
    expect(result.provenancePass).toBe(false);
    expect(result.citationPass).toBe(false);
    expect(result.academicIntegrityPass).toBe(false);
    expect(result.status).toBe('warning');
  });

  it('passes provenance and citation gates only for explicitly verified source/evidence links', () => {
    const provenance: VisualizationProvenance[] = [{
      visualizationId: 'viz-1',
      datasetId: dataset.id,
      evidenceId: 'evidence-1',
      sourceId: 'source-1',
      providerName: 'Crossref',
      verificationStatus: 'verified',
      traceabilityPath: 'Claim -> Evidence -> Source -> Crossref'
    }];
    const result = createService().validateVisualization(dataset, recommendation, provenance);
    expect(result.provenancePass).toBe(true);
    expect(result.citationPass).toBe(true);
    expect(result.academicIntegrityPass).toBe(true);
  });
});

