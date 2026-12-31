import { Injectable, PLATFORM_ID, inject, signal, computed } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { User } from 'firebase/auth';
import { UserProfile, TrialStatus } from '../../models/auth.model';
import { initAuth, googleSignIn, logoutUser } from './firebase-auth-client';
import { TRIAL_CONFIG } from '../../constants/app.constants';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  // بەڕێوەبردنی دۆخی بەکارهێنەر بە Angular Signals
  private readonly currentUserSignal = signal<UserProfile | null>(null);
  private readonly loadingSignal = signal<boolean>(true);
  private readonly quotaStatusSignal = signal<TrialStatus>({
    dailyGenerationsCount: 0,
    dailyLimit: TRIAL_CONFIG.DAILY_LIMIT,
    isPremiumUser: false
  });

  readonly currentUser = this.currentUserSignal.asReadonly();
  readonly isAuthenticated = computed(() => !!this.currentUserSignal());
  readonly isLoading = this.loadingSignal.asReadonly();
  readonly quotaStatus = this.quotaStatusSignal.asReadonly();

  // بەڕێوەبردنی کلاود و پاشکۆکانی گەڕانەوە (Callbacks)
  private readonly authSuccessCallbacks: ((user: User, token: string | null) => void)[] = [];
  private readonly authFailureCallbacks: (() => void)[] = [];
  private rawFirebaseUser: User | null = null;
  private currentAccessToken: string | null = null;

  constructor() {
    if (this.isBrowser) {
      // Firebase Auth is the source of truth. Remove the legacy client-side
      // profile cache, which previously contained an OAuth access token.
      try {
        localStorage.removeItem('kurdish_ai_authenticated_profile');
      } catch {
        // Storage may be unavailable in hardened/private browser contexts.
      }
      this.initFirebaseAuthListener();
    } else {
      // لە دۆخی SSR ڕاستەوخۆ بارکردن دەوەستێنرێت تا هەڵە ڕوونەدات
      this.loadingSignal.set(false);
    }
  }

  /**
   * لۆژیکی گوازراوە لە src/app/firebase-auth.ts
   */
  private initFirebaseAuthListener(): void {
    try {
      initAuth(
        (user: User, token: string | null) => {
          this.rawFirebaseUser = user;
          this.currentAccessToken = token;

          const profile: UserProfile = {
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
            photoURL: user.photoURL,
            accessToken: token,
            emailVerified: user.emailVerified
          };

          this.currentUserSignal.set(profile);
          this.loadingSignal.set(false);
          void this.refreshQuotaFromServer();

          for (const cb of this.authSuccessCallbacks) {
            cb(user, token);
          }
        },
        () => {
          this.rawFirebaseUser = null;
          this.currentAccessToken = null;
          this.currentUserSignal.set(null);
          this.loadingSignal.set(false);
          void this.refreshQuotaFromServer();

          for (const cb of this.authFailureCallbacks) {
            cb();
          }
        }
      );
    } catch (err) {
      console.warn('هەڵە لە چالاککردنی گوێگری Firebase Auth:', err);
      this.loadingSignal.set(false);
    }
  }

  /**
   * چوونەژوورەوەی پارێزراو بە هەژماری Google
   */
  async signInWithGoogle(): Promise<{ user: User; accessToken: string; profile: UserProfile } | null> {
    if (!this.isBrowser) return null;

    try {
      this.loadingSignal.set(true);
      const result = await googleSignIn();
      if (!result) {
        return null;
      }

      this.rawFirebaseUser = result.user;
      this.currentAccessToken = result.accessToken;

      const profile: UserProfile = {
        uid: result.user.uid,
        email: result.user.email,
        displayName: result.user.displayName,
        photoURL: result.user.photoURL,
        accessToken: result.accessToken,
        emailVerified: result.user.emailVerified
      };

      this.currentUserSignal.set(profile);
      void this.refreshQuotaFromServer();

      for (const cb of this.authSuccessCallbacks) {
        cb(result.user, result.accessToken);
      }

      return {
        user: result.user,
        accessToken: result.accessToken,
        profile
      };
    } catch (error) {
      console.error('هەڵەی چوونەژوورەوە لە ڕێگەی Google:', error);
      throw error;
    } finally {
      this.loadingSignal.set(false);
    }
  }

  /**
   * دەرچوون لە هەژمار و پاککردنەوەی داتای پارێزراو
   */
  async signOutUser(): Promise<void> {
    if (!this.isBrowser) return;

    try {
      await logoutUser();
    } catch (err) {
      console.error('هەڵە لە دەرچوونی بەکارهێنەر:', err);
    }

    this.rawFirebaseUser = null;
    this.currentAccessToken = null;
    this.currentUserSignal.set(null);
    void this.refreshQuotaFromServer();

    for (const cb of this.authFailureCallbacks) {
      cb();
    }
  }

  /**
   * هاوتایی لەگەڵ میتۆدی signOutی پێشوو
   */
  async signOut(): Promise<void> {
    await this.signOutUser();
  }

  /**
   * بەستنەوەی گوێگری دۆخی Firebase Auth بۆ بەشە کۆنەکان
   */
  initGoogleAuth(
    onUserChanged: (user: User | null, token: string | null) => void,
    onLoggedOut: () => void
  ): void {
    this.authSuccessCallbacks.push((user, token) => onUserChanged(user, token));
    this.authFailureCallbacks.push(onLoggedOut);

    if (this.isBrowser && this.currentUserSignal()) {
      onUserChanged(this.rawFirebaseUser, this.currentAccessToken);
    }
  }

  /**
   * وەرگرتنی تۆکنی OAuthی Google Workspace
   */
  getAccessToken(): string | null {
    return this.currentAccessToken;
  }

  /**
   * وەرگرتنی Firebase ID Token بۆ سەلماندنی داواکارییەکانی سێرڤەر
   */
  async getIdToken(): Promise<string | null> {
    if (!this.isBrowser || !this.rawFirebaseUser) return null;
    try {
      if (typeof this.rawFirebaseUser.getIdToken === 'function') {
        return await this.rawFirebaseUser.getIdToken();
      }
    } catch (err) {
      console.warn('شکست لە وەرگرتنی Firebase ID Token:', err);
    }
    return null;
  }

  /**
   * گەڕاندنەوەی دۆخی خوێندنەوە-تەنها (Read-Only) بۆ بەشەڕۆژانە و پڕۆ کە لە سێرڤەرەوە سەلمێنراوە
   */
  getTrialStatus(): TrialStatus {
    return this.quotaStatusSignal();
  }

  applyServerQuota(quota: Partial<TrialStatus> | null | undefined): void {
    if (!quota || typeof quota !== 'object') return;
    const current = this.quotaStatusSignal();
    const dailyLimit =
      typeof quota.dailyLimit === 'number' && Number.isFinite(quota.dailyLimit) && quota.dailyLimit > 0
        ? Math.trunc(quota.dailyLimit)
        : current.dailyLimit;
    const dailyGenerationsCount =
      typeof quota.dailyGenerationsCount === 'number' && Number.isFinite(quota.dailyGenerationsCount)
        ? Math.max(0, Math.trunc(quota.dailyGenerationsCount))
        : current.dailyGenerationsCount;
    const isPremiumUser = typeof quota.isPremiumUser === 'boolean' ? quota.isPremiumUser : current.isPremiumUser;

    this.quotaStatusSignal.set({
      dailyGenerationsCount,
      dailyLimit,
      isPremiumUser
    });
  }

  async refreshQuotaFromServer(): Promise<TrialStatus> {
    if (!this.isBrowser || typeof fetch !== 'function') {
      return this.quotaStatusSignal();
    }

    let hasAuthenticatedToken = false;
    try {
      const idToken = await this.getIdToken();
      hasAuthenticatedToken = Boolean(idToken);
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const quotaUrl = typeof window !== 'undefined'
        ? new URL('/api/ai/quota', window.location.origin).toString()
        : '/api/ai/quota';
      const response = await fetch(quotaUrl, { method: 'GET', headers });
      if (response.ok) {
        const data = (await response.json()) as Partial<TrialStatus>;
        this.applyServerQuota(data);
      }
    } catch (err) {
      // Anonymous quota snapshots are best-effort. A missing API server is
      // expected in offline/test contexts; only warn when an authenticated
      // user's quota refresh failed and needs operational attention.
      if (hasAuthenticatedToken) {
        console.warn('شکست لە وەرگرتنی پشکی ڕۆژانە لە سێرڤەرەوە:', err);
      }
    }

    return this.quotaStatusSignal();
  }
}
