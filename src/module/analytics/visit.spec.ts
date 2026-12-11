import {
  analyticsSalt,
  capKey,
  countryCode,
  DEDUPE_WINDOW_MS,
  DEV_SALT,
  deviceType,
  isBot,
  isRepeat,
  referrerHost,
  topEntries,
  toVisit,
  visitorId,
  VisitRequest,
} from './visit';

const UA = {
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  androidPhone:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  cubot: 'Mozilla/5.0 (Linux; Android 9; CUBOT_X19) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
  instagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101',
};

describe('isBot', () => {
  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'],
    ['Bingbot', 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'],
    ['Facebook preview', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'],
    ['Twitter', 'Twitterbot/1.0'],
    ['Slack', 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'],
    ['WhatsApp', 'WhatsApp/2.23.20.0'],
    ['Discord', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'],
    ['Telegram', 'TelegramBot (like TwitterBot)'],
    ['Headless Chrome', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36'],
    ['Lighthouse', 'Mozilla/5.0 (Linux; Android 11) Chrome/120 Mobile Safari/537.36 Chrome-Lighthouse'],
    ['curl', 'curl/8.4.0'],
    ['Python', 'python-requests/2.31.0'],
    ['Go', 'Go-http-client/1.1'],
    ['axios', 'axios/1.6.0'],
    ['Mastodon', 'http.rb/5.1.1 (Mastodon/4.2.0; +https://mastodon.social/)'],
    ['GPTBot', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)'],
  ])('flags %s', (_label, ua) => expect(isBot(ua)).toBe(true));

  it.each(Object.entries(UA))('lets %s through', (_label, ua) => expect(isBot(ua)).toBe(false));
});

describe('deviceType', () => {
  it.each([
    [UA.chrome, 'desktop'],
    [UA.mac, 'desktop'],
    [UA.iphone, 'mobile'],
    [UA.androidPhone, 'mobile'],
    [UA.instagram, 'mobile'],
    [UA.ipad, 'tablet'],
    [UA.androidTablet, 'tablet'],
  ])('%s → %s', (ua, device) => expect(deviceType(ua)).toBe(device));
});

describe('referrerHost', () => {
  it.each([
    [undefined, 'direct'],
    ['', 'direct'],
    ['   ', 'direct'],
    ['https://www.google.com/', 'google.com'],
    ['https://L.Instagram.com/?u=https%3A%2F%2Fx', 'l.instagram.com'],
    ['http://t.co/abc', 't.co'],
    ['https://example.com:8443/path?q=secret', 'example.com'],
    ['https://example.com./', 'example.com'],
    ['android-app://com.google.android.gm/', 'com.google.android.gm'],
    ['https://bücher.example/', 'xn--bcher-kva.example'],
    ['not a url', 'other'],
    ['javascript:alert(1)', 'other'],
    ['file:///etc/passwd', 'other'],
    ['https://[::1]/', 'other'],
    ['https://192.168.0.1/', '192.168.0.1'],
    [`https://${'a'.repeat(60)}.${'b'.repeat(60)}.com/`, 'other'],
  ])('%s → %s', (raw, host) => expect(referrerHost(raw)).toBe(host));

  it('never returns a key Firestore would treat specially', () => {
    for (const raw of ['https://__name__/', 'https://a`b.com/', 'https://a/b.c/', 'https://x.y/#__z__']) {
      expect(referrerHost(raw)).toMatch(/^(other|[a-z0-9.-]+)$/);
    }
  });
});

describe('countryCode', () => {
  it.each([
    ['US', 'US'],
    [' de ', 'DE'],
    ['XX', 'unknown'],
    ['T1', 'unknown'],
    ['', 'unknown'],
    [undefined, 'unknown'],
    ['USA', 'unknown'],
    ['__', 'unknown'],
  ])('%s → %s', (raw, code) => expect(countryCode(raw)).toBe(code));
});

describe('visitor ids and visits', () => {
  const req: VisitRequest = { ip: '203.0.113.7', userAgent: UA.chrome, referer: '', country: 'IN' };
  const at = new Date('2026-06-15T12:00:00Z');

  it('is a stable 32-hex hash that changes with salt, day, tree, IP and user agent', () => {
    const id = visitorId('s', '2026-06-15', 't1', '1.2.3.4', 'ua');
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(visitorId('s', '2026-06-15', 't1', '1.2.3.4', 'ua')).toBe(id);
    for (const other of [
      visitorId('s2', '2026-06-15', 't1', '1.2.3.4', 'ua'),
      visitorId('s', '2026-06-16', 't1', '1.2.3.4', 'ua'),
      visitorId('s', '2026-06-15', 't2', '1.2.3.4', 'ua'),
      visitorId('s', '2026-06-15', 't1', '1.2.3.5', 'ua'),
      visitorId('s', '2026-06-15', 't1', '1.2.3.4', 'ua2'),
    ]) {
      expect(other).not.toBe(id);
    }
  });

  it('builds a visit with derived values only; null for bots', () => {
    const visit = toVisit({ ...req, referer: 'https://www.youtube.com/watch?v=1' }, 't1', 'salt', at);
    expect(visit).toEqual({
      visitorId: visitorId('salt', '2026-06-15', 't1', req.ip, UA.chrome),
      at,
      day: '2026-06-15',
      device: 'desktop',
      referrer: 'youtube.com',
      country: 'IN',
    });
    expect(JSON.stringify(visit)).not.toContain(req.ip);
    expect(toVisit({ ...req, userAgent: 'curl/8' }, 't1', 'salt', at)).toBeNull();
  });

  it("prefers the page's referrer over the Referer header, even when it is empty", () => {
    const withHeader = { ...req, referer: 'https://linkpost.example/alice' };
    expect(toVisit(withHeader, 't1', 's', at, 'https://news.ycombinator.com/')?.referrer).toBe('news.ycombinator.com');
    expect(toVisit(withHeader, 't1', 's', at, '')?.referrer).toBe('direct');
    expect(toVisit(withHeader, 't1', 's', at)?.referrer).toBe('linkpost.example');
  });

  it('reads the salt from ANALYTICS_SALT, with a dev default', () => {
    expect(analyticsSalt({ ANALYTICS_SALT: ' prod ' })).toBe('prod');
    expect(analyticsSalt({ ANALYTICS_SALT: '' })).toBe(DEV_SALT);
    expect(analyticsSalt({})).toBe(DEV_SALT);
  });
});

describe('isRepeat', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  it('is true only inside the window', () => {
    expect(isRepeat(undefined, now)).toBe(false);
    expect(isRepeat(new Date(now.getTime() - 1000), now)).toBe(true);
    expect(isRepeat(new Date(now.getTime() - DEDUPE_WINDOW_MS + 1), now)).toBe(true);
    expect(isRepeat(new Date(now.getTime() - DEDUPE_WINDOW_MS), now)).toBe(false);
  });
});

describe('capKey', () => {
  it('keeps known and fixed keys, and sends new keys to other once the map is full', () => {
    const full = { 'a.com': 1, 'b.com': 2, direct: 5, other: 1 };
    expect(capKey(full, 'a.com', 2)).toBe('a.com');
    expect(capKey(full, 'c.com', 2)).toBe('other');
    expect(capKey(full, 'direct', 2)).toBe('direct');
    expect(capKey(full, 'unknown', 0)).toBe('unknown');
    expect(capKey(full, 'c.com', 3)).toBe('c.com');
    expect(capKey(undefined, 'c.com', 1)).toBe('c.com');
  });
});

describe('topEntries', () => {
  it('sums days, sorts by count then key, and folds the tail into other', () => {
    const res = topEntries(
      [{ 'a.com': 3, direct: 1, other: 1 }, undefined, { 'b.com': 3, 'c.com': 2, direct: 4 }, {}],
      3,
    );
    expect(res).toEqual([
      { key: 'direct', count: 5 },
      { key: 'a.com', count: 3 },
      { key: 'b.com', count: 3 },
      { key: 'other', count: 3 },
    ]);
  });

  it('is empty for no data (old daily docs) and ignores junk values', () => {
    expect(topEntries([undefined, {}])).toEqual([]);
    expect(topEntries([{ a: 0, b: -1, c: 'x' as unknown as number }])).toEqual([]);
  });
});
