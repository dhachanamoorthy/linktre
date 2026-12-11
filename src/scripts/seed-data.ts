/** Demo data for `seed-emulators.ts`. Pure (no Firebase calls), so unit tests can import it. */
import { Timestamp } from 'firebase-admin/firestore';
import { lastDays } from '../common/time';
import type { DailyDoc } from '../module/analytics/analytics.dao.service';
import { requireEmbed } from '../module/link/link.embed';
import type { LinkDoc, LinkType } from '../module/link/link.types';
import { DEFAULT_THEME, Socials, Theme } from '../module/tree/tree.constants';
import type { TreeDoc } from '../module/tree/tree.types';

export const SEED_PASSWORD = 'password123';
export const ANALYTICS_DAYS = 30;

interface SeedLink {
  /**
   * Defaults to 'link'. Headers have no url, dividers neither title nor url; embeds take a YouTube/Spotify/SoundCloud `url` (the
   * embed URL is derived); none of them gets clicks. */
  type?: LinkType;
  title?: string;
  url?: string;
  featured?: boolean;
  enabled?: boolean;
  /** Schedule, in days from the seed time (negative = in the past). */
  startsInDays?: number;
  endsInDays?: number;
  /** Relative popularity; drives the fake click counts. */
  weight: number;
}

export interface SeedTree {
  id: string;
  name: string;
  title: string;
  bio: string;
  theme?: Partial<Theme>;
  socials?: Socials;
  hideFromSearch?: boolean;
  /** Average views per day; 0 = no analytics at all. */
  viewsPerDay: number;
  links: SeedLink[];
}

export interface SeedUser {
  uid: string;
  email: string;
  phone: string;
  displayName: string;
  trees: SeedTree[];
}

export const SEED_USERS: SeedUser[] = [
  {
    uid: 'seed-demo-user',
    email: 'demo@example.com',
    phone: '+15555550100',
    displayName: 'Demo Creator',
    trees: [
      {
        id: 'seed-demo-creator',
        name: 'demo-creator',
        title: 'Demo Creator',
        bio: 'Videos, newsletters and the occasional experiment.',
        theme: { preset: 'midnight', buttonStyle: 'pill', fontFamily: 'montserrat' },
        socials: {
          instagram: 'https://instagram.com/demo',
          youtube: 'https://youtube.com/@demo',
          github: 'https://github.com/demo',
          twitch: 'https://twitch.tv/demo',
          website: 'https://example.com',
          whatsapp: '+15555550100',
          email: 'demo@example.com',
        },
        viewsPerDay: 60,
        links: [
          { title: 'Latest video', url: 'https://youtube.com/watch?v=demo', featured: true, weight: 10 },
          { title: 'Weekly newsletter', url: 'https://example.com/newsletter', weight: 7 },
          {
            type: 'embed',
            title: 'Watch: my latest video',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            weight: 0,
          },
          { type: 'header', title: 'Shop my setup', weight: 0 },
          { title: 'My gear', url: 'https://example.com/gear', weight: 4 },
          { title: 'Book a call', url: 'https://example.com/call', weight: 3 },
          {
            title: 'Old podcast (hidden)',
            url: 'https://example.com/podcast',
            enabled: false,
            weight: 0,
          },
          { type: 'divider', weight: 0 },
          { title: 'Press kit', url: 'https://example.com/press', weight: 1 },
          // Scheduled: hidden from the public page until then; the dashboard shows "Scheduled".
          {
            title: 'Summer launch (scheduled)',
            url: 'https://example.com/launch',
            startsInDays: 7,
            endsInDays: 21,
            weight: 0,
          },
          // Ended: hidden from the public page; the dashboard shows "Expired".
          {
            title: 'Spring sale (expired)',
            url: 'https://example.com/sale',
            startsInDays: -20,
            endsInDays: -2,
            weight: 0,
          },
        ],
      },
      {
        id: 'seed-demo-shop',
        name: 'demo-shop',
        title: 'Demo Shop',
        bio: 'Handmade things, shipped worldwide.',
        theme: { preset: 'sunset', buttonStyle: 'rounded', accent: '#d9480f' },
        viewsPerDay: 0, // a brand-new page: empty analytics
        links: [
          { title: 'Shop', url: 'https://example.com/shop', weight: 1 },
          { title: 'Shipping and returns', url: 'https://example.com/shipping', weight: 1 },
          { title: 'Contact', url: 'https://example.com/contact', weight: 1 },
        ],
      },
      {
        id: 'seed-demo-hidden',
        name: 'demo-hidden',
        title: 'Hidden page',
        bio: 'Not in the sitemap; noindex.',
        theme: { preset: 'mono', buttonStyle: 'outline', fontFamily: 'mono' },
        hideFromSearch: true,
        viewsPerDay: 5,
        links: [{ title: 'Private doc', url: 'https://example.com/private', weight: 1 }],
      },
    ],
  },
  {
    uid: 'seed-other-user',
    email: 'other@example.com',
    phone: '+15555550101',
    displayName: 'Other Person',
    trees: [
      {
        id: 'seed-other-person',
        name: 'other-person',
        title: 'Other Person',
        bio: 'Owned by a different account.',
        theme: { preset: 'forest' },
        viewsPerDay: 12,
        links: [{ title: 'Homepage', url: 'https://example.org', weight: 1 }],
      },
    ],
  },
];

