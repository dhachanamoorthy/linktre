import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SocialsDto } from './tree.dto';

const check = async (body: object) => {
  const dto = plainToInstance(SocialsDto, body);
  return { dto, errors: (await validate(dto)).map((e) => e.property) };
};

describe('SocialsDto', () => {
  it('accepts URLs for the new networks', async () => {
    const { errors } = await check({
      threads: 'https://threads.net/@me',
      twitch: 'https://twitch.tv/me',
      spotify: 'https://open.spotify.com/artist/1',
    });
    expect(errors).toEqual([]);
  });

  it.each([
    ['+15555550100', '+15555550100'],
    ['+1 (555) 555-0100', '+15555550100'],
    ['44 20.7946.0000', '+442079460000'],
  ])('normalises the WhatsApp number %j', async (input, stored) => {
    const { dto, errors } = await check({ whatsapp: input });
    expect(errors).toEqual([]);
    expect(dto.whatsapp).toBe(stored);
  });

  it.each(['https://wa.me/15555550100', '+0123456789', '12345', 'call me', '+1234567890123456'])(
    'rejects the WhatsApp value %j',
    async (whatsapp) => {
      expect((await check({ whatsapp })).errors).toEqual(['whatsapp']);
    },
  );

  it('trims an email and rejects non-addresses', async () => {
    const ok = await check({ email: '  me@example.com ' });
    expect(ok.errors).toEqual([]);
    expect(ok.dto.email).toBe('me@example.com');
    expect((await check({ email: 'mailto:me@example.com' })).errors).toEqual(['email']);
    expect((await check({ email: 'not-an-email' })).errors).toEqual(['email']);
  });

  it('treats empty values as removed', async () => {
    const { dto, errors } = await check({ email: '', whatsapp: ' ', threads: '' });
    expect(errors).toEqual([]);
    expect(dto).toMatchObject({ email: undefined, whatsapp: undefined, threads: undefined });
  });
});
