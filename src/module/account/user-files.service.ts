import { Inject, Injectable } from '@nestjs/common';
import { App } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { FIREBASE_APP } from '../../firebase/firebase.constants';

/** The images a user uploaded to Storage: everything under `profile_pic/{uid}/` (see storage.rules). */
@Injectable()
export class UserFilesService {
  constructor(@Inject(FIREBASE_APP) private readonly app: App) {}

  /** False when `STORAGE_BUCKET` is unset, so there is no way to reach the images. */
  isConfigured(): boolean {
    return Boolean(process.env.STORAGE_BUCKET);
  }

  async deleteAll(uid: string): Promise<void> {
    // The trailing slash keeps one uid from matching another that starts with it.
    await getStorage(this.app)
      .bucket(process.env.STORAGE_BUCKET)
      .deleteFiles({ prefix: `profile_pic/${uid}/` });
  }
}
