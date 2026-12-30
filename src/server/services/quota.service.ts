import { createHash } from 'node:crypto';
import { Request } from 'express';
import firebaseConfig from '../../../firebase-applet-config.json';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const DEFAULT_DAILY_GENERATION_LIMIT = 5;
export const AI_REQUESTS_PER_MINUTE_LIMIT = 10;
export const DAILY_AI_UNITS_LIMIT = 40;
const MAX_TRANSACTION_ATTEMPTS = 5;
const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

export interface ServerQuotaSnapshot {
  dailyGenerationsCount: number;
  dailyLimit: number;
  isPremiumUser: boolean;
  subscriptionTier: 'free' | 'pro';
  lastGenerationDate: string;
}

export interface AiRateLimitSnapshot {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  cost: number;
  dailyLimit: number;
  dailyRemaining: number;
  reason?: 'minute' | 'daily';
}

export interface QuotaRecord {
  dailyDate: string;
  dailyGenerationsCount: number;
  dailyAiUnits: number;
  minuteWindow: number;
  minuteCount: number;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
}

interface FirestoreDocument {
  name?: string;
  updateTime?: string;
  fields?: Record<string, FirestoreValue>;
}

export interface QuotaUpdateOutcome<T> {
  next: QuotaRecord;
  result: T;
  write: boolean;
}

/** Injectable only for deterministic unit/integration tests. Production always uses Firestore. */
export interface QuotaStoreAdapter {
  read(key: string): Promise<QuotaRecord | null>;
  updateAtomically<T>(key: string, updater: (current: QuotaRecord) => QuotaUpdateOutcome<T>): Promise<T>;
}

class QuotaStoreError extends Error {
  readonly code = 'QUOTA_STORE_UNAVAILABLE';
  readonly statusCode = 503;

  constructor(message: string, readonly upstreamStatus?: number) {
    super(message);
    this.name = 'QuotaStoreError';
  }
}

let cachedServiceToken: { token: string; expiresAt: number } | null = null;

function utcDateKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function getMinuteWindow(now = Date.now()): number {
  return Math.floor(now / 60_000);
}

