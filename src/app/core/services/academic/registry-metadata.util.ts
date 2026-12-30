import {
  Source,
  SourceVerificationStatus,
  VerificationCheck,
  VerificationResult
} from '../../models/research.model';

export interface RegistryMetadataSnapshot {
  title: string;
  authors: string[];
  publicationYear?: number;
  doi?: string;
}

export interface RegistryMatchAssessment {
  status: SourceVerificationStatus;
  checks: VerificationCheck[];
  warnings: string[];
  errors: string[];
  confidence: number;
}

/**
 * Normalizes bibliographic titles without removing Kurdish, Arabic, or other
 * Unicode letters. It is intentionally conservative: this is identity matching,
 * not a semantic-similarity model.
 */
export function normalizeRegistryTitle(value: string | undefined): string {
  return (value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/<[^>]*>/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleTokenSimilarity(left: string, right: string): number {
  const leftTokens = left.split(' ').filter(Boolean);
  const rightTokens = right.split(' ').filter(Boolean);
  if (leftTokens.length === 0 || rightTokens.length === 0) return 0;

  const leftSet = new Set(leftTokens);
  const rightSet = new Set(rightTokens);
  let intersection = 0;
  for (const token of leftSet) {
    if (rightSet.has(token)) intersection++;
  }
  const jaccard = intersection / (leftSet.size + rightSet.size - intersection);

  // Preserve word order too; a bag-of-words match can confuse unrelated titles.
  const previous = new Array<number>(rightTokens.length + 1).fill(0);
  const current = new Array<number>(rightTokens.length + 1).fill(0);
  for (const leftToken of leftTokens) {
    current[0] = 0;
    for (let j = 1; j <= rightTokens.length; j++) {
      current[j] = leftToken === rightTokens[j - 1]
        ? previous[j - 1] + 1
        : Math.max(previous[j], current[j - 1]);
    }
    for (let j = 0; j <= rightTokens.length; j++) previous[j] = current[j];
  }
  const orderedDice = (2 * previous[rightTokens.length]) / (leftTokens.length + rightTokens.length);
  return Math.min(jaccard, orderedDice);
}

interface AuthorIdentity {
  family: string;
  givenFirst: string;
  singleName: string;
}

function normalizeAuthorIdentity(name: string): AuthorIdentity {
  // Commas in bibliographic names usually mean `Family, Given`; without a comma,
  // the final token is treated as the family name and preceding tokens as given names.
  const raw = (name || '').normalize('NFKC').trim();
  const parts = raw.split(',');
  const familyInput = parts.length > 1 ? parts[0] : raw.split(/\s+/).slice(-1)[0] || '';
  const givenInput = parts.length > 1 ? parts.slice(1).join(' ') : raw.split(/\s+/).slice(0, -1).join(' ');
  const family = normalizeRegistryTitle(familyInput);
  const givenFirst = normalizeRegistryTitle(givenInput).split(' ').filter(Boolean)[0] || '';
  return { family, givenFirst, singleName: normalizeRegistryTitle(raw) };
}

function authorIdentities(authors: string[]): AuthorIdentity[] {
  return authors.map(normalizeAuthorIdentity).filter(identity => identity.family || identity.singleName);
}

function authorIdentityMatches(left: AuthorIdentity, right: AuthorIdentity): boolean {
  if (left.family && right.family && left.family === right.family && !left.givenFirst && !right.givenFirst) {
    return left.singleName === right.singleName;
  }
  if (left.family && right.family) {
    if (left.family !== right.family || !left.givenFirst || !right.givenFirst) return false;
    // Initial-only registry records can still match a fully written given name;
    // two different full given names with the same first letter must not match.
    if (left.givenFirst.length === 1) return right.givenFirst.startsWith(left.givenFirst);
    if (right.givenFirst.length === 1) return left.givenFirst.startsWith(right.givenFirst);
    return left.givenFirst === right.givenFirst;
  }
  return Boolean(left.singleName && right.singleName && left.singleName === right.singleName);
}

function firstAuthorMatches(sourceAuthors: string[], registryAuthors: string[]): boolean {
  if (sourceAuthors.length === 0 || registryAuthors.length === 0) return false;
  return authorIdentityMatches(normalizeAuthorIdentity(sourceAuthors[0]), normalizeAuthorIdentity(registryAuthors[0]));
}

function completeAuthorListMatches(sourceAuthors: string[], registryAuthors: string[]): boolean {
  const sourceIdentities = authorIdentities(sourceAuthors);
  const registryIdentities = authorIdentities(registryAuthors);
  return sourceIdentities.length > 0 && sourceIdentities.length === registryIdentities.length &&
    sourceIdentities.every((identity, index) => authorIdentityMatches(identity, registryIdentities[index]));
}

function normalizeDoi(value: string | undefined): string {
  return (value || '')
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .toLowerCase();
}

/**
 * Assesses whether a registry record identifies the same bibliographic work.
 * A DOI syntax check alone never reaches this function's verified outcome.
 */
export function assessRegistryMatch(
  source: Source,
  registry: RegistryMetadataSnapshot,
  providerName: string
): RegistryMatchAssessment {
  const checks: VerificationCheck[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  const sourceTitle = normalizeRegistryTitle(source.metadata.title);
  const registryTitle = normalizeRegistryTitle(registry.title);

  if (!sourceTitle || !registryTitle) {
    return {
      status: 'unverified',
      checks: [{
        checkName: `${providerName} title comparison`,
        passed: false,
        score: 0,
        message: 'Title comparison could not be completed because one title is missing.'
      }],
      warnings: ['ناونیشان بۆ بەراوردکردنی تۆماری دەرەکی بەردەست نییە.'],
      errors,
      confidence: 0
    };
  }

  const titleScore = titleTokenSimilarity(sourceTitle, registryTitle);
  const titleMatches = titleScore >= 0.92;

  const sourceDoi = normalizeDoi(source.metadata.doi);
  const registryDoi = normalizeDoi(registry.doi);
  if (sourceDoi) {
    if (!registryDoi) {
      warnings.push('DOI لە تۆماری دەرەکیدا بەردەست نییە بۆ بەراورد.');
    } else if (sourceDoi !== registryDoi) {
      errors.push('DOIی تۆمارکراو لەگەڵ DOIی سەرچاوە ناگونجێت.');
      checks.push({
        checkName: `${providerName} DOI identity match`,
        passed: false,
        score: 0,
        message: 'Registry DOI differs from the supplied DOI.'
      });
      return { status: 'rejected', checks, warnings, errors, confidence: 0 };
    } else {
      checks.push({
        checkName: `${providerName} DOI identity match`,
        passed: true,
        score: 1,
        message: 'DOIی سەرچاوە لەگەڵ DOIی تۆماری دەرەکی یەکسانە.'
      });
    }
  }
  checks.push({
    checkName: `${providerName} title match`,
    passed: titleMatches,
    score: Number(titleScore.toFixed(2)),
    message: titleMatches
      ? 'ناونیشانی سەرچاوە لەگەڵ تۆماری دەرەکی هاوتایە.'
      : `Title similarity score: ${titleScore.toFixed(2)}.`
  });

  if (titleScore < 0.8) {
    errors.push('DOI/تۆماری دەرەکی بۆ ناونیشانێکی جیاوازە؛ پەیوەندیی ناسنامەی سەرچاوەکە پشتڕاست نەکرایەوە.');
    return { status: 'rejected', checks, warnings, errors, confidence: Number(titleScore.toFixed(2)) };
  }
  if (!titleMatches) {
    warnings.push('هاوتایی ناونیشان تەواو نییە؛ پێویستی بە پێداچوونەوەی مرۆیی هەیە.');
  }

  let authorCompared = false;
  let authorsMatch = false;
  let authorListMatches = false;
  const sourceAuthors = source.metadata.authors || [];
  if (sourceAuthors.length > 0 && registry.authors.length > 0) {
    authorCompared = true;
    authorsMatch = firstAuthorMatches(sourceAuthors, registry.authors);
    authorListMatches = completeAuthorListMatches(sourceAuthors, registry.authors);
    checks.push({
      checkName: `${providerName} first-author match`,
      passed: authorsMatch,
      score: authorsMatch ? 1 : 0,
      message: authorsMatch
        ? 'ناوی خێزانی یەکەم نووسەر لە هەردوو تۆمارەکەدا هاوتایە.'
        : 'ناوی خێزانی یەکەم نووسەر لە نێوان سەرچاوە و تۆماری دەرەکی هاوتا نییە.'
    });
    if (!authorsMatch) {
      errors.push('ناوی خێزانی یەکەم نووسەر لەگەڵ تۆماری دەرەکی ناگونجێت.');
      return { status: 'rejected', checks, warnings, errors, confidence: 0 };
    }
    checks.push({
      checkName: `${providerName} complete author-list match`,
      passed: authorListMatches,
      score: authorListMatches ? 1 : 0.5,
      message: authorListMatches
        ? 'ڕیز و ژمارەی نووسەران لە هەردوو تۆمارەکەدا هاوتایە.'
        : 'یەکەم نووسەر هاوتایە، بەڵام لیستی تەواوی نووسەران جیاوازە.'
    });
    if (!authorListMatches) warnings.push('لیستی تەواوی نووسەران هاوتای تەواو نییە؛ پشتڕاستکردنەوە بەشەکییە.');
  } else {
    warnings.push('ناتوانرێت ناوی نووسەران بە تەواوی لەگەڵ تۆماری دەرەکی بەراورد بکرێت.');
    checks.push({
      checkName: `${providerName} author metadata availability`,
      passed: false,
      score: 0,
      message: 'Author metadata is missing from the source or registry record.'
    });
  }

  let yearCompared = false;
  let yearMatches = false;
  if (source.metadata.publicationYear && registry.publicationYear) {
    yearCompared = true;
    yearMatches = source.metadata.publicationYear === registry.publicationYear;
    checks.push({
      checkName: `${providerName} publication year match`,
      passed: yearMatches,
      score: yearMatches ? 1 : 0,
      message: yearMatches
        ? 'ساڵی بڵاوکردنەوە هاوتایە.'
        : `ساڵی بەکارهێنەر ${source.metadata.publicationYear} ـە؛ تۆماری ${providerName} ساڵی ${registry.publicationYear} دەڵێت.`
    });
    if (!yearMatches) warnings.push('جیاوازی لە ساڵی بڵاوکردنەوە هەیە؛ پێویستی بە پشکنینی چاپ/بڵاوکردنەوە هەیە.');
  } else {
    warnings.push('ساڵی بڵاوکردنەوە لە هەردوو تۆمارەکەدا بەردەست نییە بۆ بەراورد.');
    checks.push({
      checkName: `${providerName} publication-year metadata availability`,
      passed: false,
      score: 0,
      message: 'Publication year is missing from the source or registry record.'
    });
  }

  const doiMatchedOrNotSupplied = !sourceDoi || (registryDoi !== '' && sourceDoi === registryDoi);
  const completeMatch = titleMatches && doiMatchedOrNotSupplied && authorCompared && authorsMatch && authorListMatches && yearCompared && yearMatches;
  const status: SourceVerificationStatus = completeMatch ? 'verified' : 'partially_verified';
  const confidence = checks.length > 0
    ? Number((checks.reduce((sum, check) => sum + check.score, 0) / checks.length).toFixed(2))
    : 0;

  return { status, checks, warnings, errors, confidence };
}

export function createRegistryVerificationResult(
  source: Source,
  providerName: string,
  assessment: RegistryMatchAssessment
): VerificationResult {
  return {
    sourceId: source.id,
    status: assessment.status,
    verifiedAt: new Date().toISOString(),
    verificationProvider: providerName,
    checks: assessment.checks,
    fieldVerifications: [],
    confidence: assessment.confidence,
    warnings: assessment.warnings,
    errors: assessment.errors
  };
}

