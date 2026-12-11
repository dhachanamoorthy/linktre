import { generateKeyPairSync } from 'node:crypto';
import { deleteApp, getApps } from 'firebase-admin/app';
import { initFirebaseApp, usingEmulators } from './firebase.app';

// A throwaway key, written the way hosts store it: one line, newlines as \n.
const KEY = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString()
  .replace(/\n/g, '\\n');

describe('initFirebaseApp', () => {
  // The app is a per-process singleton; start every case clean.
  afterEach(async () => {
    await Promise.all(getApps().map((app) => deleteApp(app)));
  });

  it('detects the emulators', () => {
    expect(usingEmulators({})).toBe(false);
    expect(usingEmulators({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' })).toBe(true);
    expect(usingEmulators({ FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' })).toBe(true);
  });

  it('needs no credentials with the emulators and defaults to the demo project', () => {
    const app = initFirebaseApp({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' });
    expect(app.options.projectId).toBe('demo-linktre');
  });

  it.each([
    { NODE_ENV: 'production', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' },
    { K_SERVICE: 'linktre-api', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' },
  ])('refuses the emulators on a production host: %o', (env) => {
    expect(() => initFirebaseApp(env)).toThrow(/production host/);
    expect(getApps()).toHaveLength(0);
  });

  it('uses the service-account key when all three values are set', () => {
    const app = initFirebaseApp({ PROJECT_ID: 'p', PROJECT_CLIENT_EMAIL: 'a@p.iam.gserviceaccount.com', PROJECT_KEY: KEY });
    expect(app.options.projectId).toBe('p');
    expect(app.options.credential).toBeDefined();
  });

  it("falls back to Google's built-in identity when only PROJECT_ID is set", () => {
    const app = initFirebaseApp({ PROJECT_ID: 'my-project' });
    expect(app.options.projectId).toBe('my-project');
    expect(app.options.credential).toBeDefined(); // applicationDefault(); resolved lazily on first use
  });

  it.each([
    ['nothing', {}],
    ['no project id', { PROJECT_CLIENT_EMAIL: 'a@b.c', PROJECT_KEY: KEY }],
    ['email without key', { PROJECT_ID: 'p', PROJECT_CLIENT_EMAIL: 'a@b.c' }],
    ['key without email', { PROJECT_ID: 'p', PROJECT_KEY: KEY }],
  ])('fails loudly with %s', (_label, env) => {
    expect(() => initFirebaseApp(env)).toThrow(/Missing Firebase credentials/);
  });

  it('returns the same app on a second call', () => {
    const first = initFirebaseApp({ PROJECT_ID: 'p' });
    expect(initFirebaseApp({})).toBe(first);
  });
});
