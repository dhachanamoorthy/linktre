import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DocumentSnapshot, Firestore, Timestamp } from 'firebase-admin/firestore';
import type { AuthUser } from '../../common/auth-user';
import { coded } from '../../common/errors';
import { toIso } from '../../common/time';
import { COLLECTIONS, FIRESTORE } from '../../firebase/firebase.constants';
import { User, UserDoc } from './user.types';

@Injectable()
export class UserDaoService {
  constructor(@Inject(FIRESTORE) private readonly db: Firestore) {}

  private ref(uid: string) {
    return this.db.collection(COLLECTIONS.users).doc(uid);
  }

  static toUser(snap: DocumentSnapshot): User {
    const d = snap.data() as UserDoc;
    return {
      uid: snap.id,
      displayName: d.displayName ?? null,
      email: d.email ?? null,
      phone: d.phone ?? null,
      photoURL: d.photoURL ?? null,
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
      lastLoginAt: toIso(d.lastLoginAt),
    };
  }

  async findByUid(uid: string): Promise<User | null> {
    const snap = await this.ref(uid).get();
    return snap.exists ? UserDaoService.toUser(snap) : null;
  }

  /**
   * Called on every sign-in. Creates the profile from the token on first sign-in;
   * afterwards refreshes email, phone and lastLoginAt but keeps the user's own edits.
   */
  async syncFromToken(user: AuthUser): Promise<User> {
    const ref = this.ref(user.uid);
    const now = Timestamp.now();
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        tx.create(ref, {
          displayName: user.name,
          email: user.email,
          phone: user.phone,
          photoURL: user.picture,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        } satisfies UserDoc);
      } else {
        const d = snap.data() as UserDoc;
        tx.update(ref, {
          email: user.email ?? d.email ?? null,
          phone: user.phone ?? d.phone ?? null,
          displayName: d.displayName ?? user.name,
          photoURL: d.photoURL ?? user.picture,
          lastLoginAt: now,
        });
      }
    });
    return UserDaoService.toUser(await ref.get());
  }

  async update(uid: string, patch: Partial<Pick<UserDoc, 'displayName' | 'photoURL'>>): Promise<User> {
    const ref = this.ref(uid);
    try {
      await ref.update({ ...patch, updatedAt: Timestamp.now() });
    } catch (err) {
      if ((err as { code?: number }).code === 5) {
        throw new NotFoundException(
          coded('USER_NOT_FOUND', 'Profile not found; call POST /me/sync first'),
        );
      }
      throw err;
    }
    return UserDaoService.toUser(await ref.get());
  }

  async delete(uid: string): Promise<void> {
    await this.ref(uid).delete();
  }
}
