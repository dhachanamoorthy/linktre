import type { Timestamp } from 'firebase-admin/firestore';

/** `users/{uid}` as stored; the document id is the Firebase Auth uid. */
export interface UserDoc {
  displayName: string | null;
  /** From the sign-in provider; not editable through the API. */
  email: string | null;
  /** From the sign-in provider; not editable through the API. */
  phone: string | null;
  photoURL: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  lastLoginAt: Timestamp | null;
}

export interface User {
  uid: string;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  photoURL: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  lastLoginAt: string | null;
}