function readInteger(fields: Record<string, FirestoreValue> | undefined, key: string): number {
  const raw = fields?.[key]?.integerValue;
  if (typeof raw !== 'string') return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function readString(fields: Record<string, FirestoreValue> | undefined, key: string): string {
  const raw = fields?.[key]?.stringValue;
  return typeof raw === 'string' ? raw : '';
}

function toQuotaRecord(document: FirestoreDocument | null, now = Date.now()): QuotaRecord {
  const fields = document?.fields;
  const today = utcDateKey(now);
  const currentWindow = getMinuteWindow(now);
  const storedDate = readString(fields, 'dailyDate');
  const storedWindow = readInteger(fields, 'minuteWindow');

  return {
    dailyDate: today,
    dailyGenerationsCount: storedDate === today ? readInteger(fields, 'dailyGenerationsCount') : 0,
    dailyAiUnits: storedDate === today ? readInteger(fields, 'dailyAiUnits') : 0,
    minuteWindow: currentWindow,
    minuteCount: storedWindow === currentWindow ? readInteger(fields, 'minuteCount') : 0
  };
}

function serializeRecord(record: QuotaRecord): Record<string, FirestoreValue> {
  return {
    dailyDate: { stringValue: record.dailyDate },
    dailyGenerationsCount: { integerValue: String(record.dailyGenerationsCount) },
    dailyAiUnits: { integerValue: String(record.dailyAiUnits) },
    minuteWindow: { integerValue: String(record.minuteWindow) },
    minuteCount: { integerValue: String(record.minuteCount) }
  };
}

function getFirestoreDocumentsUrl(): string {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId || !databaseId) {
    throw new QuotaStoreError('Firestore project or database configuration is missing.');
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

function getDocumentName(key: string): string {
  // The key is a SHA-256 digest, not a raw UID, email address, or IP address.
  return `${getFirestoreDocumentsUrl()}/serverQuota/${key}`;
}

async function getServiceAccountToken(): Promise<string> {
  const configuredToken = process.env['GOOGLE_CLOUD_ACCESS_TOKEN'];
  // A manually supplied token is a local test/development override only.
  // Production must obtain credentials from the Cloud Run service identity.
  if (configuredToken && process.env['NODE_ENV'] !== 'production') return configuredToken;

  if (cachedServiceToken && Date.now() < cachedServiceToken.expiresAt - 60_000) {
    return cachedServiceToken.token;
  }

  try {
    const response = await fetch(METADATA_TOKEN_URL, {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(4_000)
    });
    if (!response.ok) {
      throw new QuotaStoreError('Cloud runtime did not provide a Firestore service token.', response.status);
    }

    const tokenResponse = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof tokenResponse.access_token !== 'string' || !tokenResponse.access_token) {
      throw new QuotaStoreError('Cloud runtime returned an invalid Firestore service token.');
    }

    const expiresIn = typeof tokenResponse.expires_in === 'number' ? tokenResponse.expires_in : 300;
    cachedServiceToken = {
      token: tokenResponse.access_token,
      expiresAt: Date.now() + Math.max(60, expiresIn) * 1000
    };
    return cachedServiceToken.token;
  } catch (error) {
    if (error instanceof QuotaStoreError) throw error;
    throw new QuotaStoreError('Unable to obtain a service identity for durable quota storage.');
  }
}

async function firestoreRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = await getServiceAccountToken();
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      signal: init.signal || AbortSignal.timeout(8_000)
    });
  } catch {
    throw new QuotaStoreError('Could not reach the Firestore quota store.');
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => '');
    let status = '';
    try {
      const parsed = JSON.parse(raw) as { error?: { status?: string } };
      status = parsed.error?.status || '';
    } catch {
      // Keep the response body out of logs; it may contain infrastructure details.
    }
    const error = new QuotaStoreError(
      `Firestore quota operation failed (${response.status}${status ? ` ${status}` : ''}).`,
      response.status
    );
    if (status === 'ABORTED') (error as QuotaStoreError & { retryable?: boolean }).retryable = true;
    throw error;
  }

  if (response.status === 204) return {} as T;
  return (await response.json()) as T;
}

class FirestoreRestQuotaStore implements QuotaStoreAdapter {
  async read(key: string): Promise<QuotaRecord | null> {
    try {
      const document = await firestoreRequest<FirestoreDocument>(getDocumentName(key));
      return toQuotaRecord(document);
    } catch (error) {
      if (error instanceof QuotaStoreError && error.upstreamStatus === 404) return null;
      if (error instanceof QuotaStoreError) throw error;
      throw new QuotaStoreError('Could not read the Firestore quota record.');
    }
  }

  async updateAtomically<T>(key: string, updater: (current: QuotaRecord) => QuotaUpdateOutcome<T>): Promise<T> {
    const documentName = getDocumentName(key);

    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt++) {
      const transaction = await firestoreRequest<{ transaction?: string }>(
        `${getFirestoreDocumentsUrl()}:beginTransaction`,
        { method: 'POST', body: JSON.stringify({ options: { readWrite: {} } }) }
      );
      if (!transaction.transaction) {
        throw new QuotaStoreError('Firestore did not create a read-write transaction.');
      }

      let committed = false;
      try {
        const readUrl = new URL(documentName);
        readUrl.searchParams.set('transaction', transaction.transaction);

        let existing: FirestoreDocument | null = null;
        try {
          existing = await firestoreRequest<FirestoreDocument>(readUrl.toString());
        } catch (error) {
          if (!(error instanceof QuotaStoreError) || error.upstreamStatus !== 404) throw error;
        }

        const current = toQuotaRecord(existing);
        const outcome = updater(current);
        if (!outcome.write) {
          await this.rollback(transaction.transaction);
          return outcome.result;
        }

        const write = {
          update: { name: documentName, fields: serializeRecord(outcome.next) },
          currentDocument: existing?.updateTime
            ? { updateTime: existing.updateTime }
            : { exists: false }
        };

        try {
          await firestoreRequest(`${getFirestoreDocumentsUrl()}:commit`, {
            method: 'POST',
            body: JSON.stringify({ transaction: transaction.transaction, writes: [write] })
          });
          committed = true;
          return outcome.result;
        } catch (error) {
          const retryable = error instanceof QuotaStoreError &&
            (error.upstreamStatus === 409 || (error as QuotaStoreError & { retryable?: boolean }).retryable === true);
          if (!retryable || attempt === MAX_TRANSACTION_ATTEMPTS - 1) throw error;
        }
      } finally {
        if (!committed) await this.rollback(transaction.transaction);
      }
    }

