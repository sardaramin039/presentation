import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { createAuthMiddleware, type AuthenticatedRequest } from './auth.middleware';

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

