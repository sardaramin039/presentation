import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import {
  configureQuotaStoreForTests,
  enforceAiRequestRateLimit,
  enforceAndConsumeGenerationQuota,
  getQuotaStatusForRequest
} from './quota.service';

interface StoredDocument {
  fields: Record<string, { stringValue?: string; integerValue?: string }>;
  updateTime: string;
}

function mockResponse(body: unknown, status = 200): Response {
  const raw = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => raw
  } as Response;
}

describe('Firestore-backed quota store', () => {
  const originalNodeEnv = process.env['NODE_ENV'];
  const originalAccessToken = process.env['GOOGLE_CLOUD_ACCESS_TOKEN'];
  const documents = new Map<string, StoredDocument>();
  let transactionNumber = 0;
  let updateNumber = 0;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    documents.clear();
    transactionNumber = 0;
    updateNumber = 0;
    process.env['NODE_ENV'] = 'test';
    process.env['GOOGLE_CLOUD_ACCESS_TOKEN'] = 'unit-test-service-token';

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = (init?.method || 'GET').toUpperCase();

      if (url.pathname.endsWith(':beginTransaction') && method === 'POST') {
        transactionNumber += 1;
        return mockResponse({ transaction: `transaction-${transactionNumber}` });
      }

      if (url.pathname.endsWith(':rollback') && method === 'POST') {
        return mockResponse({});
      }

      if (url.pathname.endsWith(':commit') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as {
          writes?: Array<{
            update?: { name?: string; fields?: StoredDocument['fields'] };
            currentDocument?: { exists?: boolean; updateTime?: string };
          }>;
        };

        for (const write of body.writes || []) {
          const name = write.update?.name || '';
          const existing = documents.get(name);
          if (write.currentDocument?.exists === false && existing) {
            return mockResponse({ error: { status: 'ABORTED' } }, 409);
          }
          if (write.currentDocument?.updateTime && existing?.updateTime !== write.currentDocument.updateTime) {
            return mockResponse({ error: { status: 'ABORTED' } }, 409);
          }
          if (!name || !write.update?.fields) {
            return mockResponse({ error: { status: 'INVALID_ARGUMENT' } }, 400);
          }

          updateNumber += 1;
          documents.set(name, {
            fields: write.update.fields,
            updateTime: new Date(Date.now() + updateNumber).toISOString()
          });
        }
        return mockResponse({ writeResults: [] });
      }

      const documentName = url.pathname.split('/documents/')[1];
      if (documentName?.startsWith('serverQuota/')) {
        const fullName = `${url.origin}${url.pathname}`;
        const stored = documents.get(fullName);
        if (!stored) return mockResponse({ error: { status: 'NOT_FOUND' } }, 404);
        return mockResponse({ name: fullName, fields: stored.fields, updateTime: stored.updateTime });
      }

      return mockResponse({ error: { status: 'NOT_FOUND' } }, 404);
    });

    vi.stubGlobal('fetch', fetchMock);
    configureQuotaStoreForTests(null);
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = originalNodeEnv;
    if (originalAccessToken === undefined) delete process.env['GOOGLE_CLOUD_ACCESS_TOKEN'];
    else process.env['GOOGLE_CLOUD_ACCESS_TOKEN'] = originalAccessToken;
    configureQuotaStoreForTests(null);
    vi.unstubAllGlobals();
  });

  it('persists the daily presentation quota and rejects the sixth generation', async () => {
    const req = {
      headers: {},
      ip: '10.1.0.10',
      path: '/generate-presentation',
      user: { uid: 'firestore-quota-user' }
    } as unknown as Request;

    const outcomes = await Promise.all(
      Array.from({ length: 5 }, () => enforceAndConsumeGenerationQuota(req))
    );
    expect(outcomes.every(outcome => outcome.allowed)).toBe(true);
    expect((await getQuotaStatusForRequest(req)).dailyGenerationsCount).toBe(5);
    expect((await enforceAndConsumeGenerationQuota(req)).allowed).toBe(false);
    expect(documents.size).toBe(1);
  });

  it('uses Cloud Run metadata credentials instead of a manual token override in production', async () => {
    process.env['NODE_ENV'] = 'production';
    process.env['GOOGLE_CLOUD_ACCESS_TOKEN'] = 'must-not-be-used-in-production';
    const metadataUrl = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
    const productionFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === metadataUrl) {
        return mockResponse({ access_token: 'metadata-issued-token', expires_in: 3600 });
      }
      if (url.includes('/documents/serverQuota/')) {
        return mockResponse({ error: { status: 'NOT_FOUND' } }, 404);
      }
      return mockResponse({ error: { status: 'NOT_FOUND' } }, 404);
    });
    vi.stubGlobal('fetch', productionFetch);

    const snapshot = await getQuotaStatusForRequest({
      headers: {}, ip: '10.1.0.12', socket: { remoteAddress: '10.1.0.12' }
    } as unknown as Request);

    expect(snapshot.dailyGenerationsCount).toBe(0);
    expect(productionFetch).toHaveBeenCalledWith(metadataUrl, expect.objectContaining({
      headers: { 'Metadata-Flavor': 'Google' }
    }));
    expect(productionFetch).toHaveBeenCalledWith(expect.stringContaining('/documents/serverQuota/'), expect.any(Object));
  });

  it('enforces weighted per-minute limits across requests using the Firestore transaction path', async () => {
    const req = {
      headers: {},
      ip: '10.1.0.11',
      path: '/generate-image',
      user: { uid: 'firestore-rate-user' }
    } as unknown as Request;

    const outcomes = await Promise.all(
      Array.from({ length: 5 }, () => enforceAiRequestRateLimit(req))
    );
    expect(outcomes.every(outcome => outcome.allowed)).toBe(true);
    expect((await enforceAiRequestRateLimit(req)).reason).toBe('minute');
    const calls = fetchMock.mock.calls as Array<[RequestInfo | URL, RequestInit?]>;
    expect(calls.some((call: [RequestInfo | URL, RequestInit?]) => String(call[0]).includes(':beginTransaction'))).toBe(true);
    expect(calls.some((call: [RequestInfo | URL, RequestInit?]) => String(call[0]).includes(':commit'))).toBe(true);
  });
});

