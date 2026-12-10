import { BadRequestException } from '@nestjs/common';
import { coded } from '../../common/errors';
import type { Link } from './link.types';

/**
 * Whether visitors see the link at `now`: enabled, started (`startsAt <= now`) and not yet ended
 * (`now < endsAt`). Missing or null times are open-ended. The public page and the click redirect both
 * use this, so they always agree. Mirrored by `linktre-app/src/lib/schedule.ts`.
 */
export function isLive(link: Pick<Link, 'enabled' | 'startsAt' | 'endsAt'>, now: Date): boolean {
  if (!link.enabled) return false;
  const t = now.getTime();
  if (link.startsAt && t < Date.parse(link.startsAt)) return false;
  if (link.endsAt && t >= Date.parse(link.endsAt)) return false;
  return true;
}

/** Throws INVALID_SCHEDULE unless `endsAt` is strictly after `startsAt`. An end in the past is fine. */
export function assertValidSchedule(startsAt: string | null, endsAt: string | null): void {
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    throw new BadRequestException(coded('INVALID_SCHEDULE', 'The end time must be after the start time'));
  }
}
