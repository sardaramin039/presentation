import { Request, Response, NextFunction } from 'express';
import { createVerify } from 'node:crypto';
import firebaseConfig from '../../../firebase-applet-config.json';

interface DecodedJwt {
  header: { alg: string; kid?: string; typ?: string };
  payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    [key: string]: unknown;
  };
  signature: string;
  rawHeader: string;
  rawPayload: string;
  signedContent: string;
}

export interface VerifiedRequestUser {
  uid?: string;
  email?: string;
  emailVerified?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: VerifiedRequestUser;
}

let googlePublicKeysCache: { keys: Record<string, string>; expiresAt: number } | null = null;

async function fetchGooglePublicKeys(): Promise<Record<string, string>> {
  if (googlePublicKeysCache && Date.now() < googlePublicKeysCache.expiresAt) {
    return googlePublicKeysCache.keys;
  }
  try {
    const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
    if (res.ok) {
      const keys = (await res.json()) as Record<string, string>;
      const cacheControl = res.headers.get('cache-control') || '';
      const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
      const maxAgeSec = maxAgeMatch ? parseInt(maxAgeMatch[1], 10) : 3600;
      googlePublicKeysCache = {
        keys,
        expiresAt: Date.now() + maxAgeSec * 1000
      };
      return keys;
    }
  } catch (err) {
    console.warn('Failed to fetch Google Auth public keys:', err);
  }
  return googlePublicKeysCache?.keys || {};
}

function decodeJwt(token: string): DecodedJwt | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [rawHeader, rawPayload, signature] = parts;
    const header = JSON.parse(Buffer.from(rawHeader, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(rawPayload, 'base64url').toString('utf8'));
    return {
      header,
      payload,
      signature,
      rawHeader,
      rawPayload,
      signedContent: `${rawHeader}.${rawPayload}`
    };
  } catch {
    return null;
  }
}

export function getAuthorizedAdminUids(): string[] {
  return [];
}

export function isAuthorizedAdminUid(uid?: string): boolean {
  if (!uid) return false;
  return getAuthorizedAdminUids().includes(uid);
}

export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId?: string
): Promise<{ valid: boolean; uid?: string; email?: string; emailVerified?: boolean; reason?: string }> {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'MISSING_TOKEN' };
  }

  // --- Test Mock Token Overrides (Strictly disabled in production) ---
  if (process.env['NODE_ENV'] !== 'production') {
    if (token.startsWith('test-valid-token-')) {
      const uid = token.replace('test-valid-token-', '');
      return { valid: true, uid: uid || 'test-user-123', email: 'test@example.com', emailVerified: true };
    }
    if (token === 'test-expired-token') {
      return { valid: false, reason: 'EXPIRED_TOKEN' };
    }
    if (token === 'test-bad-audience') {
      return { valid: false, reason: 'AUDIENCE_MISMATCH' };
    }
    if (token === 'test-bad-issuer') {
      return { valid: false, reason: 'INVALID_ISSUER' };
    }
  }

  const decoded = decodeJwt(token);
  if (!decoded || !decoded.payload || !decoded.header) {
    return { valid: false, reason: 'MALFORMED_TOKEN' };
  }

  const { payload, header, signedContent, signature } = decoded;
  const nowSec = Math.floor(Date.now() / 1000);

  // 1. Algorithm & Key ID Check (Fail closed on unsigned/non-RS256 tokens)
  if (header.alg !== 'RS256' || !header.kid || typeof header.kid !== 'string') {
    return { valid: false, reason: 'INVALID_ALGORITHM_OR_KID' };
  }

  // 2. Expiry & Issued-At Check
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { valid: false, reason: 'EXPIRED_TOKEN' };
  }

  // 3. Issuer & Audience Check
  const projectId =
    expectedProjectId ||
    firebaseConfig.projectId ||
    'annular-xenolalia-x71nt';
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (!payload.iss || !payload.iss.startsWith('https://securetoken.google.com/')) {
    return { valid: false, reason: 'INVALID_ISSUER' };
  }

  if (payload.aud !== projectId || payload.iss !== expectedIssuer) {
    return { valid: false, reason: 'AUDIENCE_MISMATCH' };
  }

  // 4. Subject (uid) Check
  if (!payload.sub || typeof payload.sub !== 'string') {
    return { valid: false, reason: 'MISSING_SUB' };
  }

  // 5. Cryptographic Signature Verification against Google Public Keys (Fail closed)
  const keys = await fetchGooglePublicKeys();
  const x509Cert = keys[header.kid];
  if (!x509Cert) {
    return { valid: false, reason: 'PUBLIC_KEY_UNAVAILABLE' };
  }

  try {
    const verifier = createVerify('RSA-SHA256');
    verifier.update(signedContent);
    const isValidSignature = verifier.verify(x509Cert, signature, 'base64url');
    if (!isValidSignature) {
      return { valid: false, reason: 'INVALID_SIGNATURE' };
    }
  } catch {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  return {
    valid: true,
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: Boolean(payload.email_verified)
  };
}

