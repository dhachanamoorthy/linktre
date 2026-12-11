import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsHexColor,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  BUTTON_STYLES,
  type ButtonStyle,
  FONT_FAMILIES,
  type FontFamily,
  IMAGE_URL_OPTIONS,
  LINK_URL_OPTIONS,
  THEME_PRESETS,
  type ThemePreset,
  TREE_NAME_PATTERN,
  TREE_NAME_RULE,
  WHATSAPP_PATTERN,
} from './tree.constants';

const normaliseName = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Empty strings clear an optional URL. */
const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class ThemeDto {
  @IsIn(THEME_PRESETS)
  preset: ThemePreset;

  @IsIn(BUTTON_STYLES)
  buttonStyle: ButtonStyle;

  @IsIn(FONT_FAMILIES)
  fontFamily: FontFamily;

  /** `#rrggbb` or null for the preset colour. */
  @IsOptional()
  @IsHexColor()
  accent?: string | null;

  /** `#rrggbb` or null for the preset background. */
  @IsOptional()
  @IsHexColor()
  background?: string | null;
}

/**
 * Spaces, dots, dashes and brackets are dropped and a missing `+` is added, so `+1 (555) 555-0100` and
 * `15555550100` both become `+15555550100`. Empty clears it.
 */
const normaliseWhatsapp = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const digits = value.replace(/[\s().-]/g, '');
  if (!digits) return undefined;
  return digits.startsWith('+') ? digits : `+${digits}`;
};

/**
 * Each value is a full http(s) URL, except `email` (an address) and `whatsapp` (a phone number in
 * international format); omit a key (or send "") to remove it.
 */
export class SocialsDto {
  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  instagram?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  youtube?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  x?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  facebook?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  linkedin?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  github?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  tiktok?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  website?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  threads?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  twitch?: string;

  @IsOptional() @Transform(emptyToUndefined) @IsUrl(LINK_URL_OPTIONS) @MaxLength(300)
  spotify?: string;

  /** Phone number in international format, e.g. `+15555550100`; stored as `+<digits>`. */
  @IsOptional()
  @Transform(normaliseWhatsapp)
  @IsString()
  @Matches(WHATSAPP_PATTERN, { message: 'whatsapp must be a phone number in international format, e.g. +15555550100' })
  whatsapp?: string;

  /** Email address, shown as a mailto: link. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value))
  @IsEmail()
  @MaxLength(254)
  email?: string;
}

export class CreateTreeDto {
  /** Public name, lowercased: `<site>/<name>`. */
  @Transform(normaliseName)
  @IsString()
  @Matches(TREE_NAME_PATTERN, { message: `name must be ${TREE_NAME_RULE}` })
  name: string;

  /** Heading on the public page; defaults to the name. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  title?: string;
}

/** All fields optional. `socials` and `theme` replace the stored objects as a whole. */
export class UpdateTreeDto {
  @IsOptional()
  @Transform(normaliseName)
  @IsString()
  @Matches(TREE_NAME_PATTERN, { message: `name must be ${TREE_NAME_RULE}` })
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  bio?: string;

  /** Image URL, or null to remove the avatar. */
  @IsOptional()
  @IsUrl(IMAGE_URL_OPTIONS)
  @MaxLength(2048)
  avatarUrl?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => SocialsDto)
  socials?: SocialsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ThemeDto)
  theme?: ThemeDto;

  /** true keeps the public page out of search engines and the sitemap. */
  @IsOptional()
  @IsBoolean()
  hideFromSearch?: boolean;
}