    throw new QuotaStoreError('Firestore quota transaction could not be committed after retries.');
  }

  private async rollback(transaction: string): Promise<void> {
    try {
      await firestoreRequest(`${getFirestoreDocumentsUrl()}:rollback`, {
        method: 'POST',
        body: JSON.stringify({ transaction })
      });
    } catch {
      // Rollback is best-effort; uncommitted Firestore transactions expire automatically.
    }
  }
}

const firestoreQuotaStore = new FirestoreRestQuotaStore();
let quotaStore: QuotaStoreAdapter = firestoreQuotaStore;

export function configureQuotaStoreForTests(adapter: QuotaStoreAdapter | null): void {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('TEST_QUOTA_STORE_DISABLED_IN_PRODUCTION');
  }
  quotaStore = adapter || firestoreQuotaStore;
}

function resolveSubject(req: Request): string {
  const authReq = req as AuthenticatedRequest;
  if (authReq.user?.uid) return `uid:${authReq.user.uid}`;

  // Do not trust X-Forwarded-For here. Express req.ip is based on the socket unless
  // the application explicitly configures trusted proxies.
  const ip = req.ip || req.socket?.remoteAddress || 'anonymous';
  return `ip:${ip}`;
}

function resolveQuotaKey(req: Request): string {
  return createHash('sha256').update(resolveSubject(req)).digest('hex');
}

function isPremiumUser(): boolean {
  // Subscription entitlement must be backed by a server-verified billing record.
  // Until billing integration exists, every account remains on the free tier.
  return false;
}

function buildQuotaSnapshot(record: QuotaRecord | null, now = Date.now()): ServerQuotaSnapshot {
  const today = utcDateKey(now);
  const count = record?.dailyDate === today ? record.dailyGenerationsCount : 0;
  const isPro = isPremiumUser();
  return {
    dailyGenerationsCount: count,
    dailyLimit: DEFAULT_DAILY_GENERATION_LIMIT,
    isPremiumUser: isPro,
    subscriptionTier: isPro ? 'pro' : 'free',
    lastGenerationDate: today
  };
}

export async function getQuotaStatusForRequest(req: Request): Promise<ServerQuotaSnapshot> {
  const record = await quotaStore.read(resolveQuotaKey(req));
  return buildQuotaSnapshot(record);
}

export async function enforceAndConsumeGenerationQuota(req: Request): Promise<{
  allowed: boolean;
  quota: ServerQuotaSnapshot;
}> {
  const key = resolveQuotaKey(req);
  const now = Date.now();
  const today = utcDateKey(now);
  const isPro = isPremiumUser();

  return quotaStore.updateAtomically<{ allowed: boolean; quota: ServerQuotaSnapshot }>(key, current => {
    const count = current.dailyDate === today ? current.dailyGenerationsCount : 0;
    if (!isPro && count >= DEFAULT_DAILY_GENERATION_LIMIT) {
      return {
        next: { ...current, dailyDate: today, dailyGenerationsCount: count },
        result: { allowed: false, quota: buildQuotaSnapshot({ ...current, dailyDate: today, dailyGenerationsCount: count }, now) },
        write: false
      };
    }

    const next = { ...current, dailyDate: today, dailyGenerationsCount: count + 1 };
    return {
      next,
      result: { allowed: true, quota: buildQuotaSnapshot(next, now) },
      write: true
    };
  });
}

