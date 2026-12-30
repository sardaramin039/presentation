import { Router, Request, Response, NextFunction } from 'express';
import { GoogleGenAI } from '@google/genai';
import { PromptInjectionDefense } from '../../app/core/utils/prompt-injection-defense.utils';
import { executeGeminiWithFallback, resolveGeminiModelCandidates } from '../utils/gemini-generation.util';
import { PresentationOutputValidationError, validateGeneratedPresentationOutput } from '../utils/presentation-output-validation.util';
import {
  enforceAndConsumeGenerationQuota,
  getQuotaStatusForRequest,
  refundGenerationQuota,
  enforceAiRequestRateLimit
} from '../services/quota.service';

export const aiRouter = Router();

const VALID_ACADEMIC_LEVELS = ['qutabxana', 'bachelor', 'postgrad'] as const;
type ValidAcademicLevel = typeof VALID_ACADEMIC_LEVELS[number];

function sanitizeString(input: unknown, maxLength = 300): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLength);
}

function sanitizeAcademicLevel(level: unknown): ValidAcademicLevel {
  const str = typeof level === 'string' ? level.trim() : '';
  if (VALID_ACADEMIC_LEVELS.includes(str as ValidAcademicLevel)) {
    return str as ValidAcademicLevel;
  }
  return 'bachelor';
}

function sanitizeSlideCount(count: unknown): number {
  const parsed = typeof count === 'number' ? count : parseInt(String(count), 10);
  if (isNaN(parsed)) return 6;
  return Math.max(3, Math.min(15, parsed));
}

class UpstreamAiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'UpstreamAiError';
  }
}

function classifyUpstreamError(error: unknown): UpstreamAiError | null {
  if (error instanceof UpstreamAiError) return error;
  if (error instanceof PresentationOutputValidationError) {
    return new UpstreamAiError(502, error.code, error.message);
  }

  if (typeof error === 'object' && error !== null && 'code' in error &&
      (error as { code?: unknown }).code === 'QUOTA_STORE_UNAVAILABLE') {
    return new UpstreamAiError(503, 'QUOTA_STORE_UNAVAILABLE',
      'خزمەتگوزاری پاراستنی سنووری بەکارهێنان لە ئێستادا بەردەست نییە. تکایە دواتر هەوڵ بدەرەوە.');
  }

  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : NaN;
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const upperMsg = rawMessage.toUpperCase();

  const isAuthKeyError =
    status === 401 ||
    upperMsg.includes('UNAUTHENTICATED') ||
    upperMsg.includes('API_KEY_INVALID') ||
    upperMsg.includes('API KEY NOT VALID') ||
    upperMsg.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') ||
    upperMsg.includes('GEMINI_API_KEY IS NOT DEFINED');

  if (status === 503) {
    return new UpstreamAiError(503, 'UPSTREAM_UNAVAILABLE',
      'خزمەتگوزارییەکانی AI یان داتابەیس لە ئێستادا بەردەست نین.');
  }

  if (isAuthKeyError) {
    return new UpstreamAiError(
      401,
      'API_KEY_INVALID',
      'کلیلی GEMINI_API_KEY نادروستە یان پشتگیری نەکراوە. تکایە لە بەشی Settings > Secrets کلیلێکی دروستی Gemini دابنێ.'
    );
  }

  const isPermissionError = status === 403 || upperMsg.includes('PERMISSION_DENIED');
  if (isPermissionError) {
    return new UpstreamAiError(
      403,
      'PERMISSION_DENIED',
      'کلیلی GEMINI_API_KEY مۆڵەتی دەستگەیشتنی بەم خزمەتگوزارییە نییە. تکایە لە بەشی Settings > Secrets بیپشکنە.'
    );
  }

  const isRateLimited = status === 429 || upperMsg.includes('RESOURCE_EXHAUSTED');
  if (isRateLimited) {
    return new UpstreamAiError(
      429,
      'UPSTREAM_RATE_LIMITED',
      'سنووری بەکارهێنانی APIی Gemini تەواو بووە. تکایە کەمێک چاوەڕێ بکە یان کلیلی خۆت لە Settings > Secrets نوێ بکەرەوە.'
    );
  }

  return null;
}

function sendAiErrorResponse(res: Response, error: unknown, context: string): Response {
  const classified = classifyUpstreamError(error);
  if (classified) {
    // Only stable, authored error codes/messages are returned to the caller.
    console.warn(`[AI:${context}] ${classified.code} (${classified.statusCode})`);
    return res.status(classified.statusCode).json({
      error: classified.message,
      code: classified.code
    });
  }

  const safeErrorName =
    error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(error.name)
      ? error.name
      : 'UnknownError';
  // Do not log raw upstream errors: SDK messages can include request details,
  // prompt text, identifiers, response snippets, or credential-related data.
  console.error(`[AI:${context}] unclassified failure (${safeErrorName})`);

  return res.status(502).json({
    error: 'کێشەیەک لە دروستکردنی ناوەڕۆکی ژیریی دەستکرددا ڕوویدا. تکایە دواتر دووبارە هەوڵ بدەرەوە.',
    code: 'UPSTREAM_AI_ERROR'
  });
}

function inspectAndBoundInput(rawInput: unknown, maxLength: number, tag: string): { blocked: boolean; text: string } {
  const cleanStr = sanitizeString(rawInput, maxLength);
  if (!cleanStr) return { blocked: false, text: '' };

  const check = PromptInjectionDefense.inspectAndSanitize(cleanStr);
  if (check.action === 'block') {
    return { blocked: true, text: '' };
  }
  return {
    blocked: false,
    text: PromptInjectionDefense.wrapUntrustedContent(check.sanitizedText, tag)
  };
}

