import { Injectable, inject, ProviderToken } from '@angular/core';
import {
  Slide,
  SlidePlan,
  DataVisualizationSpec,
  DataVizType,
  ChartSpecification,
  VisualEvidenceLink,
  VisualDataStatus,
  VisualType,
  VisualizationPlan,
  VisualizationRequest,
  VisualizationProvenance,
  VisualizationDataset
} from '../../models/presentation.model';
import { DataClassificationService } from '../evidence/data-classification.service';
import { ChartSelectionService } from './chart-selection.service';
import { InfographicPlanningService } from './infographic-planning.service';
import { ScientificDiagramService } from './scientific-diagram.service';
import { VisualizationValidationService } from '../validation/visualization-validation.service';
import { VisualizationAccessibilityService } from './visualization-accessibility.service';

@Injectable({
  providedIn: 'root'
})
export class DataVisualizationService {
  private classificationService = this.safeInject(DataClassificationService, () => new DataClassificationService());
  private chartSelectionService = this.safeInject(ChartSelectionService, () => new ChartSelectionService());
  private infographicService = this.safeInject(InfographicPlanningService, () => new InfographicPlanningService());
  private diagramService = this.safeInject(ScientificDiagramService, () => new ScientificDiagramService());
  private validationService = this.safeInject(VisualizationValidationService, () => new VisualizationValidationService());
  private accessibilityService = this.safeInject(VisualizationAccessibilityService, () => new VisualizationAccessibilityService());

  private safeInject<T>(token: ProviderToken<T>, fallback: () => T): T {
    try {
      return inject(token, { optional: true }) || fallback();
    } catch {
      return fallback();
    }
  }

  /**
   * A snippet is factual chart evidence only when it is explicitly statistical
   * and its verification status is verified. Mere text presence is insufficient.
   */
  generateDataVizSpec(slide: SlidePlan): DataVisualizationSpec | undefined {
    if (slide.dataVizType === 'none') {
      return undefined;
    }

    const title = slide.dataVizDescription || `${slide.title} - شیکاری دراوە`;
    const chartType = slide.dataVizType;
    const supportedClaimIds = new Set([
      ...(slide.contentPlan.primaryClaim?.status === 'supported'
        ? [slide.contentPlan.primaryClaim.id]
        : []),
      ...slide.contentPlan.supportingClaims
        .filter(claim => claim.status === 'supported')
        .map(claim => claim.id)
    ]);
    const realEvidence = slide.contentPlan.evidence.find(e =>
      e.evidenceType === 'statistical' &&
      e.verificationStatus === 'verified' &&
      typeof e.claimId === 'string' &&
      supportedClaimIds.has(e.claimId) &&
      typeof e.extractedSnippet === 'string' &&
      e.extractedSnippet.trim().length > 0
    );
    const hasRealData = Boolean(realEvidence);

    return {
      chartType,
      title,
      xAxisLabel: this.getXAxisLabel(chartType),
      yAxisLabel: this.getYAxisLabel(chartType),
      series: undefined,
      categories: undefined,
      hasRealData,
      provenanceId: realEvidence?.id,
      recommendedWidthPct: 45,
      recommendedHeightPct: 65,
      isFactual: hasRealData
    };
  }

