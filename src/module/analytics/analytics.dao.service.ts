import { Inject, Injectable } from '@nestjs/common';
import { FieldPath, FieldValue, Firestore } from 'firebase-admin/firestore';
import { dayKey } from '../../common/time';
import { COLLECTIONS, FIRESTORE, TREE_SUBCOLLECTIONS } from '../../firebase/firebase.constants';

/** `trees/{treeId}/daily/{YYYY-MM-DD}` as stored. */
export interface DailyDoc {
  date: string;
  views?: number;
  totalClicks?: number;
  /** Clicks per link id. */
  clicks?: Record<string, number>;
}

/** Counters: all-time totals on the tree and link docs, plus one bucket per UTC day. */
@Injectable()
export class AnalyticsDaoService {
  constructor(@Inject(FIRESTORE) private readonly db: Firestore) {}

  private treeRef(treeId: string) {
    return this.db.collection(COLLECTIONS.trees).doc(treeId);
  }

  private dailyRef(treeId: string, day: string) {
    return this.treeRef(treeId).collection(TREE_SUBCOLLECTIONS.daily).doc(day);
  }

  async recordView(treeId: string): Promise<void> {
    const date = dayKey();
    const batch = this.db.batch();
    batch.update(this.treeRef(treeId), { views: FieldValue.increment(1) });
    batch.set(this.dailyRef(treeId, date), { date, views: FieldValue.increment(1) }, { merge: true });
    await batch.commit();
  }

  async recordClick(treeId: string, linkId: string): Promise<void> {
    const date = dayKey();
    const batch = this.db.batch();
    batch.update(this.treeRef(treeId).collection(TREE_SUBCOLLECTIONS.links).doc(linkId), {
      clicks: FieldValue.increment(1),
    });
    batch.update(this.treeRef(treeId), { clicks: FieldValue.increment(1) });
    batch.set(
      this.dailyRef(treeId, date),
      { date, totalClicks: FieldValue.increment(1), clicks: { [linkId]: FieldValue.increment(1) } },
      { merge: true },
    );
    await batch.commit();
  }

  /** Daily buckets with id >= `fromDay`, keyed by day. */
  async dailySince(treeId: string, fromDay: string): Promise<Map<string, DailyDoc>> {
    const snap = await this.treeRef(treeId)
      .collection(TREE_SUBCOLLECTIONS.daily)
      .where(FieldPath.documentId(), '>=', fromDay)
      .get();
    return new Map(snap.docs.map((doc) => [doc.id, doc.data() as DailyDoc]));
  }
}
