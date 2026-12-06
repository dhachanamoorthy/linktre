import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MAX_TREES_PER_USER } from './tree.constants';
import { TreeDaoService } from './tree.dao.service';
import { TreeService } from './tree.service';
import { Tree } from './tree.types';

const tree = (overrides: Partial<Tree> = {}): Tree => ({
  id: 't1',
  ownerUid: 'alice',
  name: 'alice',
  title: 'Alice',
  bio: '',
  avatarUrl: null,
  socials: {},
  theme: { preset: 'classic', buttonStyle: 'rounded', fontFamily: 'inter', accent: null, background: null },
  hideFromSearch: false,
  views: 0,
  clicks: 0,
  linkCount: 0,
  createdAt: null,
  updatedAt: null,
  ...overrides,
});

describe('TreeService', () => {
  let dao: jest.Mocked<Pick<TreeDaoService, 'findById' | 'countByOwner' | 'create' | 'update' | 'findIdByName' | 'delete'>>;
  let service: TreeService;

  beforeEach(() => {
    dao = {
      findById: jest.fn(),
      countByOwner: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn(),
      findIdByName: jest.fn().mockResolvedValue(null),
      delete: jest.fn(),
    };
    service = new TreeService(dao as unknown as TreeDaoService);
  });

  describe('getOwned', () => {
    it('returns the tree for its owner', async () => {
      dao.findById.mockResolvedValue(tree());
      await expect(service.getOwned('alice', 't1')).resolves.toMatchObject({ id: 't1' });
    });

    it('rejects another user with 403', async () => {
      dao.findById.mockResolvedValue(tree());
      await expect(service.getOwned('bob', 't1')).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('returns 404 for a missing tree', async () => {
      dao.findById.mockResolvedValue(null);
      await expect(service.getOwned('alice', 'nope')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('create', () => {
    it('rejects reserved names', async () => {
      await expect(service.create('alice', { name: 'admin' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(dao.create).not.toHaveBeenCalled();
    });

    it('enforces the per-user tree limit', async () => {
      dao.countByOwner.mockResolvedValue(MAX_TREES_PER_USER);
      await expect(service.create('alice', { name: 'another' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('defaults the title to the name', async () => {
      await service.create('alice', { name: 'my-links' });
      expect(dao.create).toHaveBeenCalledWith('alice', 'my-links', 'my-links');
    });
  });

  describe('update', () => {
    it('does not touch a tree the caller does not own', async () => {
      dao.findById.mockResolvedValue(tree());
      await expect(service.update('bob', 't1', { title: 'x' })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(dao.update).not.toHaveBeenCalled();
    });

    it('drops cleared socials and fills missing theme colours with null', async () => {
      dao.findById.mockResolvedValue(tree());
      await service.update('alice', 't1', {
        socials: { github: 'https://github.com/a', x: undefined },
        theme: { preset: 'ocean', buttonStyle: 'pill', fontFamily: 'serif' },
      });
      expect(dao.update).toHaveBeenCalledWith(
        't1',
        {
          socials: { github: 'https://github.com/a' },
          theme: { preset: 'ocean', buttonStyle: 'pill', fontFamily: 'serif', accent: null, background: null },
        },
        undefined,
      );
    });
  });

  describe('checkName', () => {
    it.each([
      ['a b', 'invalid'],
      ['ab', 'invalid'],
      ["x' or '1'='1", 'invalid'],
      ['api', 'reserved'],
    ])('%s is %s', async (name, reason) => {
      await expect(service.checkName(name)).resolves.toMatchObject({ available: false, reason });
      expect(dao.findIdByName).not.toHaveBeenCalled();
    });

    it('reports taken names', async () => {
      dao.findIdByName.mockResolvedValue('t1');
      await expect(service.checkName('Alice')).resolves.toEqual({
        name: 'alice',
        available: false,
        reason: 'taken',
      });
    });

    it('reports free names', async () => {
      await expect(service.checkName('fresh_name')).resolves.toEqual({
        name: 'fresh_name',
        available: true,
      });
    });
  });
});
