import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateLinkDto } from './link.dto';

/** Property names that fail validation for `{ startsAt }`. */
const errorsFor = async (startsAt: unknown) =>
  (await validate(plainToInstance(UpdateLinkDto, { startsAt }))).map((e) => e.property);

describe('link schedule times', () => {
  it.each([
    null, // clears the field
    '2026-07-01T09:00:00Z',
    '2026-07-01T09:00:30.500+05:30',
    '1000-01-01T00:00:00Z',
    '9999-12-31T23:59:59.999Z',
    '9999-12-31T23:00:00+05:00', // still 9999 in UTC
  ])('accepts %j', async (value) => {
    await expect(errorsFor(value)).resolves.toEqual([]);
  });

  it.each([
    'tomorrow',
    '2026-07-01', // no time
    '2026-07-01T09:00:00', // no zone
    12345,
    '0000-01-01T00:00:00Z',
    '0999-12-31T23:59:59Z',
    '1000-01-01T00:00:00+01:00', // 999 in UTC
    '9999-12-31T23:00:00-05:00', // 10000 in UTC: Firestore Timestamps can't hold it
  ])('rejects %j', async (value) => {
    await expect(errorsFor(value)).resolves.toEqual(['startsAt']);
  });
});
