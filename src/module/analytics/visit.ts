import { createHash } from 'node:crypto';
import { dayKey } from '../../common/time';

/**
 * Turning a request into a countable visit: bot filtering, a salted daily visitor id, device,
 * referrer host and country. Pure functions; raw IPs and user agents are only hashed, never stored.
 */

export const DEVICE_TYPES = ['mobile', 'tablet', 'desktop'] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

/** A repeat view (or a repeat click on the same link) by the same visitor within this window is not counted. */
export const DEDUPE_WINDOW_MS = 30 * 60_000;
/** Visitor markers are kept this long; the id rotates daily, so they are useless after a day plus the window. */
export const MARKER_TTL_MS = 2 * 86_400_000;
/** Most distinct keys a daily breakdown map holds; later new keys count as `other`. */
export const REFERRER_CAP = 25;
export const COUNTRY_CAP = 50;
/** Entries per breakdown in the analytics response (the rest are summed into `other`). */
export const BREAKDOWN_LIMIT = 10;

export const DIRECT = 'direct';
export const UNKNOWN = 'unknown';
export const OTHER = 'other';
/** Keys that never need a cap check. */
const FIXED_KEYS = new Set<string>([DIRECT, UNKNOWN, OTHER]);

/** Only for development and tests; production sets ANALYTICS_SALT. */
export const DEV_SALT = 'linkpost-dev-salt';

/** What the controller reads from the request. Raw values, never stored. */
export interface VisitRequest {
  /** Client IP (`req.ip`, which honours `trust proxy`). */
  ip: string;
  userAgent: string;
  /** The Referer header. */
  referer: string;
  /** Country from the header named by ANALYTICS_COUNTRY_HEADER, '' when unset or absent. */
  country: string;
}

/** A visit as counted: derived values only. */
export interface Visit {
  /** Salted hash of day, tree, IP and user agent. */
  visitorId: string;
  at: Date;
  /** UTC day of `at`. */
  day: string;
  device: DeviceType;
  /** Referrer host, `direct` or `other`. */
  referrer: string;
  /** ISO 3166-1 alpha-2 code or `unknown`. */
  country: string;
}

/**
 * Crawlers, link-preview fetchers, monitors, headless browsers and HTTP libraries.
 * `(?<!cu)bot` keeps Cubot phones; `\+https?://` catches the "+http://bot-info" convention.
 */
const BOT_UA = new RegExp(
  [
    '(?<!cu)bot',
    'crawl',
    'spider',
    'slurp',
    'scrape',
    'preview',
    'facebookexternalhit',
    'facebot',
    'embedly',
    'iframely',
    'whatsapp',
    'mastodon',
    'vkshare',
    'headless',
    'phantomjs',
    'lighthouse',
    'pagespeed',
    'google-inspectiontool',
    'apis-google',
    'mediapartners',
    'feedfetcher',
    'validator',
    'monitor',
    'uptime',
    'pingdom',
    'curl',
    'wget',
    'httpie',
    'http-client',
    'httpclient',
    'httpx',
    'http\\.rb',
    'okhttp',
    'axios',
    'undici',
    'node-fetch',
    'python-',
    'aiohttp',
    'libwww',
    'java/',
    'go-http',
    'postman',
    'insomnia',
    '\\+https?://',
  ].join('|'),
  'i',
);

/** True for empty user agents and known bots; their views and clicks are not counted. */
export function isBot(userAgent: string): boolean {
  return userAgent.trim() === '' || BOT_UA.test(userAgent);
}

/** Device class from the user agent. iPads that report as Macs count as desktop. */
export function deviceType(userAgent: string): DeviceType {
  if (/ipad|tablet|kindle|silk\/|playbook|android(?!.*mobi)/i.test(userAgent)) return 'tablet';
  if (/mobi|iphone|ipod|android|windows phone|blackberry|bb10|opera mini/i.test(userAgent)) return 'mobile';
  return 'desktop';
}

/** A host usable as a Firestore map key: lowercase letters, digits, dots and dashes, max 100. */
const SAFE_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

/** Referrer URL → host without `www.`; `direct` when empty, `other` when unusable. */
export function referrerHost(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) return DIRECT;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return OTHER;
  }
  // android-app://com.example.app/ is what Android apps send; the host is the package name.
  if (!['http:', 'https:', 'android-app:'].includes(url.protocol)) return OTHER;
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  return host.length <= 100 && SAFE_HOST.test(host) ? host : OTHER;
}

/** Two-letter country code, or `unknown` (also for Cloudflare's XX and T1). */
export function countryCode(raw: string | undefined): string {
  const code = raw?.trim().toUpperCase() ?? '';
  return /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'ZZ' ? code : UNKNOWN;
}

/** Salted SHA-256 of day, tree, IP and user agent; the day in it rotates the id daily. */
export function visitorId(salt: string, day: string, treeId: string, ip: string, userAgent: string): string {
  return createHash('sha256').update([salt, day, treeId, ip, userAgent].join('\n')).digest('hex').slice(0, 32);
}

/**
 * The visit to count, or null for bots. `referrer` (sent by the page) wins over the Referer header,
 * which for the page's own counter request names the page itself.
 */
export function toVisit(
  req: VisitRequest,
  treeId: string,
  salt: string,
  at: Date,
  referrer?: string,
): Visit | null {
  if (isBot(req.userAgent)) return null;
  const day = dayKey(at);
  return {
    visitorId: visitorId(salt, day, treeId, req.ip, req.userAgent),
    at,
    day,
    device: deviceType(req.userAgent),
    referrer: referrerHost(referrer ?? req.referer),
    country: countryCode(req.country),
  };
}

/** True when `last` is within the de-duplication window before `now`. */
export function isRepeat(last: Date | undefined, now: Date): boolean {
  return last !== undefined && now.getTime() - last.getTime() < DEDUPE_WINDOW_MS;
}

/** Whether `key` can only be stored after checking the map's size. */
export const needsCapCheck = (key: string) => !FIXED_KEYS.has(key);

/** `key`, or `other` when the map already holds `cap` other keys. */
export function capKey(map: Record<string, number> | undefined, key: string, cap: number): string {
  if (!needsCapCheck(key) || (map && key in map)) return key;
  const used = Object.keys(map ?? {}).filter(needsCapCheck).length;
  return used < cap ? key : OTHER;
}

export interface BreakdownEntry {
  key: string;
  count: number;
}

/** Sums daily maps; the `limit` biggest keys, most first (ties by key), with the rest in `other`. */
export function topEntries(maps: (Record<string, number> | undefined)[], limit = BREAKDOWN_LIMIT): BreakdownEntry[] {
  const sums = new Map<string, number>();
  for (const map of maps) {
    for (const [key, n] of Object.entries(map ?? {})) {
      if (typeof n === 'number' && n > 0) sums.set(key, (sums.get(key) ?? 0) + n);
    }
  }
  let other = sums.get(OTHER) ?? 0;
  sums.delete(OTHER);
  const sorted = [...sums].map(([key, count]) => ({ key, count }));
  sorted.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  for (const e of sorted.slice(limit)) other += e.count;
  const top = sorted.slice(0, limit);
  return other > 0 ? [...top, { key: OTHER, count: other }] : top;
}

/** ANALYTICS_SALT, or the dev default. */
export function analyticsSalt(env: NodeJS.ProcessEnv = process.env): string {
  return env.ANALYTICS_SALT?.trim() || DEV_SALT;
}
