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
  getDoc,
  runTransaction,
  writeBatch
} from 'firebase/firestore';
import { Slide } from '../../models/presentation.model';
import { AcademicProject } from '../../models/project-workspace.model';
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
  errorCode: string;
  operationType: OperationType;
}

function getErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Z0-9_/.-]{1,80}$/i.test(code)) return code;
  }
  return 'UNKNOWN';
}

export function handleFirestoreError(error: unknown, operationType: OperationType): never {
  const errInfo: FirestoreErrorInfo = {
    errorCode: getErrorCode(error),
    operationType
  };
  // Never log UIDs, email addresses, provider identities, document payloads, or raw SDK errors.
  console.error('Firestore operation failed:', JSON.stringify(errInfo));
  throw new Error('FIRESTORE_' + operationType.toUpperCase() + '_FAILED');
}

export interface FirebasePresentation {
  id: string;
  userId?: string;
  title: string;
  topic: string;
  academicLevel: 'qutabxana' | 'bachelor' | 'postgrad';
  createdAt: string;
  updatedAt?: string;
  slides: Slide[];
  executiveSummary?: string;
  slideTheme?: string;
  exportTheme?: string;
  transitionStyle?: string;
  annotations?: Record<number, string>;
  verifiedReferences?: string[];
}

export interface FirebasePresentationDeletion {
  id: string;
  userId: string;
  deletedAt: string;
}

export interface UserPreferences {
  isPremiumUser: boolean;
  dailyGenerationsCount: number;
  lastGenerationDate: string;
}

function getSafeFirestore(): Firestore | null {
  if (typeof window === 'undefined') return null;
  try {
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  } catch {
    console.warn('Firebase Firestore initialization failed.');
    return null;
  }
}

export const db: Firestore | null = getSafeFirestore();

function assertUserDocumentAccess(userId: string): void {
  const currentUser = getSafeAuth()?.currentUser;
  if (!currentUser || currentUser.uid !== userId) {
    throw new Error('FIRESTORE_AUTH_MISMATCH');
  }
}

function isSafeDocumentId(value: string): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

/**
 * Checks connectivity by reading the signed-in user's own profile document.
 * The previous test/connection document was covered by the global deny rule,
 * so a normal client could never successfully use it as a health check.
 */
