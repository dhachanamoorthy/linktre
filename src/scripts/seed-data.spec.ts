import {
  MAX_LINKS_PER_TREE,
  MAX_TREES_PER_USER,
  RESERVED_TREE_NAMES,
  TREE_NAME_PATTERN,
} from '../module/tree/tree.constants';
import { toIso } from '../common/time';
import { DEVICE_TYPES } from '../module/analytics/visit';
import { isLive } from '../module/link/link.schedule';
import { buildTree, configureEmulatorEnv, SEED_USERS } from './seed-data';

const NOW = new Date('2026-06-15T12:00:00Z');

describe('seed data', () => {
  const trees = SEED_USERS.flatMap((u) => u.trees.map((t) => ({ owner: u, seed: t })));

  it('uses valid, unique names and ids within the limits', () => {
    const names = trees.map((t) => t.seed.name);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(trees.map((t) => t.seed.id)).size).toBe(trees.length);
    for (const n of names) {
      expect(n).toMatch(TREE_NAME_PATTERN);
      expect(RESERVED_TREE_NAMES.has(n)).toBe(false);
    }
    for (const u of SEED_USERS) expect(u.trees.length).toBeLessThanOrEqual(MAX_TREES_PER_USER);
    for (const t of trees) expect(t.seed.links.length).toBeLessThanOrEqual(MAX_LINKS_PER_TREE);
  });

  it.each(trees.map((t) => [t.seed.name, t] as const))(
    '%s keeps the counters consistent',
    (_n, { owner, seed }) => {
      const { tree, links, daily } = buildTree(owner, seed, NOW);
      expect(tree.ownerUid).toBe(owner.uid);
      expect(tree.linkCount).toBe(links.filter((l) => l.doc.type === 'link').length);
      expect(links.map((l) => l.doc.position)).toEqual(links.map((_l, i) => i));
      expect(tree.views).toBe(daily.reduce((s, d) => s + (d.views ?? 0), 0));
      expect(tree.clicks).toBe(daily.reduce((s, d) => s + (d.totalClicks ?? 0), 0));
      expect(tree.clicks).toBe(links.reduce((s, l) => s + l.doc.clicks, 0));
      const total = (map: Record<string, number> | undefined) => Object.values(map ?? {}).reduce((s, n) => s + n, 0);
      for (const d of daily) {
        expect(total(d.clicks)).toBe(d.totalClicks);
        // Every counted view has one referrer, device and country; unique visitors never exceed views.
        expect(total(d.referrers)).toBe(d.views);
        expect(total(d.devices)).toBe(d.views);
        expect(total(d.countries)).toBe(d.views);
        expect(d.visitors).toBeGreaterThan(0);
        expect(d.visitors).toBeLessThanOrEqual(d.views ?? 0);
        expect(Object.keys(d.devices ?? {}).every((k) => (DEVICE_TYPES as readonly string[]).includes(k))).toBe(true);
        for (const key of Object.keys({ ...d.referrers, ...d.countries })) expect(key).toMatch(/^[A-Za-z0-9.-]+$/);
      }
    },
  );

  it('is deterministic, never clicks a link that is not live, and leaves new pages empty', () => {
    const { owner, seed } = trees.find((t) => t.seed.name === 'demo-creator')!;
    expect(buildTree(owner, seed, NOW)).toEqual(buildTree(owner, seed, NOW));
    expect(buildTree(owner, seed, NOW).links.find((l) => !l.doc.enabled)?.doc.clicks).toBe(0);
    // Links that are not live now (hidden, scheduled, expired) get no clicks in the fake history.
    const live = (doc: (typeof built.links)[number]['doc']) =>
      isLive({ enabled: doc.enabled, startsAt: toIso(doc.startsAt), endsAt: toIso(doc.endsAt) }, NOW);
    const built = buildTree(owner, seed, NOW);
    const notLive = built.links.filter((l) => !live(l.doc));
    expect(notLive.map((l) => l.doc.title)).toEqual([
      'Old podcast (hidden)',
      'Summer launch (scheduled)',
      'Spring sale (expired)',
    ]);
    for (const l of notLive) expect(l.doc.clicks).toBe(0);
    // An embed, a header, a divider and a featured link; only plain links get clicks.
    expect(built.links.map((l) => l.doc.type).filter((t) => t !== 'link')).toEqual(['embed', 'header', 'divider']);
    expect(built.links.find((l) => l.doc.type === 'embed')!.doc).toMatchObject({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      featured: false,
      clicks: 0,
    });
    for (const l of built.links.filter((l) => l.doc.type === 'header' || l.doc.type === 'divider')) {
      expect(l.doc).toMatchObject({ url: '', featured: false, clicks: 0 });
    }
    expect(built.links.filter((l) => l.doc.featured).map((l) => l.doc.title)).toEqual(['Latest video']);
    const shop = trees.find((t) => t.seed.name === 'demo-shop')!;
    expect(buildTree(shop.owner, shop.seed, NOW).daily).toEqual([]);
  });
});

describe('configureEmulatorEnv', () => {
  it('defaults to the local emulators', () => {
    const env: NodeJS.ProcessEnv = { PROJECT_ID: 'prod-project' };
    configureEmulatorEnv(env);
    expect(env).toMatchObject({
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
      FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
      GCLOUD_PROJECT: 'demo-linktre',
    });
  });

  it('refuses a remote host', () => {
    expect(() =>
      configureEmulatorEnv({ FIRESTORE_EMULATOR_HOST: 'firestore.example.com:8080' }),
    ).toThrow(/this machine/);
  });
});
