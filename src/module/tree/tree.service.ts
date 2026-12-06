import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { coded } from '../../common/errors';
import {
  MAX_TREES_PER_USER,
  RESERVED_TREE_NAMES,
  TREE_NAME_PATTERN,
} from './tree.constants';
import { TreeDaoService } from './tree.dao.service';
import { CreateTreeDto, UpdateTreeDto } from './tree.dto';
import { Tree, TreePatch } from './tree.types';

export type NameAvailability =
  | { name: string; available: true }
  | { name: string; available: false; reason: 'invalid' | 'reserved' | 'taken' };

@Injectable()
export class TreeService {
  constructor(private readonly dao: TreeDaoService) {}

  /**
   * The tree, if `uid` owns it. Every owner-only route goes through this.
   * @throws NotFoundException, ForbiddenException
   */
  async getOwned(uid: string, treeId: string): Promise<Tree> {
    const tree = await this.dao.findById(treeId);
    if (!tree) throw new NotFoundException(coded('TREE_NOT_FOUND', 'Page not found'));
    if (tree.ownerUid !== uid) {
      throw new ForbiddenException(coded('TREE_FORBIDDEN', 'You do not own this page'));
    }
    return tree;
  }

  listForOwner(uid: string): Promise<Tree[]> {
    return this.dao.findByOwner(uid);
  }

  async create(uid: string, dto: CreateTreeDto): Promise<Tree> {
    this.assertNotReserved(dto.name);
    if ((await this.dao.countByOwner(uid)) >= MAX_TREES_PER_USER) {
      throw new BadRequestException(
        coded('TREE_LIMIT_REACHED', `You can have at most ${MAX_TREES_PER_USER} pages`),
      );
    }
    return this.dao.create(uid, dto.name, dto.title || dto.name);
  }

  async update(uid: string, treeId: string, dto: UpdateTreeDto): Promise<Tree> {
    await this.getOwned(uid, treeId);
    if (dto.name) this.assertNotReserved(dto.name);

    const patch: TreePatch = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.bio !== undefined) patch.bio = dto.bio;
    if (dto.avatarUrl !== undefined) patch.avatarUrl = dto.avatarUrl;
    if (dto.hideFromSearch !== undefined) patch.hideFromSearch = dto.hideFromSearch;
    if (dto.socials) {
      // Drop keys that were cleared with "".
      patch.socials = Object.fromEntries(
        Object.entries(dto.socials).filter(([, url]) => typeof url === 'string'),
      );
    }
    if (dto.theme) {
      patch.theme = {
        ...dto.theme,
        accent: dto.theme.accent ?? null,
        background: dto.theme.background ?? null,
      };
    }
    return this.dao.update(treeId, patch, dto.name);
  }

  async delete(uid: string, treeId: string): Promise<void> {
    const tree = await this.getOwned(uid, treeId);
    await this.dao.delete(tree);
  }

  async checkName(rawName: string): Promise<NameAvailability> {
    const name = rawName.trim().toLowerCase();
    if (!TREE_NAME_PATTERN.test(name)) return { name, available: false, reason: 'invalid' };
    if (RESERVED_TREE_NAMES.has(name)) return { name, available: false, reason: 'reserved' };
    if (await this.dao.findIdByName(name)) return { name, available: false, reason: 'taken' };
    return { name, available: true };
  }

  private assertNotReserved(name: string): void {
    if (RESERVED_TREE_NAMES.has(name)) {
      throw new BadRequestException(coded('TREE_NAME_RESERVED', `The name "${name}" is reserved`));
    }
  }
}
