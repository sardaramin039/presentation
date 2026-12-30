import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Request } from 'express';
import { verifyFirebaseIdToken } from '../../server/middleware/auth.middleware';
import {
  DEFAULT_DAILY_GENERATION_LIMIT,
  enforceAndConsumeGenerationQuota,
  getQuotaStatusForRequest,
  refundGenerationQuota,
  configureQuotaStoreForTests,
  enforceAiRequestRateLimit,
  type QuotaRecord,
  type QuotaStoreAdapter,
  type QuotaUpdateOutcome
} from '../../server/services/quota.service';
import { savePreferencesToCloud } from '../../app/core/services/workspace/cloud-db.service';
import { parseGeminiApiKeys } from '../../server/routes/ai.routes';

describe('Security, quota, and abuse resistance', () => {
  const originalNodeEnv = process.env['NODE_ENV'];

  const records = new Map<string, QuotaRecord>();
  const testStore: QuotaStoreAdapter = {
    async read(key) {
      const value = records.get(key);
      return value ? { ...value } : null;
    },
    async updateAtomically<T>(key: string, updater: (current: QuotaRecord) => QuotaUpdateOutcome<T>): Promise<T> {
      const current = records.get(key) ?? {
        dailyDate: new Date().toISOString().slice(0, 10),
        dailyGenerationsCount: 0,
        dailyAiUnits: 0,
        minuteWindow: Math.floor(Date.now() / 60_000),
        minuteCount: 0
      };
      const outcome = updater({ ...current });
      if (outcome.write) records.set(key, { ...outcome.next });
      return outcome.result;
    }
  };

  beforeEach(() => {
    records.clear();
    configureQuotaStoreForTests(testStore);
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = originalNodeEnv;
    configureQuotaStoreForTests(null);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects mock test tokens and unsigned JWTs when NODE_ENV is production', async () => {
    process.env['NODE_ENV'] = 'production';

    const mockRes = await verifyFirebaseIdToken('test-valid-token-user-1');
    expect(mockRes.valid).toBe(false);

    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'attacker', aud: 'annular-xenolalia-x71nt' })).toString('base64url');
    const unsignedRes = await verifyFirebaseIdToken(`${unsignedHeader}.${payload}.`);
    expect(unsignedRes.valid).toBe(false);
    expect(unsignedRes.reason).toBe('INVALID_ALGORITHM_OR_KID');
  });

  it('enforces server-side daily generation quota without client bypass', async () => {
    const freeReq = {
      headers: {},
      ip: '10.0.0.42',
      user: { uid: 'free-user-1' }
    } as unknown as Request;

    expect((await getQuotaStatusForRequest(freeReq)).isPremiumUser).toBe(false);

    for (let i = 0; i < DEFAULT_DAILY_GENERATION_LIMIT; i++) {
      const attempt = await enforceAndConsumeGenerationQuota(freeReq);
      expect(attempt.allowed).toBe(true);
      expect(attempt.quota.dailyGenerationsCount).toBe(i + 1);
    }

    const blocked = await enforceAndConsumeGenerationQuota(freeReq);
    expect(blocked.allowed).toBe(false);
    expect(blocked.quota.dailyGenerationsCount).toBe(DEFAULT_DAILY_GENERATION_LIMIT);
  });

  it('refunds daily generation quota safely without going below zero', async () => {
    const req = {
      headers: {},
      ip: '10.0.0.44',
      user: { uid: 'refund-user-1' }
    } as unknown as Request;

    expect((await refundGenerationQuota(req)).dailyGenerationsCount).toBe(0);
    expect((await enforceAndConsumeGenerationQuota(req)).quota.dailyGenerationsCount).toBe(1);
    expect((await enforceAndConsumeGenerationQuota(req)).quota.dailyGenerationsCount).toBe(2);
    expect((await refundGenerationQuota(req)).dailyGenerationsCount).toBe(1);
    expect((await refundGenerationQuota(req)).dailyGenerationsCount).toBe(0);
    expect((await refundGenerationQuota(req)).dailyGenerationsCount).toBe(0);
  });

  it('applies one shared weighted rate limit across expensive AI routes', async () => {
    const req = {
      headers: {}, ip: '10.0.0.45', path: '/generate-image',
      user: { uid: 'rate-user-1' }
    } as unknown as Request;

    const accepted = [];
    for (let i = 0; i < 5; i++) accepted.push(await enforceAiRequestRateLimit(req));
    expect(accepted.every(item => item.allowed)).toBe(true);
    const blocked = await enforceAiRequestRateLimit(req);
    expect(blocked.allowed).toBe(false);
    expect(blocked.limit).toBe(10);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('shares the per-minute budget across different AI endpoints for the same user', async () => {
    const base = { headers: {}, ip: '10.0.0.46', user: { uid: 'shared-rate-user' } };
    for (let i = 0; i < 10; i++) {
      const req = { ...base, path: '/refine-slide' } as unknown as Request;
      expect((await enforceAiRequestRateLimit(req)).allowed).toBe(true);
    }
    const blocked = await enforceAiRequestRateLimit({ ...base, path: '/generate-summary' } as unknown as Request);
    expect(blocked.allowed).toBe(false);
  });

  it('enforces a persistent daily AI-operation budget independently of the per-minute limit', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T12:00:00.000Z'));
    const req = {
      headers: {}, ip: '10.0.0.47', path: '/refine-slide',
      user: { uid: 'daily-budget-user' }
    } as unknown as Request;

    for (let i = 0; i < 40; i++) {
      if (i > 0 && i % 10 === 0) vi.setSystemTime(Date.now() + 60_000);
      const result = await enforceAiRequestRateLimit(req);
      expect(result.allowed).toBe(true);
    }

    vi.setSystemTime(new Date('2026-12-29T20:00:00.000Z'));
    const blocked = await enforceAiRequestRateLimit(req);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('daily');
    expect(blocked.dailyRemaining).toBe(0);
  });

  it('forbids client-side billing/quota preference writes in CloudDbService', async () => {
    await expect(
      savePreferencesToCloud('user-1', {
        isPremiumUser: true,
        dailyGenerationsCount: 0,
        lastGenerationDate: new Date().toISOString()
      })
    ).rejects.toThrow('CLIENT_PREFERENCES_WRITE_FORBIDDEN');
  });

  it('parses single and comma/newline/parenthesis-delimited GEMINI_API_KEY values cleanly', () => {
    expect(parseGeminiApiKeys(undefined)).toEqual([]);
    expect(parseGeminiApiKeys('   ')).toEqual([]);
    expect(parseGeminiApiKeys('dummy-single-key')).toEqual(['dummy-single-key']);
    expect(parseGeminiApiKeys('(dummy-a, dummy-b,dummy-c; dummy-a\n"dummy-d")')).toEqual([
      'dummy-a',
      'dummy-b',
      'dummy-c',
      'dummy-d'
    ]);
  });
});
