import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { LINK_URL_OPTIONS, MAX_LINKS_PER_TREE } from '../tree/tree.constants';
import { LINK_TYPES, type LinkType } from './link.types';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Bounds in UTC, inside Firestore's Timestamp range (years 1–9999), so a valid time never fails to store. */
const SCHEDULE_MIN = Date.parse('1000-01-01T00:00:00.000Z');
const SCHEDULE_MAX = Date.parse('9999-12-31T23:59:59.999Z');

/**
 * An ISO 8601 date-time with an explicit zone (`Z` or `±hh:mm`) that falls in years 1000–9999 in UTC
 * (`9999-12-31T23:00:00-05:00` is year 10000 in UTC and is rejected). `@IsOptional` lets null through,
 * which means "no start/end" (on update: clear it).
 */
const ScheduleTime = () =>
  applyDecorators(
    IsOptional(),
    IsISO8601({ strict: true, strictSeparator: true }),
    Matches(/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/, {
      message: '$property must be a date-time with a time zone, e.g. 2026-07-01T09:00:00Z',
    }),
    ValidateBy({
      name: 'scheduleTimeInRange',
      validator: {
        validate: (value: unknown) => {
          const t = typeof value === 'string' ? Date.parse(value) : NaN;
          return t >= SCHEDULE_MIN && t <= SCHEDULE_MAX;
        },
        defaultMessage: () => '$property must be between the years 1000 and 9999 (UTC)',
      },
    }),
  );

export class CreateLinkDto {
  /** Defaults to 'link'. Fixed once created. */
  @IsOptional()
  @IsIn(LINK_TYPES)
  type?: LinkType;

  /** Required, except for dividers, which have none (sending one is a 400 from the service). */
  @ValidateIf((o: CreateLinkDto) => o.type !== 'divider' || o.title !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  title?: string;

  /**
   * Full http(s) URL. Required for types 'link' and 'embed' (a YouTube, Spotify or SoundCloud link);
   * headers and dividers have none.
   */
  @ValidateIf(
    (o: CreateLinkDto) => ['link', 'embed'].includes(o.type ?? 'link') || o.url !== undefined,
  )
  @Transform(trim)
  @IsUrl(LINK_URL_OPTIONS)
  @MaxLength(2048)
  url?: string;

  /** Highlighted button. Defaults to false; only type 'link' can be featured. */
  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  /** Defaults to true. */
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  /** Shown on the public page from this time on. */
  @ScheduleTime()
  startsAt?: string | null;

  /** Hidden from this time on; must be after `startsAt`. May be in the past. */
  @ScheduleTime()
  endsAt?: string | null;
}

export class UpdateLinkDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsUrl(LINK_URL_OPTIONS)
  @MaxLength(2048)
  url?: string;

  /** Only type 'link' can be featured. */
  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  /** null clears the start. */
  @ScheduleTime()
  startsAt?: string | null;

  /** null clears the end. The stored link merged with this patch must still have end > start. */
  @ScheduleTime()
  endsAt?: string | null;
}

export class ReorderLinksDto {
  /** Every link id of the tree, in the new order. */
  @IsArray()
  @ArrayMaxSize(MAX_LINKS_PER_TREE)
  @ArrayUnique()
  @IsString({ each: true })
  ids: string[];
}
