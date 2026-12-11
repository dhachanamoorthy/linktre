import { App, applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { Firestore, getFirestore } from 'firebase-admin/firestore';

/** True when the Firebase emulators are configured (local dev and e2e tests). */
export function usingEmulators(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST);
}

/**
 * True on a production host: NODE_ENV=production (set by the Dockerfile) or Cloud Run (K_SERVICE).
 */
export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' || Boolean(env.K_SERVICE);
}

/**
 * Initialises the Firebase Admin app once per process. Three ways to get credentials:
 * - emulators (FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST): none needed;
 * - a service-account key: PROJECT_ID + PROJECT_CLIENT_EMAIL + PROJECT_KEY (Render, Heroku, ...);
 * - Google's built-in identity: only PROJECT_ID. On Cloud Run the service's own service
 *   account is used, so no key exists to leak. Locally, `gcloud auth application-default login`.
 */
export function initFirebaseApp(env: NodeJS.ProcessEnv = process.env): App {
  // The Auth emulator accepts unsigned tokens: with its variable set, anyone could sign in as anyone.
  if (usingEmulators(env) && isProduction(env)) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are set on a production host ' +
        '(NODE_ENV=production or Cloud Run). Unset them: the Auth emulator trusts unsigned tokens.',
    );
  }
  const existing = getApps()[0];
  if (existing) return existing;

  if (usingEmulators(env)) {
    // GCLOUD_PROJECT is set by `firebase emulators:exec`; it must match the emulator project.
    return initializeApp({ projectId: env.GCLOUD_PROJECT ?? env.PROJECT_ID ?? 'demo-linktre' });
  }

  const { PROJECT_ID, PROJECT_CLIENT_EMAIL, PROJECT_KEY } = env;
  if (PROJECT_ID && !PROJECT_CLIENT_EMAIL && !PROJECT_KEY) {
    return initializeApp({ projectId: PROJECT_ID, credential: applicationDefault() });
  }
  if (!PROJECT_ID || !PROJECT_CLIENT_EMAIL || !PROJECT_KEY) {
    // Also catches a half-filled key (email without key, or the reverse): better to fail loudly.
    throw new Error(
      'Missing Firebase credentials: set PROJECT_ID alone (on Google Cloud), or PROJECT_ID, PROJECT_CLIENT_EMAIL ' +
        'and PROJECT_KEY (see .env.example), or set FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST to use the emulators.',
    );
  }
  return initializeApp({
    projectId: PROJECT_ID,
    credential: cert({
      projectId: PROJECT_ID,
      clientEmail: PROJECT_CLIENT_EMAIL,
      privateKey: PROJECT_KEY.replace(/\\n/g, '\n'),
    }),
  });
}

const firestoreByApp = new WeakMap<App, Firestore>();

/** Firestore for the app, created once with `ignoreUndefinedProperties`. */
export function getDb(app: App): Firestore {
  let db = firestoreByApp.get(app);
  if (!db) {
    db = getFirestore(app);
    // settings() may only be called once, before first use; the WeakMap guarantees that.
    db.settings({ ignoreUndefinedProperties: true });
    firestoreByApp.set(app, db);
  }
  return db;
}

/** Loads `.env` from the working directory, if present (for scripts run outside Nest). */
export function loadDotEnv(path = '.env'): void {
  try {
    process.loadEnvFile(path);
  } catch {
    // no .env file: rely on the real environment
  }
}