export async function validateFirestoreConnection(): Promise<boolean> {
  const firestore = db || getSafeFirestore();
  const currentUser = getSafeAuth()?.currentUser;
  if (!firestore || !currentUser?.uid) return false;

  try {
    await getDocFromServer(doc(firestore, 'users', currentUser.uid));
    return true;
  } catch {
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

function getCurrentFirestore(userId: string, path: string): Firestore {
  const firestore = db || getSafeFirestore();
  if (!firestore) throw new Error('FIRESTORE_UNAVAILABLE');
  if (!userId || userId.length > 128) throw new Error('FIRESTORE_INVALID_USER');
  assertUserDocumentAccess(userId);
  if (!path) throw new Error('FIRESTORE_INVALID_PATH');
  return firestore;
}

function assertDocumentSize(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  if (typeof serialized !== 'string') throw new Error('FIRESTORE_SERIALIZATION_FAILED');
  const byteLength = new TextEncoder().encode(serialized).byteLength;
  // Keep a safety margin below Firestore's 1 MiB document limit.
  if (byteLength > 800_000) throw new Error('FIRESTORE_DOCUMENT_TOO_LARGE');
}

/** Saves a presentation under the authenticated user's nested collection. */
export async function savePresentationToCloud(userId: string, presentation: FirebasePresentation): Promise<void> {
  const firestore = getCurrentFirestore(userId, 'presentations');
  if (!presentation || !isSafeDocumentId(presentation.id)) {
    throw new Error('FIRESTORE_INVALID_PRESENTATION_ID');
  }
  if (!Array.isArray(presentation.slides) || presentation.slides.length > 30) {
    throw new Error('FIRESTORE_INVALID_PRESENTATION');
  }

  try {
    const docRef = doc(firestore, 'users', userId, 'presentations', presentation.id);
    const sanitizedAnnotations = sanitizeAnnotationsForCloud(presentation.annotations);
    const sanitizedRefs = Array.isArray(presentation.verifiedReferences)
      ? presentation.verifiedReferences.map(r => String(r).slice(0, 500)).slice(0, 50)
      : undefined;

    const sanitizedPayload: Record<string, unknown> = {
      id: presentation.id,
      userId,
      title: String(presentation.title || 'پێشکەشکردن').slice(0, 300),
      topic: String(presentation.topic || presentation.title || '').slice(0, 300),
      academicLevel: ['qutabxana', 'bachelor', 'postgrad'].includes(presentation.academicLevel)
        ? presentation.academicLevel
        : 'bachelor',
      createdAt: String(presentation.createdAt || new Date().toISOString()).slice(0, 64),
      updatedAt: String(presentation.updatedAt || new Date().toISOString()).slice(0, 64),
      slides: presentation.slides.slice(0, 30),
      executiveSummary: String(presentation.executiveSummary ?? '').slice(0, 10000),
      slideTheme: presentation.slideTheme && ['cosmic', 'sand', 'emerald', 'charcoal'].includes(presentation.slideTheme)
        ? presentation.slideTheme
        : 'cosmic',
      exportTheme: presentation.exportTheme && ['professional', 'academic', 'creative'].includes(presentation.exportTheme)
        ? presentation.exportTheme
        : 'professional',
      transitionStyle: presentation.transitionStyle && ['fade', 'slide', 'push'].includes(presentation.transitionStyle)
        ? presentation.transitionStyle
        : 'fade',
      annotations: sanitizedAnnotations || {},
      verifiedReferences: sanitizedRefs || []
    };
    assertDocumentSize(sanitizedPayload);
    const deletionRef = doc(firestore, 'users', userId, 'presentationDeletions', presentation.id);
    await runTransaction(firestore, async transaction => {
      const deletionSnapshot = await transaction.get(deletionRef);
      if (deletionSnapshot.exists()) {
        throw new Error('FIRESTORE_PRESENTATION_DELETED');
      }

      const existingSnapshot = await transaction.get(docRef);
      if (existingSnapshot.exists()) {
        const existingData = existingSnapshot.data();
        const existingUpdatedAt = Date.parse(String(existingData['updatedAt'] || existingData['createdAt'] || ''));
        const incomingUpdatedAt = Date.parse(String(sanitizedPayload['updatedAt'] || ''));
        if (
          Number.isFinite(existingUpdatedAt) &&
          Number.isFinite(incomingUpdatedAt) &&
          incomingUpdatedAt < existingUpdatedAt
        ) {
          throw new Error('FIRESTORE_STALE_PRESENTATION_WRITE');
        }
      }

      transaction.set(docRef, sanitizedPayload, { merge: true });
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('FIRESTORE_')) throw error;
    handleFirestoreError(error, OperationType.WRITE);
  }
}

/** Loads presentations only from the currently authenticated user's collection. */
export async function loadPresentationsFromCloud(userId: string): Promise<FirebasePresentation[]> {
  const firestore = getCurrentFirestore(userId, 'presentations');
  try {
    const colRef = collection(firestore, 'users', userId, 'presentations');
    const snap = await getDocs(colRef);
    const presentations: FirebasePresentation[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as FirebasePresentation;
      if (data && data.id === docSnap.id && isSafeDocumentId(docSnap.id)) {
        presentations.push(data);
      }
    });
    return presentations;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST);
  }
}

/** Loads deletion markers so other devices do not resurrect stale local history. */
export async function loadPresentationDeletionsFromCloud(userId: string): Promise<FirebasePresentationDeletion[]> {
  const firestore = getCurrentFirestore(userId, 'presentationDeletions');
  try {
    const snap = await getDocs(collection(firestore, 'users', userId, 'presentationDeletions'));
    const deletions: FirebasePresentationDeletion[] = [];
    snap.forEach(docSnap => {
      const data = docSnap.data() as FirebasePresentationDeletion;
      if (
        data &&
        data.id === docSnap.id &&
        data.userId === userId &&
        isSafeDocumentId(docSnap.id) &&
        typeof data.deletedAt === 'string'
      ) {
        deletions.push(data);
      }
    });
    return deletions;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST);
  }
}

/** Deletes a presentation and records a user-scoped tombstone for other devices. */
export async function deletePresentationFromCloud(userId: string, presentationId: string): Promise<void> {
  const firestore = getCurrentFirestore(userId, 'presentations');
  if (!isSafeDocumentId(presentationId)) throw new Error('FIRESTORE_INVALID_PRESENTATION_ID');
  try {
    const batch = writeBatch(firestore);
    const docRef = doc(firestore, 'users', userId, 'presentations', presentationId);
    const deletionRef = doc(firestore, 'users', userId, 'presentationDeletions', presentationId);
    batch.set(deletionRef, {
      id: presentationId,
      userId,
      deletedAt: new Date().toISOString()
    });
    batch.delete(docRef);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE);
  }
}

