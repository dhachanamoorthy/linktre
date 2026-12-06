import { dayKey, lastDays } from './time';

describe('time helpers', () => {
  it('dayKey is the UTC date', () => {
    expect(dayKey(new Date('2026-03-01T23:30:00-05:00'))).toBe('2026-03-02');
  });

  it('lastDays spans month ends, oldest first', () => {
    expect(lastDays(3, new Date('2026-03-01T12:00:00Z'))).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
    ]);
  });
});
