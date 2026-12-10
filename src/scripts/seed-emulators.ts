/**
 * Fills the local Firebase emulators with demo data, so you (or an agent) can run the stack and
 * see a populated dashboard and public page without signing up and clicking through.
 *
 *   npm run emulators        # in one terminal (see AGENTS.md for the Java note)
 *   npm run seed             # in another; safe to re-run, it resets its own data
 *
 * Creates (fixed ids, so re-running replaces rather than duplicates):
 *   demo@example.com / password123 / +15555550100   owns demo-creator, demo-shop, demo-hidden
 *   other@example.com / password123 / +15555550101  owns other-person (to try the 403 paths)
 * Phone sign-in in the dashboard: enter the number, then read the code at
 * http://127.0.0.1:4000/auth or the emulator log. Email sign-in: use the Google popup, or the API
 * directly (see docs/api.md).
 *
 * Refuses to run unless the emulators are on this machine, so it can never write to production,
 * whatever `.env` holds. Defaults: Firestore 127.0.0.1:8080, Auth 127.0.0.1:9099, project demo-linktre.
 */
import { getAuth } from 'firebase-admin/auth';
import { Firestore, Timestamp } from 'firebase-admin/firestore';
import { getDb, initFirebaseApp, loadDotEnv } from '../firebase/firebase.app';
import { COLLECTIONS, TREE_SUBCOLLECTIONS } from '../firebase/firebase.constants';
import type { TreeNameDoc } from '../module/tree/tree.types';
import type { UserDoc } from '../module/user/user.types';
import {
  buildTree,
  configureEmulatorEnv,
  SEED_PASSWORD,
  SEED_USERS,
  SeedTree,
  SeedUser,
} from './seed-data';

async function ensureAuthUser(user: SeedUser): Promise<void> {
  const auth = getAuth();
  const wanted = {
    email: user.email,
    emailVerified: true,
    password: SEED_PASSWORD,
    phoneNumber: user.phone,
    displayName: user.displayName,
  };
  // A different account may already hold the email or phone (someone tried the sign-in popup):
  // it is emulator data, so drop it to keep the seed users' ids fixed.
  const holders = await Promise.all([
    auth.getUserByEmail(user.email).catch(() => null),
    auth.getUserByPhoneNumber(user.phone).catch(() => null),
  ]);
  for (const other of holders) {
    if (other && other.uid !== user.uid) {
      await auth.deleteUser(other.uid).catch(() => undefined); // may be both lookups hitting one user
      console.log(`  removed emulator user ${other.uid} that held ${user.email} or ${user.phone}`);
    }
  }
  const existing = await auth.getUser(user.uid).catch(() => null);
  if (existing) await auth.updateUser(user.uid, wanted);
  else await auth.createUser({ uid: user.uid, ...wanted });
}

async function writeUser(db: Firestore, user: SeedUser, now: Date): Promise<void> {
  const stamp = Timestamp.fromDate(now);
  const doc: UserDoc = {
    displayName: user.displayName,
    email: user.email,
    phone: user.phone,
    photoURL: null,
    createdAt: stamp,
    updatedAt: stamp,
    lastLoginAt: stamp,
  };
  await db.collection(COLLECTIONS.users).doc(user.uid).set(doc);
}

async function writeTree(db: Firestore, owner: SeedUser, seed: SeedTree, now: Date): Promise<void> {
  const treeRef = db.collection(COLLECTIONS.trees).doc(seed.id);
  const nameRef = db.collection(COLLECTIONS.treeNames).doc(seed.name);

  const claim = await nameRef.get();
  if (claim.exists && (claim.data() as TreeNameDoc).treeId !== seed.id) {
    throw new Error(
      `The name "${seed.name}" belongs to another page in the emulator. ` +
        `Delete it (emulator UI at http://127.0.0.1:4000) or restart the emulators, then run the seed again.`,
    );
  }

  await db.recursiveDelete(treeRef); // links and daily from a previous seed
  const built = buildTree(owner, seed, now);
  const writer = db.bulkWriter();
  void writer.set(treeRef, built.tree);
  void writer.set(nameRef, { treeId: seed.id, ownerUid: owner.uid } satisfies TreeNameDoc);
  for (const l of built.links) {
    void writer.set(treeRef.collection(TREE_SUBCOLLECTIONS.links).doc(l.id), l.doc);
  }
  for (const d of built.daily) {
    void writer.set(treeRef.collection(TREE_SUBCOLLECTIONS.daily).doc(d.date), d);
  }
  await writer.close();
  console.log(
    `  /${seed.name}  ${built.links.length} links, ${built.tree.views} views, ${built.tree.clicks} clicks`,
  );
}

export async function seedEmulators(now: Date = new Date()): Promise<void> {
  configureEmulatorEnv();
  const app = initFirebaseApp();
  const db = getDb(app);
  console.log(
    `Seeding project ${app.options.projectId}: Firestore ${process.env.FIRESTORE_EMULATOR_HOST}, ` +
      `Auth ${process.env.FIREBASE_AUTH_EMULATOR_HOST}`,
  );

  for (const user of SEED_USERS) {
    console.log(`${user.email}  (${user.phone})`);
    await ensureAuthUser(user);
    await writeUser(db, user, now);
    for (const tree of user.trees) await writeTree(db, user, tree, now);
  }
  console.log(`Done. Sign in with password "${SEED_PASSWORD}" (email) or the phone numbers above.`);
}

if (require.main === module) {
  loadDotEnv();
  seedEmulators().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    if (
      err instanceof Error &&
      /ECONNREFUSED|UNAVAILABLE|fetch failed/i.test(`${err.message} ${err.cause}`)
    ) {
      console.error('Are the emulators running? Start them with `npm run emulators`.');
    }
    process.exit(1);
  });
}
