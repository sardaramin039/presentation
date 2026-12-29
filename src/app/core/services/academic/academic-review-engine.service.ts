import { Injectable, inject, ProviderToken } from '@angular/core';
import {
  AcademicReviewRequest,
  AcademicReviewResult,
  DimensionReviewResult,
  ExplainableQualityMetric,
  HumanReviewEscalation,
  HumanReviewEscalationItem,
  ReviewDimension,
  ReviewFinding,
  ReviewRecommendation,
  ReviewStatus,
  ReviewSummary
} from '../../models/academic-review.model';
import { ResearchQuestionReviewService } from './research-question-review.service';
import { StructureReviewService } from '../validation/structure-review.service';
import { ArgumentCoherenceReviewService } from '../validation/argument-coherence-review.service';
import { ClaimEvidenceReviewService } from '../evidence/claim-evidence-review.service';
import { CitationQualityReviewService } from './citation-quality-review.service';
import { SourceQualityReviewService } from './source-quality-review.service';
import { AcademicLanguageReviewService } from './academic-language-review.service';
import { TerminologyConsistencyService } from './terminology-consistency.service';
import { ContradictionReviewService } from '../evidence/contradiction-review.service';
import { CompletenessReviewService } from '../validation/completeness-review.service';
import { ProvenanceIntegrityReviewService } from '../evidence/provenance-integrity-review.service';

function safeInject<T>(token: ProviderToken<T>, FallbackClass: new () => T): T {
  try {
    return inject(token, { optional: true }) ?? new FallbackClass();
  } catch {
    return new FallbackClass();
  }
}

@Injectable({
  providedIn: 'root'
})
export class AcademicReviewEngineService {
  private rqService = safeInject(ResearchQuestionReviewService, ResearchQuestionReviewService);
  private structureService = safeInject(StructureReviewService, StructureReviewService);
  private argumentService = safeInject(ArgumentCoherenceReviewService, ArgumentCoherenceReviewService);
  private claimEvidenceService = safeInject(ClaimEvidenceReviewService, ClaimEvidenceReviewService);
  private citationQualityService = safeInject(CitationQualityReviewService, CitationQualityReviewService);
  private sourceQualityService = safeInject(SourceQualityReviewService, SourceQualityReviewService);
  private languageService = safeInject(AcademicLanguageReviewService, AcademicLanguageReviewService);
  private terminologyService = safeInject(TerminologyConsistencyService, TerminologyConsistencyService);
  private contradictionService = safeInject(ContradictionReviewService, ContradictionReviewService);
  private completenessService = safeInject(CompletenessReviewService, CompletenessReviewService);
  private provenanceService = safeInject(ProvenanceIntegrityReviewService, ProvenanceIntegrityReviewService);

