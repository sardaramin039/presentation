import { Injectable, inject } from '@angular/core';
import { Claim, Source } from '../../models/research.model';
import {
  FactCheckRequest,
  FactCheckResult,
  FactCheckReport,
  ClaimAssessment,
  ClaimAssessmentStatus,
  ContradictionGroup,
  FactCheckTraceability,
  EvidenceAssessment,
  Contradiction
} from '../../models/fact-check.model';
import { ClaimDecompositionService } from './claim-decomposition.service';
import { EvidenceComparisonService } from './evidence-comparison.service';
import { ContradictionDetectorService } from './contradiction-detector.service';

@Injectable({
  providedIn: 'root'
})
export class FactCheckService {
  private decompositionService = inject(ClaimDecompositionService);
  private comparisonService = inject(EvidenceComparisonService);
  private contradictionDetector = inject(ContradictionDetectorService);

  /**
   * Executes full fact-checking pipeline on claims, evidence, and sources.
   */
  executeFactCheck(request: FactCheckRequest): FactCheckResult {
    const { claims, sources, evidenceList, citations = [] } = request;
    const claimAssessments: ClaimAssessment[] = [];
    const allContradictions: Contradiction[] = [];

    const sourceMap = new Map<string, Source>();
    sources.forEach(s => sourceMap.set(s.id, s));

    for (const claim of claims) {
      // Step 1: Decompose Claim
      const assertions = this.decompositionService.decomposeClaim(claim);

      // Step 2: Relevant Evidence Retrieval (matching claim ID or shared keywords)
      const relevantEvidences = evidenceList.filter(ev =>
        ev.claimId === claim.id ||
        this.isSnippetRelevantToClaim(claim.statement, ev.extractedSnippet)
      );

      // Step 3 & 4: Evidence Assessment
      const evidenceAssessments: EvidenceAssessment[] = relevantEvidences.map(ev => {
        const src = sourceMap.get(ev.sourceId);
        return this.comparisonService.assessEvidence(claim, ev, src);
      });

      // Step 5 & 6: Cross-Source Comparison & Contradiction Detection
      const contradictions = this.contradictionDetector.detectContradictions(
        claim,
        assertions,
        relevantEvidences,
        sources
      );
      allContradictions.push(...contradictions);

      // Relevant citations for this claim
      const claimCitations = citations.filter(c => c.sourceId && relevantEvidences.some(e => e.sourceId === c.sourceId));

      // Determine Claim Assessment Status
      const assessmentStatus = this.determineClaimStatus(evidenceAssessments, contradictions);

      // Evaluate need for Human Review Escalation
      const needsHumanReview =
        contradictions.some(c => c.needsHumanReview) ||
        evidenceAssessments.length === 0 ||
        assessmentStatus === 'unverified' ||
        assessmentStatus === 'contradicted';

      const summary = this.buildAssessmentSummary(
        claim,
        assessmentStatus,
        evidenceAssessments,
        contradictions,
        needsHumanReview
      );

      claimAssessments.push({
        claim,
        assertions,
        assessmentStatus,
        evidenceAssessments,
        contradictions,
        citations: claimCitations,
        needsHumanReview,
        assessmentSummary: summary
      });
    }

    const unresolvedCount = allContradictions.filter(c => c.resolutionStatus === 'unresolved').length;
    const humanReviewCount = claimAssessments.filter(ca => ca.needsHumanReview).length;

    return {
      requestId: `fcr_${Date.now()}`,
      claimAssessments,
      contradictions: allContradictions,
      unresolvedContradictionsCount: unresolvedCount,
      needsHumanReviewCount: humanReviewCount,
      evaluatedAt: new Date().toISOString()
    };
  }