/** Small deterministic PRNG, so the fake analytics are the same on every run. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shares of the fake visits per referrer, device and country (keys as `visit.ts` stores them). */
const REFERRER_SHARES = { direct: 30, 'instagram.com': 25, 'youtube.com': 20, 'google.com': 12, 't.co': 8, 'l.facebook.com': 5 };
const DEVICE_SHARES = { mobile: 70, desktop: 25, tablet: 5 };
const COUNTRY_SHARES = { US: 35, IN: 20, GB: 12, DE: 10, BR: 8, unknown: 15 };

/** Splits `total` by jittered shares; the parts add up to `total` exactly. Zero parts are left out. */
function split(total: number, shares: Record<string, number>, rand: () => number): Record<string, number> {
  const entries = Object.entries(shares).map(([key, share]) => [key, share * (0.5 + rand())] as const);
  const sum = entries.reduce((s, [, w]) => s + w, 0);
  const out: Record<string, number> = {};
  let left = total;
  entries.forEach(([key, w], i) => {
    const n = i === entries.length - 1 ? left : Math.min(left, Math.round((total * w) / sum));
    left -= n;
    if (n > 0) out[key] = n;
  });
  return out;
}

export interface BuiltTree {
  tree: TreeDoc;
  links: { id: string; doc: LinkDoc }[];
  daily: DailyDoc[];
}

/** Documents for one seed tree. Pure: no I/O, so it can be unit-tested. */
export function buildTree(owner: SeedUser, seed: SeedTree, now: Date = new Date()): BuiltTree {
  const rand = mulberry32([...seed.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7));
  const created = Timestamp.fromDate(new Date(now.getTime() - ANALYTICS_DAYS * 86_400_000));
  const stamp = Timestamp.fromDate(now);
  const inDays = (days: number | undefined) =>
    days === undefined ? null : Timestamp.fromDate(new Date(now.getTime() + days * 86_400_000));

  // Embeds derive their canonical and iframe URLs with the API's own parser.
  const embedOf = (l: SeedLink) => (l.type === 'embed' ? requireEmbed(l.url ?? '') : null);

  const links = seed.links.map((l, position) => ({
    id: `${seed.id}-link-${position + 1}`,
    weight: l.enabled === false || (l.type ?? 'link') !== 'link' ? 0 : l.weight,
    doc: {
      type: l.type ?? 'link',
      title: l.title ?? '',
      url: embedOf(l)?.url ?? l.url ?? '',
      embedUrl: embedOf(l)?.embedUrl ?? null,
      featured: l.featured ?? false,
      enabled: l.enabled !== false,
      position,
      clicks: 0,
      startsAt: inDays(l.startsInDays),
      endsAt: inDays(l.endsInDays),
      createdAt: created,
      updatedAt: stamp,
    } satisfies LinkDoc,
  }));

  const totalWeight = links.reduce((sum, l) => sum + l.weight, 0);
  const daily: DailyDoc[] = [];
  let views = 0;
  let clicks = 0;

  if (seed.viewsPerDay > 0 && totalWeight > 0) {
    for (const date of lastDays(ANALYTICS_DAYS, now)) {
      const dayViews = Math.round(seed.viewsPerDay * (0.5 + rand()));
      const perLink: Record<string, number> = {};
      let dayClicks = 0;
      for (const l of links) {
        if (!l.weight) continue;
        // Click-through is about 20 percent of views, split by weight.
        const n = Math.round(dayViews * 0.2 * (l.weight / totalWeight) * (0.5 + rand()));
        if (n > 0) {
          perLink[l.id] = n;
          dayClicks += n;
          l.doc.clicks += n;
        }
      }
      views += dayViews;
      clicks += dayClicks;
      daily.push({
        date,
        views: dayViews,
        // Some visitors come back within the day.
        visitors: Math.round(dayViews * (0.6 + 0.25 * rand())),
        totalClicks: dayClicks,
        clicks: perLink,
        referrers: split(dayViews, REFERRER_SHARES, rand),
        devices: split(dayViews, DEVICE_SHARES, rand),
        countries: split(dayViews, COUNTRY_SHARES, rand),
      });
    }
  }

  const tree: TreeDoc = {
    ownerUid: owner.uid,
    name: seed.name,
    title: seed.title,
    bio: seed.bio,
    avatarUrl: null,
    socials: seed.socials ?? {},
    theme: { ...DEFAULT_THEME, ...seed.theme },
    hideFromSearch: seed.hideFromSearch ?? false,
    views,
    clicks,
    linkCount: links.filter(({ doc }) => (doc.type ?? 'link') === 'link').length,
    createdAt: created,
    updatedAt: stamp,
  };
  return { tree, links: links.map(({ id, doc }) => ({ id, doc })), daily };
}

/** Local hosts only; the seed must never reach a real project. */
const isLocalHost = (hostPort: string) =>
  /^(127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)(:\d+)?$/.test(hostPort);

/** Points the Admin SDK at the local emulators, or throws. Call before `initFirebaseApp`. */
export function configureEmulatorEnv(env: NodeJS.ProcessEnv = process.env): void {
  env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
  env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
  // Wins over PROJECT_ID from .env (see initFirebaseApp); the dashboard uses demo-linktre too.
  env.GCLOUD_PROJECT ||= 'demo-linktre';
  for (const host of [env.FIRESTORE_EMULATOR_HOST, env.FIREBASE_AUTH_EMULATOR_HOST]) {
    if (!isLocalHost(host)) {
      throw new Error(`Refusing to seed "${host}": the emulator host must be on this machine.`);
    }
  }
}