  /**
   * Performs systematic, multi-dimensional academic review and quality assurance.
   * STRICTLY DETECTS, ASSESSES, EXPLAINS, AND RECOMMENDS WITHOUT FABRICATING FACTS,
   * CITATIONS, SOURCES, PAGE NUMBERS, OR QUOTES.
   */
  executeAcademicReview(request: AcademicReviewRequest): AcademicReviewResult {
    const doc = request.document;
    const plan = request.researchPlan;
    const claims = request.claims || doc.claims || [];
    const sources = request.sources || doc.sources || [];
    const citations = request.citations || doc.citations || [];
    const evidenceList = request.evidenceList || [];
    const contradictions = request.contradictions || [];
    const academicLevel = request.academicLevel || doc.academicLevel || '🎓 زانکۆ - بەکالۆریۆس';
    const docType = request.documentType || 'research_paper';
    const researchType = request.researchType || 'empirical';

    // 1. Research Question Review
    const rqQuestions = plan?.questions || [];
    const rqResult = this.rqService.reviewResearchQuestions(rqQuestions, plan);

    // 2. Structural Review
    const structResult = this.structureService.reviewStructure(doc, academicLevel, docType, researchType);

    // 3. Argument Coherence & Logical Consistency
    const argResult = this.argumentService.reviewArgumentCoherence(doc, claims, evidenceList);

    // 4. Claim-Evidence Alignment
    const ceResult = this.claimEvidenceService.reviewClaimEvidenceAlignment(claims, evidenceList, sources, citations, contradictions);

    // 5. Citation Quality
    const citResult = this.citationQualityService.reviewCitationQuality(doc, sources, citations, claims);

    // 6 & 7. Source Quality & Source Verification
    const srcResult = this.sourceQualityService.reviewSourceQuality(sources);
    const srcVerResult: DimensionReviewResult = {
      dimension: 'source_verification',
      status: srcResult.status,
      findings: srcResult.findings.filter(f => f.message.includes('پشتڕاست') || f.message.includes('ڕەتکراوە')),
      evidence: srcResult.evidence,
      recommendations: srcResult.recommendations
    };

    // 8. Academic Language Review
    const langResult = this.languageService.reviewAcademicLanguage(doc, academicLevel);

    // 9. Terminology Consistency
    const termResult = this.terminologyService.reviewTerminologyConsistency(doc);

    // 10. Logical Consistency (Mirroring argument coherence status with specific logical focus)
    const logResult: DimensionReviewResult = {
      dimension: 'logical_consistency',
      status: argResult.status,
      findings: argResult.findings.filter(f => f.message.includes('لۆجیکی') || f.message.includes('گشتاندن')),
      evidence: argResult.evidence,
      recommendations: argResult.recommendations
    };

    // 11. Contradiction Status
    const contraResult = this.contradictionService.reviewContradictionStatus(contradictions);

    // 12. Completeness Review
    const compResult = this.completenessService.reviewCompleteness(doc, claims, evidenceList, sources, citations, academicLevel, docType);

    // 13. Provenance Integrity
    const provResult = this.provenanceService.reviewProvenanceIntegrity(claims, evidenceList, sources, citations);

    const dimensionsRecord: Record<ReviewDimension, DimensionReviewResult> = {
      research_question_quality: rqResult,
      structure_and_organization: structResult,
      argument_coherence: argResult,
      claim_evidence_alignment: ceResult,
      citation_quality: citResult,
      source_quality: srcResult,
      source_verification: srcVerResult,
      academic_language: langResult,
      terminology_consistency: termResult,
      logical_consistency: logResult,
      contradiction_status: contraResult,
      completeness: compResult,
      provenance_integrity: provResult
    };

    // Aggregate findings & recommendations
    const allFindings: ReviewFinding[] = [];
    const allRecommendations: ReviewRecommendation[] = [];

    (Object.keys(dimensionsRecord) as ReviewDimension[]).forEach(dim => {
      const res = dimensionsRecord[dim];
      res.findings.forEach(f => allFindings.push(f));
      res.recommendations.forEach(r => allRecommendations.push(r));
    });

    // Generate summary & human review escalation
    const summary = this.buildReviewSummary(dimensionsRecord, allFindings, claims, evidenceList, sources);
    const escalation = this.assessHumanReviewEscalation(allFindings, contradictions, claims, evidenceList);

    if (escalation.required) {
      summary.humanReviewRequired = true;
      summary.escalationReasons = escalation.reasons;
    }

    return {
      requestId: request.requestId || `req_rev_${Date.now()}`,
      overallStatus: summary.overallStatus,
      dimensions: dimensionsRecord,
      findings: allFindings,
      recommendations: allRecommendations,
      summary,
      humanReviewEscalation: escalation,
      reviewedAt: new Date().toISOString()
    };
  }

