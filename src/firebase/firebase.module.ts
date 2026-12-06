import { Global, Module } from '@nestjs/common';
import { App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDb, initFirebaseApp } from './firebase.app';
import { FIREBASE_APP, FIREBASE_AUTH, FIRESTORE } from './firebase.constants';

/** Provides the Admin SDK app, Firestore and Auth to every module. */
@Global()
@Module({
  providers: [
    { provide: FIREBASE_APP, useFactory: () => initFirebaseApp() },
    { provide: FIRESTORE, useFactory: (app: App) => getDb(app), inject: [FIREBASE_APP] },
    { provide: FIREBASE_AUTH, useFactory: (app: App) => getAuth(app), inject: [FIREBASE_APP] },
  ],
  exports: [FIREBASE_APP, FIRESTORE, FIREBASE_AUTH],
})
export class FirebaseModule {}
