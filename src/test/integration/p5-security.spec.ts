import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Request } from 'express';
import { verifyFirebaseIdToken } from '../../server/middleware/auth.middleware';
import {
  DEFAULT_DAILY_GENERATION_LIMIT,
  enforceAndConsumeGenerationQuota,
  getQuotaStatusForRequest,
  refundGenerationQuota,
  resetServerQuotaStoreForTests
} from '../../server/services/quota.service';
import { savePreferencesToCloud } from '../../app/core/services/workspace/cloud-db.service';
import { parseGeminiApiKeys } from '../../server/routes/ai.routes';

describe('Phase 5 — Security Rules & Quota Authority', () => {
  const originalNodeEnv = process.env['NODE_ENV'];

  beforeEach(() => {
    resetServerQuotaStoreForTests();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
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

  it('enforces server-side daily generation quota without client bypass', () => {
    const freeReq = {
      headers: {},
      ip: '10.0.0.42',
      user: { uid: 'free-user-1' }
    } as unknown as Request;

    expect(getQuotaStatusForRequest(freeReq).isPremiumUser).toBe(false);

    for (let i = 0; i < DEFAULT_DAILY_GENERATION_LIMIT; i++) {
      const attempt = enforceAndConsumeGenerationQuota(freeReq);
      expect(attempt.allowed).toBe(true);
      expect(attempt.quota.dailyGenerationsCount).toBe(i + 1);
    }

    const blocked = enforceAndConsumeGenerationQuota(freeReq);
    expect(blocked.allowed).toBe(false);
    expect(blocked.quota.dailyGenerationsCount).toBe(DEFAULT_DAILY_GENERATION_LIMIT);
  });

  it('refunds daily generation quota safely without going below zero', () => {
    const req = {
      headers: {},
      ip: '10.0.0.44',
      user: { uid: 'refund-user-1' }
    } as unknown as Request;

    expect(refundGenerationQuota(req).dailyGenerationsCount).toBe(0);
    expect(enforceAndConsumeGenerationQuota(req).quota.dailyGenerationsCount).toBe(1);
    expect(enforceAndConsumeGenerationQuota(req).quota.dailyGenerationsCount).toBe(2);
    expect(refundGenerationQuota(req).dailyGenerationsCount).toBe(1);
    expect(refundGenerationQuota(req).dailyGenerationsCount).toBe(0);
    expect(refundGenerationQuota(req).dailyGenerationsCount).toBe(0);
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
