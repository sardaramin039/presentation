import { TestBed } from '@angular/core/testing';
import { DataVisualizationService } from './data-visualization.service';
import { DataClassificationService } from '../evidence/data-classification.service';
import { ChartSelectionService } from './chart-selection.service';
import { InfographicPlanningService } from './infographic-planning.service';
import { ScientificDiagramService } from './scientific-diagram.service';
import { VisualizationValidationService } from '../validation/visualization-validation.service';
import { VisualizationAccessibilityService } from './visualization-accessibility.service';
import { SlidePlan, VisualizationRequest } from '../../models/presentation.model';

describe('DataVisualizationService', () => {
  let service: DataVisualizationService;

  beforeEach(() => {
    service = new DataVisualizationService();
  });

  const mockSlidePlan: SlidePlan = {
    slideNumber: 3,
    title: 'شیکاری ڕێژەی سەرکەوتن',
    purpose: 'analyze',
    slideType: 'data',
    layoutIntent: 'data_viz',
    contentPlan: {
      supportingClaims: [{
        id: 'c1',
        statement: 'ڕێژەی گەشەی ئابووری',
        status: 'supported'
      }],
      evidence: [
        {
          id: 'ev1',
          claimId: 'c1',
          sourceId: 's1',
          evidenceType: 'statistical',
          extractedSnippet: 'ڕێژەی گەشە ٪۸٥ بەپێی ئاماری ۲۰۲٤',
          location: { page: '12' },
          confidenceScore: 0.95,
          verificationStatus: 'verified',
          provenance: { sourceProvider: 'internal', retrievalTimestamp: '2026', transformationHistory: [] }
        }
      ],
      citations: [],
      keyTerms: [],
      explanation: 'شیکاری ئاماری',
      takeaway: 'گەشەی بەرچاو',
      blocks: []
    },
    evidenceMaps: [],
    citationMaps: [],
    densityStatus: 'optimal',
    speakerNotes: '',
    visualIntentHints: ['quantitative_data'],
    dataVizType: 'bar_chart',
    dataVizDescription: 'ڕێژەی گەشەی ئابووری',
    imageRequired: false,
    traceabilityPath: ''
  };

  it('should mark only verified statistical evidence as factual and never invent series values', () => {
    const spec = service.generateDataVizSpec(mockSlidePlan);
    expect(spec).toBeDefined();
    expect(spec?.chartType).toBe('bar_chart');
    expect(spec?.hasRealData).toBe(true);
    expect(spec?.isFactual).toBe(true);
    expect(spec?.series).toBeUndefined();

    const unverifiedPlan: SlidePlan = {
      ...mockSlidePlan,
      contentPlan: {
        ...mockSlidePlan.contentPlan,
        evidence: mockSlidePlan.contentPlan.evidence.map(e => ({
          ...e,
          verificationStatus: 'unverified'
        }))
      }
    };
    const unverifiedSpec = service.generateDataVizSpec(unverifiedPlan);
    expect(unverifiedSpec?.hasRealData).toBe(false);
    expect(unverifiedSpec?.isFactual).toBe(false);

    const unsupportedClaimPlan: SlidePlan = {
      ...mockSlidePlan,
      contentPlan: {
        ...mockSlidePlan.contentPlan,
        supportingClaims: [{
          id: 'c1',
          statement: 'ڕێژەی گەشەی ئابووری',
          status: 'unsupported'
        }]
      }
    };
    const unsupportedClaimSpec = service.generateDataVizSpec(unsupportedClaimPlan);
    expect(unsupportedClaimSpec?.hasRealData).toBe(false);
    expect(unsupportedClaimSpec?.isFactual).toBe(false);

    const qualitativePlan: SlidePlan = {
      ...mockSlidePlan,
      contentPlan: {
        ...mockSlidePlan.contentPlan,
        evidence: mockSlidePlan.contentPlan.evidence.map(e => ({
          ...e,
          evidenceType: 'qualitative'
        }))
      }
    };
    const qualitativeSpec = service.generateDataVizSpec(qualitativePlan);
    expect(qualitativeSpec?.hasRealData).toBe(false);
    expect(qualitativeSpec?.isFactual).toBe(false);
  });

  it('does not mark chart evidence as verified unless the matching evidence map is verified', () => {
    const chart = service.generateChartSpecification(mockSlidePlan);
    expect(chart).toBeDefined();
    expect(chart?.evidenceId).toBe('ev1');
    expect(chart?.dataStatus).toBe('unverified_data');
  });

  it('does not create synthetic numeric rows when no dataset is supplied', () => {
    const request: VisualizationRequest = {
      id: 'request-no-data',
      slideNumber: 1,
      topic: 'test topic',
      academicLevel: 'bachelor',
      contentBlockText: 'test'
    };

    const plan = service.processVisualizationRequest(request);
    expect(plan.recommendation.chartType).toBe('notRecommended');
    expect(plan.recommendation.dataRequirementsSatisfied).toBe(false);
    expect(plan.provenance[0].verificationStatus).toBe('unverified');
    expect(plan.provenance[0].sourceId).toBe('source_root');
    expect(plan.validation.status).toBe('invalid');
  });

  it('never labels a supplied dataset provenance as verified without source evidence', () => {
    TestBed.configureTestingModule({
      providers: [
        DataVisualizationService,
        { provide: DataClassificationService, useValue: { classifyField: () => undefined } },
        { provide: ChartSelectionService, useValue: { recommendChart: () => ({ chartType: 'bar_chart', rationale: 'test' }) } },
        { provide: InfographicPlanningService, useValue: { planInfographic: () => ({ infographicType: 'conceptInfographic' }) } },
        { provide: ScientificDiagramService, useValue: { planDiagram: () => ({ diagramType: 'flow' }) } },
        { provide: VisualizationValidationService, useValue: { validateVisualization: () => ({ valid: true, status: 'valid' }) } },
        { provide: VisualizationAccessibilityService, useValue: { auditAccessibility: () => ({ accessibleDescription: 'test', recommendations: [], isAccessible: true }) } }
      ]
    });
    const visualService = TestBed.inject(DataVisualizationService);
    const plan = visualService.processVisualizationRequest({
      id: 'request-1',
      slideNumber: 1,
      topic: 'test topic',
      academicLevel: 'bachelor',
      contentBlockText: 'test',
      data: {
        datasets: [{ id: 'dataset-1', title: 'manual dataset', fields: [], rows: [] }],
        provenance: []
      }
    });

    expect(plan.provenance[0].verificationStatus).toBe('unverified');
    expect(plan.provenance[0].sourceId).toBe('source_root');
  });

  it('should recommend line_chart for time series description', () => {
    const chartType = service.recommendChartType('گۆڕانکارییەکانی ساڵانی ۲۰۲۰ تا ۲۰۲٤');
    expect(chartType).toBe('line_chart');
  });
});
