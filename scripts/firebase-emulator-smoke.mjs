import assert from 'node:assert/strict';
import {
  initializeApp,
  deleteApp
} from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc
} from 'firebase/firestore';

const projectId = process.env.GCLOUD_PROJECT || 'demo-presentation';
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const authBaseUrl = `http://${authEmulatorHost}`;
const apiKey = 'demo-api-key';
const createdApps = [];

function parseHostPort(value) {
  const separator = value.lastIndexOf(':');
  if (separator < 1) throw new Error(`Invalid emulator host: ${value}`);
  return {
    host: value.slice(0, separator),
    port: Number(value.slice(separator + 1))
  };
}

function createTestClient(name) {
  const app = initializeApp({
    apiKey,
    authDomain: 'localhost',
    projectId,
    appId: '1:123456789012:web:abcdef0123456789abcdef'
  }, name);
  createdApps.push(app);

  const auth = getAuth(app);
  connectAuthEmulator(auth, authBaseUrl, { disableWarnings: true });

  const firestore = getFirestore(app, '(default)');
  const firestoreAddress = parseHostPort(firestoreEmulatorHost);
  connectFirestoreEmulator(firestore, firestoreAddress.host, firestoreAddress.port);

  return { app, auth, firestore };
}

async function registerUser(client, email) {
  const credential = await createUserWithEmailAndPassword(
    client.auth,
    email,
    'Emulator-only-Passw0rd-2026!'
  );
  return credential.user;
}

