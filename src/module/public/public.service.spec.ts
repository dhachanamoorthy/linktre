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
const link = (id: string, enabled: boolean, url = `https://${id}.example.com`): Link => ({
  id,
  title: id,
  url,
  enabled,
  position: 0,
  clicks: 9,
  createdAt: null,
  updatedAt: null,
});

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
        { id: 'a', title: 'a', url: 'https://a.example.com' },
        { id: 'c', title: 'c', url: 'https://c.example.com' },
      ]);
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
    ])('404s for a %s link', async (_label, found) => {
      links.findById.mockResolvedValue(found);
      await expect(service.resolveClick('tree1', 'a')).rejects.toBeInstanceOf(NotFoundException);
      expect(analytics.recordClick).not.toHaveBeenCalled();
    });

    it('rejects malformed ids without a lookup', async () => {
      await expect(service.resolveClick('../x', 'a')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.resolveClick('tree1', 'a-b')).rejects.toBeInstanceOf(NotFoundException);
      expect(links.findById).not.toHaveBeenCalled();
    });
  });
});
