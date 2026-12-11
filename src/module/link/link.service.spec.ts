import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TreeService } from '../tree/tree.service';
import { LinkDaoService } from './link.dao.service';
import { LinkService } from './link.service';
import { Link } from './link.types';

const link = (id: string, position: number): Link => ({
  id,
  type: 'link',
  title: id,
  url: `https://example.com/${id}`,
  embedUrl: null,
  featured: false,
  enabled: true,
  position,
  clicks: 0,
  startsAt: null,
  endsAt: null,
  createdAt: null,
  updatedAt: null,
});

describe('LinkService', () => {
  let trees: { getOwned: jest.Mock };
  let dao: jest.Mocked<
    Pick<LinkDaoService, 'list' | 'findById' | 'create' | 'update' | 'delete' | 'reorder'>
  >;
  let service: LinkService;

  beforeEach(() => {
    trees = { getOwned: jest.fn().mockResolvedValue({ id: 't1' }) };
    dao = {
      list: jest.fn().mockResolvedValue([link('a', 0), link('b', 1), link('c', 2)]),
      findById: jest.fn().mockResolvedValue(link('a', 0)),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      reorder: jest.fn(),
    };
    service = new LinkService(trees as unknown as TreeService, dao as unknown as LinkDaoService);
  });

  it('checks ownership before any change', async () => {
    trees.getOwned.mockRejectedValue(new ForbiddenException());
    await expect(service.delete('bob', 't1', 'a')).rejects.toBeInstanceOf(ForbiddenException);
    expect(dao.delete).not.toHaveBeenCalled();
  });

  it('creates links enabled by default', async () => {
    await service.create('alice', 't1', { title: 'Site', url: 'https://example.com' });
    expect(dao.create).toHaveBeenCalledWith('t1', {
      type: 'link',
      title: 'Site',
      url: 'https://example.com',
      embedUrl: null,
      featured: false,
      enabled: true,
      startsAt: null,
      endsAt: null,
    });
  });

  it('only sends the fields that changed', async () => {
    await service.update('alice', 't1', 'a', { enabled: false });
    expect(dao.update).toHaveBeenCalledWith('t1', 'a', { enabled: false });
    expect(dao.findById).not.toHaveBeenCalled();
  });

  describe('embeds', () => {
    const yt = 'https://youtu.be/dQw4w9WgXcQ?si=tracking';

    it('stores the canonical page URL and the API-built embed URL, not the pasted string', async () => {
      await service.create('alice', 't1', { type: 'embed', title: 'Video', url: yt });
      expect(dao.create).toHaveBeenCalledWith('t1', {
        type: 'embed',
        title: 'Video',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
        featured: false,
        enabled: true,
        startsAt: null,
        endsAt: null,
      });
    });

    it('rejects an unsupported provider with EMBED_UNSUPPORTED and creates nothing', async () => {
      await expect(
        service.create('alice', 't1', {
          type: 'embed',
          title: 'x',
          url: 'https://vimeo.com/123456',
        }),
      ).rejects.toMatchObject({ response: { code: 'EMBED_UNSUPPORTED' } });
      expect(dao.create).not.toHaveBeenCalled();
    });

    it('cannot be featured', async () => {
      await expect(service.create('alice', 't1', { type: 'embed', title: 'x', url: yt, featured: true })).rejects.toMatchObject({
        response: { code: 'LINK_FIELDS_INVALID' },
      });
    });

    it('re-derives both URLs when the url of an embed is edited, and rejects other providers', async () => {
      dao.findById.mockResolvedValue({ ...link('e', 0), type: 'embed' });
      await service.update('alice', 't1', 'e', {
        url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
      });
      expect(dao.update).toHaveBeenCalledWith('t1', 'e', {
        url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
        embedUrl: 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC',
      });
      await expect(service.update('alice', 't1', 'e', { url: 'https://example.com/x' })).rejects.toMatchObject({
        response: { code: 'EMBED_UNSUPPORTED' },
      });
    });
  });

  describe('types and featured', () => {
    const invalid = { response: expect.objectContaining({ code: 'LINK_FIELDS_INVALID' }) };

    it('creates headers without a url and dividers without a title', async () => {
      await service.create('alice', 't1', { type: 'header', title: 'Shop' });
      expect(dao.create).toHaveBeenLastCalledWith(
        't1',
        expect.objectContaining({ type: 'header', title: 'Shop', url: '', featured: false }),
      );
      await service.create('alice', 't1', { type: 'divider' });
      expect(dao.create).toHaveBeenLastCalledWith(
        't1',
        expect.objectContaining({ type: 'divider', title: '', url: '', featured: false }),
      );
    });

    it('creates a featured link', async () => {
      await service.create('alice', 't1', { title: 'Big', url: 'https://example.com', featured: true });
      expect(dao.create).toHaveBeenCalledWith('t1', expect.objectContaining({ type: 'link', featured: true }));
    });

    it.each([
      [{ type: 'header' as const, title: 'H', url: 'https://example.com' }],
      [{ type: 'header' as const, title: 'H', featured: true }],
      [{ type: 'divider' as const, title: 'D' }],
      [{ type: 'divider' as const, url: 'https://example.com' }],
    ])('rejects fields the type cannot have on create: %j', async (dto) => {
      await expect(service.create('alice', 't1', dto)).rejects.toMatchObject(invalid);
      expect(dao.create).not.toHaveBeenCalled();
    });

    it('checks title, url and featured against the stored type on update', async () => {
      dao.findById.mockResolvedValue({ ...link('h', 0), type: 'header', url: '' });
      await service.update('alice', 't1', 'h', { title: 'New heading' });
      expect(dao.update).toHaveBeenCalledWith('t1', 'h', { title: 'New heading' });
      await expect(service.update('alice', 't1', 'h', { url: 'https://example.com' })).rejects.toMatchObject(invalid);
      await expect(service.update('alice', 't1', 'h', { featured: true })).rejects.toMatchObject(invalid);

      dao.findById.mockResolvedValue({ ...link('d', 0), type: 'divider', title: '', url: '' });
      await expect(service.update('alice', 't1', 'd', { title: 'x' })).rejects.toMatchObject(invalid);
      expect(dao.update).toHaveBeenCalledTimes(1);
    });

    it('reads the stored link once for a type check plus a partial schedule', async () => {
      await service.update('alice', 't1', 'a', { featured: true, endsAt: '2030-01-01T00:00:00.000Z' });
      expect(dao.findById).toHaveBeenCalledTimes(1);
      expect(dao.update).toHaveBeenCalledWith('t1', 'a', { featured: true, endsAt: '2030-01-01T00:00:00.000Z' });
    });

    it('does not read the stored link to unfeature or toggle', async () => {
      await service.update('alice', 't1', 'a', { featured: false, enabled: false });
      expect(dao.findById).not.toHaveBeenCalled();
    });
  });

  describe('schedule', () => {
    const START = '2026-07-01T09:00:00.000Z';
    const END = '2026-07-08T09:00:00.000Z';
    const invalid = { response: expect.objectContaining({ code: 'INVALID_SCHEDULE' }) };

    it('creates a link with a valid window', async () => {
      await service.create('alice', 't1', { title: 'Sale', url: 'https://x.example.com', startsAt: START, endsAt: END });
      expect(dao.create).toHaveBeenCalledWith('t1', expect.objectContaining({ startsAt: START, endsAt: END }));
    });

    it('allows an end time in the past', async () => {
      await service.create('alice', 't1', { title: 'Old', url: 'https://x.example.com', endsAt: '2000-01-01T00:00:00Z' });
      expect(dao.create).toHaveBeenCalled();
    });

    it.each([
      [END, START],
      [START, START],
    ])('rejects starts %s, ends %s on create', async (startsAt, endsAt) => {
      await expect(
        service.create('alice', 't1', { title: 'Sale', url: 'https://x.example.com', startsAt, endsAt }),
      ).rejects.toMatchObject(invalid);
      expect(dao.create).not.toHaveBeenCalled();
    });

    it('checks ownership before validating the schedule', async () => {
      trees.getOwned.mockRejectedValue(new ForbiddenException());
      await expect(
        service.update('bob', 't1', 'a', { startsAt: END, endsAt: START }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('validates a full patch without reading the stored link', async () => {
      await service.update('alice', 't1', 'a', { startsAt: START, endsAt: END });
      expect(dao.findById).not.toHaveBeenCalled();
      expect(dao.update).toHaveBeenCalledWith('t1', 'a', { startsAt: START, endsAt: END });

      await expect(service.update('alice', 't1', 'a', { startsAt: END, endsAt: START })).rejects.toMatchObject(
        invalid,
      );
    });

    it('validates the stored link merged with the patch', async () => {
      dao.findById.mockResolvedValue({ ...link('a', 0), startsAt: START, endsAt: END });
      // A new end before the stored start.
      await expect(
        service.update('alice', 't1', 'a', { endsAt: '2026-06-30T00:00:00.000Z' }),
      ).rejects.toMatchObject(invalid);
      // A new start after the stored end.
      await expect(
        service.update('alice', 't1', 'a', { startsAt: '2026-07-09T00:00:00.000Z' }),
      ).rejects.toMatchObject(invalid);
      expect(dao.update).not.toHaveBeenCalled();

      await service.update('alice', 't1', 'a', { endsAt: '2026-07-02T00:00:00.000Z' });
      expect(dao.findById).toHaveBeenCalledWith('t1', 'a');
      expect(dao.update).toHaveBeenCalledWith('t1', 'a', { endsAt: '2026-07-02T00:00:00.000Z' });
    });

    it('clears a time with null, which never conflicts', async () => {
      dao.findById.mockResolvedValue({ ...link('a', 0), startsAt: START, endsAt: END });
      await service.update('alice', 't1', 'a', { startsAt: null, endsAt: null });
      expect(dao.update).toHaveBeenCalledWith('t1', 'a', { startsAt: null, endsAt: null });

      // Clearing the end and moving the start past the old end is fine together.
      await service.update('alice', 't1', 'a', { startsAt: '2026-08-01T00:00:00.000Z', endsAt: null });
      expect(dao.update).toHaveBeenLastCalledWith('t1', 'a', { startsAt: '2026-08-01T00:00:00.000Z', endsAt: null });
      expect(dao.findById).not.toHaveBeenCalled();
    });

    it('leaves a missing link to the DAO, which 404s', async () => {
      dao.findById.mockResolvedValue(null);
      await service.update('alice', 't1', 'nope', { startsAt: START });
      expect(dao.update).toHaveBeenCalledWith('t1', 'nope', { startsAt: START });
    });
  });

  describe('reorder', () => {
    it('applies a complete permutation', async () => {
      await service.reorder('alice', 't1', ['c', 'a', 'b']);
      expect(dao.reorder).toHaveBeenCalledWith('t1', ['c', 'a', 'b']);
    });

    it.each([
      [['a', 'b']], // missing one
      [['a', 'b', 'c', 'd']], // unknown id
      [['a', 'a', 'b']], // duplicate
      [['a', 'b', 'x']], // foreign id
    ])('rejects %j', async (ids) => {
      await expect(service.reorder('alice', 't1', ids)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(dao.reorder).not.toHaveBeenCalled();
    });
  });
});
