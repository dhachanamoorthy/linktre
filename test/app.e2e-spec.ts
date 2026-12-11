/**
 * End-to-end tests against the Firebase emulators. Run with `npm run test:e2e`, which starts
 * the Auth and Firestore emulators, runs this file, and stops them.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getAuth } from 'firebase-admin/auth';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { applyTrustProxy } from '../src/common/trust-proxy';
import { getDb, initFirebaseApp } from '../src/firebase/firebase.app';
import { migrateAuthUsers } from '../src/scripts/migrate-auth-users';

const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!AUTH_HOST || !process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Run through `npm run test:e2e` so the Firebase emulators are up.');
}

/** Signs up a user in the Auth emulator and returns an ID token. */
async function signUp(email: string): Promise<{ uid: string; token: string }> {
  const res = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }),
    },
  );
  const body = (await res.json()) as { localId: string; idToken: string };
  return { uid: body.localId, token: body.idToken };
}

/**
 * A browser user agent. Every test request comes from the same IP, so a different `n` is a different
 * visitor to the view/click de-duplication. Requests without a user agent count as bots.
 */
const browserUa = (n: string | number = 0) =>
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.${n} Safari/537.36`;
const PHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('Linkpost API (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request.agent>;
  let alice: { uid: string; token: string };
  let bob: { uid: string; token: string };
  const as = (user: { token: string }) => ({ Authorization: `Bearer ${user.token}` });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    // Like main.ts. Tests talk to the app directly, so: no proxy.
    applyTrustProxy(app, { TRUST_PROXY: '0' });
    await app.init();
    // One browser by default (see browserUa); tests that need other visitors set their own User-Agent.
    http = request.agent(app.getHttpServer()).set('User-Agent', browserUa());
    alice = await signUp('alice@example.com');
    bob = await signUp('bob@example.com');
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves a public health check in the envelope', async () => {
    const res = await http.get('/health').expect(200);
    expect(res.body).toEqual({ status: 200, code: 'HEALTHY', msg: 'OK', data: { status: 'ok' } });
  });

  describe('auth', () => {
    it('rejects missing tokens', async () => {
      const res = await http.get('/me').expect(401);
      expect(res.body).toMatchObject({ status: 401, code: 'TOKEN_MISSING', data: null });
    });

    it('rejects invalid tokens', async () => {
      const res = await http.get('/trees').set({ Authorization: 'Bearer nonsense' }).expect(401);
      expect(res.body.code).toBe('TOKEN_INVALID');
    });
  });

  describe('profile', () => {
    it('creates the profile on sync and lets the user edit it', async () => {
      const synced = await http.post('/me/sync').set(as(alice)).expect(200);
      expect(synced.body.data).toMatchObject({ uid: alice.uid, email: 'alice@example.com' });

      const updated = await http
        .patch('/me')
        .set(as(alice))
        .send({ displayName: 'Alice' })
        .expect(200);
      expect(updated.body.data.displayName).toBe('Alice');

      // A later sync keeps the edited name.
      const again = await http.post('/me/sync').set(as(alice)).expect(200);
      expect(again.body.data.displayName).toBe('Alice');
    });

    it('refuses fields that are not editable', async () => {
      const res = await http
        .patch('/me')
        .set(as(alice))
        .send({ email: 'x@example.com' })
        .expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('trees, links, public page and analytics', () => {
    let treeId: string;
    let linkIds: string[];

    it('creates a tree with a lowercased unique name', async () => {
      const res = await http.post('/trees').set(as(alice)).send({ name: 'Alice' }).expect(201);
      expect(res.body).toMatchObject({ status: 201, code: 'TREE_CREATED' });
      expect(res.body.data).toMatchObject({ name: 'alice', title: 'alice', linkCount: 0 });
      treeId = res.body.data.id;

      const dup = await http.post('/trees').set(as(bob)).send({ name: 'alice' }).expect(409);
      expect(dup.body.code).toBe('TREE_NAME_TAKEN');
    });

    it('validates names', async () => {
      await http.post('/trees').set(as(alice)).send({ name: 'api' }).expect(400);
      await http.post('/trees').set(as(alice)).send({ name: 'a b' }).expect(400);
      await http.post('/trees').set(as(alice)).send({ name: 'ok-name', ownerUid: 'x' }).expect(400);
    });

    it('reports name availability publicly', async () => {
      const taken = await http.get('/trees/names/alice/available').expect(200);
      expect(taken.body.data).toEqual({ name: 'alice', available: false, reason: 'taken' });
      const free = await http.get('/trees/names/someone-else/available').expect(200);
      expect(free.body.data.available).toBe(true);
    });

    it("blocks access to another user's tree", async () => {
      await http.get(`/trees/${treeId}`).set(as(bob)).expect(403);
      await http.delete(`/trees/${treeId}`).set(as(bob)).expect(403);
      await http
        .post(`/trees/${treeId}/links`)
        .set(as(bob))
        .send({ title: 'x', url: 'https://example.com' })
        .expect(403);
      const list = await http.get('/trees').set(as(bob)).expect(200);
      expect(list.body.data).toEqual([]);
    });

    it('adds links at the end and rejects unsafe URLs', async () => {
      linkIds = [];
      for (const [title, url] of [
        ['One', 'https://one.example.com'],
        ['Two', 'https://two.example.com'],
        ['Three', 'https://three.example.com'],
      ]) {
        const res = await http
          .post(`/trees/${treeId}/links`)
          .set(as(alice))
          .send({ title, url })
          .expect(201);
        linkIds.push(res.body.data.id);
      }
      await http
        .post(`/trees/${treeId}/links`)
        .set(as(alice))
        .send({ title: 'Bad', url: 'javascript:alert(1)' })
        .expect(400);

      const tree = await http.get(`/trees/${treeId}`).set(as(alice)).expect(200);
      expect(tree.body.data.linkCount).toBe(3);
    });

    it('reorders and disables links', async () => {
      const [one, two, three] = linkIds;
      const res = await http
        .put(`/trees/${treeId}/links/order`)
        .set(as(alice))
        .send({ ids: [three, one, two] })
        .expect(200);
      expect(res.body.data.map((l: { title: string }) => l.title)).toEqual(['Three', 'One', 'Two']);

      await http
        .put(`/trees/${treeId}/links/order`)
        .set(as(alice))
        .send({ ids: [three, one] })
        .expect(400);

      await http
        .patch(`/trees/${treeId}/links/${one}`)
        .set(as(alice))
        .send({ enabled: false })
        .expect(200);
    });

    it('saves profile and theme', async () => {
      const res = await http
        .patch(`/trees/${treeId}`)
        .set(as(alice))
        .send({
          title: 'Alice Links',
          bio: 'Hello',
          socials: { github: 'https://github.com/alice', x: '' },
          theme: {
            preset: 'midnight',
            buttonStyle: 'pill',
            fontFamily: 'serif',
            accent: '#ff8800',
          },
        })
        .expect(200);
      expect(res.body.data).toMatchObject({
        title: 'Alice Links',
        socials: { github: 'https://github.com/alice' },
        theme: { preset: 'midnight', accent: '#ff8800', background: null },
      });

      await http
        .patch(`/trees/${treeId}`)
        .set(as(alice))
        .send({ theme: { preset: 'neon', buttonStyle: 'pill', fontFamily: 'serif' } })
        .expect(400);
    });

    it('serves the public page with enabled links only, in order', async () => {
      const res = await http.get('/public/trees/ALICE').expect(200);
      expect(res.body.data.tree).toMatchObject({ name: 'alice', title: 'Alice Links' });
      expect(res.body.data.tree.ownerUid).toBeUndefined();
      expect(res.body.data.links.map((l: { title: string }) => l.title)).toEqual(['Three', 'Two']);
    });

    it('lists indexable pages in the sitemap and honours the opt-out', async () => {
      const names = async () =>
        (
          (await http.get('/public/sitemap').expect(200)).body.data.pages as {
            name: string;
            updatedAt: string;
          }[]
        ).map((p) => p.name);
      expect(await names()).toContain('alice');
      const page = await http.get('/public/trees/alice').expect(200);
      expect(page.body.data.tree).toMatchObject({ hideFromSearch: false });
      expect(page.body.data.tree.updatedAt).toEqual(expect.any(String));

      const hidden = await http
        .patch(`/trees/${treeId}`)
        .set(as(alice))
        .send({ hideFromSearch: true })
        .expect(200);
      expect(hidden.body.data.hideFromSearch).toBe(true);
      expect(await names()).not.toContain('alice');
      // Hidden from search engines, not from people: the page itself still works.
      expect(
        (await http.get('/public/trees/alice').expect(200)).body.data.tree.hideFromSearch,
      ).toBe(true);

      await http
        .patch(`/trees/${treeId}`)
        .set(as(alice))
        .send({ hideFromSearch: 'yes' })
        .expect(400);
      await http.patch(`/trees/${treeId}`).set(as(bob)).send({ hideFromSearch: false }).expect(403);
      await http
        .patch(`/trees/${treeId}`)
        .set(as(alice))
        .send({ hideFromSearch: false })
        .expect(200);
      expect(await names()).toContain('alice');
    });

    it('treats injection-style names as unknown', async () => {
      const res = await http
        .get(`/public/trees/${encodeURIComponent("alice' or '1'='1")}`)
        .expect(404);
      expect(res.body.code).toBe('TREE_NOT_FOUND');
    });

    it('counts views and clicks and redirects', async () => {
      const [one, two] = linkIds;
      await http.post('/public/trees/alice/view').expect(202);

      const redirect = await http.get(`/r/${treeId}/${two}`).expect(302);
      expect(redirect.headers.location).toBe('https://two.example.com');

      await http.get(`/r/${treeId}/${one}`).expect(404); // disabled
      await http.get(`/r/${treeId}/does-not-exist`).expect(404);

      const stats = await http.get(`/trees/${treeId}/analytics?days=7`).set(as(alice)).expect(200);
      expect(stats.body.data.totals).toEqual({ views: 1, clicks: 1 });
      expect(stats.body.data.period).toEqual({ views: 1, visitors: 1, clicks: 1 });
      expect(stats.body.data.daily).toHaveLength(7);
      expect(stats.body.data.links[0]).toMatchObject({ id: two, clicks: 1 });

      await http.get(`/trees/${treeId}/analytics`).set(as(bob)).expect(403);
    });

    it('renames, freeing the old name', async () => {
      await http.patch(`/trees/${treeId}`).set(as(alice)).send({ name: 'alice-new' }).expect(200);
      await http.get('/public/trees/alice').expect(404);
      await http.get('/public/trees/alice-new').expect(200);
      const free = await http.get('/trees/names/alice/available').expect(200);
      expect(free.body.data.available).toBe(true);
    });

    it('deletes a tree with its links', async () => {
      await http.delete(`/trees/${treeId}`).set(as(alice)).expect(200);
      await http.get('/public/trees/alice-new').expect(404);
      await http.get(`/trees/${treeId}`).set(as(alice)).expect(404);
      const links = await getDb(initFirebaseApp()).collection(`trees/${treeId}/links`).get();
      expect(links.empty).toBe(true);
    });
  });

  describe('link scheduling', () => {
    let dave: { uid: string; token: string };
    let treeId: string;
    let linkId: string;
    const HOUR = 3_600_000;
    const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
    const publicTitles = async () =>
      (
        (await http.get('/public/trees/dave-sched').expect(200)).body.data.links as {
          title: string;
        }[]
      ).map((l) => l.title);

    beforeAll(async () => {
      dave = await signUp('dave@example.com');
      treeId = (await http.post('/trees').set(as(dave)).send({ name: 'dave-sched' }).expect(201))
        .body.data.id;
      await http
        .post(`/trees/${treeId}/links`)
        .set(as(dave))
        .send({ title: 'Always', url: 'https://always.example.com' })
        .expect(201);
    });

    it('requires a token and ownership to set a schedule', async () => {
      const startsAt = at(HOUR);
      await http
        .post(`/trees/${treeId}/links`)
        .send({ title: 'x', url: 'https://x.example.com', startsAt })
        .expect(401);
      const forbidden = await http
        .post(`/trees/${treeId}/links`)
        .set(as(bob))
        .send({ title: 'x', url: 'https://x.example.com', startsAt })
        .expect(403);
      expect(forbidden.body.code).toBe('TREE_FORBIDDEN');
    });

    it('hides a link that has not started yet, on the page and in the redirect', async () => {
      const startsAt = at(HOUR);
      const res = await http
        .post(`/trees/${treeId}/links`)
        .set(as(dave))
        .send({ title: 'Launch', url: 'https://launch.example.com', startsAt })
        .expect(201);
      linkId = res.body.data.id;
      expect(res.body.data).toMatchObject({ enabled: true, startsAt, endsAt: null });

      // The owner still sees it, with the schedule.
      const list = await http.get(`/trees/${treeId}/links`).set(as(dave)).expect(200);
      expect(list.body.data[1]).toMatchObject({ id: linkId, startsAt, endsAt: null });

      expect(await publicTitles()).toEqual(['Always']);
      const out = await http.get(`/r/${treeId}/${linkId}`).expect(404);
      expect(out.body.code).toBe('LINK_NOT_FOUND');

      // 401 and 403 for changing a schedule.
      await http.patch(`/trees/${treeId}/links/${linkId}`).send({ startsAt: null }).expect(401);
      await http
        .patch(`/trees/${treeId}/links/${linkId}`)
        .set(as(bob))
        .send({ startsAt: null })
        .expect(403);
    });

    it('shows it once the start is cleared with null', async () => {
      const res = await http
        .patch(`/trees/${treeId}/links/${linkId}`)
        .set(as(dave))
        .send({ startsAt: null })
        .expect(200);
      expect(res.body.data).toMatchObject({ startsAt: null, endsAt: null });
      expect(await publicTitles()).toEqual(['Always', 'Launch']);
      const ok = await http.get(`/r/${treeId}/${linkId}`).expect(302);
      expect(ok.headers.location).toBe('https://launch.example.com');
    });

    it('accepts a live window and an end time in the past, which hides the link', async () => {
      const live = await http
        .patch(`/trees/${treeId}/links/${linkId}`)
        .set(as(dave))
        .send({ startsAt: at(-HOUR), endsAt: at(HOUR) })
        .expect(200);
      expect(live.body.data.endsAt).toEqual(expect.any(String));
      expect(await publicTitles()).toEqual(['Always', 'Launch']);

      // Only endsAt changes; the stored start (an hour ago) is still before it.
      await http
        .patch(`/trees/${treeId}/links/${linkId}`)
        .set(as(dave))
        .send({ endsAt: at(-HOUR / 2) })
        .expect(200);
      expect(await publicTitles()).toEqual(['Always']);
      await http.get(`/r/${treeId}/${linkId}`).expect(404);
    });

    it('rejects an end that is not after the start, including against the stored start', async () => {
      const startsAt = at(HOUR);
      const bad = await http
        .post(`/trees/${treeId}/links`)
        .set(as(dave))
        .send({ title: 'Bad', url: 'https://bad.example.com', startsAt, endsAt: startsAt })
        .expect(400);
      expect(bad.body.code).toBe('INVALID_SCHEDULE');

      // Stored start is an hour ago; an end two hours ago would come before it.
      const merged = await http
        .patch(`/trees/${treeId}/links/${linkId}`)
        .set(as(dave))
        .send({ endsAt: at(-2 * HOUR) })
        .expect(400);
      expect(merged.body.code).toBe('INVALID_SCHEDULE');

      const links = await http.get(`/trees/${treeId}/links`).set(as(dave)).expect(200);
      expect(links.body.data).toHaveLength(2);
    });

    it('validates the time format', async () => {
      for (const startsAt of [
        'tomorrow',
        '2026-07-01',
        '2026-07-01T09:00:00',
        12345,
        '0000-01-01T00:00:00Z',
        '9999-12-31T23:00:00-05:00', // year 10000 in UTC
      ]) {
        const res = await http
          .patch(`/trees/${treeId}/links/${linkId}`)
          .set(as(dave))
          .send({ startsAt })
          .expect(400);
        expect(res.body.code).toBe('VALIDATION_FAILED');
      }
      await http
        .patch(`/trees/${treeId}/links/${linkId}`)
        .set(as(dave))
        .send({ startsAt: '2020-01-01T09:00:00+05:30' })
        .expect(200);
    });
  });

  describe('section headers, dividers, featured links and socials', () => {
    let erin: { uid: string; token: string };
    let treeId: string;
    const ids: Record<string, string> = {};
    const links = (user: { token: string }) => http.post(`/trees/${treeId}/links`).set(as(user));

    beforeAll(async () => {
      erin = await signUp('erin@example.com');
      treeId = (await http.post('/trees').set(as(erin)).send({ name: 'erin-types' }).expect(201))
        .body.data.id;
    });

    it('requires a token and ownership to add a header', async () => {
      await http.post(`/trees/${treeId}/links`).send({ type: 'header', title: 'Shop' }).expect(401);
      const res = await links(bob).send({ type: 'header', title: 'Shop' }).expect(403);
      expect(res.body.code).toBe('TREE_FORBIDDEN');
    });

    it('creates headers, dividers and featured links; plain links default to unfeatured', async () => {
      const header = await links(erin).send({ type: 'header', title: 'Shop' }).expect(201);
      expect(header.body.data).toMatchObject({
        type: 'header',
        title: 'Shop',
        url: '',
        featured: false,
      });
      ids.header = header.body.data.id;

      const featured = await links(erin)
        .send({ title: 'Big', url: 'https://big.example.com', featured: true })
        .expect(201);
      expect(featured.body.data).toMatchObject({ type: 'link', featured: true });
      ids.featured = featured.body.data.id;

      const divider = await links(erin).send({ type: 'divider' }).expect(201);
      expect(divider.body.data).toMatchObject({
        type: 'divider',
        title: '',
        url: '',
        featured: false,
      });
      ids.divider = divider.body.data.id;

      // linkCount counts the featured link only, not the header or divider, on create and delete.
      const linkCount = async () =>
        (await http.get(`/trees/${treeId}`).set(as(erin)).expect(200)).body.data.linkCount;
      expect(await linkCount()).toBe(1);
      const extra = await links(erin).send({ type: 'header', title: 'Temporary' }).expect(201);
      expect(await linkCount()).toBe(1);
      await http.delete(`/trees/${treeId}/links/${extra.body.data.id}`).set(as(erin)).expect(200);
      expect(await linkCount()).toBe(1);

      const plain = await links(erin)
        .send({ title: 'Plain', url: 'https://plain.example.com' })
        .expect(201);
      expect(plain.body.data).toMatchObject({ type: 'link', featured: false });
      ids.plain = plain.body.data.id;
    });

    it('rejects fields a type cannot have, and a link without a url', async () => {
      for (const body of [
        { type: 'header', title: 'H', url: 'https://x.example.com' },
        { type: 'header', title: 'H', featured: true },
        { type: 'divider', title: 'D' },
      ]) {
        const res = await links(erin).send(body).expect(400);
        expect(res.body.code).toBe('LINK_FIELDS_INVALID');
      }
      for (const body of [
        { title: 'No url' },
        { type: 'header' },
        { type: 'button', title: 'x' },
      ]) {
        const res = await links(erin).send(body).expect(400);
        expect(res.body.code).toBe('VALIDATION_FAILED');
      }
      const patchUrl = await http
        .patch(`/trees/${treeId}/links/${ids.header}`)
        .set(as(erin))
        .send({ url: 'https://x.example.com' })
        .expect(400);
      expect(patchUrl.body.code).toBe('LINK_FIELDS_INVALID');
      // The type is fixed once created.
      await http
        .patch(`/trees/${treeId}/links/${ids.header}`)
        .set(as(erin))
        .send({ type: 'link' })
        .expect(400);
      const list = await http.get(`/trees/${treeId}/links`).set(as(erin)).expect(200);
      expect(list.body.data).toHaveLength(4);
    });

    it('edits a header title and toggles featured, owner only', async () => {
      const renamed = await http
        .patch(`/trees/${treeId}/links/${ids.header}`)
        .set(as(erin))
        .send({ title: 'Shop my setup' })
        .expect(200);
      expect(renamed.body.data).toMatchObject({ type: 'header', title: 'Shop my setup', url: '' });

      await http.patch(`/trees/${treeId}/links/${ids.plain}`).send({ featured: true }).expect(401);
      await http
        .patch(`/trees/${treeId}/links/${ids.plain}`)
        .set(as(bob))
        .send({ featured: true })
        .expect(403);
      const on = await http
        .patch(`/trees/${treeId}/links/${ids.plain}`)
        .set(as(erin))
        .send({ featured: true })
        .expect(200);
      expect(on.body.data.featured).toBe(true);
      const off = await http
        .patch(`/trees/${treeId}/links/${ids.plain}`)
        .set(as(erin))
        .send({ featured: false })
        .expect(200);
      expect(off.body.data.featured).toBe(false);
    });

    it('reads links stored before types existed as plain, unfeatured links', async () => {
      const now = new Date();
      await getDb(initFirebaseApp())
        .doc(`trees/${treeId}/links/legacyLink`)
        .set({
          title: 'Legacy',
          url: 'https://legacy.example.com',
          enabled: true,
          position: 99,
          clicks: 0,
          createdAt: now,
          updatedAt: now,
        });
      const list = await http.get(`/trees/${treeId}/links`).set(as(erin)).expect(200);
      expect(list.body.data.at(-1)).toMatchObject({
        id: 'legacyLink',
        type: 'link',
        featured: false,
      });
      await http.get(`/r/${treeId}/legacyLink`).expect(302);
      await getDb(initFirebaseApp()).doc(`trees/${treeId}/links/legacyLink`).delete();
    });

    it('shows every type on the public page; only plain links redirect', async () => {
      const page = await http.get('/public/trees/erin-types').expect(200);
      expect(page.body.data.links).toEqual([
        { id: ids.header, type: 'header', title: 'Shop my setup', url: '', embedUrl: null, featured: false },
        {
          id: ids.featured,
          type: 'link',
          title: 'Big',
          url: 'https://big.example.com',
          embedUrl: null,
          featured: true,
        },
        { id: ids.divider, type: 'divider', title: '', url: '', embedUrl: null, featured: false },
        {
          id: ids.plain,
          type: 'link',
          title: 'Plain',
          url: 'https://plain.example.com',
          embedUrl: null,
          featured: false,
        },
      ]);
      for (const id of [ids.header, ids.divider]) {
        const res = await http.get(`/r/${treeId}/${id}`).expect(404);
        expect(res.body.code).toBe('LINK_NOT_FOUND');
      }
      const ok = await http.get(`/r/${treeId}/${ids.featured}`).expect(302);
      expect(ok.headers.location).toBe('https://big.example.com');
    });

    it('reports per-link clicks for the period, without headers and dividers', async () => {
      await http.post('/public/trees/erin-types/view').set('User-Agent', browserUa('erin-1')).expect(202);
      await http.post('/public/trees/erin-types/view').set('User-Agent', browserUa('erin-2')).expect(202);
      const stats = await http.get(`/trees/${treeId}/analytics?days=7`).set(as(erin)).expect(200);
      // Two clicks: 'Big' and the deleted legacy link (its daily count stays in the period total).
      expect(stats.body.data.period).toEqual({ views: 2, visitors: 2, clicks: 2 });
      expect(stats.body.data.links).toEqual([
        { id: ids.featured, title: 'Big', enabled: true, clicks: 1, periodClicks: 1 },
        { id: ids.plain, title: 'Plain', enabled: true, clicks: 0, periodClicks: 0 },
      ]);
    });

    it('saves the new socials: URLs, a normalised WhatsApp number and an email', async () => {
      const socials = {
        threads: 'https://threads.net/@erin',
        twitch: 'https://twitch.tv/erin',
        spotify: 'https://open.spotify.com/artist/erin',
        whatsapp: '+1 (555) 555-0100',
        email: 'erin@example.com',
      };
      await http.patch(`/trees/${treeId}`).send({ socials }).expect(401);
      await http.patch(`/trees/${treeId}`).set(as(bob)).send({ socials }).expect(403);
      const res = await http.patch(`/trees/${treeId}`).set(as(erin)).send({ socials }).expect(200);
      expect(res.body.data.socials).toEqual({ ...socials, whatsapp: '+15555550100' });
      const page = await http.get('/public/trees/erin-types').expect(200);
      expect(page.body.data.tree.socials.whatsapp).toBe('+15555550100');

      for (const bad of [
        { whatsapp: 'https://wa.me/15555550100' },
        { whatsapp: '12345' },
        { email: 'mailto:erin@example.com' },
        { email: 'nope' },
        { threads: 'threads.net/@erin' },
      ]) {
        const r = await http
          .patch(`/trees/${treeId}`)
          .set(as(erin))
          .send({ socials: bad })
          .expect(400);
        expect(r.body.code).toBe('VALIDATION_FAILED');
      }
    });
  });

  describe('embeds', () => {
    let fay: { uid: string; token: string };
    let treeId: string;
    const YT_PAGE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const YT_EMBED = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
    const create = (user: { token: string }, body: object) =>
      http.post(`/trees/${treeId}/links`).set(as(user)).send(body);

    beforeAll(async () => {
      fay = await signUp('fay@example.com');
      treeId = (await http.post('/trees').set(as(fay)).send({ name: 'fay-embeds' }).expect(201)).body.data.id;
    });

    it('requires a token and ownership to add an embed', async () => {
      const body = { type: 'embed', title: 'Video', url: YT_PAGE };
      await http.post(`/trees/${treeId}/links`).send(body).expect(401);
      const res = await create(bob, body).expect(403);
      expect(res.body.code).toBe('TREE_FORBIDDEN');
    });

    it('creates an embed with a canonical page URL and an API-built embed URL', async () => {
      const res = await create(fay, {
        type: 'embed',
        title: 'Video',
        url: 'https://youtu.be/dQw4w9WgXcQ?si=tracking',
      }).expect(201);
      expect(res.body.data).toMatchObject({ type: 'embed', title: 'Video', url: YT_PAGE, embedUrl: YT_EMBED, featured: false });

      const spotify = await create(fay, {
        type: 'embed',
        title: 'Track',
        url: 'https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=x',
      }).expect(201);
      expect(spotify.body.data.embedUrl).toBe('https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC');
      const sc = await create(fay, { type: 'embed', title: 'Song', url: 'https://soundcloud.com/artist/song' }).expect(201);
      expect(sc.body.data.embedUrl).toBe(
        'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Fsong',
      );
      // Embeds are not plain links: linkCount stays 0.
      expect((await http.get(`/trees/${treeId}`).set(as(fay)).expect(200)).body.data.linkCount).toBe(0);
    });

    it('rejects other providers and shapes with EMBED_UNSUPPORTED, and bad input with VALIDATION_FAILED', async () => {
      for (const url of [
        'https://vimeo.com/123456',
        'https://www.youtube.com/@channel',
        'https://open.spotify.com/artist/4uLU6hMCjMI75M1A2tKUQC',
        'https://soundcloud.com/artist',
      ]) {
        const res = await create(fay, { type: 'embed', title: 'x', url }).expect(400);
        expect(res.body.code).toBe('EMBED_UNSUPPORTED');
      }
      expect((await create(fay, { type: 'embed', title: 'x' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect((await create(fay, { type: 'embed', title: 'x', url: 'nope' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      const featured = await create(fay, { type: 'embed', title: 'x', url: YT_PAGE, featured: true }).expect(400);
      expect(featured.body.code).toBe('LINK_FIELDS_INVALID');
      // The client cannot supply the embed URL itself.
      await create(fay, { type: 'embed', title: 'x', url: YT_PAGE, embedUrl: 'https://evil.example' }).expect(400);
    });

    it('updates title and re-derives both URLs; owner-only; rejects other providers', async () => {
      const id = (await create(fay, { type: 'embed', title: 'Old', url: YT_PAGE }).expect(201)).body.data.id;
      const path = `/trees/${treeId}/links/${id}`;
      await http.patch(path).send({ title: 'New' }).expect(401);
      await http.patch(path).set(as(bob)).send({ title: 'New' }).expect(403);

      const renamed = await http.patch(path).set(as(fay)).send({ title: 'New' }).expect(200);
      expect(renamed.body.data).toMatchObject({ title: 'New', url: YT_PAGE, embedUrl: YT_EMBED });

      const moved = await http
        .patch(path)
        .set(as(fay))
        .send({ url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf' })
        .expect(200);
      expect(moved.body.data.embedUrl).toBe(
        'https://www.youtube-nocookie.com/embed/videoseries?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
      );
      const bad = await http.patch(path).set(as(fay)).send({ url: 'https://example.com/x' }).expect(400);
      expect(bad.body.code).toBe('EMBED_UNSUPPORTED');
      await http.patch(path).set(as(fay)).send({ featured: true }).expect(400);
    });

    it('shows the embed on the public page; the fallback /r/ link redirects to the canonical URL and counts', async () => {
      const page = await http.get('/public/trees/fay-embeds').expect(200);
      const embeds = page.body.data.links.filter((l: { type: string }) => l.type === 'embed');
      expect(embeds.length).toBeGreaterThan(0);
      expect(embeds[0]).toMatchObject({ url: expect.stringMatching(/^https:\/\//), embedUrl: expect.stringMatching(/^https:\/\//) });

      const res = await http.get(`/r/${treeId}/${embeds[0].id}`).set('User-Agent', browserUa('fay-1')).expect(302);
      expect(res.headers.location).toBe(embeds[0].url);
    });
  });

  describe('analytics: bots, de-duplication, unique visitors and breakdowns', () => {
    let gina: { uid: string; token: string };
    let treeId: string;
    let linkId: string;
    const view = (ua: string) => http.post('/public/trees/gina-stats/view').set('User-Agent', ua);
    const stats = async () =>
      (await http.get(`/trees/${treeId}/analytics?days=7`).set(as(gina)).expect(200)).body.data;

    beforeAll(async () => {
      gina = await signUp('gina@example.com');
      treeId = (await http.post('/trees').set(as(gina)).send({ name: 'gina-stats' }).expect(201)).body.data.id;
      linkId = (
        await http
          .post(`/trees/${treeId}/links`)
          .set(as(gina))
          .send({ title: 'Go', url: 'https://go.example.com' })
          .expect(201)
      ).body.data.id;
    });

    afterAll(() => {
      delete process.env.ANALYTICS_COUNTRY_HEADER;
    });

    it('requires a token and ownership to read analytics', async () => {
      const res = await http.get(`/trees/${treeId}/analytics`).expect(401);
      expect(res.body.code).toBe('TOKEN_MISSING');
      const other = await http.get(`/trees/${treeId}/analytics`).set(as(bob)).expect(403);
      expect(other.body.code).toBe('TREE_FORBIDDEN');
    });

    it('does not count bots or requests without a user agent, but still redirects them', async () => {
      await view('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)').expect(202);
      await view('facebookexternalhit/1.1').expect(202);
      await view('').expect(202);
      const redirect = await http.get(`/r/${treeId}/${linkId}`).set('User-Agent', 'curl/8.4.0').expect(302);
      expect(redirect.headers.location).toBe('https://go.example.com');
      const data = await stats();
      expect(data.totals).toEqual({ views: 0, clicks: 0 });
      expect(data.period).toEqual({ views: 0, visitors: 0, clicks: 0 });
      expect(data.breakdowns).toEqual({ referrers: [], devices: [], countries: [] });
    });

    it('counts a repeat view or click by the same visitor once, and each visitor once a day', async () => {
      // Only the configured header is trusted; X-Appengine-Country is not, so it stays unknown below.
      process.env.ANALYTICS_COUNTRY_HEADER = 'cf-ipcountry';
      await view(PHONE_UA)
        .set('CF-IPCountry', 'de')
        .send({ referrer: 'https://www.google.com/search?q=gina' })
        .expect(202);
      await view(PHONE_UA).send({ referrer: 'https://t.co/x' }).expect(202); // same visitor: ignored
      for (let i = 0; i < 2; i++) {
        await http.get(`/r/${treeId}/${linkId}`).set('User-Agent', PHONE_UA).expect(302);
      }
      // Another browser: a new visitor. The Referer header is used when the page sends no referrer.
      await view(browserUa('gina-2')).set('Referer', 'https://news.ycombinator.com/item?id=1').expect(202);
      // A form-encoded body (what the public page's counter sends) with an empty referrer is direct.
      await view(browserUa('gina-3'))
        .set('X-Appengine-Country', 'FR')
        .type('form')
        .send({ referrer: '' })
        .expect(202);

      const data = await stats();
      expect(data.totals).toEqual({ views: 3, clicks: 1 });
      expect(data.period).toEqual({ views: 3, visitors: 3, clicks: 1 });
      expect(data.daily.at(-1)).toMatchObject({ views: 3, visitors: 3, clicks: 1 });
      expect(data.links).toEqual([{ id: linkId, title: 'Go', enabled: true, clicks: 1, periodClicks: 1 }]);
      expect(data.breakdowns).toEqual({
        referrers: [
          { key: 'direct', count: 1 },
          { key: 'google.com', count: 1 },
          { key: 'news.ycombinator.com', count: 1 },
        ],
        devices: [
          { key: 'desktop', count: 2 },
          { key: 'mobile', count: 1 },
        ],
        countries: [
          { key: 'unknown', count: 2 },
          { key: 'DE', count: 1 },
        ],
      });
    });

    it('ignores country headers unless ANALYTICS_COUNTRY_HEADER names one', async () => {
      delete process.env.ANALYTICS_COUNTRY_HEADER;
      // No body at all, as pages cached from before the referrer field send: still counted.
      await view(browserUa('gina-5')).set('CF-IPCountry', 'US').expect(202);
      const data = await stats();
      expect(data.period).toEqual({ views: 4, visitors: 4, clicks: 1 });
      expect(data.breakdowns.countries).toEqual([
        { key: 'unknown', count: 3 },
        { key: 'DE', count: 1 },
      ]);
      expect(data.breakdowns.referrers).toContainEqual({ key: 'direct', count: 2 });
    });

    it('stores only a hashed visitor id with an expiry, never the IP or user agent', async () => {
      const markers = await getDb(initFirebaseApp()).collection(`trees/${treeId}/visitors`).get();
      expect(markers.size).toBe(4);
      for (const doc of markers.docs) {
        expect(doc.id).toMatch(/^[0-9a-f]{32}$/);
        const raw = JSON.stringify(doc.data());
        expect(raw).not.toMatch(/Mozilla|127\.0\.0\.1|::1/);
        expect(doc.get('expiresAt').toMillis()).toBeGreaterThan(Date.now() + 86_400_000);
      }
    });

    it('reads daily docs stored before visitors and breakdowns existed', async () => {
      const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      await getDb(initFirebaseApp())
        .doc(`trees/${treeId}/daily/${day}`)
        .set({ date: day, views: 5, totalClicks: 2, clicks: { [linkId]: 2 } });
      const data = await stats();
      expect(data.daily.at(-2)).toEqual({ date: day, views: 5, visitors: 0, clicks: 2 });
      expect(data.period).toEqual({ views: 9, visitors: 4, clicks: 3 });
      expect(data.breakdowns.devices).toEqual([
        { key: 'desktop', count: 3 },
        { key: 'mobile', count: 1 },
      ]);
    });

    it('validates the view body', async () => {
      for (const body of [{ referrer: 5 }, { referrer: 'x'.repeat(2049) }, { extra: 1 }]) {
        const res = await view(browserUa('gina-4')).send(body).expect(400);
        expect(res.body.code).toBe('VALIDATION_FAILED');
      }
    });
  });

  describe('limits and edge cases', () => {
    let carol: { uid: string; token: string };
    let treeId: string;

    beforeAll(async () => {
      carol = await signUp('carol@example.com');
    });

    it('404s for a profile that was never synced, then clears the photo', async () => {
      const missing = await http.get('/me').set(as(carol)).expect(404);
      expect(missing.body.code).toBe('USER_NOT_FOUND');
      await http.patch('/me').set(as(carol)).send({ displayName: 'Carol' }).expect(404);
      await http.post('/me/sync').set(as(carol)).expect(200);
      await http
        .patch('/me')
        .set(as(carol))
        .send({ photoURL: 'https://img.example.com/c.png' })
        .expect(200);
      const cleared = await http.patch('/me').set(as(carol)).send({ photoURL: null }).expect(200);
      expect(cleared.body.data.photoURL).toBeNull();
      await http.patch('/me').set(as(carol)).send({ displayName: '   ' }).expect(400);
    });

    it('limits a user to 10 trees', async () => {
      for (let i = 0; i < 10; i++) {
        const res = await http
          .post('/trees')
          .set(as(carol))
          .send({ name: `carol-${i}` })
          .expect(201);
        if (i === 0) treeId = res.body.data.id;
      }
      const res = await http.post('/trees').set(as(carol)).send({ name: 'carol-10' }).expect(400);
      expect(res.body.code).toBe('TREE_LIMIT_REACHED');
      const list = await http.get('/trees').set(as(carol)).expect(200);
      expect(list.body.data).toHaveLength(10);
    });

    it('limits a tree to 100 links', async () => {
      for (let i = 0; i < 100; i++) {
        await http
          .post(`/trees/${treeId}/links`)
          .set(as(carol))
          .send({ title: `L${i}`, url: `https://l${i}.example.com` })
          .expect(201);
      }
      const res = await http
        .post(`/trees/${treeId}/links`)
        .set(as(carol))
        .send({ title: 'one too many', url: 'https://x.example.com' })
        .expect(400);
      expect(res.body.code).toBe('LINK_LIMIT_REACHED');
      await http
        .post(`/trees/${treeId}/links`)
        .set(as(carol))
        .send({ type: 'header', title: 'Headers count towards the cap' })
        .expect(400);
      const links = await http.get(`/trees/${treeId}/links`).set(as(carol)).expect(200);
      expect(links.body.data.map((l: { position: number }) => l.position)).toEqual([
        ...Array(100).keys(),
      ]);
    });

    it('404s for missing links and trees', async () => {
      await http
        .patch(`/trees/${treeId}/links/nope`)
        .set(as(carol))
        .send({ enabled: false })
        .expect(404);
      await http.delete(`/trees/${treeId}/links/nope`).set(as(carol)).expect(404);
      await http.get('/trees/doesnotexist').set(as(carol)).expect(404);
      await http.get('/trees/doesnotexist/links').set(as(carol)).expect(404);
      await http.get('/trees/doesnotexist/analytics').set(as(carol)).expect(404);
    });

    it('validates link and tree fields', async () => {
      const bad = [
        { title: '', url: 'https://a.example.com' },
        { title: 'x'.repeat(81), url: 'https://a.example.com' },
        { title: 'ok', url: 'ftp://a.example.com' },
        { title: 'ok', url: 'https://localhost' },
        { title: 'ok', url: 'https://a.example.com', enabled: 'yes' },
      ];
      for (const body of bad) {
        await http.patch(`/trees/${treeId}/links/x`).set(as(carol)).send(body).expect(400);
      }
      await http
        .patch(`/trees/${treeId}`)
        .set(as(carol))
        .send({ bio: 'b'.repeat(301) })
        .expect(400);
      await http
        .patch(`/trees/${treeId}`)
        .set(as(carol))
        .send({ socials: { myspace: 'https://m.example.com' } })
        .expect(400);
      await http
        .patch(`/trees/${treeId}`)
        .set(as(carol))
        .send({ theme: { preset: 'ocean' } })
        .expect(400);
      await http
        .patch(`/trees/${treeId}`)
        .set(as(carol))
        .send({
          theme: { preset: 'ocean', buttonStyle: 'pill', fontFamily: 'mono', accent: 'red' },
        })
        .expect(400);
      await http
        .put(`/trees/${treeId}/links/order`)
        .set(as(carol))
        .send({ ids: 'abc' })
        .expect(400);
      await http.get(`/trees/${treeId}/analytics?days=abc`).set(as(carol)).expect(400);
    });

    it('clamps the analytics range', async () => {
      const big = await http.get(`/trees/${treeId}/analytics?days=1000`).set(as(carol)).expect(200);
      expect(big.body.data.daily).toHaveLength(90);
      const small = await http.get(`/trees/${treeId}/analytics?days=0`).set(as(carol)).expect(200);
      expect(small.body.data.daily).toHaveLength(1);
    });

    it('rate-limits view counting per IP', async () => {
      let status = 0;
      for (let i = 0; i < 35 && status !== 429; i++) {
        status = (await http.post('/public/trees/carol-0/view')).status;
      }
      expect(status).toBe(429);
      const res = await http.post('/public/trees/carol-0/view').expect(429);
      expect(res.body.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('hardening', () => {
    it('keeps the 10-page limit under parallel creates', async () => {
      const hana = await signUp('hana@example.com');
      const statuses = await Promise.all(
        Array.from({ length: 15 }, (_, i) =>
          request(app.getHttpServer()).post('/trees').set(as(hana)).send({ name: `hana-${i}` }).then((r) => r.status),
        ),
      );
      const list = await http.get('/trees').set(as(hana)).expect(200);
      expect(list.body.data.length).toBeLessThanOrEqual(10);
      expect(statuses.filter((s) => s === 201)).toHaveLength(list.body.data.length);
    });

    it('404s for ids that cannot exist, before Firestore sees them', async () => {
      const tree = await http.post('/trees').set(as(bob)).send({ name: 'bob-ids' }).expect(201);
      const id = tree.body.data.id as string;
      for (const path of ['/trees/__x__', `/trees/..%2Ftrees%2F${id}`, `/trees/${id}%2Flinks%2Fx`, '/trees/__x__/analytics']) {
        const res = await http.get(path).set(as(bob)).expect(404);
        expect(res.body.code).toBe('TREE_NOT_FOUND');
      }
      const link = await http.patch(`/trees/${id}/links/__x__`).set(as(bob)).send({ title: 'x' }).expect(404);
      expect(link.body.code).toBe('LINK_NOT_FOUND');
      await http.delete(`/trees/${id}/links/a%2Fb`).set(as(bob)).expect(404);
      await http.get(`/r/${id}/__x__`).expect(404);
    });

    it('rate-limits signed-in routes per user, not per IP', async () => {
      const frank = await signUp('frank@example.com');
      const ivan = await signUp('ivan@example.com');
      let status = 0;
      for (let i = 0; i < 130 && status !== 429; i++) {
        status = (await http.get('/trees').set(as(frank))).status;
      }
      expect(status).toBe(429);
      const res = await http.get('/trees').set(as(frank)).expect(429);
      expect(res.body.code).toBe('TOO_MANY_REQUESTS');
      // Same IP, another account: its own budget.
      await http.get('/trees').set(as(ivan)).expect(200);
    });

    it('ignores client-written X-Forwarded-For entries when counting per IP', async () => {
      const express = app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void };
      // Rotating spoofed entries must never give a fresh rate-limit budget (name check: 60/min).
      const exhausts = async (forwardedFor: (i: number) => string) => {
        for (let i = 0; i < 70; i++) {
          const res = await http.get('/trees/names/spoof-check/available').set('X-Forwarded-For', forwardedFor(i));
          if (res.status === 429) return true;
        }
        return false;
      };
      try {
        // Clients connect directly: the whole header is the client's and is ignored.
        expect(await exhausts((i) => `198.51.100.${i}`)).toBe(true);
        // Behind one proxy, which appends the real client IP: only that last entry counts.
        applyTrustProxy(app, { TRUST_PROXY: '1' });
        expect(await exhausts((i) => `198.51.100.${i}, 203.0.113.7`)).toBe(true);
      } finally {
        express.set('trust proxy', 0);
      }
    });

    it('sends security headers and hides the framework', async () => {
      for (const path of ['/health', '/no-such-route', '/trees']) {
        const res = await http.get(path);
        expect(res.headers['x-powered-by']).toBeUndefined();
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['x-frame-options']).toBe('DENY');
        expect(res.headers['content-security-policy']).toBe("frame-ancestors 'none'");
        expect(res.headers['strict-transport-security']).toContain('max-age=');
      }
    });
  });

  describe('auth user migration', () => {
    it('creates missing profiles, clears the legacy claim and is idempotent', async () => {
      const auth = getAuth(initFirebaseApp());
      const legacy = await auth.createUser({ email: 'legacy@example.com', displayName: 'Legacy' });
      await auth.setCustomUserClaims(legacy.uid, { id: 42, role: 'admin' });
      const quiet = () => undefined;

      const dry = await migrateAuthUsers(true, quiet);
      expect(dry.claimsCleared).toBe(1);
      expect((await getDb(initFirebaseApp()).doc(`users/${legacy.uid}`).get()).exists).toBe(false);

      const applied = await migrateAuthUsers(false, quiet);
      expect(applied.created).toBeGreaterThanOrEqual(1); // legacy and bob (alice synced earlier)
      const profile = await getDb(initFirebaseApp()).doc(`users/${legacy.uid}`).get();
      expect(profile.data()).toMatchObject({ displayName: 'Legacy', email: 'legacy@example.com' });
      expect((await auth.getUser(legacy.uid)).customClaims).toEqual({ role: 'admin' });

      const again = await migrateAuthUsers(false, quiet);
      expect(again).toMatchObject({ created: 0, claimsCleared: 0 });
    });
  });
});
