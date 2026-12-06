import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TreeService } from '../tree/tree.service';
import { LinkDaoService } from './link.dao.service';
import { LinkService } from './link.service';
import { Link } from './link.types';

const link = (id: string, position: number): Link => ({
  id,
  title: id,
  url: `https://example.com/${id}`,
  enabled: true,
  position,
  clicks: 0,
  createdAt: null,
  updatedAt: null,
});

describe('LinkService', () => {
  let trees: { getOwned: jest.Mock };
  let dao: jest.Mocked<Pick<LinkDaoService, 'list' | 'create' | 'update' | 'delete' | 'reorder'>>;
  let service: LinkService;

  beforeEach(() => {
    trees = { getOwned: jest.fn().mockResolvedValue({ id: 't1' }) };
    dao = {
      list: jest.fn().mockResolvedValue([link('a', 0), link('b', 1), link('c', 2)]),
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
      title: 'Site',
      url: 'https://example.com',
      enabled: true,
    });
  });

  it('only sends the fields that changed', async () => {
    await service.update('alice', 't1', 'a', { enabled: false });
    expect(dao.update).toHaveBeenCalledWith('t1', 'a', { enabled: false });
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
