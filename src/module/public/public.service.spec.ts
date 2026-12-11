import { NotFoundException } from '@nestjs/common';
import { AnalyticsDaoService } from '../analytics/analytics.dao.service';
import { LinkDaoService } from '../link/link.dao.service';
import { Link } from '../link/link.types';
import { TreeDaoService } from '../tree/tree.dao.service';
import { Tree } from '../tree/tree.types';
import { PublicService, SITEMAP_LIMIT } from './public.service';

const tree: Tree = {
  id: 'tree1',
  ownerUid: 'secret-owner',
  name: 'alice',
  title: 'Alice',
  bio: 'hi',
  avatarUrl: null,
  socials: { github: 'https://github.com/a' },
  theme: { preset: 'classic', buttonStyle: 'rounded', fontFamily: 'inter', accent: null, background: null },
  hideFromSearch: false,
  views: 5,
  clicks: 3,
  linkCount: 3,
  createdAt: null,
  updatedAt: null,
};
const link = (
  id: string,
  enabled: boolean,
  url = `https://${id}.example.com`,
  schedule: Pick<Link, 'startsAt' | 'endsAt'> = { startsAt: null, endsAt: null },
): Link => ({
  id,
  type: 'link',
  title: id,
  url,
  featured: false,
  enabled,
  position: 0,
  clicks: 9,
  ...schedule,
  createdAt: null,
  updatedAt: null,
});

const NOW = new Date('2026-06-15T12:00:00.000Z');

