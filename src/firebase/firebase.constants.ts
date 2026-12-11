/** Injection tokens. Inject with e.g. `@Inject(FIRESTORE) private readonly db: Firestore`. */
export const FIREBASE_APP = 'FIREBASE_APP';
export const FIRESTORE = 'FIRESTORE';
export const FIREBASE_AUTH = 'FIREBASE_AUTH';

/** Top-level Firestore collections. */
export const COLLECTIONS = {
  users: 'users',
  trees: 'trees',
  treeNames: 'treeNames',
} as const;

/** Subcollections of `trees/{treeId}`. */
export const TREE_SUBCOLLECTIONS = {
  links: 'links',
  daily: 'daily',
  /** De-duplication markers, one per hashed visitor per day; deleted by a TTL policy on `expiresAt`. */
  visitors: 'visitors',
} as const;