export async function refundGenerationQuota(req: Request): Promise<ServerQuotaSnapshot> {
  const key = resolveQuotaKey(req);
  const now = Date.now();
  const today = utcDateKey(now);

  return quotaStore.updateAtomically(key, current => {
    const count = current.dailyDate === today ? current.dailyGenerationsCount : 0;
    const next = { ...current, dailyDate: today, dailyGenerationsCount: Math.max(0, count - 1) };
    return {
      next,
      result: buildQuotaSnapshot(next, now),
      write: count > 0
    };
  });
}

const RATE_COSTS: Record<string, number> = {
  '/generate-presentation': 2,
  '/generate-image': 2,
  '/refine-slide': 1,
  '/generate-summary': 1,
  '/generate-audience-qa': 1
};

export async function enforceAiRequestRateLimit(req: Request): Promise<AiRateLimitSnapshot> {
  const key = resolveQuotaKey(req);
  const now = Date.now();
  const today = utcDateKey(now);
  const currentWindow = getMinuteWindow(now);
  const cost = RATE_COSTS[req.path.toLowerCase()] ?? 1;

  return quotaStore.updateAtomically<AiRateLimitSnapshot>(key, current => {
    const minuteUsed = current.minuteWindow === currentWindow ? current.minuteCount : 0;
    const dailyUsed = current.dailyDate === today ? current.dailyAiUnits : 0;
    const chargeDailyBudget = (req.method || 'POST').toUpperCase() === 'POST';
    const nextMinuteUsed = minuteUsed + cost;
    const nextDailyUsed = dailyUsed + (chargeDailyBudget ? cost : 0);
    const minuteResetAt = (currentWindow + 1) * 60_000;
    const nextUtcDay = new Date(`${today}T00:00:00.000Z`).getTime() + 86_400_000;
    const minuteRetryAfter = Math.max(1, Math.ceil((minuteResetAt - now) / 1000));
    const dailyRetryAfter = Math.max(1, Math.ceil((nextUtcDay - now) / 1000));

    if (nextMinuteUsed > AI_REQUESTS_PER_MINUTE_LIMIT) {
      return {
        next: { ...current, dailyDate: today, dailyAiUnits: dailyUsed, minuteWindow: currentWindow, minuteCount: minuteUsed },
        result: {
          allowed: false,
          limit: AI_REQUESTS_PER_MINUTE_LIMIT,
          remaining: Math.max(0, AI_REQUESTS_PER_MINUTE_LIMIT - minuteUsed),
          retryAfterSeconds: minuteRetryAfter,
          cost,
          dailyLimit: DAILY_AI_UNITS_LIMIT,
          dailyRemaining: Math.max(0, DAILY_AI_UNITS_LIMIT - dailyUsed),
          reason: 'minute'
        },
        write: false
      };
    }

    if (nextDailyUsed > DAILY_AI_UNITS_LIMIT) {
      return {
        next: { ...current, dailyDate: today, dailyAiUnits: dailyUsed, minuteWindow: currentWindow, minuteCount: nextMinuteUsed },
        result: {
          allowed: false,
          limit: AI_REQUESTS_PER_MINUTE_LIMIT,
          remaining: Math.max(0, AI_REQUESTS_PER_MINUTE_LIMIT - minuteUsed),
          retryAfterSeconds: dailyRetryAfter,
          cost,
          dailyLimit: DAILY_AI_UNITS_LIMIT,
          dailyRemaining: Math.max(0, DAILY_AI_UNITS_LIMIT - dailyUsed),
          reason: 'daily'
        },
        write: true
      };
    }

    const next = {
      ...current,
      dailyDate: today,
      dailyAiUnits: nextDailyUsed,
      minuteWindow: currentWindow,
      minuteCount: nextMinuteUsed
    };
    return {
      next,
      result: {
        allowed: true,
        limit: AI_REQUESTS_PER_MINUTE_LIMIT,
        remaining: AI_REQUESTS_PER_MINUTE_LIMIT - nextMinuteUsed,
        retryAfterSeconds: 0,
        cost,
        dailyLimit: DAILY_AI_UNITS_LIMIT,
        dailyRemaining: DAILY_AI_UNITS_LIMIT - nextDailyUsed
      },
      write: true
    };
  });
}
