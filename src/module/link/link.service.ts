import { BadRequestException, Injectable } from '@nestjs/common';
import { coded } from '../../common/errors';
import { TreeService } from '../tree/tree.service';
import { LinkDaoService } from './link.dao.service';
import { CreateLinkDto, UpdateLinkDto } from './link.dto';
import { Link, LinkPatch } from './link.types';

/** Link operations. Every method first checks that `uid` owns the tree. */
@Injectable()
export class LinkService {
  constructor(
    private readonly trees: TreeService,
    private readonly dao: LinkDaoService,
  ) {}

  async list(uid: string, treeId: string): Promise<Link[]> {
    await this.trees.getOwned(uid, treeId);
    return this.dao.list(treeId);
  }

  async create(uid: string, treeId: string, dto: CreateLinkDto): Promise<Link> {
    await this.trees.getOwned(uid, treeId);
    return this.dao.create(treeId, { title: dto.title, url: dto.url, enabled: dto.enabled ?? true });
  }

  async update(uid: string, treeId: string, linkId: string, dto: UpdateLinkDto): Promise<Link> {
    await this.trees.getOwned(uid, treeId);
    const patch: LinkPatch = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.url !== undefined) patch.url = dto.url;
    if (dto.enabled !== undefined) patch.enabled = dto.enabled;
    return this.dao.update(treeId, linkId, patch);
  }

  async delete(uid: string, treeId: string, linkId: string): Promise<void> {
    await this.trees.getOwned(uid, treeId);
    await this.dao.delete(treeId, linkId);
  }

  /** `ids` must contain every link of the tree exactly once. Returns the reordered list. */
  async reorder(uid: string, treeId: string, ids: string[]): Promise<Link[]> {
    await this.trees.getOwned(uid, treeId);
    const current = await this.dao.list(treeId);
    const known = new Set(current.map((l) => l.id));
    const complete =
      ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => known.has(id));
    if (!complete) {
      throw new BadRequestException(
        coded('LINK_ORDER_MISMATCH', 'ids must list every link of the tree exactly once'),
      );
    }
    await this.dao.reorder(treeId, ids);
    return this.dao.list(treeId);
  }
}
