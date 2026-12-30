import { Injectable, inject } from '@angular/core';
import {
  Source,
  SourceVerificationStatus,
  VerificationResult,
  VerificationCheck,
  FieldVerification,
  FieldVerificationStatus
} from '../../models/research.model';
import { IdentifierVerificationService } from './identifier-verification.service';
import { EXTERNAL_VERIFICATION_PROVIDERS } from './registry-provider-contracts';
import type { ExternalVerificationProvider } from './registry-provider-contracts';
export { EXTERNAL_VERIFICATION_PROVIDERS } from './registry-provider-contracts';
export type { ExternalVerificationProvider } from './registry-provider-contracts';

@Injectable({ providedIn: 'root' })
export class SourceVerificationService {
  private readonly identifierService = inject(IdentifierVerificationService);
  private readonly externalProvidersToken = inject(EXTERNAL_VERIFICATION_PROVIDERS, { optional: true });
  private readonly externalProviders: ExternalVerificationProvider[] = this.externalProvidersToken
    ? [...this.externalProvidersToken]
    : [];

  registerExternalProvider(provider: ExternalVerificationProvider): void {
    if (!this.externalProviders.some(existing => existing.providerName === provider.providerName)) {
      this.externalProviders.push(provider);
    }
  }

  async verifySource(source: Source): Promise<VerificationResult> {
    const meta = source.metadata;
    const checks: VerificationCheck[] = [];
    const fieldVerifications: FieldVerification[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];

    const titleStatus = this.checkTitle(meta.title, checks, errors);
    fieldVerifications.push({ fieldName: 'title', status: titleStatus });

    const authorStatus = this.checkAuthors(meta.authors, checks, warnings);
    fieldVerifications.push({ fieldName: 'authors', status: authorStatus });

    const yearStatus = this.checkPublicationYear(meta.publicationYear, checks, warnings);
    fieldVerifications.push({ fieldName: 'publicationYear', status: yearStatus });

    let doiStatus: FieldVerificationStatus = 'unverified';
    if (meta.doi) {
      const doiCheck = this.identifierService.validateAndNormalizeDoi(meta.doi);
      doiStatus = doiCheck.isValidSyntax ? 'partially_verified' : 'rejected';
      checks.push({
        checkName: 'DOI Syntax Check (not registry verification)',
        passed: doiCheck.isValidSyntax,
        score: doiCheck.isValidSyntax ? 0.5 : 0,
        message: doiCheck.message
      });
      if (!doiCheck.isValidSyntax) errors.push(doiCheck.message);
    }
    fieldVerifications.push({ fieldName: 'doi', status: doiStatus });

    let isbnStatus: FieldVerificationStatus = 'unverified';
    if (meta.isbn) {
      const isbnCheck = this.identifierService.validateAndNormalizeIsbn(meta.isbn);
      isbnStatus = isbnCheck.isValidSyntax ? 'partially_verified' : 'rejected';
      checks.push({
        checkName: 'ISBN Checksum Check (not catalogue verification)',
        passed: isbnCheck.isValidSyntax,
        score: isbnCheck.isValidSyntax ? 0.5 : 0,
        message: isbnCheck.message
      });
      if (!isbnCheck.isValidSyntax) errors.push(isbnCheck.message);
    }
    fieldVerifications.push({ fieldName: 'isbn', status: isbnStatus });

    let urlStatus: FieldVerificationStatus = 'unverified';
    if (meta.url) {
      const urlCheck = this.identifierService.validateAndNormalizeUrl(meta.url);
      urlStatus = urlCheck.isValidSyntax ? 'partially_verified' : 'rejected';
      checks.push({
        checkName: 'URL Syntax Check (not content verification)',
        passed: urlCheck.isValidSyntax,
        score: urlCheck.isValidSyntax ? 0.4 : 0,
        message: urlCheck.message
      });
      if (!urlCheck.isValidSyntax) errors.push(urlCheck.message);
    }
    fieldVerifications.push({ fieldName: 'url', status: urlStatus });

    let externalVerified = false;
    let externalPartiallyVerified = false;
    let externalRejected = false;
    const providersWithRecords: string[] = [];
    const externalConfidenceScores: number[] = [];

    for (const provider of this.externalProviders) {
      try {
        const result = await provider.verifySource(source);
        if (!result) continue;
        if (result.sourceId !== source.id) {
          warnings.push(`دابینکەری ${provider.providerName} ئەنجامی بۆ سەرچاوەیەکی تر گەڕاندەوە؛ ئەنجامەکە پشتگوێ خرا.`);
          continue;
        }

        providersWithRecords.push(provider.providerName);
        if (Number.isFinite(result.confidence)) {
          externalConfidenceScores.push(Math.max(0, Math.min(1, result.confidence)));
        }
        checks.push(...result.checks);
        warnings.push(...result.warnings);
        errors.push(...result.errors);

        if (result.status === 'rejected') {
          externalRejected = true;
          break;
        }
        if (result.status === 'verified') {
          externalVerified = true;
          // Continue checking independent registries: a conflicting identity
          // record must override a positive match from another provider.
        } else if (result.status === 'partially_verified') {
          externalPartiallyVerified = true;
        }
      } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : 'هەڵەیەکی نەناسراو';
        warnings.push(`پەیوەندی بە ${provider.providerName} سەرکەوتوو نەبوو: ${detail}`);
        checks.push({
          checkName: `${provider.providerName} registry request`,
          passed: false,
          score: 0,
          message: 'پشکنینی دەرەکی بەهۆی کێشەی پەیوەندی تەواو نەبوو.'
        });
      }
    }