  /**
   * Generates a comprehensive FactCheckReport from a FactCheckResult.
   * STRICT: Does NOT compute an overall "truth percentage".
   */
  generateFactCheckReport(result: FactCheckResult): FactCheckReport {
    const total = result.claimAssessments.length;
    let supported = 0;
    let partiallySupported = 0;
    let unsupported = 0;
    let contradicted = 0;
    let unverified = 0;

    for (const ca of result.claimAssessments) {
      switch (ca.assessmentStatus) {
        case 'supported': supported++; break;
        case 'partially_supported': partiallySupported++; break;
        case 'unsupported': unsupported++; break;
        case 'contradicted': contradicted++; break;
        case 'unverified': unverified++; break;
      }
    }

    // Calculate Evidence Coverage Ratio (claims with at least 1 supporting evidence / total claims)
    const claimsWithEvidence = result.claimAssessments.filter(
      ca => ca.evidenceAssessments.some(ea => ea.type === 'supporting')
    ).length;
    const evidenceCoverageRatio = total > 0 ? parseFloat((claimsWithEvidence / total).toFixed(2)) : 0;

    // Group contradictions by topic
    const contradictionGroups = this.groupContradictions(result.contradictions);

    const warnings: string[] = [];
    if (result.unresolvedContradictionsCount > 0) {
      warnings.push(`Detected ${result.unresolvedContradictionsCount} unresolved academic contradictions requiring researcher review.`);
    }
    if (result.needsHumanReviewCount > 0) {
      warnings.push(`${result.needsHumanReviewCount} claims flagged for human review due to ambiguity, conflicting sources, or insufficient evidence.`);
    }
    if (unverified > 0) {
      warnings.push(`${unverified} claims remain unverified with no associated academic evidence.`);
    }

    return {
      reportId: `fcrp_${Date.now()}`,
      checkedClaimsCount: total,
      supportedClaimsCount: supported,
      partiallySupportedClaimsCount: partiallySupported,
      unsupportedClaimsCount: unsupported,
      contradictedClaimsCount: contradicted,
      unresolvedContradictionsCount: result.unresolvedContradictionsCount,
      needsHumanReviewCount: result.needsHumanReviewCount,
      evidenceCoverageRatio,
      claimAssessments: result.claimAssessments,
      contradictionGroups,
      warnings,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Generates full end-to-end traceability for a claim assessment.
   */
  generateTraceability(assessment: ClaimAssessment, sources: Source[]): FactCheckTraceability[] {
    const sourceMap = new Map<string, Source>();
    sources.forEach(s => sourceMap.set(s.id, s));

    return assessment.assertions.map(ast => {
      const evidenceItems = assessment.evidenceAssessments.map(ea => ({
        evidenceId: ea.evidence.id,
        extractedSnippet: ea.evidence.extractedSnippet,
        assessmentType: ea.type,
        location: ea.evidence.location
      }));

      const relevantSources = assessment.evidenceAssessments
        .map(ea => sourceMap.get(ea.evidence.sourceId))
        .filter((s): s is Source => s !== undefined)
        .map(s => ({
          sourceId: s.id,
          title: s.metadata.title,
          verificationStatus: s.metadata.verificationStatus,
          provider: s.provenance?.sourceProvider || 'unknown',
          doi: s.metadata.doi
        }));

      return {
        claimId: assessment.claim.id,
        assertionStatement: ast.statement,
        assessmentStatus: assessment.assessmentStatus,
        evidenceItems,
        sources: relevantSources,
        contradictionsDetected: assessment.contradictions.length,
        needsHumanReview: assessment.needsHumanReview
      };
    });
  }

  private isSnippetRelevantToClaim(statement: string, snippet: string): boolean {
    if (!statement || !snippet) return false;
    const words = statement.toLowerCase().split(/\s+/).filter(w => w.length > 3);
    if (words.length === 0) return true;
    const matches = words.filter(w => snippet.toLowerCase().includes(w));
    return matches.length >= 2 || matches.length === words.length;
  }

  private determineClaimStatus(
    assessments: EvidenceAssessment[],
    contradictions: Contradiction[]
  ): ClaimAssessmentStatus {
    if (contradictions.some(c => c.type === 'direct' || c.type === 'numerical' || c.type === 'date')) {
      return 'contradicted';
    }

    if (assessments.length === 0) {
      return 'unverified';
    }

    const supportingCount = assessments.filter(a => a.type === 'supporting').length;
    const contradictingCount = assessments.filter(a => a.type === 'contradicting').length;

    if (contradictingCount > 0 && supportingCount > 0) {
      return 'partially_supported';
    }
    if (supportingCount > 0 && contradictingCount === 0) {
      return 'supported';
    }
    if (contradictingCount > 0 && supportingCount === 0) {
      return 'unsupported';
    }

    return 'unverified';
  }

  private buildAssessmentSummary(
    claim: Claim,
    status: ClaimAssessmentStatus,
    assessments: EvidenceAssessment[],
    contradictions: Contradiction[],
    needsHumanReview: boolean
  ): string {
    const parts: string[] = [`Claim status assessed as "${status}".`];
    parts.push(`Evaluated against ${assessments.length} evidence items and ${contradictions.length} potential contradictions.`);
    if (needsHumanReview) {
      parts.push('Escalated for human academic review due to context ambiguity or conflicting evidence.');
    } else {
      parts.push('Assessment supported by deterministic evidence matching without critical ambiguity.');
    }
    return parts.join(' ');
  }

  private groupContradictions(contradictions: Contradiction[]): ContradictionGroup[] {
    const groups = new Map<string, Contradiction[]>();

    for (const c of contradictions) {
      const topic = c.type ? `Contradiction Type: ${c.type}` : 'General Conflicts';
      if (!groups.has(topic)) {
        groups.set(topic, []);
      }
      groups.get(topic)!.push(c);
    }

    const result: ContradictionGroup[] = [];
    groups.forEach((list, topic) => {
      const unresolved = list.filter(item => item.resolutionStatus === 'unresolved').length;
      result.push({
        topic,
        contradictions: list,
        unresolvedCount: unresolved
      });
    });

    return result;
  }
}