  /**
   * A chart is marked verified only when the exact evidence record and its
   * evidence map agree, and both explicitly carry verified status.
   */
  generateChartSpecification(slide: SlidePlan): ChartSpecification | undefined {
    if (slide.dataVizType === 'none') {
      return undefined;
    }

    const visualType = this.mapDataVizToVisualType(slide.dataVizType);
    const supportedClaimIds = new Set([
      ...(slide.contentPlan.primaryClaim?.status === 'supported'
        ? [slide.contentPlan.primaryClaim.id]
        : []),
      ...slide.contentPlan.supportingClaims
        .filter(claim => claim.status === 'supported')
        .map(claim => claim.id)
    ]);
    const evidence = slide.contentPlan.evidence.find(item =>
      typeof item.extractedSnippet === 'string' && item.extractedSnippet.trim().length > 0
    );
    const evidenceClaimSupported = Boolean(
      evidence?.claimId && supportedClaimIds.has(evidence.claimId)
    );
    const evidenceMap = evidence
      ? slide.evidenceMaps.find(item => item.evidenceId === evidence.id)
      : undefined;
    const citationMap = evidenceMap
      ? slide.citationMaps.find(item => item.citationId === evidenceMap.citationId)
      : undefined;

    const hasVerifiedTrace = Boolean(
      evidenceClaimSupported &&
      evidence?.verificationStatus === 'verified' &&
      evidenceMap?.verificationStatus === 'verified' &&
      evidenceMap.evidenceId === evidence?.id &&
      evidenceMap.claimId === evidence?.claimId &&
      evidenceMap.sourceId &&
      evidenceMap.sourceId !== 'source_root' &&
      citationMap?.sourceId === evidenceMap.sourceId &&
      Boolean(citationMap.inText.trim()) &&
      Boolean(citationMap.fullReference.trim())
    );

    let dataStatus: VisualDataStatus = 'data_missing';
    if (evidence) {
      dataStatus = hasVerifiedTrace ? 'verified' : 'unverified_data';
    }

    const accessibilityDescription = evidence
      ? `چارتی ${slide.dataVizType} نیشاندانی بەڵگەی ئەکادیمی: ${evidence.extractedSnippet.substring(0, 100)}`
      : `چارتی ${slide.dataVizType} - داتای فاکتی پشتڕاستکراو بەردەست نییە؛ ژمارەی خەیاڵی بەکارناهێنرێت.`;

    return {
      id: `chart_${slide.slideNumber}_${Date.now()}`,
      type: visualType,
      title: slide.dataVizDescription || `${slide.title} - داتای ئەکادیمی`,
      xAxisLabel: this.getXAxisLabel(slide.dataVizType),
      yAxisLabel: this.getYAxisLabel(slide.dataVizType),
      series: undefined,
      categories: undefined,
      source: citationMap?.fullReference || evidenceMap?.sourceTitle,
      evidenceId: evidence?.id,
      citation: citationMap?.inText,
      accessibilityDescription,
      dataStatus
    };
  }

  /**
   * Creates a VisualEvidenceLink for the evidence record represented by the
   * slide, rather than blindly attaching the first unrelated evidence map.
   */
  createEvidenceLink(visualId: string, slide: SlidePlan): VisualEvidenceLink | undefined {
    const supportedClaimIds = new Set([
      ...(slide.contentPlan.primaryClaim?.status === 'supported'
        ? [slide.contentPlan.primaryClaim.id]
        : []),
      ...slide.contentPlan.supportingClaims
        .filter(claim => claim.status === 'supported')
        .map(claim => claim.id)
    ]);
    const evidence = slide.contentPlan.evidence.find(item =>
      item.id && item.claimId && supportedClaimIds.has(item.claimId)
    );
    const evidenceMap = evidence
      ? slide.evidenceMaps.find(item => item.evidenceId === evidence.id)
      : undefined;
    if (!evidenceMap) {
      return undefined;
    }

    return {
      visualId,
      claimId: evidenceMap.claimId,
      evidenceId: evidenceMap.evidenceId,
      sourceId: evidenceMap.sourceId,
      citationId: evidenceMap.citationId,
      claimStatement: evidenceMap.claimStatement,
      evidenceSnippet: evidenceMap.evidenceSnippet,
      verificationStatus: evidenceMap.verificationStatus,
      sourceTitle: evidenceMap.sourceTitle
    };
  }

