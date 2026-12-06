/**
 * One-off migration: gives every existing Firebase Auth user a `users/{uid}` profile in
 * Firestore and removes the legacy numeric `id` custom claim from the Postgres era.
 *
 *   npm run migrate:users -- --dry-run   # report only, writes nothing
 *   npm run migrate:users                # apply
 *
 * Safe to re-run: existing profiles are left untouched and the claim is only removed once.
 * Uses the same credentials as the API (.env), or the emulators when
 * FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are set.
 */
import { getAuth, UserRecord } from 'firebase-admin/auth';
import { Timestamp } from 'firebase-admin/firestore';
import { getDb, initFirebaseApp, loadDotEnv, usingEmulators } from '../firebase/firebase.app';
import { COLLECTIONS } from '../firebase/firebase.constants';
import type { UserDoc } from '../module/user/user.types';

const LEGACY_CLAIM = 'id';

function toTimestamp(value: string | undefined): Timestamp | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : Timestamp.fromDate(date);
}

export function profileFromAuthUser(u: UserRecord, now: Timestamp): UserDoc {
  return {
    displayName: u.displayName ?? null,
    email: u.email ?? null,
    phone: u.phoneNumber ?? null,
    photoURL: u.photoURL ?? null,
    createdAt: toTimestamp(u.metadata.creationTime) ?? now,
    updatedAt: now,
    lastLoginAt: toTimestamp(u.metadata.lastSignInTime),
  };
}

export interface MigrationStats {
  seen: number;
  created: number;
  existing: number;
  claimsCleared: number;
}

export async function migrateAuthUsers(
  dryRun: boolean,
  log: (line: string) => void = console.log,
): Promise<MigrationStats> {
  const app = initFirebaseApp();
  const auth = getAuth(app);
  const db = getDb(app);
  const users = db.collection(COLLECTIONS.users);

  log(
    `Project: ${app.options.projectId}${usingEmulators() ? ' (emulators)' : ''}  Mode: ${dryRun ? 'DRY RUN' : 'APPLY'}`,
  );

  const stats: MigrationStats = { seen: 0, created: 0, existing: 0, claimsCleared: 0 };
  const writer = dryRun ? null : db.bulkWriter();
  const now = Timestamp.now();
  let pageToken: string | undefined;

  do {
    const page = await auth.listUsers(1000, pageToken);
    const snaps = page.users.length
      ? await db.getAll(...page.users.map((u) => users.doc(u.uid)))
      : [];

    for (const [i, u] of page.users.entries()) {
      stats.seen++;
      if (snaps[i].exists) {
        stats.existing++;
      } else {
        stats.created++;
        log(`${dryRun ? 'would create' : 'create'} users/${u.uid}  ${u.email ?? u.phoneNumber ?? ''}`);
        void writer?.create(users.doc(u.uid), profileFromAuthUser(u, now));
      }

      const claims = u.customClaims ?? {};
      if (LEGACY_CLAIM in claims) {
        stats.claimsCleared++;
        const { [LEGACY_CLAIM]: _legacy, ...rest } = claims;
        log(`${dryRun ? 'would clear' : 'clear'} claim "${LEGACY_CLAIM}" on ${u.uid}`);
        if (!dryRun) await auth.setCustomUserClaims(u.uid, Object.keys(rest).length ? rest : null);
      }
    }
    pageToken = page.pageToken;
  } while (pageToken);

  await writer?.close();
  log(
    `Done. Auth users: ${stats.seen}, profiles ${dryRun ? 'to create' : 'created'}: ${stats.created}, ` +
      `already present: ${stats.existing}, legacy claims ${dryRun ? 'to clear' : 'cleared'}: ${stats.claimsCleared}`,
  );
  return stats;
}

if (require.main === module) {
  loadDotEnv();
  migrateAuthUsers(process.argv.includes('--dry-run')).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
