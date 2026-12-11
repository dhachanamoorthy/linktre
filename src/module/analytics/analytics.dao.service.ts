import { Inject, Injectable } from '@nestjs/common';
import { FieldPath, FieldValue, Firestore, Timestamp } from 'firebase-admin/firestore';
import { COLLECTIONS, FIRESTORE, TREE_SUBCOLLECTIONS } from '../../firebase/firebase.constants';
import { capKey, COUNTRY_CAP, isRepeat, MARKER_TTL_MS, needsCapCheck, REFERRER_CAP, Visit } from './visit';

/** `trees/{treeId}/daily/{YYYY-MM-DD}` as stored. Fields added later are missing on older docs. */
export interface DailyDoc {
  date: string;
  views?: number;
  /** Unique visitors: visitors whose first view of the day was counted. */
  visitors?: number;
  totalClicks?: number;
  /** Clicks per link id. */
  clicks?: Record<string, number>;
  /** Counted views per referrer host (`direct`, `other`), device type and country (`unknown`, `other`). */
  referrers?: Record<string, number>;
  devices?: Record<string, number>;
  countries?: Record<string, number>;
}

/** `trees/{treeId}/visitors/{visitorId}`: when a hashed visitor last viewed the page and clicked each link. */
export interface VisitorDoc {
  viewedAt?: Timestamp;
  clicks?: Record<string, Timestamp>;
  expiresAt: Timestamp;
}

const inc = () => FieldValue.increment(1);
const expiry = (at: Date) => Timestamp.fromMillis(at.getTime() + MARKER_TTL_MS);

/**
 * Counters: all-time totals on the tree and link docs, plus one bucket per UTC day. A visitor marker
 * makes repeat views and clicks within the de-duplication window no-ops; it is read and written in the
 * same transaction as the counters, so concurrent repeats are counted once.
 */
@Injectable()
export class AnalyticsDaoService {
  constructor(@Inject(FIRESTORE) private readonly db: Firestore) {}

  private treeRef(treeId: string) {
    return this.db.collection(COLLECTIONS.trees).doc(treeId);
  }

  private dailyRef(treeId: string, day: string) {
    return this.treeRef(treeId).collection(TREE_SUBCOLLECTIONS.daily).doc(day);
  }

  private visitorRef(treeId: string, visitorId: string) {
    return this.treeRef(treeId).collection(TREE_SUBCOLLECTIONS.visitors).doc(visitorId);
  }

  /** Counts a view with its breakdowns, unless the visitor viewed within the window. True if counted. */
  async recordView(treeId: string, visit: Visit): Promise<boolean> {
    const markerRef = this.visitorRef(treeId, visit.visitorId);
    const dailyRef = this.dailyRef(treeId, visit.day);
    return this.db.runTransaction(async (tx) => {
      const marker = (await tx.get(markerRef)).data() as VisitorDoc | undefined;
      if (isRepeat(marker?.viewedAt?.toDate(), visit.at)) return false;

      // The caps only need the current keys. Read outside the transaction (no lock on this busy doc):
      // a race can add a key or two past the cap, which is fine.
      const capped = needsCapCheck(visit.referrer) || needsCapCheck(visit.country);
      const day = capped ? ((await dailyRef.get()).data() as DailyDoc | undefined) : undefined;

      tx.set(markerRef, { viewedAt: Timestamp.fromDate(visit.at), expiresAt: expiry(visit.at) }, { merge: true });
      tx.update(this.treeRef(treeId), { views: inc() });
      tx.set(
        dailyRef,
        {
          date: visit.day,
          views: inc(),
          // The marker id includes the day, so no viewedAt means this is the visitor's first view today.
          ...(marker?.viewedAt ? {} : { visitors: inc() }),
          referrers: { [capKey(day?.referrers, visit.referrer, REFERRER_CAP)]: inc() },
          devices: { [visit.device]: inc() },
          countries: { [capKey(day?.countries, visit.country, COUNTRY_CAP)]: inc() },
        },
        { merge: true },
      );
      return true;
    });
  }

  /** Counts a click unless the visitor clicked the same link within the window. True if counted. */
  async recordClick(treeId: string, linkId: string, visit: Visit): Promise<boolean> {
    const markerRef = this.visitorRef(treeId, visit.visitorId);
    return this.db.runTransaction(async (tx) => {
      const marker = (await tx.get(markerRef)).data() as VisitorDoc | undefined;
      if (isRepeat(marker?.clicks?.[linkId]?.toDate(), visit.at)) return false;

      tx.set(
        markerRef,
        { clicks: { [linkId]: Timestamp.fromDate(visit.at) }, expiresAt: expiry(visit.at) },
        { merge: true },
      );
      tx.update(this.treeRef(treeId).collection(TREE_SUBCOLLECTIONS.links).doc(linkId), { clicks: inc() });
      tx.update(this.treeRef(treeId), { clicks: inc() });
      tx.set(
        this.dailyRef(treeId, visit.day),
        { date: visit.day, totalClicks: inc(), clicks: { [linkId]: inc() } },
        { merge: true },
      );
      return true;
    });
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