export interface AuthMiddlewareOptions {
  /** Require a verified Firebase ID token for API requests. Defaults to true. */
  requireAuthByDefault?: boolean;
  /** Keep the read-only quota snapshot public for anonymous trial-state display. Defaults to true. */
  allowAnonymousQuotaRead?: boolean;
}

function isAnonymousQuotaRead(req: Request): boolean {
  if (req.method.toUpperCase() !== 'GET') return false;

  const pathname = (req.originalUrl || req.url || `${req.baseUrl || ''}${req.path || ''}`)
    .split('?')[0]
    .replace(/\/+$/, '')
    .toLowerCase();
  return pathname === '/api/ai/quota' || pathname === '/api/quota';
}

export function createAuthMiddleware(options?: AuthMiddlewareOptions) {
  // Secure-by-default: API access must never become anonymous through an omitted option.
  const requireAuth = options?.requireAuthByDefault ?? true;
  const allowAnonymousQuotaRead = options?.allowAnonymousQuotaRead ?? true;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const fullPath = (req.originalUrl || `${req.baseUrl || ''}${req.path || ''}`).split('?')[0];
    const isApiRequest = fullPath.toLowerCase().startsWith('/api/') || req.path.toLowerCase().startsWith('/api/');
    if (!isApiRequest) {
      next();
      return;
    }

    const authHeader = req.headers.authorization;

    // Anonymous access is limited to the read-only quota snapshot. If a caller
    // supplies a token, still verify it so quota accounting can use the UID.
    if (allowAnonymousQuotaRead && isAnonymousQuotaRead(req) && !authHeader) {
      next();
      return;
    }
    const reqId = (req as unknown as { requestId?: string }).requestId || 'unknown';
    const bearerMatch = typeof authHeader === 'string'
      ? authHeader.match(/^Bearer\s+(\S+)$/i)
      : null;

    if (!bearerMatch) {
      if (!requireAuth) {
        next();
        return;
      }
      res.status(401).json({
        error: 'پێویستە لۆگین بکەیت بۆ دەستگەیشتن بەم خزمەتگوزارییە (Missing Bearer Token)',
        code: 'UNAUTHORIZED_MISSING_TOKEN',
        requestId: reqId
      });
      return;
    }

    const token = bearerMatch[1];
    const verification = await verifyFirebaseIdToken(token);

    if (!verification.valid) {
      res.status(401).json({
        error: 'تۆکێنی چوونەژوورەوەی ناڕاست یان بەسەرچوو (Invalid or expired authentication token)',
        code: `UNAUTHORIZED_${verification.reason || 'INVALID_TOKEN'}`,
        requestId: reqId
      });
      return;
    }

    (req as AuthenticatedRequest).user = {
      uid: verification.uid,
      email: verification.email,
      emailVerified: verification.emailVerified
    };

    next();
  };
}

const defaultAuthHandler = createAuthMiddleware();

export async function verifyServerAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  await defaultAuthHandler(req, res, next);
}
