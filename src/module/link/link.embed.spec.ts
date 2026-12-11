import { parseEmbed, requireEmbed } from './link.embed';

const YT = 'dQw4w9WgXcQ';
const SP = '4uLU6hMCjMI75M1A2tKUQC';

describe('parseEmbed', () => {
  describe('YouTube', () => {
    const video = {
      provider: 'youtube',
      url: `https://www.youtube.com/watch?v=${YT}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${YT}`,
    };
    it.each([
      `https://www.youtube.com/watch?v=${YT}&t=42s&list=junk`,
      `http://youtube.com/watch?v=${YT}`,
      `https://m.youtube.com/watch?v=${YT}`,
      `https://music.youtube.com/watch?v=${YT}`,
      `https://youtu.be/${YT}?si=abc`,
      `https://www.youtube.com/shorts/${YT}`,
      `https://www.youtube.com/embed/${YT}`,
      `https://www.youtube.com/live/${YT}`,
      `  https://youtu.be/${YT}  `,
    ])('accepts the video %s', (raw) => {
      expect(parseEmbed(raw)).toEqual(video);
    });

    it('accepts a playlist', () => {
      expect(
        parseEmbed('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'),
      ).toEqual({
        provider: 'youtube',
        url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
        embedUrl:
          'https://www.youtube-nocookie.com/embed/videoseries?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
      });
    });

    it.each([
      'https://www.youtube.com/@channel',
      'https://www.youtube.com/channel/UCabc',
      'https://www.youtube.com/watch',
      'https://www.youtube.com/watch?v=short',
      `https://www.youtube.com/watch?v=${YT}x`,
      'https://www.youtube.com/playlist?list=x',
      'https://youtu.be/',
      `https://evilyoutube.com/watch?v=${YT}`,
      `https://youtube.com.evil.example/watch?v=${YT}`,
      `https://www.youtube.com:8443/watch?v=${YT}`,
      `https://user:pw@www.youtube.com/watch?v=${YT}`,
    ])('rejects %s', (raw) => {
      expect(parseEmbed(raw)).toBeNull();
    });
  });

  describe('Spotify', () => {
    it.each(['track', 'album', 'playlist'])(
      'accepts a %s, with locale prefix and query',
      (kind) => {
        const expected = {
          provider: 'spotify',
          url: `https://open.spotify.com/${kind}/${SP}`,
          embedUrl: `https://open.spotify.com/embed/${kind}/${SP}`,
        };
        expect(parseEmbed(`https://open.spotify.com/${kind}/${SP}?si=abc`)).toEqual(expected);
        expect(parseEmbed(`https://open.spotify.com/intl-de/${kind}/${SP}`)).toEqual(expected);
      },
    );

    it.each([
      `https://open.spotify.com/artist/${SP}`,
      `https://open.spotify.com/episode/${SP}`,
      `https://open.spotify.com/user/someone`,
      `https://open.spotify.com/track/short`,
      `https://open.spotify.com/track/${SP}/extra`,
      `https://spotify.com/track/${SP}`,
      `https://open.spotify.com.evil.example/track/${SP}`,
    ])('rejects %s', (raw) => {
      expect(parseEmbed(raw)).toBeNull();
    });
  });

  describe('SoundCloud', () => {
    it('accepts a track and a set, building the player URL from the canonical page URL', () => {
      expect(parseEmbed('https://soundcloud.com/some-artist/my_track?utm_source=x')).toEqual({
        provider: 'soundcloud',
        url: 'https://soundcloud.com/some-artist/my_track',
        embedUrl:
          'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fsome-artist%2Fmy_track',
      });
      expect(parseEmbed('https://m.soundcloud.com/some-artist/sets/best-of')).toEqual({
        provider: 'soundcloud',
        url: 'https://soundcloud.com/some-artist/sets/best-of',
        embedUrl:
          'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fsome-artist%2Fsets%2Fbest-of',
      });
    });

    it.each([
      'https://soundcloud.com/some-artist',
      'https://soundcloud.com/some-artist/tracks',
      'https://soundcloud.com/some-artist/sets',
      'https://soundcloud.com/some-artist/likes',
      'https://soundcloud.com/discover/sets/x',
      'https://soundcloud.com/artist/track/s-SECRET',
      'https://on.soundcloud.com/abc123',
      'https://soundcloud.com/artist/tr%22ack',
      'https://soundcloud.com/a/b/c/d',
    ])('rejects %s', (raw) => {
      expect(parseEmbed(raw)).toBeNull();
    });
  });

  it.each([
    '',
    'not a url',
    'javascript:alert(1)',
    'ftp://youtu.be/dQw4w9WgXcQ',
    'https://vimeo.com/123456',
    'https://example.com/watch?v=dQw4w9WgXcQ',
  ])('rejects other input %j', (raw) => {
    expect(parseEmbed(raw)).toBeNull();
  });

  it('requireEmbed throws a coded 400', () => {
    expect(() => requireEmbed('https://vimeo.com/1')).toThrow(
      expect.objectContaining({
        status: 400,
        response: expect.objectContaining({ code: 'EMBED_UNSUPPORTED' }),
      }),
    );
  });
});
