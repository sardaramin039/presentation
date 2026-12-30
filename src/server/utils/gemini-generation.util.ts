export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,99}$/i;

export interface GeminiModelEnvironment {
  GEMINI_MODEL?: string;
  GEMINI_FALLBACK_MODEL?: string;
}

/**
 * Resolves a deduplicated, validated model chain. Explicit environment settings
 * take precedence, while the two supported defaults remain available as fallbacks.
 */
export function resolveGeminiModelCandidates(
  env: GeminiModelEnvironment
): string[] {
  const candidates = [
    env.GEMINI_MODEL,
    env.GEMINI_FALLBACK_MODEL,
    DEFAULT_GEMINI_PRIMARY_MODEL,
    DEFAULT_GEMINI_FALLBACK_MODEL
  ];
  const seen = new Set<string>();
  const models: string[] = [];

  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const model = candidate.trim();
    if (!MODEL_ID_PATTERN.test(model) || seen.has(model)) continue;
    seen.add(model);
    models.push(model);
  }

  return models;
}

function getErrorStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) return null;

  const candidate = 'status' in error
    ? (error as { status?: unknown }).status
    : 'statusCode' in error
      ? (error as { statusCode?: unknown }).statusCode
      : null;
  const status = Number(candidate);
  return Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
}

function isTransientGeminiError(error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status !== null && (status === 408 || status === 425 || status >= 500)) {
    return true;
  }

  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  return [
    'ECONNRESET',
    'ETIMEDOUT',
    'EAI_AGAIN',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_HEADERS_TIMEOUT'
  ].includes(code.toUpperCase());
}

export interface GeminiFallbackOptions {
  models: readonly string[];
  apiKeyCount: number;
  startKeyIndex?: number;
  maxAttemptsPerModelAndKey?: number;
  retryDelayMs?: readonly number[];
  sleep?: (milliseconds: number) => Promise<void>;
}

export interface GeminiFallbackResult<T> {
  model: string;
  keyIndex: number;
  result: T;
}

/**
 * Executes a bounded model/key fallback matrix.
 * - Invalid API keys (401) are skipped for all remaining models.
 * - Model/plan permissions and rate limits (403/429) move to the next model.
 * - Transient network/server errors receive a bounded retry on the same pair.
 * - No credential value is returned or logged by this helper.
 */
export async function executeGeminiWithFallback<T>(
  options: GeminiFallbackOptions,
  execute: (model: string, keyIndex: number) => Promise<T>
): Promise<GeminiFallbackResult<T>> {
  const models = [...new Set(options.models.filter(model => MODEL_ID_PATTERN.test(model)))];
  const keyCount = Math.max(0, Math.trunc(options.apiKeyCount));
  if (models.length === 0) throw new Error('No valid Gemini model candidates are configured.');
  if (keyCount === 0) throw new Error('No Gemini API keys are configured.');

  const maxAttempts = Math.max(1, Math.min(3, Math.trunc(options.maxAttemptsPerModelAndKey ?? 2)));
  const retryDelays = options.retryDelayMs ?? [800, 1500];
  const sleep = options.sleep ?? (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
  const startIndex = ((Math.trunc(options.startKeyIndex ?? 0) % keyCount) + keyCount) % keyCount;
  const invalidKeyIndexes = new Set<number>();
  let lastError: unknown = null;

  for (let keyOffset = 0; keyOffset < keyCount; keyOffset++) {
    const keyIndex = (startIndex + keyOffset) % keyCount;
    if (invalidKeyIndexes.has(keyIndex)) continue;

    for (const model of models) {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const result = await execute(model, keyIndex);
          return { model, keyIndex, result };
        } catch (error: unknown) {
          lastError = error;
          const status = getErrorStatus(error);

          if (status === 401) {
            invalidKeyIndexes.add(keyIndex);
            break;
          }

          if (isTransientGeminiError(error) && attempt + 1 < maxAttempts) {
            const delay = retryDelays[Math.min(attempt, retryDelays.length - 1)] ?? 800;
            await sleep(Math.max(0, delay));
            continue;
          }

          // A 403/429/404 or invalid request may be model-specific; try the next
          // supported model before abandoning the current API key.
          break;
        }
      }

      if (invalidKeyIndexes.has(keyIndex)) break;
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new Error('All configured Gemini model and key combinations failed.');
}

