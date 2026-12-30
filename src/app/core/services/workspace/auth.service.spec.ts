import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Injector, PLATFORM_ID, runInInjectionContext } from '@angular/core';
import { AuthService } from './auth.service';
import { User } from 'firebase/auth';

vi.mock('@angular/common', () => ({
  isPlatformBrowser: (platformId: unknown) => platformId === 'browser'
}));

const mockFirebaseUser = {
  uid: 'user_123',
  email: 'researcher@univ.krd',
  displayName: 'د. ئاراس ئەحمەد',
  photoURL: 'https://avatar.com/photo.jpg',
  emailVerified: true,
  getIdToken: vi.fn().mockResolvedValue('firebase-id-token')
} as unknown as User;

let registeredAuthSuccessCb: ((user: User, token: string | null) => void) | null = null;
let registeredAuthFailureCb: (() => void) | null = null;

vi.mock('./firebase-auth-client', () => ({
  auth: {},
  initAuth: vi.fn((successCb, failureCb) => {
    registeredAuthSuccessCb = successCb;
    registeredAuthFailureCb = failureCb;
  }),
  googleSignIn: vi.fn().mockResolvedValue({
    user: {
      uid: 'user_123',
      email: 'researcher@univ.krd',
      displayName: 'د. ئاراس ئەحمەد',
      photoURL: 'https://avatar.com/photo.jpg',
      emailVerified: true
    },
    accessToken: 'mock_token_abc'
  }),
  logoutUser: vi.fn().mockResolvedValue(undefined)
}));

describe('AuthService', () => {
  let browserInjector: Injector;
  let serverInjector: Injector;

  beforeEach(() => {
    vi.clearAllMocks();
    // Keep auth unit tests isolated from the real network. Browser auth callbacks
    // refresh the quota snapshot, but this suite intentionally has no API server.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    registeredAuthSuccessCb = null;
    registeredAuthFailureCb = null;

    browserInjector = Injector.create({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' }
      ]
    });

    serverInjector = Injector.create({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' }
      ]
    });
  });

  it('should initialize with signals in browser mode', () => {
    const service = runInInjectionContext(browserInjector, () => new AuthService());
    expect(service).toBeDefined();
    expect(service.currentUser()).toBeNull();
    expect(service.isAuthenticated()).toBe(false);
  });

  it('does not warn when an anonymous quota snapshot is unavailable', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = runInInjectionContext(browserInjector, () => new AuthService());

    await service.refreshQuotaFromServer();

    expect(warn).not.toHaveBeenCalled();
  });

  it('should handle SSR mode safely without hanging', () => {
    const service = runInInjectionContext(serverInjector, () => new AuthService());
    expect(service.isLoading()).toBe(false);
    expect(service.isAuthenticated()).toBe(false);
    expect(service.currentUser()).toBeNull();
  });

  it('should sign in with Google and update currentUser signal', async () => {
    const service = runInInjectionContext(browserInjector, () => new AuthService());
    const result = await service.signInWithGoogle();

    expect(result).not.toBeNull();
    expect(result?.user.uid).toBe('user_123');
    expect(result?.accessToken).toBe('mock_token_abc');
    expect(service.currentUser()?.email).toBe('researcher@univ.krd');
    expect(service.isAuthenticated()).toBe(true);
    expect(service.isLoading()).toBe(false);
  });

  it('should handle onAuthStateChanged events properly', () => {
    const service = runInInjectionContext(browserInjector, () => new AuthService());

    if (registeredAuthSuccessCb) {
      registeredAuthSuccessCb(mockFirebaseUser, 'token_xyz');
      expect(service.currentUser()?.uid).toBe('user_123');
      expect(service.isAuthenticated()).toBe(true);
      expect(service.getAccessToken()).toBe('token_xyz');
    }

    if (registeredAuthFailureCb) {
      registeredAuthFailureCb();
      expect(service.currentUser()).toBeNull();
      expect(service.isAuthenticated()).toBe(false);
      expect(service.getAccessToken()).toBeNull();
    }
  });

  it('should restore a Firebase session when no Google OAuth token is cached', async () => {
    const service = runInInjectionContext(browserInjector, () => new AuthService());

    expect(registeredAuthSuccessCb).not.toBeNull();
    registeredAuthSuccessCb?.(mockFirebaseUser, null);

    expect(service.currentUser()?.uid).toBe('user_123');
    expect(service.isAuthenticated()).toBe(true);
    expect(service.getAccessToken()).toBeNull();
    await expect(service.getIdToken()).resolves.toBe('firebase-id-token');
  });

  it('should reset user signal and clear session on signOutUser', async () => {
    const service = runInInjectionContext(browserInjector, () => new AuthService());
    await service.signInWithGoogle();
    expect(service.isAuthenticated()).toBe(true);

    await service.signOutUser();
    expect(service.currentUser()).toBeNull();
    expect(service.isAuthenticated()).toBe(false);
  });

  it('should keep quota status read-only and update only from authoritative server snapshots', async () => {
    const service = runInInjectionContext(browserInjector, () => new AuthService());
    const initialStatus = service.getTrialStatus();
    expect(initialStatus.dailyLimit).toBeGreaterThan(0);
    expect(initialStatus.isPremiumUser).toBe(false);
    expect(initialStatus.dailyGenerationsCount).toBe(0);

    // Client mutation bypasses must not exist on AuthService
    const raw = service as unknown as Record<string, unknown>;
    expect(raw['resetDailyCount']).toBeUndefined();
    expect(raw['setPremiumActive']).toBeUndefined();
    expect(raw['incrementDailyCount']).toBeUndefined();

    service.applyServerQuota({ dailyGenerationsCount: 3, dailyLimit: 5, isPremiumUser: false });
    expect(service.getTrialStatus()).toEqual({
      dailyGenerationsCount: 3,
      dailyLimit: 5,
      isPremiumUser: false
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
});