const aiClientsByKey = new Map<string, GoogleGenAI>();
let cachedRawEnvKeys: string | null = null;
let activeKeyIndex = 0;

/**
 * Splits GEMINI_API_KEY cleanly when multiple keys are supplied in a single secret
 * (supports comma, semicolon, newline/whitespace, or optional wrapping parens/quotes).
 * Never logs or exposes any key value.
 */
export function parseGeminiApiKeys(raw: string | undefined): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const cleanedOuter = raw.trim().replace(/^\(+|\)+$/g, '');
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of cleanedOuter.split(/[,\s;]+/)) {
    const key = part.trim().replace(/^['"()]+|['"()]+$/g, '');
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}

function getConfiguredApiKeys(): string[] {
  const raw = process.env['GEMINI_API_KEY'] || '';
  if (raw !== cachedRawEnvKeys) {
    aiClientsByKey.clear();
    cachedRawEnvKeys = raw;
    activeKeyIndex = 0;
  }
  return parseGeminiApiKeys(raw);
}

function getAIForKey(apiKey: string): GoogleGenAI {
  let client = aiClientsByKey.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' }
      }
    });
    aiClientsByKey.set(apiKey, client);
  }
  return client;
}

interface StructuredTextParams {
  prompt: string;
  schema: Record<string, unknown>;
}

async function generateStructuredJson(params: StructuredTextParams): Promise<string> {
  const apiKeys = getConfiguredApiKeys();
  if (apiKeys.length === 0) {
    throw new UpstreamAiError(
      401,
      'API_KEY_INVALID',
      'کلیلی GEMINI_API_KEY دانەنراوە. تکایە لە بەشی Settings > Secrets کلیلێکی دروستی Gemini دابنێ.'
    );
  }

  const modelsToTry = resolveGeminiModelCandidates(process.env);
  const generated = await executeGeminiWithFallback(
    {
      models: modelsToTry,
      apiKeyCount: apiKeys.length,
      startKeyIndex: activeKeyIndex,
      maxAttemptsPerModelAndKey: 2,
      retryDelayMs: [800, 1500]
    },
    async (model, keyIndex) => {
      const ai = getAIForKey(apiKeys[keyIndex]);
      const interaction = await ai.interactions.create({
        model,
        input: params.prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema
        },
        generation_config: {
          max_output_tokens: 32768
        }
      });

      const outputText = interaction?.output_text?.trim();
      if (!outputText) {
        throw new UpstreamAiError(
          502,
          'EMPTY_MODEL_RESPONSE',
          'مۆدێلی Gemini وەڵامی JSON ـی بەتاڵی گەڕاندەوە.'
        );
      }
      return outputText;
    }
  );

  activeKeyIndex = generated.keyIndex;
  return generated.result;
}

/**
 * Apply a persistent per-user rate limit to AI writes and a per-IP/user read limit
 * to the public quota snapshot. Only POST operations consume the daily AI budget.
 */
aiRouter.use(async (req: Request, res: Response, next: NextFunction) => {
  const method = req.method.toUpperCase();
  const requestPath = req.path.toLowerCase();
  const isQuotaRead = method === 'GET' && requestPath === '/quota';
  const isKnownAiWrite = method === 'POST' && [
    '/generate-presentation',
    '/refine-slide',
    '/generate-summary',
    '/generate-image',
    '/generate-audience-qa'
  ].includes(requestPath);
  if (!isKnownAiWrite && !isQuotaRead) {
    next();
    return;
  }

  try {
    const limit = await enforceAiRequestRateLimit(req);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.setHeader('X-RateLimit-Limit', String(limit.limit));
      res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
      res.status(429).json({
        error: limit.reason === 'daily'
          ? 'بودجەی ڕۆژانەی بەکارهێنانی AI تەواو بووە.'
          : 'سنووری داواکارییەکانی AI بۆ ئەم خولەی کاتییە تەواو بووە.',
        code: limit.reason === 'daily' ? 'AI_DAILY_BUDGET_EXCEEDED' : 'AI_RATE_LIMITED',
        retryAfterSeconds: limit.retryAfterSeconds,
        limit: limit.limit,
        remaining: limit.remaining,
        dailyLimit: limit.dailyLimit,
        dailyRemaining: limit.dailyRemaining
      });
      return;
    }

    res.setHeader('X-RateLimit-Limit', String(limit.limit));
    res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
    res.setHeader('X-AI-Daily-Limit', String(limit.dailyLimit));
    res.setHeader('X-AI-Daily-Remaining', String(limit.dailyRemaining));
    next();
  } catch (error) {
    sendAiErrorResponse(res, error, 'enforcing AI request rate limit');
  }
});


/**
 * 0. Read-Only Authoritative Quota Endpoint
 */
aiRouter.get('/quota', async (req: Request, res: Response) => {
  try {
    return res.json(await getQuotaStatusForRequest(req));
  } catch (error) {
    return sendAiErrorResponse(res, error, 'reading quota status');
  }
});

/**
 * 1. AI Presentation Generation Endpoint
 */