async function setEmailVerified(user) {
  await sendEmailVerification(user);

  // The Auth Emulator does not support directly mutating emailVerified on
  // accounts:update. Use its OOB-code endpoint, then confirm the code through
  // the standard Firebase Auth REST endpoint.
  const codesResponse = await fetch(
    `${authBaseUrl}/emulator/v1/projects/${projectId}/oobCodes`
  );
  if (!codesResponse.ok) {
    throw new Error(`Auth emulator could not return verification codes (${codesResponse.status}).`);
  }

  const codesPayload = await codesResponse.json();
  const verificationCode = Array.isArray(codesPayload.oobCodes)
    ? codesPayload.oobCodes.find(code =>
        code.email === user.email && code.requestType === 'VERIFY_EMAIL'
      )?.oobCode
    : undefined;

  if (typeof verificationCode !== 'string' || !verificationCode) {
    throw new Error('Auth emulator did not return a verification code for the test owner.');
  }

  const confirmResponse = await fetch(
    `${authBaseUrl}/identitytoolkit.googleapis.com/v1/accounts:update?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oobCode: verificationCode })
    }
  );

  if (!confirmResponse.ok) {
    const detail = await confirmResponse.text();
    throw new Error(`Auth emulator could not confirm the verification code (${confirmResponse.status}): ${detail}`);
  }

  await user.reload();
  await user.getIdToken(true);
  assert.equal(user.emailVerified, true, 'Auth emulator must issue a verified test user');
}

async function expectPermissionDenied(label, action) {
  let denied = false;
  try {
    await action();
  } catch (error) {
    if (error?.code !== 'permission-denied') {
      throw new Error(`${label}: expected permission-denied, received ${error?.code || error}`);
    }
    denied = true;
  }
  assert.equal(denied, true, `${label}: operation unexpectedly succeeded`);
  console.log(`PASS ${label}`);
}

async function run() {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const clientA = createTestClient('rules-owner');
  const clientB = createTestClient('rules-other-user');
  const userA = await registerUser(clientA, `owner-${suffix}@example.test`);
  const userB = await registerUser(clientB, `other-${suffix}@example.test`);

  await setEmailVerified(userA);

  const profile = {
    userId: userA.uid,
    email: userA.email,
    displayName: 'Emulator owner',
    createdAt: new Date().toISOString()
  };

  await setDoc(doc(clientA.firestore, 'users', userA.uid), profile);
  const ownerProfile = await getDoc(doc(clientA.firestore, 'users', userA.uid));
  assert.equal(ownerProfile.exists(), true);
  console.log('PASS verified owner can create and read their profile');

  await expectPermissionDenied(
    'unverified account cannot create a profile',
    () => setDoc(doc(clientB.firestore, 'users', userB.uid), {
      userId: userB.uid,
      email: userB.email,
      displayName: 'Unverified user',
      createdAt: new Date().toISOString()
    })
  );

  const presentationId = `deck-${suffix.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const createdAt = new Date().toISOString();
  const presentation = {
    id: presentationId,
    userId: userA.uid,
    title: 'Firestore rules integration deck',
    topic: 'Firebase security rules',
    academicLevel: 'bachelor',
    createdAt,
    updatedAt: createdAt,
    slides: [{
      slideNumber: 1,
      title: 'Rules verification',
      points: ['Owner access only'],
      speakerNotes: 'Emulator-backed security rules test.',
      visualSuggestion: 'A simple access-control diagram'
    }],
    executiveSummary: 'Rules integration test.',
    slideTheme: 'cosmic',
    exportTheme: 'professional',
    transitionStyle: 'fade',
    annotations: {},
    verifiedReferences: []
  };

  const presentationRef = doc(
    clientA.firestore,
    'users',
    userA.uid,
    'presentations',
    presentationId
  );
  await setDoc(presentationRef, presentation);
  assert.equal((await getDoc(presentationRef)).exists(), true);
  assert.equal((await getDocs(collection(
    clientA.firestore,
    'users',
    userA.uid,
    'presentations'
  ))).size, 1);
  console.log('PASS verified owner can create, read, and list their presentation');
  const extendedDeckId = `extended-${suffix.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const extendedDeck = {
    ...presentation,
    id: extendedDeckId,
    slides: Array.from({ length: 31 }, (_, index) => ({
      slideNumber: index + 1,
      title: `Extended deck slide ${index + 1}`,
      points: ['A meaningful first point', 'A meaningful second point'],
      speakerNotes: 'Full presenter narration for Firestore persistence coverage.',
      visualSuggestion: 'A clear supporting visual'
    }))
  };
  const extendedDeckRef = doc(clientA.firestore, 'users', userA.uid, 'presentations', extendedDeckId);
  await setDoc(extendedDeckRef, extendedDeck);
  assert.equal((await getDoc(extendedDeckRef)).exists(), true);
  console.log('PASS verified owner can persist a 31-slide deck (up to the 60-slide import limit)');


  await expectPermissionDenied(
    'another user cannot read the owner presentation',
    () => getDoc(doc(
      clientB.firestore,
      'users',
      userA.uid,
      'presentations',
      presentationId
    ))
  );

  await expectPermissionDenied(
    'another user cannot write into the owner presentation path',
    () => setDoc(doc(
      clientB.firestore,
      'users',
      userA.uid,
      'presentations',
      `forged-${presentationId}`
    ), { ...presentation, id: `forged-${presentationId}` })
  );

  await expectPermissionDenied(
    'client cannot add a server-managed admin role',
    () => setDoc(doc(clientA.firestore, 'users', userA.uid), {
      ...profile,
      role: 'admin'
    }, { merge: true })
  );

  await expectPermissionDenied(
    'client cannot write billing or quota preferences',
    () => setDoc(doc(
      clientA.firestore,
      'users',
      userA.uid,
      'preferences',
      'subscription'
    ), {
      isPremiumUser: true,
      subscriptionTier: 'pro',
      dailyGenerationsCount: 999,
      lastGenerationDate: new Date().toISOString()
    })
  );

  await expectPermissionDenied(
    'client cannot rewrite the original presentation creation timestamp',
    () => setDoc(presentationRef, {
      ...presentation,
      createdAt: new Date(Date.now() + 60_000).toISOString()
    })
  );

  const workspaceId = `workspace-${suffix.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const workspaceRef = doc(clientA.firestore, 'workspaces', workspaceId);
  await setDoc(workspaceRef, {
    title: 'Owner workspace',
    ownerId: userA.uid,
    createdAt: new Date().toISOString(),
    description: 'Firebase emulator ownership test'
  });
  assert.equal((await getDoc(workspaceRef)).exists(), true);
  console.log('PASS verified owner can create and read their workspace');

  await expectPermissionDenied(
    'another user cannot read the owner workspace',
    () => getDoc(doc(clientB.firestore, 'workspaces', workspaceId))
  );

  const deletionRef = doc(
    clientA.firestore,
    'users',
    userA.uid,
    'presentationDeletions',
    presentationId
  );
  await setDoc(deletionRef, {
    id: presentationId,
    userId: userA.uid,
    deletedAt: new Date().toISOString()
  });
  assert.equal((await getDoc(deletionRef)).exists(), true);
  console.log('PASS owner can create and read a presentation deletion marker');

  await expectPermissionDenied(
    'another user cannot read the owner deletion marker',
    () => getDoc(doc(
      clientB.firestore,
      'users',
      userA.uid,
      'presentationDeletions',
      presentationId
    ))
  );

  await deleteDoc(presentationRef);
  assert.equal((await getDoc(presentationRef)).exists(), false);
  console.log('PASS owner can delete their presentation');

  console.log('Firebase Auth + Firestore emulator integration checks passed.');
}

try {
  await run();
} finally {
  await Promise.all(createdApps.map(app => deleteApp(app).catch(() => undefined)));
}