describe('PublicService', () => {
  let trees: { findIdByName: jest.Mock; findById: jest.Mock; listIndexable: jest.Mock };
  let links: { list: jest.Mock; findById: jest.Mock };
  let analytics: { recordView: jest.Mock; recordClick: jest.Mock };
  let service: PublicService;

  beforeEach(() => {
    trees = {
      findIdByName: jest.fn().mockResolvedValue('tree1'),
      findById: jest.fn().mockResolvedValue(tree),
      listIndexable: jest.fn().mockResolvedValue([{ name: 'alice', updatedAt: null }]),
    };
    links = {
      list: jest.fn().mockResolvedValue([link('a', true), link('b', false), link('c', true)]),
      findById: jest.fn().mockResolvedValue(link('a', true)),
    };
    analytics = { recordView: jest.fn(), recordClick: jest.fn() };
    service = new PublicService(
      trees as unknown as TreeDaoService,
      links as unknown as LinkDaoService,
      analytics as unknown as AnalyticsDaoService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('sitemap', () => {
    it('wraps the indexable pages and caps the list at the sitemap limit', async () => {
      await expect(service.sitemap()).resolves.toEqual({ pages: [{ name: 'alice', updatedAt: null }] });
      expect(trees.listIndexable).toHaveBeenCalledWith(SITEMAP_LIMIT);
    });
  });

  describe('getTree', () => {
    it('returns enabled links and no private fields', async () => {
      const res = await service.getTree(' ALICE ');
      expect(trees.findIdByName).toHaveBeenCalledWith('alice');
      expect(res.tree).toEqual({
        id: 'tree1',
        name: 'alice',
        title: 'Alice',
        bio: 'hi',
        avatarUrl: null,
        socials: { github: 'https://github.com/a' },
        theme: tree.theme,
        hideFromSearch: false,
        updatedAt: null,
      });
      expect(res.links).toEqual([
        { id: 'a', type: 'link', title: 'a', url: 'https://a.example.com', featured: false },
        { id: 'c', type: 'link', title: 'c', url: 'https://c.example.com', featured: false },
      ]);
    });

    it('passes headers, dividers and featured links through with their type', async () => {
      links.list.mockResolvedValue([
        { ...link('h', true, ''), type: 'header', title: 'Shop' },
        { ...link('f', true), featured: true },
        { ...link('d', true, ''), type: 'divider', title: '' },
        { ...link('hidden-header', false, ''), type: 'header' },
      ]);
      const res = await service.getTree('alice');
      expect(res.links).toEqual([
        { id: 'h', type: 'header', title: 'Shop', url: '', featured: false },
        { id: 'f', type: 'link', title: 'f', url: 'https://f.example.com', featured: true },
        { id: 'd', type: 'divider', title: '', url: '', featured: false },
      ]);
    });

    describe('scheduled links', () => {
      const scheduled = [
        link('always', true),
        link('window', true, undefined, { startsAt: '2026-06-15T10:00:00.000Z', endsAt: '2026-06-15T14:00:00.000Z' }),
        link('from-noon', true, undefined, { startsAt: '2026-06-15T12:00:00.000Z', endsAt: null }),
        link('until-noon', true, undefined, { startsAt: null, endsAt: '2026-06-15T12:00:00.000Z' }),
        link('off-in-window', false, undefined, { startsAt: '2026-06-15T10:00:00.000Z', endsAt: null }),
      ];
      const visibleAt = async (iso: string) => {
        jest.useFakeTimers({ now: new Date(iso), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
        links.list.mockResolvedValue(scheduled);
        return (await service.getTree('alice')).links.map((l) => l.id);
      };

      it.each([
        ['before every window', '2026-06-15T09:00:00.000Z', ['always', 'until-noon']],
        ['inside the window, before noon', '2026-06-15T11:59:59.999Z', ['always', 'window', 'until-noon']],
        ['at noon: start inclusive, end exclusive', '2026-06-15T12:00:00.000Z', ['always', 'window', 'from-noon']],
        ['after the window', '2026-06-15T14:00:00.000Z', ['always', 'from-noon']],
      ])('%s', async (_label, at, expected) => {
        await expect(visibleAt(at)).resolves.toEqual(expected);
      });

      it('keeps the schedule out of the public payload', async () => {
        jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
        links.list.mockResolvedValue(scheduled);
        const res = await service.getTree('alice');
        expect(res.links[1]).toEqual({
          id: 'window',
          type: 'link',
          title: 'window',
          url: 'https://window.example.com',
          featured: false,
        });
      });
    });

    it.each(['ab', 'a/b', '..', "x' OR 1=1 --", 'name.with.dots', ''])(
      'rejects %j without a lookup',
      async (name) => {
        await expect(service.getTree(name)).rejects.toBeInstanceOf(NotFoundException);
        expect(trees.findIdByName).not.toHaveBeenCalled();
      },
    );

    it('404s for unknown names and dangling name docs', async () => {
      trees.findIdByName.mockResolvedValueOnce(null);
      await expect(service.getTree('nobody')).rejects.toBeInstanceOf(NotFoundException);
      trees.findById.mockResolvedValueOnce(null);
      await expect(service.getTree('alice')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('records a view for a known name', async () => {
    await service.recordView('alice');
    expect(analytics.recordView).toHaveBeenCalledWith('tree1');
  });

  describe('resolveClick', () => {
    it('counts and returns the URL', async () => {
      await expect(service.resolveClick('tree1', 'a')).resolves.toBe('https://a.example.com');
      expect(analytics.recordClick).toHaveBeenCalledWith('tree1', 'a');
    });

    it('still redirects when counting fails', async () => {
      analytics.recordClick.mockRejectedValue(new Error('quota'));
      await expect(service.resolveClick('tree1', 'a')).resolves.toBe('https://a.example.com');
    });

    it.each([
      ['missing', null],
      ['disabled', link('b', false)],
      ['non-http', link('x', true, 'javascript:alert(1)')],
      ['header', { ...link('h', true), type: 'header' as const }],
      ['divider', { ...link('d', true, ''), type: 'divider' as const }],
    ])('404s for a %s link', async (_label, found) => {
      links.findById.mockResolvedValue(found);
      await expect(service.resolveClick('tree1', 'a')).rejects.toBeInstanceOf(NotFoundException);
      expect(analytics.recordClick).not.toHaveBeenCalled();
    });

    it.each([
      ['before its start', { startsAt: '2026-06-15T13:00:00.000Z', endsAt: null }],
      ['after its end', { startsAt: null, endsAt: '2026-06-15T11:00:00.000Z' }],
    ])('404s for a link %s, like a disabled one', async (_label, schedule) => {
      jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      links.findById.mockResolvedValue(link('a', true, undefined, schedule));
      await expect(service.resolveClick('tree1', 'a')).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'LINK_NOT_FOUND' }),
      });
      expect(analytics.recordClick).not.toHaveBeenCalled();
    });

    it('redirects inside the window', async () => {
      jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      links.findById.mockResolvedValue(
        link('a', true, undefined, { startsAt: '2026-06-15T11:00:00.000Z', endsAt: '2026-06-15T13:00:00.000Z' }),
      );
      await expect(service.resolveClick('tree1', 'a')).resolves.toBe('https://a.example.com');
    });

    it('rejects malformed ids without a lookup', async () => {
      await expect(service.resolveClick('../x', 'a')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.resolveClick('tree1', 'a-b')).rejects.toBeInstanceOf(NotFoundException);
      expect(links.findById).not.toHaveBeenCalled();
    });
  });
});
