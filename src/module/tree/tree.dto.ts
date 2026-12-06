import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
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

/** Each value is a full http(s) URL; omit a key (or send "") to remove it. */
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
