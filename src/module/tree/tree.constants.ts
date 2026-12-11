/**
 * Theme ids and limits. The ids are part of the API contract: the dashboard and the
 * public page map them to styles in their copy of `theme/presets.json`.
 */
export const THEME_PRESETS = ['classic', 'midnight', 'sunset', 'forest', 'ocean', 'mono'] as const;
export const BUTTON_STYLES = ['rounded', 'pill', 'square', 'outline'] as const;
export const FONT_FAMILIES = ['inter', 'montserrat', 'serif', 'mono'] as const;
export const SOCIAL_KEYS = [
  'instagram',
  'youtube',
  'x',
  'facebook',
  'linkedin',
  'github',
  'tiktok',
  'website',
  'threads',
  'twitch',
  'spotify',
  'whatsapp',
  'email',
] as const;

export type ThemePreset = (typeof THEME_PRESETS)[number];
export type ButtonStyle = (typeof BUTTON_STYLES)[number];
export type FontFamily = (typeof FONT_FAMILIES)[number];
export type SocialKey = (typeof SOCIAL_KEYS)[number];

export interface Theme {
  preset: ThemePreset;
  buttonStyle: ButtonStyle;
  fontFamily: FontFamily;
  /** Overrides the preset's button colour, `#rrggbb`. */
  accent: string | null;
  /** Overrides the preset's page background, `#rrggbb`. */
  background: string | null;
}

/**
 * Values are full http(s) URLs, except `email` (an address, shown as `mailto:`) and `whatsapp` (a phone
 * number in international format, stored as `+<digits>` and shown as `https://wa.me/<digits>`).
 */
export type Socials = Partial<Record<SocialKey, string>>;

/** WhatsApp number after normalising: `+`, then 7-15 digits (E.164), no leading zero. */
export const WHATSAPP_PATTERN = /^\+[1-9]\d{6,14}$/;

export const DEFAULT_THEME: Theme = {
  preset: 'classic',
  buttonStyle: 'rounded',
  fontFamily: 'inter',
  accent: null,
  background: null,
};

/** Tree names are lowercase and used in public URLs: `<site>/<name>`. */
export const TREE_NAME_PATTERN = /^[a-z0-9_-]{3,30}$/;
export const TREE_NAME_RULE = '3-30 characters: lowercase letters, digits, _ or -';

/** Names that would clash with routes on the public site or look official. */
export const RESERVED_TREE_NAMES = new Set([
  'about',
  'admin',
  'api',
  'app',
  'dashboard',
  'help',
  'home',
  'linktre',
  'linkpost',
  'login',
  'logout',
  'privacy',
  'profile',
  'public',
  'settings',
  'signup',
  'static',
  'support',
  'terms',
  'trees',
  'www',
]);

export const MAX_TREES_PER_USER = 10;
export const MAX_LINKS_PER_TREE = 100;

/** class-validator `@IsUrl` options for links and social profiles. */
export const LINK_URL_OPTIONS = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: true,
};

/** Same, but also allows hosts without a TLD (Firebase Storage emulator URLs) for images. */
export const IMAGE_URL_OPTIONS = { ...LINK_URL_OPTIONS, require_tld: false };
