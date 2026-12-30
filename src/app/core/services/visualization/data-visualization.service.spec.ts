import { TestBed } from '@angular/core/testing';
import { DataVisualizationService } from './data-visualization.service';
import { DataClassificationService } from '../evidence/data-classification.service';
import { ChartSelectionService } from './chart-selection.service';
import { InfographicPlanningService } from './infographic-planning.service';
import { ScientificDiagramService } from './scientific-diagram.service';
import { VisualizationValidationService } from '../validation/visualization-validation.service';
import { VisualizationAccessibilityService } from './visualization-accessibility.service';
import { SlidePlan } from '../../models/presentation.model';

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
      supportingClaims: [],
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

  it('should generate DataVizSpec without fabricating numbers', () => {
    const spec = service.generateDataVizSpec(mockSlidePlan);
    expect(spec).toBeDefined();
    expect(spec?.chartType).toBe('bar_chart');
    expect(spec?.hasRealData).toBeTrue();
    expect(spec?.series).toBeUndefined(); // Strictly no fake numbers
  });


  it('never labels generated fallback visualization provenance as verified without source evidence', () => {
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
