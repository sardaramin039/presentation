import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { createAuthMiddleware, verifyFirebaseIdToken, type AuthenticatedRequest } from './auth.middleware';

interface MockResponse {
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
}

function makeRequest(method: string, originalUrl: string, authorization?: string): Request {
  return {
    method,
    originalUrl,
    path: new URL(originalUrl, 'http://localhost').pathname,
    url: originalUrl,
    headers: authorization ? { authorization } : {}
  } as unknown as Request;
}

function makeResponse(): { response: Response; mock: MockResponse } {
  const mock: MockResponse = {
    status: vi.fn(),
    json: vi.fn()
  };
  mock.status.mockReturnValue(mock);
  mock.json.mockReturnValue(mock);
  return { response: mock as unknown as Response, mock };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

function encodeJwtPart(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function makeUnsignedShapeToken(payload: Record<string, unknown>): string {
  const header = encodeJwtPart({ alg: 'RS256', kid: 'untrusted-test-key' });
  return header + '.' + encodeJwtPart(payload) + '.signature';
}

describe('verifyFirebaseIdToken required claims', () => {
  const basePayload = {
    iss: 'https://securetoken.google.com/annular-xenolalia-x71nt',
    aud: 'annular-xenolalia-x71nt',
    sub: 'claim-test-user',
    exp: Math.floor(Date.now() / 1000) + 3600
  };

  it('rejects mock tokens when NODE_ENV is unset or empty', async () => {
    vi.stubEnv('NODE_ENV', '');
    await expect(verifyFirebaseIdToken('test-valid-token-unset-env')).resolves.toMatchObject({
      valid: false,
      reason: 'MALFORMED_TOKEN'
    });
  });

  it('rejects mock tokens in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(verifyFirebaseIdToken('test-valid-token-production')).resolves.toMatchObject({
      valid: false,
      reason: 'MALFORMED_TOKEN'
    });
  });

  it('rejects a token without a numeric issued-at claim before key lookup', async () => {
    await expect(verifyFirebaseIdToken(makeUnsignedShapeToken(basePayload))).resolves.toMatchObject({
      valid: false,
      reason: 'INVALID_ISSUED_AT'
    });
  });

  it('rejects a token without a numeric authentication-time claim before key lookup', async () => {
    const now = Math.floor(Date.now() / 1000);
    await expect(verifyFirebaseIdToken(makeUnsignedShapeToken({ ...basePayload, iat: now }))).resolves.toMatchObject({
      valid: false,
      reason: 'INVALID_AUTH_TIME'
    });
  });

  it('rejects a token whose authentication time is after its issued-at time', async () => {
    const now = Math.floor(Date.now() / 1000);
    await expect(verifyFirebaseIdToken(makeUnsignedShapeToken({
      ...basePayload,
      iat: now,
      auth_time: now + 600
    }))).resolves.toMatchObject({
      valid: false,
      reason: 'INVALID_AUTH_TIME'
    });
  });
});

describe('createAuthMiddleware', () => {
  it('rejects API requests without a bearer token by default', async () => {
    const req = makeRequest('POST', '/api/ai/generate-presentation');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(mock.status).toHaveBeenCalledWith(401);
    expect(mock.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 'UNAUTHORIZED_MISSING_TOKEN'
    }));
    expect(next).not.toHaveBeenCalled();
  });

  it('does not let case variations bypass API authentication', async () => {
    const req = makeRequest('GET', '/API/AI/account');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(mock.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects other anonymous GET API requests', async () => {
    const req = makeRequest('GET', '/api/ai/account');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(mock.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('verifies a supplied bearer token on the quota endpoint and preserves the user identity', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const req = makeRequest('GET', '/api/ai/quota', 'Bearer test-valid-token-quota-user');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(next).toHaveBeenCalledOnce();
    expect((req as AuthenticatedRequest).user?.uid).toBe('quota-user');
    expect(mock.status).not.toHaveBeenCalled();
  });

  it('allows anonymous GET access only to the read-only quota endpoint', async () => {
    const req = makeRequest('GET', '/api/ai/quota?source=trial');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(next).toHaveBeenCalledOnce();
    expect(mock.status).not.toHaveBeenCalled();
  });

  it('does not allow anonymous POST requests to a quota-shaped path', async () => {
    const req = makeRequest('POST', '/api/ai/quota');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(mock.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects an invalid or expired bearer token', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const req = makeRequest('POST', '/api/ai/generate-presentation', 'Bearer test-expired-token');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(mock.status).toHaveBeenCalledWith(401);
    expect(mock.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 'UNAUTHORIZED_EXPIRED_TOKEN'
    }));
    expect(next).not.toHaveBeenCalled();
  });

  it('attaches the verified Firebase identity before continuing', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const req = makeRequest('POST', '/api/ai/generate-presentation', 'Bearer test-valid-token-phase-one-user');
    const { response, mock } = makeResponse();
    const next = vi.fn();

    await createAuthMiddleware()(req, response, next);

    expect(next).toHaveBeenCalledOnce();
    expect((req as AuthenticatedRequest).user?.uid).toBe('phase-one-user');
    expect(mock.status).not.toHaveBeenCalled();
  });
});