    if (this.externalProviders.length === 0) {
      warnings.push('هیچ دابینکەرێکی دەرەکی چالاک نییە؛ بوونی ناونیشان و DOIی دروستی فۆرمات بەڵگەی بوونی سەرچاوە نییە.');
      checks.push({
        checkName: 'External Registry Lookup',
        passed: false,
        score: 0,
        message: 'No Crossref or OpenAlex provider is registered.'
      });
    } else if (providersWithRecords.length === 0) {
      warnings.push('هیچ تۆمارێکی هاوتای دەرەکی نەدۆزرایەوە؛ سەرچاوەکە وەک پشکنیننەکراو دەمێنێتەوە.');
    }

    const overallStatus = this.determineOverallStatus({
      titleStatus,
      externalVerified,
      externalPartiallyVerified,
      externalRejected
    });

    // Confidence represents external registry identity matching only.
    // Local field presence, plausible years, and DOI/URL syntax are not evidence
    // that a source exists and must never inflate this score.
    const confidence = externalConfidenceScores.length > 0
      ? Number((externalConfidenceScores.reduce((sum, score) => sum + score, 0) / externalConfidenceScores.length).toFixed(2))
      : 0;

    return {
      sourceId: source.id,
      status: overallStatus,
      verifiedAt: new Date().toISOString(),
      verificationProvider: providersWithRecords.length > 0
        ? providersWithRecords.join(' + ')
        : 'No external registry confirmation',
      checks,
      fieldVerifications,
      confidence,
      warnings,
      errors
    };
  }

  private checkTitle(title: string | undefined, checks: VerificationCheck[], errors: string[]): FieldVerificationStatus {
    if (!title || !title.trim()) {
      errors.push('ناونیشانی سەرچاوە بوونی نییە.');
      checks.push({ checkName: 'Title Presence', passed: false, score: 0, message: 'ناونیشان نییە.' });
      return 'rejected';
    }
    if (title.trim().length < 4 || title.toLowerCase().includes('untitled')) {
      checks.push({ checkName: 'Title Plausibility', passed: false, score: 0.2, message: 'ناونیشانی سەرچاوە ناتەواوە یان گوماناوییە.' });
      return 'unverified';
    }
    checks.push({ checkName: 'Title Presence', passed: true, score: 0.3, message: 'ناونیشان بوونی هەیە؛ هێشتا لە تۆماری دەرەکی بەراورد نەکراوە.' });
    return 'partially_verified';
  }

  private checkAuthors(authors: string[] | undefined, checks: VerificationCheck[], warnings: string[]): FieldVerificationStatus {
    const validAuthors = (authors || []).filter(author => author && author.trim().length > 1 && author.toLowerCase() !== 'unknown');
    if (validAuthors.length === 0) {
      warnings.push('ناوی نووسەران بەردەست نییە.');
      checks.push({ checkName: 'Author Presence', passed: false, score: 0, message: 'هیچ ناوی نووسەر تۆمار نەکراوە.' });
      return 'unverified';
    }
    checks.push({ checkName: 'Author Presence', passed: true, score: 0.3, message: 'ناوی نووسەر تۆمار کراوە؛ هاوتایی دەرەکی هێشتا پێویستە.' });
    return 'partially_verified';
  }

  private checkPublicationYear(year: number | undefined, checks: VerificationCheck[], warnings: string[]): FieldVerificationStatus {
    const currentYear = new Date().getFullYear();
    if (!year) {
      warnings.push('ساڵی بڵاوکردنەوە دیارینەکراوە.');
      checks.push({ checkName: 'Publication Year Presence', passed: false, score: 0, message: 'ساڵ بەردەست نییە.' });
      return 'unverified';
    }
    if (year < 1500 || year > currentYear + 1) {
      warnings.push(`ساڵی بڵاوکردنەوە (${year}) لە سنووری چاوەڕوانکراودا نییە.`);
      checks.push({ checkName: 'Publication Year Plausibility', passed: false, score: 0, message: 'ساڵی نائاسایی.' });
      return 'unverified';
    }
    checks.push({ checkName: 'Publication Year Plausibility', passed: true, score: 0.3, message: 'ساڵ لە سنووری چاوەڕوانکراودایە؛ هێشتا لە تۆماری دەرەکی بەراورد نەکراوە.' });
    return 'partially_verified';
  }

  private determineOverallStatus(result: {
    titleStatus: FieldVerificationStatus;
    externalVerified: boolean;
    externalPartiallyVerified: boolean;
    externalRejected: boolean;
  }): SourceVerificationStatus {
    if (result.titleStatus === 'rejected' || result.externalRejected) return 'rejected';
    if (result.externalVerified && !result.externalPartiallyVerified) return 'verified';
    if (result.externalVerified || result.externalPartiallyVerified) return 'partially_verified';
    return 'unverified';
  }
}
