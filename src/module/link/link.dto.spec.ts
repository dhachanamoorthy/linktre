import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateLinkDto, UpdateLinkDto } from './link.dto';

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

describe('link types on create', () => {
  const failing = async (body: object) =>
    (await validate(plainToInstance(CreateLinkDto, body))).map((e) => e.property).sort();

  it.each([
    [{ title: 'Site', url: 'https://example.com' }],
    [{ type: 'link', title: 'Site', url: 'https://example.com', featured: true }],
    [{ type: 'header', title: 'Shop' }],
    [{ type: 'divider' }],
  ])('accepts %j', async (body) => {
    await expect(failing(body)).resolves.toEqual([]);
  });

  it.each([
    [{ title: 'Site' }, ['url']], // url required for links
    [{ type: 'link', url: 'https://example.com' }, ['title']],
    [{ type: 'header' }, ['title']],
    [{ type: 'header', title: '  ' }, ['title']],
    [{ type: 'header', title: 'H', url: 'javascript:alert(1)' }, ['url']], // still validated when sent
    [{ type: 'button', title: 'x', url: 'https://example.com' }, ['type']],
    [{ title: 'Site', url: 'https://example.com', featured: 'yes' }, ['featured']],
  ])('rejects %j', async (body, props) => {
    await expect(failing(body)).resolves.toEqual(props);
  });
});