  /**
   * Recommends optimal chart type for given data domain description.
   */
  recommendChartType(description: string): DataVizType {
    const text = description.toLowerCase();
    if (text.includes('کات') || text.includes('زنجیرە') || text.includes('ساڵ') || text.includes('گەشە') || text.includes('trend')) {
      return 'line_chart';
    }
    if (text.includes('بەراورد') || text.includes('کۆڵۆم') || text.includes('پلە') || text.includes('compare')) {
      return 'bar_chart';
    }
    if (text.includes('پشک') || text.includes('ڕێژە') || text.includes('دابەشبوون') || text.includes('share')) {
      return 'pie_chart';
    }
    if (text.includes('خشتە') || text.includes('لیست') || text.includes('table')) {
      return 'table';
    }
    if (text.includes('مێژوو') || text.includes('ڕووداو') || text.includes('timeline')) {
      return 'timeline';
    }
    if (text.includes('ماتریس') || text.includes('تایبەتمەندی') || text.includes('matrix')) {
      return 'comparison_matrix';
    }
    return 'bar_chart';
  }

  /**
   * Without an explicitly supplied dataset, return an empty dataset. Never
   * invent sample categories or numeric values to make a chart appear valid.
   */
  processVisualizationRequest(request: VisualizationRequest): VisualizationPlan {
    const dataset: VisualizationDataset = request.data?.datasets?.[0] || {
      id: `missing_${request.id}`,
      title: 'داتای ڕاستەقینە نەنێردراوە',
      fields: [],
      rows: []
    };
    if (dataset.fields.length > 0) {
      this.classificationService.classifyField(dataset.fields[0]);
    }

    const chartRec = this.chartSelectionService.recommendChart(dataset, request.goal || 'comparison');
    const infographicPlan = this.infographicService.planInfographic(request.contentBlockText);
    const diagramPlan = this.diagramService.planDiagram(request.contentBlockText);

    const recommendation = {
      ...chartRec,
      infographicType: infographicPlan.infographicType,
      diagramType: diagramPlan.diagramType
    };

    const provenance: VisualizationProvenance[] = request.data?.provenance?.length
      ? request.data.provenance
      : [
          {
            visualizationId: request.id,
            datasetId: dataset.id,
            evidenceId: dataset.sourceEvidenceId || 'evidence_root',
            sourceId: dataset.sourceCitationId || 'source_root',
            providerName: 'No registry confirmation',
            verificationStatus: 'unverified',
            traceabilityPath: `Request(${request.id}) -> Dataset(${dataset.id}) -> No verified source/evidence link`
          }
        ];

    const validation = this.validationService.validateVisualization(dataset, recommendation, provenance);
    const accessAudit = this.accessibilityService.auditAccessibility(dataset, recommendation.chartType);

    return {
      id: `viz_plan_${request.id}`,
      slideNumber: request.slideNumber,
      recommendation,
      provenance,
      validation,
      accessibleDescription: accessAudit.accessibleDescription,
      sourceCitationRequired: true,
      explainableReason: `بڕیاری بینراوکردن: چارتی [${recommendation.chartType}] دیاری کرا چونکە ${recommendation.rationale}`
    };
  }

  /**
   * Sanitizes and enriches live slide visual metadata without inventing numbers.
   */
  polishLiveSlideVisualization(slide: Slide): Slide {
    if (!slide.visualData?.chart && !slide.visualData?.table) {
      return slide;
    }

    const updatedVisualData = { ...slide.visualData };
    if (updatedVisualData.chart && !updatedVisualData.chart.title) {
      updatedVisualData.chart = {
        ...updatedVisualData.chart,
        title: slide.title
      };
    }

    return {
      ...slide,
      visualData: updatedVisualData
    };
  }

  private mapDataVizToVisualType(type: DataVizType): VisualType {
    switch (type) {
      case 'bar_chart':
        return 'bar_chart';
      case 'line_chart':
        return 'line_chart';
      case 'pie_chart':
        return 'pie_chart';
      case 'table':
        return 'table';
      case 'timeline':
        return 'timeline';
      case 'comparison_matrix':
        return 'matrix';
      default:
        return 'chart';
    }
  }

  private getXAxisLabel(type: DataVizType): string | undefined {
    if (type === 'line_chart' || type === 'timeline') return 'سەردەم / کات';
    if (type === 'bar_chart') return 'کۆمەڵەکان';
    return undefined;
  }

  private getYAxisLabel(type: DataVizType): string | undefined {
    if (type === 'line_chart' || type === 'bar_chart') return 'بڕ / ڕێژە';
    return undefined;
  }
}