  private buildReviewSummary(
    dimensions: Record<ReviewDimension, DimensionReviewResult>,
    findings: ReviewFinding[],
    claims: { id: string }[],
    evidenceList: { claimId?: string }[],
    sources: { metadata?: { verificationStatus?: string } }[]
  ): ReviewSummary {
    let criticalFindings = 0;
    let majorFindings = 0;
    let moderateFindings = 0;
    let minorFindings = 0;
    let informationalFindings = 0;

    findings.forEach(f => {
      if (f.severity === 'critical') criticalFindings++;
      else if (f.severity === 'major') majorFindings++;
      else if (f.severity === 'moderate') moderateFindings++;
      else if (f.severity === 'minor') minorFindings++;
      else informationalFindings++;
    });

    const passedDimensions: ReviewDimension[] = [];
    const failedDimensions: ReviewDimension[] = [];

    (Object.keys(dimensions) as ReviewDimension[]).forEach(dim => {
      const st = dimensions[dim].status;
      if (st === 'pass' || st === 'pass_with_warnings') {
        passedDimensions.push(dim);
      } else {
        failedDimensions.push(dim);
      }
    });

    const requiresRevision = criticalFindings > 0 || majorFindings > 0 || failedDimensions.length > 0;

    let overallStatus: ReviewStatus = 'pass';
    if (criticalFindings > 0) {
      overallStatus = 'critical_revision';
    } else if (majorFindings > 0) {
      overallStatus = 'needs_revision';
    } else if (moderateFindings > 0 || minorFindings > 0) {
      overallStatus = 'pass_with_warnings';
    }

    // Explainable metrics with clear mathematical formulas
    const totalClaimsCount = claims.length || 1;
    const claimsWithEvidenceCount = claims.filter(c => evidenceList.some(e => e.claimId === c.id)).length;
    const evidenceCoverageScore = Math.round((claimsWithEvidenceCount / totalClaimsCount) * 100);

    const verifiedSourcesCount = sources.filter(s => s.metadata?.verificationStatus === 'verified' || s.metadata?.verificationStatus === 'partially_verified').length;
    const totalSourcesCount = sources.length || 1;
    const sourceVerificationScore = Math.round((verifiedSourcesCount / totalSourcesCount) * 100);

    const explainableQualityMetrics: ExplainableQualityMetric[] = [
      {
        metricName: 'ڕێژەی بەڵگەدارکردنی بانگەشەکان (Claim-Evidence Ratio)',
        score: evidenceCoverageScore,
        description: 'ڕێژەی ئەو بانگەشانەی کەلانیکەم بەڵگەیەکی سەلمێنراویان پێوە بەستراوە.',
        methodology: 'Methodology: (Claims with Linked Evidence / Total Claims) * 100'
      },
      {
        metricName: 'ڕێژەی پشتڕاستکردنەوەی سەرچاوەکان (Source Verification Ratio)',
        score: sourceVerificationScore,
        description: 'ڕێژەی ئەو سەرچاوانەی لە پشکنینی ڕەسەنایەتی زانستی دەرچوون.',
        methodology: 'Methodology: (Verified & Partially Verified Sources / Total Sources) * 100'
      }
    ];

    return {
      criticalFindings,
      majorFindings,
      moderateFindings,
      minorFindings,
      informationalFindings,
      passedDimensions,
      failedDimensions,
      requiresRevision,
      humanReviewRequired: false,
      escalationReasons: [],
      overallStatus,
      explainableQualityMetrics
    };
  }

  private assessHumanReviewEscalation(
    findings: ReviewFinding[],
    contradictions: { resolutionStatus?: string; type?: string }[],
    claims: { id: string; statement?: string }[],
    evidenceList: { claimId?: string }[]
  ): HumanReviewEscalation {
    const reasons: string[] = [];
    const escalatedItems: HumanReviewEscalationItem[] = [];

    // Rule 1: Unresolved contradiction
    const unresolved = contradictions.filter(c => c.resolutionStatus === 'unresolved');
    if (unresolved.length > 0) {
      reasons.push(`${unresolved.length} دژایەتیی ڕاستەقینەی شیکارنەکراو لەنێوان سەرچاوەکاندا بوونی هەیە.`);
      unresolved.forEach((u, i) => {
        escalatedItems.push({
          type: 'contradiction',
          itemId: `unresolved_contra_${i}`,
          reason: `دژایەتی [${u.type || 'direct'}] ڕاستەوخۆ پێویستی بە بڕیاری پڕۆفیسۆر/توێژەر هەیە.`
        });
      });
    }

    // Rule 2: High-impact critical findings
    const criticals = findings.filter(f => f.severity === 'critical');
    if (criticals.length > 0) {
      reasons.push(`${criticals.length} کێشەی حاسیملەکراو (Critical Finding) دەستنیشان کراون.`);
      criticals.forEach(cf => {
        escalatedItems.push({
          type: 'finding',
          itemId: cf.id,
          reason: cf.message
        });
      });
    }

    // Rule 3: Insufficient evidence for core claims
    const claimsWithoutEvidence = claims.filter(c => !evidenceList.some(e => e.claimId === c.id));
    if (claimsWithoutEvidence.length >= 3) {
      reasons.push(`پتر لە ${claimsWithoutEvidence.length} بانگەشەی سەرەکی بەبێ بەڵگەی سەلمێنراو هێڵدراونەتەوە.`);
      claimsWithoutEvidence.forEach(c => {
        escalatedItems.push({
          type: 'claim',
          itemId: c.id,
          reason: `بانگەشەی "${c.statement || c.id}" بێ بەڵگەیە.`
        });
      });
    }

    const required = reasons.length > 0;

    return {
      required,
      reasons,
      escalatedItems
    };
  }
}

