import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  Firestore,
  doc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  getDocFromServer,
  getDoc
} from 'firebase/firestore';
import { Slide } from '../../models/presentation.model';
import { getSafeAuth } from './firebase-auth-client';
import firebaseConfig from '../../../../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const currentAuth = getSafeAuth();
  const currentUser = currentAuth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo: currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirebasePresentation {
  id: string;
  userId?: string;
  title: string;
  topic: string;
  academicLevel: 'qutabxana' | 'bachelor' | 'postgrad';
  createdAt: string;
  slides: Slide[];
  executiveSummary?: string;
  slideTheme?: string;
  exportTheme?: string;
  transitionStyle?: string;
  annotations?: Record<number, string>;
  verifiedReferences?: string[];
}

export interface UserPreferences {
  isPremiumUser: boolean;
  dailyGenerationsCount: number;
  lastGenerationDate: string;
}

// Function to safely obtain Firestore instance in client environment using firestoreDatabaseId
function getSafeFirestore(): Firestore | null {
  if (typeof window === 'undefined') return null;
  try {
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  } catch (e) {
    console.warn('Firebase Firestore initialization skipped or failed:', e);
    return null;
  }
}

export const db: Firestore | null = getSafeFirestore();

/**
 * Validates connection to firestore server securely
 */
export async function validateFirestoreConnection(): Promise<boolean> {
  const firestore = db || getSafeFirestore();
  if (!firestore) return false;

  try {
    const testDocRef = doc(firestore, 'test', 'connection');
    await getDocFromServer(testDocRef);
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

function sanitizeAnnotationsForCloud(annotations?: Record<number, string>): Record<string, string> | undefined {
  if (!annotations || typeof annotations !== 'object') return undefined;
  const entries = Object.entries(annotations).slice(0, 50);
  if (entries.length === 0) return undefined;
  const sanitized: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (typeof value === 'string') {
      sanitized[String(key).slice(0, 16)] = value.slice(0, 2000);
    }
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

/**
 * Saves a presentation to firestore under user's nested collection
 */
export async function savePresentationToCloud(userId: string, presentation: FirebasePresentation): Promise<void> {
  const firestore = db || getSafeFirestore();
  if (!firestore || !userId) return;
  const path = `users/${userId}/presentations/${presentation.id}`;
  try {
    const docRef = doc(firestore, 'users', userId, 'presentations', presentation.id);
    const sanitizedAnnotations = sanitizeAnnotationsForCloud(presentation.annotations);
    const sanitizedRefs = Array.isArray(presentation.verifiedReferences)
      ? presentation.verifiedReferences.map(r => String(r).slice(0, 500)).slice(0, 50)
      : undefined;

    const sanitizedPayload: Record<string, unknown> = {
      id: String(presentation.id || 'pres_' + Date.now()).slice(0, 128),
      userId: String(userId).slice(0, 128),
      title: String(presentation.title || 'پێشکەشکردن').slice(0, 300),
      topic: String(presentation.topic || presentation.title || '').slice(0, 300),
      academicLevel: ['qutabxana', 'bachelor', 'postgrad'].includes(presentation.academicLevel)
        ? presentation.academicLevel
        : 'bachelor',
      createdAt: String(presentation.createdAt || new Date().toISOString()).slice(0, 64),
      slides: Array.isArray(presentation.slides) ? presentation.slides.slice(0, 30) : [],
      ...(presentation.executiveSummary ? { executiveSummary: String(presentation.executiveSummary).slice(0, 10000) } : {}),
      ...(presentation.slideTheme && ['cosmic', 'sand', 'emerald', 'charcoal'].includes(presentation.slideTheme)
        ? { slideTheme: presentation.slideTheme }
        : {}),
      ...(presentation.exportTheme && ['professional', 'academic', 'creative'].includes(presentation.exportTheme)
        ? { exportTheme: presentation.exportTheme }
        : {}),
      ...(presentation.transitionStyle && ['fade', 'slide', 'push'].includes(presentation.transitionStyle)
        ? { transitionStyle: presentation.transitionStyle }
        : {}),
      ...(sanitizedAnnotations ? { annotations: sanitizedAnnotations } : {}),
      ...(sanitizedRefs && sanitizedRefs.length > 0 ? { verifiedReferences: sanitizedRefs } : {})
    };
    await setDoc(docRef, sanitizedPayload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Loads all presentations for a specific user from cloud
 */
export async function loadPresentationsFromCloud(userId: string): Promise<FirebasePresentation[]> {
  const firestore = db || getSafeFirestore();
  if (!firestore || !userId) return [];
  const path = `users/${userId}/presentations`;
  try {
    const colRef = collection(firestore, 'users', userId, 'presentations');
    const snap = await getDocs(colRef);
    const presentations: FirebasePresentation[] = [];
    snap.forEach((docSnap) => {
      presentations.push(docSnap.data() as FirebasePresentation);
    });
    return presentations;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Deletes a cloud-saved presentation
 */
export async function deletePresentationFromCloud(userId: string, presentationId: string): Promise<void> {
  const firestore = db || getSafeFirestore();
  if (!firestore || !userId) return;
  const path = `users/${userId}/presentations/${presentationId}`;
  try {
    const docRef = doc(firestore, 'users', userId, 'presentations', presentationId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Billing and quota preferences are server-managed only; client writes are blocked.
 */
export async function savePreferencesToCloud(userId: string, prefs: UserPreferences): Promise<void> {
  void userId;
  void prefs;
  throw new Error('CLIENT_PREFERENCES_WRITE_FORBIDDEN: Billing and quota fields are managed by the server.');
}

/**
 * Loads user preferences from cloud (read-only)
 */
export async function loadPreferencesFromCloud(userId: string): Promise<UserPreferences | null> {
  const firestore = db || getSafeFirestore();
  if (!firestore || !userId) return null;
  const path = `users/${userId}/preferences/config`;
  try {
    const docRef = doc(firestore, 'users', userId, 'preferences', 'config');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return snap.data() as UserPreferences;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

@Injectable({
  providedIn: 'root'
})
export class CloudDbService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  async validateConnection(): Promise<boolean> {
    if (!this.isBrowser) return false;
    return validateFirestoreConnection();
  }

  async savePresentation(userId: string, presentation: FirebasePresentation): Promise<void> {
    if (!this.isBrowser) return;
    return savePresentationToCloud(userId, presentation);
  }

  async loadPresentations(userId: string): Promise<FirebasePresentation[]> {
    if (!this.isBrowser) return [];
    return loadPresentationsFromCloud(userId);
  }

  async deletePresentation(userId: string, presentationId: string): Promise<void> {
    if (!this.isBrowser) return;
    return deletePresentationFromCloud(userId, presentationId);
  }

  async savePreferences(userId: string, prefs: UserPreferences): Promise<void> {
    return savePreferencesToCloud(userId, prefs);
  }

  async loadPreferences(userId: string): Promise<UserPreferences | null> {
    if (!this.isBrowser) return null;
    return loadPreferencesFromCloud(userId);
  }
}
