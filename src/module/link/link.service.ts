import { BadRequestException, Injectable } from '@nestjs/common';
import { coded } from '../../common/errors';
import { TreeService } from '../tree/tree.service';
import { LinkDaoService } from './link.dao.service';
import { CreateLinkDto, UpdateLinkDto } from './link.dto';
import { requireEmbed } from './link.embed';
import { assertValidSchedule } from './link.schedule';
import { Link, LinkPatch, LinkType } from './link.types';

/**
 * Headers have a title but no url; dividers have neither; embeds have both. Only plain links can be
 * featured.
 * Throws LINK_FIELDS_INVALID for a field the type cannot have.
 */
function assertFieldsFitType(type: LinkType, fields: Pick<LinkPatch, 'title' | 'url' | 'featured'>): void {
  if (type === 'link') return;
  const extra = [
    fields.url !== undefined && type !== 'embed' && 'url',
    type === 'divider' && fields.title !== undefined && 'title',
    fields.featured === true && 'featured',
  ].filter(Boolean);
  if (extra.length > 0) {
    throw new BadRequestException(coded('LINK_FIELDS_INVALID', `A ${type} cannot have: ${extra.join(', ')}`));
  }
}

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
    const type = dto.type ?? 'link';
    assertFieldsFitType(type, dto);
    const startsAt = dto.startsAt ?? null;
    const endsAt = dto.endsAt ?? null;
    assertValidSchedule(startsAt, endsAt);
    // Embeds store the canonical page URL and the iframe URL, both rebuilt from the parsed id.
    const embed = type === 'embed' ? requireEmbed(dto.url ?? '') : null;
    return this.dao.create(treeId, {
      type,
      // The DTO requires a title (except for dividers) and a url for links and embeds.
      title: dto.title ?? '',
      url: embed?.url ?? dto.url ?? '',
      embedUrl: embed?.embedUrl ?? null,
      featured: dto.featured ?? false,
      enabled: dto.enabled ?? true,
      startsAt,
      endsAt,
    });
  }

  async update(uid: string, treeId: string, linkId: string, dto: UpdateLinkDto): Promise<Link> {
    await this.trees.getOwned(uid, treeId);
    const patch: LinkPatch = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.url !== undefined) patch.url = dto.url;
    if (dto.featured !== undefined) patch.featured = dto.featured;
    if (dto.enabled !== undefined) patch.enabled = dto.enabled;
    if (dto.startsAt !== undefined) patch.startsAt = dto.startsAt;
    if (dto.endsAt !== undefined) patch.endsAt = dto.endsAt;
    const stored = await this.assertPatchFitsStored(treeId, linkId, patch);
    if (stored?.type === 'embed' && patch.url !== undefined) {
      const { url, embedUrl } = requireEmbed(patch.url);
      Object.assign(patch, { url, embedUrl });
    }
    return this.dao.update(treeId, linkId, patch);
  }

  /**
   * Validates the link as it will be once `patch` is applied: its fields fit its type, and its schedule
   * has end > start. Reads the stored link (once) only when the patch touches a type-dependent field or
   * sets one time and leaves the other as it is. A missing link is left to `dao.update` (404).
   * Returns the stored link when it was read (null otherwise).
   */
  private async assertPatchFitsStored(
    treeId: string,
    linkId: string,
    patch: LinkPatch,
  ): Promise<Link | null> {
    let { startsAt, endsAt } = patch;
    const checksType = patch.title !== undefined || patch.url !== undefined || patch.featured === true;
    const checksSchedule = Boolean(startsAt || endsAt);
    if (!checksType && !checksSchedule) return null;

    const needsStored = checksType || startsAt === undefined || endsAt === undefined;
    const stored = needsStored ? await this.dao.findById(treeId, linkId) : null;
    if (stored) assertFieldsFitType(stored.type, patch);
    if (checksSchedule) {
      if (startsAt === undefined) startsAt = stored?.startsAt ?? null;
      if (endsAt === undefined) endsAt = stored?.endsAt ?? null;
      assertValidSchedule(startsAt, endsAt);
    }
    return stored;
  }

  async delete(uid: string, treeId: string, linkId: string): Promise<void> {
    await this.trees.getOwned(uid, treeId);
    await this.dao.delete(treeId, linkId);
  }

  /** `ids` must contain every link of the page exactly once. Returns the reordered list. */
  async reorder(uid: string, treeId: string, ids: string[]): Promise<Link[]> {
    await this.trees.getOwned(uid, treeId);
    const current = await this.dao.list(treeId);
    const known = new Set(current.map((l) => l.id));
    const complete =
      ids.length === current.length && new Set(ids).size === ids.length && ids.every((id) => known.has(id));
    if (!complete) {
      throw new BadRequestException(
        coded('LINK_ORDER_MISMATCH', 'ids must list every link of the page exactly once'),
      );
    }
    await this.dao.reorder(treeId, ids);
    return this.dao.list(treeId);
  }
}
