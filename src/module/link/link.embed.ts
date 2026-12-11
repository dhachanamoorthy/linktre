import { BadRequestException } from '@nestjs/common';
import { coded } from '../../common/errors';

export const EMBED_PROVIDERS = ['youtube', 'spotify', 'soundcloud'] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

export interface ParsedEmbed {
  provider: EmbedProvider;
  /** Canonical page URL rebuilt from the parsed ids (never the pasted string): the fallback link target. */
  url: string;
  /** The iframe `src`. Built here from validated parts only. */
  embedUrl: string;
}

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const YT_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_LIST_ID = /^[A-Za-z0-9_-]{10,64}$/;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_KINDS = new Set(['track', 'album', 'playlist']);
const SC_SLUG = /^[A-Za-z0-9_-]{1,100}$/;
/** Second path segments on a profile that are listings, not a track. */
const SC_NOT_TRACKS = new Set([
  'tracks',
  'albums',
  'sets',
  'reposts',
  'likes',
  'popular-tracks',
  'following',
  'followers',
  'comments',
  'spotlight',
]);
/** First segments that are site pages, not users. */
const SC_NOT_USERS = new Set([
  'discover',
  'stream',
  'you',
  'upload',
  'search',
  'charts',
  'settings',
  'pages',
  'terms-of-use',
  'imprint',
  'jobs',
  'people',
  'notifications',
  'messages',
  'feed',
  'tags',
  'popular',
  'mobile',
  'creators',
  'artists',
]);

export const EMBED_UNSUPPORTED_MESSAGE =
  'Only YouTube videos and playlists, Spotify tracks, albums and playlists, and SoundCloud tracks and playlists can be embedded';

const unsupported = () =>
  new BadRequestException(coded('EMBED_UNSUPPORTED', EMBED_UNSUPPORTED_MESSAGE));

function youtube(u: URL, host: string, segs: string[]): ParsedEmbed | null {
  let video: string | undefined;
  let list: string | undefined;
  if (host === 'youtu.be') {
    if (segs.length === 1) video = segs[0];
  } else if (YT_HOSTS.has(host)) {
    if (segs.length === 1 && segs[0] === 'watch') video = u.searchParams.get('v') ?? undefined;
    else if (segs.length === 2 && ['shorts', 'embed', 'live', 'v'].includes(segs[0]))
      video = segs[1];
    else if (segs.length === 1 && segs[0] === 'playlist')
      list = u.searchParams.get('list') ?? undefined;
  } else {
    return null;
  }
  if (video !== undefined) {
    if (!YT_VIDEO_ID.test(video)) return null;
    return {
      provider: 'youtube',
      url: `https://www.youtube.com/watch?v=${video}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${video}`,
    };
  }
  if (list !== undefined && YT_LIST_ID.test(list)) {
    return {
      provider: 'youtube',
      url: `https://www.youtube.com/playlist?list=${list}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?list=${list}`,
    };
  }
  return null;
}

function spotify(segs: string[]): ParsedEmbed | null {
  // open.spotify.com/intl-de/track/<id> carries a locale prefix.
  const rest = segs[0]?.startsWith('intl-') ? segs.slice(1) : segs;
  if (rest.length !== 2 || !SPOTIFY_KINDS.has(rest[0]) || !SPOTIFY_ID.test(rest[1])) return null;
  const [kind, id] = rest;
  return {
    provider: 'spotify',
    url: `https://open.spotify.com/${kind}/${id}`,
    embedUrl: `https://open.spotify.com/embed/${kind}/${id}`,
  };
}

function soundcloud(segs: string[]): ParsedEmbed | null {
  if (!segs.every((s) => SC_SLUG.test(s)) || SC_NOT_USERS.has(segs[0])) return null;
  const isTrack = segs.length === 2 && !SC_NOT_TRACKS.has(segs[1]);
  const isSet = segs.length === 3 && segs[1] === 'sets';
  if (!isTrack && !isSet) return null;
  const url = `https://soundcloud.com/${segs.join('/')}`;
  return {
    provider: 'soundcloud',
    url,
    embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}`,
  };
}

/**
 * Parses a pasted YouTube, Spotify or SoundCloud link (video, track, album or playlist) into a canonical
 * page URL and an iframe URL. Returns null for any other host, kind or shape. The result is rebuilt from
 * the validated id/slug parts, so no part of the raw input other than those reaches the stored URLs.
 */
export function parseEmbed(raw: string): ParsedEmbed | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.port)
    return null;
  const host = u.hostname.toLowerCase();
  const segs = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host.endsWith('youtube.com')) return youtube(u, host, segs);
  if (host === 'open.spotify.com') return spotify(segs);
  if (host === 'soundcloud.com' || host === 'www.soundcloud.com' || host === 'm.soundcloud.com')
    return soundcloud(segs);
  return null;
}

/** `parseEmbed`, or a 400 `EMBED_UNSUPPORTED`. */
export function requireEmbed(raw: string): ParsedEmbed {
  const parsed = parseEmbed(raw);
  if (!parsed) throw unsupported();
  return parsed;
}