aiRouter.post('/generate-presentation', async (req: Request, res: Response) => {
  let quotaConsumed = false;
  try {
    const rawTopic = req.body?.topic;
    const topic = sanitizeString(rawTopic, 300);
    if (!topic) {
      return res.status(400).json({ error: 'تکایە بابەتێک بنووسە (Topic is required)' });
    }

    const guardedTopic = inspectAndBoundInput(rawTopic, 300, 'presentation_topic');
    if (guardedTopic.blocked) {
      const reqId = (req as unknown as { requestId?: string }).requestId || 'unknown';
      return res.status(400).json({
        error: 'دەقی داواکراو نەشیاوە یان بەندەکانی ئاسایشی پشکنینی شکاندووە.',
        code: 'PROMPT_INJECTION_BLOCKED',
        requestId: reqId
      });
    }

    const level = sanitizeAcademicLevel(req.body?.academicLevel);
    const count = sanitizeSlideCount(req.body?.slideCount);

    // وەرگرتنی سەرچاوە ڕاستەقینەکانی بەکارهێنەر ئەگەر لە پانێڵی سەرچاوەکانەوە نێردرابن
    const rawProvidedSources: string[] = Array.isArray(req.body?.sources)
      ? req.body.sources.map((s: unknown) => sanitizeString(s, 500)).filter(Boolean).slice(0, 15)
      : [];
    const providedSources: string[] = [];
    for (let index = 0; index < rawProvidedSources.length; index++) {
      const guardedSource = inspectAndBoundInput(rawProvidedSources[index], 500, `bibliographic_record_${index + 1}`);
      if (guardedSource.blocked) {
        return res.status(400).json({
          error: 'زانیاریی سەرچاوەکە دەقی ناپەیوەندیدار یان بەندی هێرشی پرۆمپتی تێدایە.',
          code: 'SOURCE_METADATA_PROMPT_INJECTION_BLOCKED'
        });
      }
      providedSources.push(guardedSource.text);
    }

    // Reserve the generation quota only after all cheap input/source validation
    // has succeeded. A malformed or injection-blocked source must not consume quota.
    const quotaCheck = await enforceAndConsumeGenerationQuota(req);
    if (!quotaCheck.allowed) {
      return res.status(429).json({
        error: 'سنووری ڕۆژانەی دروستکردنی پێشکەشکردن تەواو بووە.',
        code: 'DAILY_QUOTA_EXCEEDED',
        quota: quotaCheck.quota
      });
    }
    quotaConsumed = true;

    const levelGuidance: Record<ValidAcademicLevel, string> = {
      qutabxana: 'ئاستی قوتابخانە: زمانی کوردیی سۆرانیی ڕوون، سادە و فێرکاری. خاڵەکان کورت و پڕمانا بن و وتەی پێشکەشکار وەکوو ڕوونکردنەوەی مامۆستایەکی دڵسۆز بێت بۆ قوتابییان.',
      bachelor: 'ئاستی زانکۆ (بەکالۆریۆس): زمانی ئەکادیمیی ستاندارد، پێناسەی زانستیی چەمکەکان، پۆلێنکاریی سیستماتیک و نموونەی ڕوونکەرەوە.',
      postgrad: 'ئاستی ماستەر و دکتۆرا: زمانی کوردیی باڵای ئەکادیمی، شیکردنەوەی ڕەخنەگرانە (Critical Analysis)، خستنەڕووی جیاوازیی قوتابخانە فیکری و تیۆرییەکان و وتەی پێشکەشکاری قووڵ هاوشێوەی سیمیناری دکتۆرا.'
    };

    const sourcesInstruction = providedSources.length > 0
      ? `تەنها ئەم تۆمارە بیبلیۆگرافییانە بەکاربهێنە؛ هیچ سەرچاوەیەکی دەرەکی لە خۆتەوە زیاد مەکە:\n${providedSources.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nیاسای متمانە: verificationStatus=verified تەنها هاوتایی ناسنامەی بیبلیۆگرافی لە تۆماری دەرەکی دەسەلمێنێت؛ ئەوە ناوەڕۆکی وتار یان پشتگیریی هەر بانگەشەیەک ناسوێنێت. partially_verified بەشێک لە metadata دەسەلمێنێت، و unverified هیچ پشتڕاستکردنەوەی دەرەکیی نییە. سەرچاوەی unverified وەک سەرچاوەی سەلمێنراو مەهێنە. تەنها ئەو DOI، نووسەر، ساڵ، گۆڤار، ژمارەی لاپەڕە و URL ـانە بنووسە کە لە تۆمارە نێردراوەکەدا هەن؛ هیچ خانەیەک هەڵمەبەستە. هەر دانەیەک لە خانەی sources دەبێت بە هەمان دەقی تۆماری نێردراو بێت، نەک بە شێوەی کورتکراوە یان گۆڕدراو؛ ئەگەر ناتوانیت هەمان دەق بە وردی بنووسیت، sources بە بەتاڵی جێبهێڵە. لە sourcesی هەر سلایددا تەنها ئەو تۆمارانە بنووسە کە بەڕاستی بەکارهاتوون.`
      : 'هیچ تۆمارێکی سەرچاوەی پشتڕاستکراوی دەرەکی بۆ ئەم بابەتە نەنێردراوە. هیچ ناوی کتێب، توێژەر، گۆڤار، DOI، URL، ساڵ یان ژمارەی لاپەڕە هەڵمەبەستە. خانەی sources لە هەموو سلایدەکاندا بە بەتاڵی جێبهێڵە و بانگەشەکان بە ڕوونی وەک ڕوونکردنەوەی گشتی نیشان بدە، نەک بەڵگەی سەرچاوەی پشتڕاستکراو.';

    const prompt = `تۆ پسپۆڕ و توێژەرێکی باڵای ئەکادیمی و ئەندازیاری پرێزنتەیشنی زانستیت.
ئەرکت دروستکردنی پرێزنتەیشنێکی زانستیی ئاستبەرزە بە زمانی کوردیی سۆرانیی ستاندارد دەربارەی ئەم تەوەرە:
${guardedTopic.text}

ژمارەی سلایدە داواکراوەکان: ${count} سلاید (دەبێت ڕێک ${count} سلاید بێت).
ئاستی ئەکادیمی و شێوازی نووسین:
${levelGuidance[level]}

ڕێنماییە زانستی و میتۆدۆلۆژییەکان:
١. قەدەغەکردنی دەقی قاڵبی: بە هیچ شێوەیەک دەقی بێمانا و گشتگیر مەنووسە. هەر خاڵێک (points) دەبێت تێزێکی زانستیی تەواو بێت لەگەڵ دانانی زاراوە زانستییەکان لە نێوان کەوانەدا.
٢. بنەمای ڕاستگۆیی ئامار و نەخشە (Data Integrity Guard):
   - تۆ خۆت بڕیار بدە ئایا ئەم تەوەرە تیۆری/ئەدەبی/شەرعی/مێژووییە (Qualitative) یان ئەزموونی/ئامارییە (Quantitative).
   - ئەگەر بابەتەکە تیۆری، فیکری، شەرعی یان ئەدەبی بوو: بە تەواوی قەدەغەیە ڕێژەی سەدی و ئاماری هەڵبەستراو بنووسیت و خانەی dataStats بە بەتاڵی جێ بهێڵە، و لە بری ئەوە visualLayout بکە بە 'comparison-table'، 'bento-grid' یان 'process-timeline'.
   - تەنها ئەگەر بابەتەکە ئاماری بوو و ژمارەی زانستیی ڕاستەقینە هەبوو، خانەی dataStats بەکار بهێنە.
٣. بنەمای سەرچاوەکان:
${sourcesInstruction}
٤. وتەی پێشکەشکار (speakerNotes): دەبێت ڕێک لەگەڵ ئاستی (${level}) بگونجێت و شیکردنەوەی خاڵەکانی سەر سلایدەکە بێت.
٥. سلایدی کۆتایی (سلایدی ژمارە ${count}): دەبێت تایبەت بێت بە «پرسیار و وەڵام (Q&A) و دەربڕینی سوپاسگوزاری»؛ ناونیشانەکەی سوپاسگوزاری و بانگهێشتی گفتوگۆ بێت، خاڵەکان پوختەی سوپاس و ئامادەیی بۆ وەڵامدانەوەی پرسیارەکانی بینەران/لیژنە لەخۆبگرن، و visualLayout بکرێت بە 'bento-grid'.`;

    const outputText = await generateStructuredJson({
      prompt,
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'ناونیشانی سەرەکیی پرێزنتەیشنەکە بە کوردیی ئەکادیمی' },
          slides: {
            type: 'array',
            minItems: count,
            maxItems: count,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                slideNumber: { type: 'integer', minimum: 1, maximum: count },
                title: { type: 'string' },
                subtitle: { type: 'string' },
                points: {
                  type: 'array',
                  minItems: 2,
                  maxItems: 6,
                  items: { type: 'string' }
                },
                speakerNotes: { type: 'string' },
                visualSuggestion: { type: 'string' },
                visualLayout: {
                  type: 'string',
                  enum: ['hero-split-image', 'bento-grid', 'stat-kpi-dashboard', 'chart-insight', 'process-timeline', 'comparison-table', 'scientific-diagram'],
                  description: 'شێوازی نەخشەی سلاید بەپێی یەکێک لە جۆرە پشتیوانیکراوەکان'
                },
                comparisonTable: {
                  type: 'object',
                  properties: {
                    headers: { type: 'array', items: { type: 'string' } },
                    rows: {
                      type: 'array',
                      items: { type: 'array', items: { type: 'string' } }
                    }
                  }
                },
                sources: {
                  type: 'array',
                  items: { type: 'string' }
                },
                dataStats: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string' },
                      value: { type: 'string' },
                      change: { type: 'string' }
                    },
                    required: ['label', 'value']
                  }
                }
              },
              required: ['slideNumber', 'title', 'points', 'speakerNotes', 'visualSuggestion', 'visualLayout']
            }
          }
        },
        required: ['title', 'slides'],
        additionalProperties: false
      }
    });

    let parsedOutput: unknown;
    try {
      parsedOutput = JSON.parse(outputText);
    } catch {
      throw new PresentationOutputValidationError('Gemini وەڵامی JSON ـی دروستی نەگەڕاندەوە. تکایە دووبارە هەوڵ بدەرەوە.');
    }
    const data = validateGeneratedPresentationOutput(parsedOutput, count, rawProvidedSources);
    return res.json({
      title: data.title,
      topic,
      academicLevel: level,
      slides: data.slides,
      quota: quotaCheck.quota
    });
  } catch (error: unknown) {
    if (quotaConsumed) {
      try {
        await refundGenerationQuota(req);
      } catch (refundError) {
        console.error('Failed to refund generation quota after upstream error:', refundError);
      }
    }
    return sendAiErrorResponse(res, error, 'generating presentation');
  }
});