/** Saves an academic project, including nested research/document data, under its owner. */
export async function saveAcademicProjectToCloud(userId: string, project: AcademicProject): Promise<void> {
  const firestore = getCurrentFirestore(userId, 'academicProjects');
  const currentUser = getSafeAuth()?.currentUser;
  if (!currentUser?.emailVerified) throw new Error('FIRESTORE_VERIFIED_EMAIL_REQUIRED');
  if (!project || !isSafeDocumentId(project.id)) throw new Error('FIRESTORE_INVALID_PROJECT_ID');

  try {
    // JSON round-tripping removes undefined values and rejects cyclic/non-JSON data.
    const normalizedProject = JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
    const payload = { ...normalizedProject, userId };
    assertDocumentSize(payload);
    await setDoc(doc(firestore, 'users', userId, 'academicProjects', project.id), payload);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('FIRESTORE_')) throw error;
    handleFirestoreError(error, OperationType.WRITE);
  }
}

/** Loads academic projects from the signed-in user's private subcollection. */
export async function loadAcademicProjectsFromCloud(userId: string): Promise<AcademicProject[]> {
  const firestore = getCurrentFirestore(userId, 'academicProjects');
  try {
    const snap = await getDocs(collection(firestore, 'users', userId, 'academicProjects'));
    const projects: AcademicProject[] = [];
    snap.forEach(docSnap => {
      const data = docSnap.data() as AcademicProject & { userId?: string };
      if (
        data &&
        data.userId === userId &&
        data.id === docSnap.id &&
        isSafeDocumentId(docSnap.id) &&
        Array.isArray(data.sources) &&
        Array.isArray(data.evidenceList) &&
        Array.isArray(data.claims) &&
        Array.isArray(data.citations)
      ) {
        const projectData: Record<string, unknown> = { ...data };
        delete projectData['userId'];
        projects.push(projectData as unknown as AcademicProject);
      }
    });
    return projects;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST);
  }
}

/** Deletes an academic project only from the authenticated owner's collection. */
export async function deleteAcademicProjectFromCloud(userId: string, projectId: string): Promise<void> {
  const firestore = getCurrentFirestore(userId, 'academicProjects');
  if (!isSafeDocumentId(projectId)) throw new Error('FIRESTORE_INVALID_PROJECT_ID');
  try {
    await deleteDoc(doc(firestore, 'users', userId, 'academicProjects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE);
  }
}

/** Billing and quota preferences are server-managed only; client writes are blocked. */
export async function savePreferencesToCloud(userId: string, prefs: UserPreferences): Promise<void> {
  void userId;
  void prefs;
  throw new Error('CLIENT_PREFERENCES_WRITE_FORBIDDEN: Billing and quota fields are managed by the server.');
}

/** Loads user preferences from cloud (read-only). */
export async function loadPreferencesFromCloud(userId: string): Promise<UserPreferences | null> {
  const firestore = db || getSafeFirestore();
  if (!firestore || !userId) return null;
  assertUserDocumentAccess(userId);
  try {
    const docRef = doc(firestore, 'users', userId, 'preferences', 'config');
    const snap = await getDoc(docRef);
    if (snap.exists()) return snap.data() as UserPreferences;
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET);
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

  async loadPresentationDeletions(userId: string): Promise<FirebasePresentationDeletion[]> {
    if (!this.isBrowser) return [];
    return loadPresentationDeletionsFromCloud(userId);
  }

  async saveAcademicProject(userId: string, project: AcademicProject): Promise<void> {
    if (!this.isBrowser) return;
    return saveAcademicProjectToCloud(userId, project);
  }

  async loadAcademicProjects(userId: string): Promise<AcademicProject[]> {
    if (!this.isBrowser) return [];
    return loadAcademicProjectsFromCloud(userId);
  }

  async deleteAcademicProject(userId: string, projectId: string): Promise<void> {
    if (!this.isBrowser) return;
    return deleteAcademicProjectFromCloud(userId, projectId);
  }

  async savePreferences(userId: string, prefs: UserPreferences): Promise<void> {
    return savePreferencesToCloud(userId, prefs);
  }

  async loadPreferences(userId: string): Promise<UserPreferences | null> {
    if (!this.isBrowser) return null;
    return loadPreferencesFromCloud(userId);
  }
}