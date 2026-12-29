import { Request } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const DEFAULT_DAILY_GENERATION_LIMIT = 5;

export interface ServerQuotaSnapshot {
  dailyGenerationsCount: number;
  dailyLimit: number;
  isPremiumUser: boolean;
  subscriptionTier: 'free' | 'pro';
  lastGenerationDate: string;
}

interface QuotaRecord {
  count: number;
  date: string;
}

const quotaStore = new Map<string, QuotaRecord>();

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isServerVerifiedProUser(): boolean {
  return false;
}

export function resolveQuotaSubjectKey(req: Request): { subjectKey: string; uid?: string } {
  const authReq = req as AuthenticatedRequest;
  const uid = authReq.user?.uid;
  if (uid) {
    return { subjectKey: `uid:${uid}`, uid };
  }
  const forwarded = req.headers['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : '';
  const ip = (firstForwarded || req.ip || req.socket?.remoteAddress || 'anonymous').trim();
  return { subjectKey: `ip:${ip}` };
}

export function getQuotaStatusForRequest(req: Request): ServerQuotaSnapshot {
  const today = getUtcDateKey();
  const { subjectKey } = resolveQuotaSubjectKey(req);
  const isPro = isServerVerifiedProUser();
  const existing = quotaStore.get(subjectKey);

  const count = existing && existing.date === today ? existing.count : 0;
  return {
    dailyGenerationsCount: count,
    dailyLimit: DEFAULT_DAILY_GENERATION_LIMIT,
    isPremiumUser: isPro,
    subscriptionTier: isPro ? 'pro' : 'free',
    lastGenerationDate: today
  };
}

export function enforceAndConsumeGenerationQuota(req: Request): {
  allowed: boolean;
  quota: ServerQuotaSnapshot;
} {
  const today = getUtcDateKey();
  const { subjectKey } = resolveQuotaSubjectKey(req);
  const isPro = isServerVerifiedProUser();
  const existing = quotaStore.get(subjectKey);

  const currentCount = existing && existing.date === today ? existing.count : 0;

  if (!isPro && currentCount >= DEFAULT_DAILY_GENERATION_LIMIT) {
    return {
      allowed: false,
      quota: {
        dailyGenerationsCount: currentCount,
        dailyLimit: DEFAULT_DAILY_GENERATION_LIMIT,
        isPremiumUser: false,
        subscriptionTier: 'free',
        lastGenerationDate: today
      }
    };
  }

  const nextCount = currentCount + 1;
  quotaStore.set(subjectKey, { count: nextCount, date: today });

  return {
    allowed: true,
    quota: {
      dailyGenerationsCount: nextCount,
      dailyLimit: DEFAULT_DAILY_GENERATION_LIMIT,
      isPremiumUser: isPro,
      subscriptionTier: isPro ? 'pro' : 'free',
      lastGenerationDate: today
    }
  };
}

export function refundGenerationQuota(req: Request): ServerQuotaSnapshot {
  const today = getUtcDateKey();
  const { subjectKey } = resolveQuotaSubjectKey(req);
  const isPro = isServerVerifiedProUser();
  const existing = quotaStore.get(subjectKey);

  if (!existing || existing.date !== today) {
    return {
      dailyGenerationsCount: 0,
      dailyLimit: DEFAULT_DAILY_GENERATION_LIMIT,
      isPremiumUser: isPro,
      subscriptionTier: isPro ? 'pro' : 'free',
      lastGenerationDate: today
    };
  }

  const nextCount = Math.max(0, existing.count - 1);
  quotaStore.set(subjectKey, { count: nextCount, date: today });

  return {
    dailyGenerationsCount: nextCount,
    dailyLimit: DEFAULT_DAILY_GENERATION_LIMIT,
    isPremiumUser: isPro,
    subscriptionTier: isPro ? 'pro' : 'free',
    lastGenerationDate: today
  };
}

export function resetServerQuotaStoreForTests(): void {
  quotaStore.clear();
}
