import { BadRequestException } from '@nestjs/common';
import { assertValidSchedule, isLive } from './link.schedule';

const NOW = new Date('2026-06-15T12:00:00.000Z');
const BEFORE = '2026-06-15T11:00:00.000Z';
const AFTER = '2026-06-15T13:00:00.000Z';

describe('isLive', () => {
  const live = (enabled: boolean, startsAt: string | null, endsAt: string | null) =>
    isLive({ enabled, startsAt, endsAt }, NOW);

  it('is live when enabled with no schedule', () => {
    expect(live(true, null, null)).toBe(true);
  });

  it('is never live when disabled, whatever the schedule', () => {
    expect(live(false, null, null)).toBe(false);
    expect(live(false, BEFORE, AFTER)).toBe(false);
  });

  it('waits for the start time, inclusive', () => {
    expect(live(true, AFTER, null)).toBe(false);
    expect(live(true, BEFORE, null)).toBe(true);
    expect(live(true, NOW.toISOString(), null)).toBe(true);
  });

  it('stops at the end time, exclusive', () => {
    expect(live(true, null, AFTER)).toBe(true);
    expect(live(true, null, BEFORE)).toBe(false);
    expect(live(true, null, NOW.toISOString())).toBe(false);
  });

  it('is live only inside a full window', () => {
    expect(live(true, BEFORE, AFTER)).toBe(true);
    expect(live(true, AFTER, '2026-06-15T14:00:00.000Z')).toBe(false);
    expect(live(true, '2026-06-15T09:00:00.000Z', BEFORE)).toBe(false);
  });

  it('treats missing fields (old documents) as no schedule', () => {
    expect(isLive({ enabled: true } as never, NOW)).toBe(true);
  });
});

describe('assertValidSchedule', () => {
  it('accepts open-ended, empty and ordered schedules, including ones already over', () => {
    expect(() => assertValidSchedule(null, null)).not.toThrow();
    expect(() => assertValidSchedule(BEFORE, null)).not.toThrow();
    expect(() => assertValidSchedule(null, BEFORE)).not.toThrow();
    expect(() => assertValidSchedule(BEFORE, AFTER)).not.toThrow();
  });

  it.each([
    [AFTER, BEFORE],
    [BEFORE, BEFORE],
  ])('rejects starts %s, ends %s with INVALID_SCHEDULE', (startsAt, endsAt) => {
    let error: unknown;
    try {
      assertValidSchedule(startsAt, endsAt);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({ code: 'INVALID_SCHEDULE' });
  });
});
