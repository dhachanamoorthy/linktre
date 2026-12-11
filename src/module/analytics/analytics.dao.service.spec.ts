import { FieldValue, Firestore, Timestamp } from 'firebase-admin/firestore';
import { AnalyticsDaoService } from './analytics.dao.service';
import { DEDUPE_WINDOW_MS, REFERRER_CAP, Visit } from './visit';

/** Just enough of Firestore for the transactions: documents by path, writes recorded in order. */
function fakeDb(docs: Record<string, Record<string, unknown>> = {}) {
  const writes: { op: 'set' | 'update'; path: string; data: Record<string, unknown> }[] = [];
  const ref = (path: string) => ({
    path,
    collection: (name: string) => ({ doc: (id: string) => ref(`${path}/${name}/${id}`) }),
    get: () => Promise.resolve({ data: () => docs[path] }),
  });
  type Ref = ReturnType<typeof ref>;
  const tx = {
    get: (r: Ref) => r.get(),
    set: (r: Ref, data: Record<string, unknown>) => writes.push({ op: 'set', path: r.path, data }),
    update: (r: Ref, data: Record<string, unknown>) => writes.push({ op: 'update', path: r.path, data }),
  };
  const db = {
    collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
    runTransaction: <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
  };
  return { dao: new AnalyticsDaoService(db as unknown as Firestore), writes };
}

const inc = FieldValue.increment(1);
const at = new Date('2026-06-15T12:00:00Z');
const visit: Visit = { visitorId: 'v1', at, day: '2026-06-15', device: 'mobile', referrer: 'google.com', country: 'DE' };
const marker = 'trees/t1/visitors/v1';
const daily = 'trees/t1/daily/2026-06-15';
const ago = (ms: number) => Timestamp.fromMillis(at.getTime() - ms);

describe('AnalyticsDaoService', () => {
  describe('recordView', () => {
    it("counts a visitor's first view of the day with its breakdowns and leaves a marker", async () => {
      const { dao, writes } = fakeDb();
      await expect(dao.recordView('t1', visit)).resolves.toBe(true);
      expect(writes).toEqual([
        {
          op: 'set',
          path: marker,
          data: { viewedAt: Timestamp.fromDate(at), expiresAt: Timestamp.fromMillis(at.getTime() + 2 * 86_400_000) },
        },
        { op: 'update', path: 'trees/t1', data: { views: inc } },
        {
          op: 'set',
          path: daily,
          data: {
            date: '2026-06-15',
            views: inc,
            visitors: inc,
            referrers: { 'google.com': inc },
            devices: { mobile: inc },
            countries: { DE: inc },
          },
        },
      ]);
    });

    it('ignores a repeat within the window', async () => {
      const { dao, writes } = fakeDb({ [marker]: { viewedAt: ago(DEDUPE_WINDOW_MS - 1000) } });
      await expect(dao.recordView('t1', visit)).resolves.toBe(false);
      expect(writes).toEqual([]);
    });

    it('counts a view after the window, but not as a new visitor', async () => {
      const { dao, writes } = fakeDb({ [marker]: { viewedAt: ago(DEDUPE_WINDOW_MS) } });
      await expect(dao.recordView('t1', visit)).resolves.toBe(true);
      const day = writes.find((w) => w.path === daily)!.data;
      expect(day.views).toEqual(inc);
      expect(day).not.toHaveProperty('visitors');
    });

    it('counts a visitor who only clicked so far as new', async () => {
      const { dao, writes } = fakeDb({ [marker]: { clicks: { l1: ago(1000) } } });
      await dao.recordView('t1', visit);
      expect(writes.find((w) => w.path === daily)!.data.visitors).toEqual(inc);
    });

    it('caps new referrer keys per day into other', async () => {
      const referrers = Object.fromEntries(Array.from({ length: REFERRER_CAP }, (_v, i) => [`site${i}.com`, 1]));
      const { dao, writes } = fakeDb({ [daily]: { referrers } });
      await dao.recordView('t1', visit);
      expect(writes.find((w) => w.path === daily)!.data.referrers).toEqual({ other: inc });
    });
  });

  describe('recordClick', () => {
    it('counts a click and remembers it per link', async () => {
      const { dao, writes } = fakeDb({ [marker]: { clicks: { other: ago(1000) } } });
      await expect(dao.recordClick('t1', 'l1', visit)).resolves.toBe(true);
      expect(writes.map((w) => [w.op, w.path])).toEqual([
        ['set', marker],
        ['update', 'trees/t1/links/l1'],
        ['update', 'trees/t1'],
        ['set', daily],
      ]);
      expect(writes[0].data.clicks).toEqual({ l1: Timestamp.fromDate(at) });
      expect(writes[3].data).toEqual({ date: '2026-06-15', totalClicks: inc, clicks: { l1: inc } });
    });

    it('ignores a repeat click on the same link within the window', async () => {
      const { dao, writes } = fakeDb({ [marker]: { clicks: { l1: ago(60_000) } } });
      await expect(dao.recordClick('t1', 'l1', visit)).resolves.toBe(false);
      expect(writes).toEqual([]);
    });
  });
});