/**
 * 2. Slide Refinement Endpoint
 */
aiRouter.post('/refine-slide', async (req: Request, res: Response) => {
  try {
    const rawSlide = req.body?.slide;
    const rawInstruction = req.body?.instruction;

    if (!rawSlide || !rawInstruction) {
      return res.status(400).json({ error: 'تکایە سلاید و ڕێنمایی چاککردنەکە دیاری بکە.' });
    }

    const guardedInstruction = inspectAndBoundInput(rawInstruction, 500, 'refinement_instruction');
    if (guardedInstruction.blocked) {
      return res.status(400).json({
        error: 'ڕێنماییەکە بەندەکانی ئاسایشی پشکنینی شکاندووە.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    // پاکژکردنەوەی خانەکانی سلاید پێش ناردنی بۆ ناو پرۆمپت
    const safeSlidePayload = {
      slideNumber: Number(rawSlide.slideNumber) || 1,
      title: sanitizeString(rawSlide.title, 200),
      subtitle: sanitizeString(rawSlide.subtitle, 200),
      points: Array.isArray(rawSlide.points) ? rawSlide.points.map((p: unknown) => sanitizeString(p, 400)).slice(0, 8) : [],
      speakerNotes: sanitizeString(rawSlide.speakerNotes, 1000),
      visualSuggestion: sanitizeString(rawSlide.visualSuggestion, 300),
      sources: Array.isArray(rawSlide.sources) ? rawSlide.sources.map((s: unknown) => sanitizeString(s, 250)).slice(0, 5) : []
    };

    const level = sanitizeAcademicLevel(req.body?.academicLevel);

    const prompt = `تۆ پسپۆڕێکی ئەکادیمیی پێشکەشکردنیت. تکایە ئەم سلایدەی خوارەوە بەپێی ڕێنمایی بەکارهێنەر دەستکاری بکە بە زمانی کوردیی سۆرانیی ستاندارد:

سلایدی ئێستا:
${JSON.stringify(safeSlidePayload, null, 2)}

ڕێنمایی بۆ دەستکاریکردن:
${guardedInstruction.text}

ئاستی ئەکادیمی: "${level}"
تێبینی: هیچ سەرچاوەیەکی وەهمی لە خۆتەوە زیاد مەکە.`;

    const outputText = await generateStructuredJson({
      prompt,
      schema: {
        type: 'object',
        properties: {
          slideNumber: { type: 'integer' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          points: { type: 'array', items: { type: 'string' } },
          speakerNotes: { type: 'string' },
          visualSuggestion: { type: 'string' },
          sources: { type: 'array', items: { type: 'string' } }
        },
        required: ['slideNumber', 'title', 'points', 'speakerNotes', 'visualSuggestion']
      }
    });

    const data = JSON.parse(outputText);
    return res.json(data);
  } catch (error: unknown) {
    return sendAiErrorResponse(res, error, 'refining slide with AI');
  }
});

/**
 * 3. Summary Generation Endpoint
 */
aiRouter.post('/generate-summary', async (req: Request, res: Response) => {
  try {
    const rawTopic = req.body?.topic;
    if (!sanitizeString(rawTopic, 300)) {
      return res.status(400).json({ error: 'تکایە سەرەتا بابەتێک یان ناونیشانێک دیاری بکە.' });
    }

    const guardedTopic = inspectAndBoundInput(rawTopic, 300, 'summary_topic');
    if (guardedTopic.blocked) {
      return res.status(400).json({
        error: 'دەقی داواکراو نەشیاوە.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    const level = sanitizeAcademicLevel(req.body?.academicLevel);

    const prompt = `تۆ پسپۆڕێکی نووسینی ئەکادیمیت. کورتەیەکی زانستی (Executive Summary / Abstract) بە زمانی کوردیی سۆرانیی ستاندارد دەربارەی ئەم بابەتە بنووسە:
بابەت: ${guardedTopic.text}
ئاستی ئەکادیمی: "${level}"`;

    const outputText = await generateStructuredJson({
      prompt,
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'دەقی کورتە زانستییەکە بە کوردییەکی پاراو' }
        },
        required: ['summary']
      }
    });

    const data = JSON.parse(outputText);
    return res.json({ summary: data.summary || '' });
  } catch (error: unknown) {
    return sendAiErrorResponse(res, error, 'generating summary');
  }
});

function sanitizeSvgDiagram(rawSvg: string): string {
  if (!rawSvg || typeof rawSvg !== 'string' || rawSvg.length > 120_000) return '';
  const input = rawSvg.trim();
  const svgStart = input.indexOf('<svg');
  const svgEnd = input.lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd <= svgStart) return '';

  const fragment = input.slice(svgStart, svgEnd + 6);
  if (/<!DOCTYPE|<!ENTITY|<\?|<!--|javascript:|vbscript:|data:/i.test(fragment)) return '';

  const allowedTags = new Set([
    'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'path',
    'text', 'defs', 'lineargradient', 'stop', 'polygon', 'polyline'
  ]);
  const allowedAttributes = new Set([
    'xmlns', 'viewbox', 'preserveaspectratio', 'width', 'height',
    'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
    'd', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
    'stroke-linejoin', 'fill-rule', 'opacity', 'fill-opacity', 'stroke-opacity',
    'transform', 'font-size', 'font-family', 'font-weight', 'text-anchor',
    'dominant-baseline', 'offset', 'stop-color', 'stop-opacity', 'id',
    'vector-effect', 'shape-rendering'
  ]);

  const tokens = fragment.match(/<[^>]*>/g) || [];
  if (tokens.length === 0 || tokens.join('') !== fragment.replace(/[^<]*?(?=<|$)/g, '')) {
    // Reject unmatched or malformed angle-bracket markup rather than trying to repair it.
    if (fragment.replace(/<[^>]*>/g, '').includes('<')) return '';
  }

  const stack: string[] = [];
  const sanitizedTags: string[] = [];
  const tagPattern = /^<\s*(\/?)\s*([A-Za-z][A-Za-z0-9:-]*)([\s\S]*?)\s*(\/?)\s*>$/;

  for (const token of tokens) {
    const match = token.match(tagPattern);
    if (!match) return '';
    const closing = match[1] === '/';
    const tagName = match[2];
    const normalizedTag = tagName.toLowerCase();
    const rawAttributes = match[3];
    const selfClosing = match[4] === '/';

    if (!allowedTags.has(normalizedTag)) return '';

    if (closing) {
      if (selfClosing || rawAttributes.trim() || stack.pop() !== normalizedTag) return '';
      sanitizedTags.push('</' + tagName + '>');
      continue;
    }

    const safeAttributes: string[] = [];
    const attributePattern = /([A-Za-z_:][A-Za-z0-9:_.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let attributeMatch: RegExpExecArray | null;
    let parsedLength = 0;

    while ((attributeMatch = attributePattern.exec(rawAttributes)) !== null) {
      parsedLength += attributeMatch[0].length;
      const name = attributeMatch[1];
      const normalizedName = name.toLowerCase();
      const value = attributeMatch[3] ?? attributeMatch[4] ?? '';

      if (!allowedAttributes.has(normalizedName)) continue;
      if (/javascript:|vbscript:|data:|https?:|<|>|[\u0000-\u001f]/i.test(value)) return '';
      if (/url\s*\(/i.test(value) && !/^url\(\s*#[A-Za-z0-9_.-]+\s*\)$/i.test(value)) return '';
      safeAttributes.push(name + '="' + value.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;') + '"');
    }

    // Anything that resembles an attribute but was not parsed is malformed and rejected.
    const remaining = rawAttributes.replace(attributePattern, '').replace(/[\/\s]/g, '');
    if (remaining) return '';

    sanitizedTags.push('<' + tagName + (safeAttributes.length ? ' ' + safeAttributes.join(' ') : '') + (selfClosing ? '/>' : '>'));
    if (!selfClosing) stack.push(normalizedTag);
  }

  if (stack.length !== 0) return '';
  const sanitized = sanitizedTags.join('');
  if (!/^<svg\b/i.test(sanitized) || !/<\/svg>$/i.test(sanitized)) return '';
  if (!/\sxmlns=/i.test(sanitized)) {
    return sanitized.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return sanitized;
}

/**
 * 4. Contextual Academic Visual / Diagram Generation Endpoint
 */
aiRouter.post('/generate-image', async (req: Request, res: Response) => {
  try {
    const rawTitle = req.body?.title || req.body?.prompt;
    if (!sanitizeString(rawTitle, 300)) {
      return res.status(400).json({ error: 'تکایە ناونیشان یان وەسفی سلایدەکە دیاری بکە.' });
    }

    const guardedTitle = inspectAndBoundInput(rawTitle, 300, 'visual_title');
    if (guardedTitle.blocked) {
      return res.status(400).json({
        error: 'دەقی داواکراو نەشیاوە یان بەندەکانی ئاسایشی پشکنینی شکاندووە.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    const rawPoints = Array.isArray(req.body?.points)
      ? req.body.points.map((p: unknown) => sanitizeString(p, 200)).filter(Boolean).slice(0, 6)
      : [];
    const pointsText = rawPoints.join(' | ');
    const guardedContext = inspectAndBoundInput(
      `${sanitizeString(req.body?.visualSuggestion, 250)} ${pointsText}`.trim(),
      700,
      'visual_context'
    );
    if (guardedContext.blocked) {
      return res.status(400).json({
        error: 'دەقی داواکراو نەشیاوە.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    const level = sanitizeAcademicLevel(req.body?.academicLevel);

    const prompt = `تۆ دیزاینەری هێڵکاریی زانستی و ئەکادیمیت.
بۆ سلایدێکی ئەکادیمی بە ناونیشانی:
${guardedTitle.text}
و ناوەڕۆک و پێشنیار:
${guardedContext.text || '(هیچ ڕوونکردنەوەیەکی تر نەدراوە)'}
ئاستی ئەکادیمی: "${level}"

ئەرک: هێڵکارییەکی SVGی پاک، شیک و پڕۆفیشناڵی بێ داتای هەڵبەستراو دروست بکە بە قەبارەی viewBox="0 0 800 450" کە چەمک و پەیوەندییە زانستییەکانی ئەم سلایدە نیشان بدات (وەک فلۆچارت، نەخشەی چەمکسازی، یان پەیوەندیی نێوان توخمەکان).
یاساکان:
- تەنها تاگە سەرەکییەکانی SVG بەکاربهێنە (<rect>, <circle>, <line>, <path>, <text>, <g>, <defs>, <linearGradient>).
- باگراوند تاریک یان شیریی گونجاو بێت (#0f172a تا #1e1b4b) لەگەڵ ڕەنگی ئیندیکۆ، سیان و ئاڵتوونی.
- هیچ ژمارە یان ڕێژەیەکی ئاماری لە خۆتەوە مەنووسە ئەگەر لە ناوەڕۆکەکەدا نەبێت.
- دەقەکانی ناو SVG کورت، ڕوون و بە زمانی کوردی یان ئینگلیزیی زانستی بن.`;

    const outputText = await generateStructuredJson({
      prompt,
      schema: {
        type: 'object',
        properties: {
          svgDiagram: {
            type: 'string',
            description: 'Complete valid <svg viewBox="0 0 800 450" ...>...</svg> markup'
          },
          alt: {
            type: 'string',
            description: 'Kurdish accessibility alt text describing the generated diagram'
          }
        },
        required: ['svgDiagram', 'alt']
      }
    });

    const data = JSON.parse(outputText) as { svgDiagram?: string; alt?: string };
    const cleanSvg = sanitizeSvgDiagram(data.svgDiagram || '');
    if (!cleanSvg) {
      throw new Error('شێوازی هێڵکارییە دروستکراوەکە دروست نەبوو.');
    }

    const imageUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanSvg)}`;
    return res.json({
      svgDiagram: cleanSvg,
      imageUrl,
      alt: sanitizeString(data.alt, 200) || sanitizeString(rawTitle, 200)
    });
  } catch (error: unknown) {
    return sendAiErrorResponse(res, error, 'generating slide visual');
  }
});

const VALID_QA_CATEGORIES = ['قورس', 'شیکاری', 'میتۆدۆلۆژی', 'ڕەخنەگرانە'] as const;
type ValidQaCategory = typeof VALID_QA_CATEGORIES[number];

function normalizeQaCategory(raw: unknown): ValidQaCategory {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (VALID_QA_CATEGORIES.includes(s as ValidQaCategory)) {
    return s as ValidQaCategory;
  }
  return 'شیکاری';
}

/**
 * 5. Tough Audience Q&A Preparation Endpoint
 */
aiRouter.post('/generate-audience-qa', async (req: Request, res: Response) => {
  try {
    const rawTopic = req.body?.topic || req.body?.title;
    const cleanTopicCheck = sanitizeString(rawTopic, 300);
    if (!cleanTopicCheck) {
      return res.status(400).json({ error: 'تکایە ناونیشان یان بابەتی پێشکەشکردنەکە دیاری بکە.' });
    }

    const guardedTopic = inspectAndBoundInput(rawTopic, 300, 'qa_topic');
    if (guardedTopic.blocked) {
      return res.status(400).json({
        error: 'دەقی داواکراو نەشیاوە یان بەندەکانی ئاسایشی پشکنینی شکاندووە.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    const guardedTitle = inspectAndBoundInput(req.body?.title || cleanTopicCheck, 300, 'qa_title');
    if (guardedTitle.blocked) {
      return res.status(400).json({
        error: 'ناونیشانی نێردراو بەندەکانی ئاسایشی پشکنینی شکاندووە.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    const guardedFocus = inspectAndBoundInput(req.body?.focusArea, 300, 'qa_focus_area');
    if (guardedFocus.blocked) {
      return res.status(400).json({
        error: 'بواری تەرکیزی داواکراو نەشیاوە.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    const rawSlides = Array.isArray(req.body?.slidesSummary) ? req.body.slidesSummary.slice(0, 15) : [];
    const formattedSlides: string[] = [];
    for (let i = 0; i < rawSlides.length; i++) {
      const s = rawSlides[i] as { slideNumber?: unknown; title?: unknown; points?: unknown };
      const slideNum = Number(s?.slideNumber) || i + 1;
      const slideTitleCheck = inspectAndBoundInput(s?.title, 180, `slide_${slideNum}_title`);
      if (slideTitleCheck.blocked) {
        return res.status(400).json({
          error: 'ناوەڕۆکی سلایدەکان بەندەکانی ئاسایشی پشکنینی شکاندووە.',
          code: 'PROMPT_INJECTION_BLOCKED'
        });
      }
      const pointsList = Array.isArray(s?.points)
        ? s.points.map((p: unknown) => sanitizeString(p, 200)).filter(Boolean).slice(0, 4)
        : [];
      const guardedPoints = inspectAndBoundInput(pointsList.join(' | '), 600, `slide_${slideNum}_points`);
      if (guardedPoints.blocked) {
        return res.status(400).json({
          error: 'خاڵەکانی سلاید بەندەکانی ئاسایشی پشکنینی شکاندووە.',
          code: 'PROMPT_INJECTION_BLOCKED'
        });
      }
      formattedSlides.push(`سلایدی ${slideNum}: ${slideTitleCheck.text} — ${guardedPoints.text}`);
    }

    const rawSources = Array.isArray(req.body?.sources)
      ? req.body.sources.map((src: unknown) => sanitizeString(src, 220)).filter(Boolean).slice(0, 12)
      : [];
    const guardedSources = inspectAndBoundInput(rawSources.join(' | '), 1200, 'qa_sources');
    if (guardedSources.blocked) {
      return res.status(400).json({
        error: 'سەرچاوە نێردراوەکان نەشیاون.',
        code: 'PROMPT_INJECTION_BLOCKED'
      });
    }

    const level = sanitizeAcademicLevel(req.body?.academicLevel);

    const levelAudienceGuidance: Record<ValidAcademicLevel, string> = {
      qutabxana: 'ئاستی قوتابخانە: پرسیارەکانی مامۆستا و قوتابییە زیرەکەکان بێت؛ زمانی کوردیی سۆرانیی ڕوون و پەروەردەیی، جەخت لە تێگەیشتنی بنەڕەتی، نموونەی کرداری و ڕاستکردنەوەی هەڵەباوەکان.',
      bachelor: 'ئاستی زانکۆ (بەکالۆریۆس): پرسیاری لیژنەی سیمینار و خوێندکارانی بەش؛ جەخت لە پێناسەی ورد، بەراوردی چەمکەکان، لایەنی کرداری و بەڵگەی زانستی.',
      postgrad: 'ئاستی ماستەر و دکتۆرا: پرسیاری قورس و ڕەخنەگرانەی لیژنەی تاوتوێکردن (Defense Committee)؛ جەخت لە میتۆدۆلۆژیا، کەلێنی توێژینەوە، سنووردارییەکان (Limitations)، دژەبەڵگە تیۆرییەکان و قوتابخانە فیکرییە جیاوازەکان.'
    };

    const prompt = `تۆ سەرۆکی لیژنەی زانستی و ڕاهێنەری پێشکەشکاری ئەکادیمیت.
ئەرکت: پێشبینیکردنی پێنج (٥) لە گرنگترین و قورسترین پرسیارە چاوەڕوانکراوەکانی ئامادەبووان/لیژنە لەسەر ئەم سیمینارە، لەگەڵ داڕشتنی نموونەی وەڵامێکی زانستیی پتەو و ئامادە بۆ هەر پرسیارێک بە زمانی کوردیی سۆرانیی ستاندارد.

ناونیشانی سیمینار: ${guardedTitle.text}
بابەتی سەرەکی: ${guardedTopic.text}
ئاستی ئەکادیمی:
${levelAudienceGuidance[level]}
${guardedFocus.text ? `تەرکیزی تایبەتی پێشکەشکار: ${guardedFocus.text}` : ''}

کورتەی سلایدەکان:
${formattedSlides.length > 0 ? formattedSlides.join('\n') : '(سلایدەکان بە شێوەی گشتی لەسەر بابەتەکەن)'}

${guardedSources.text ? `سەرچاوە بەکارهاتووەکان:\n${guardedSources.text}` : ''}

یاسا توندەکانی ڕاستگۆیی (Zero Hallucination Guard):
١. بە هیچ شێوەیەک کۆدی DOI، ناوی کتێب/توێژەری ساختە، یان ئامار و ڕێژەی هەڵبەستراو لە ناو وەڵامەکاندا مەنووسە.
٢. تەنها شیکردنەوەی زانستی، لۆژیکی و میتۆدۆلۆژیی ڕاستەقینە بنووسە کە پێشکەشکار بتوانێت بە متمانەوە بەرگریی پێ بکات.
٣. category دەبێت تەنها یەکێک بێت لە: "قورس"، "شیکاری"، "میتۆدۆلۆژی"، یان "ڕەخنەگرانە".`;

    const outputText = await generateStructuredJson({
      prompt,
      schema: {
        type: 'object',
        properties: {
          preparationAdvice: {
            type: 'string',
            description: 'ڕێنماییەکی کورت و کرداری بۆ پێشکەشکار پێش دەستپێکردنی پرسیار و وەڵام'
          },
          questions: {
            type: 'array',
            minItems: 5,
            maxItems: 5,
            items: {
              type: 'object',
              properties: {
                question: { type: 'string' },
                category: {
                  type: 'string',
                  description: 'تەنها یەکێک لە: قورس, شیکاری, میتۆدۆلۆژی, ڕەخنەگرانە'
                },
                intent: {
                  type: 'string',
                  description: 'مەبەست و گۆشەنیگای پرسیارکار بە ١ ڕستە'
                },
                scientificAnswer: {
                  type: 'string',
                  description: 'وەڵامی زانستیی تەواو، هاوسەنگ و بەرگریکارانە'
                },
                evidenceTip: {
                  type: 'string',
                  description: 'چۆن لە کاتی وەڵامدانەوەدا بەڵگە بهێنێتەوە بێ هەڵبەستنی ئامار'
                },
                relatedSlideNumber: { type: 'integer' }
              },
              required: ['question', 'category', 'intent', 'scientificAnswer', 'evidenceTip']
            }
          }
        },
        required: ['preparationAdvice', 'questions']
      }
    });

    const parsed = JSON.parse(outputText) as {
      preparationAdvice?: unknown;
      questions?: Record<string, unknown>[];
    };

    const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
    const normalizedQuestions = rawQuestions
      .map((item, idx) => ({
        id: `qa_${Date.now()}_${idx + 1}`,
        question: sanitizeString(item?.['question'], 500),
        category: normalizeQaCategory(item?.['category']),
        intent: sanitizeString(item?.['intent'], 350),
        scientificAnswer: sanitizeString(item?.['scientificAnswer'], 2000),
        evidenceTip: sanitizeString(item?.['evidenceTip'], 500),
        relatedSlideNumber:
          typeof item?.['relatedSlideNumber'] === 'number' && Number.isFinite(item['relatedSlideNumber']) && item['relatedSlideNumber'] > 0
            ? Math.trunc(item['relatedSlideNumber'])
            : undefined
      }))
      .filter(q => q.question && q.scientificAnswer)
      .slice(0, 5);

    if (normalizedQuestions.length !== 5) {
      throw new Error('Gemini دەبێت ڕێک پێنج پرسیار و وەڵامی تەواو دروست بکات.');
    }

    return res.json({
      preparationAdvice: sanitizeString(parsed.preparationAdvice, 700),
      questions: normalizedQuestions
    });
  } catch (error: unknown) {
    return sendAiErrorResponse(res, error, 'generating audience Q&A');
  }
});
