import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { coded } from '../../common/errors';
import { AnalyticsDaoService } from '../analytics/analytics.dao.service';
import { LinkDaoService } from '../link/link.dao.service';
import { isLive } from '../link/link.schedule';
import type { Link } from '../link/link.types';
import { Socials, Theme, TREE_NAME_PATTERN } from '../tree/tree.constants';
import { TreeDaoService } from '../tree/tree.dao.service';
import type { SitemapEntry } from '../tree/tree.types';

/** What a visitor of `<site>/<name>` gets: no owner id, no counters, no schedule; live links only (`isLive`). */
export interface PublicTree {
  tree: {
    id: string;
    name: string;
    title: string;
    bio: string;
    avatarUrl: string | null;
    socials: Socials;
    theme: Theme;
    /** Render with `noindex` when true. */
    hideFromSearch: boolean;
    updatedAt: string | null;
  };
  /** Headers have url ''; dividers have title and url ''. `featured` is false for both. */
  links: Pick<Link, 'id' | 'type' | 'title' | 'url' | 'featured'>[];
}

/** Firestore auto ids are 20 alphanumerics; anything else cannot be a document of ours. */
const ID_PATTERN = /^[A-Za-z0-9]{1,64}$/;

export const SITEMAP_LIMIT = 50_000;

const treeNotFound = () => new NotFoundException(coded('TREE_NOT_FOUND', 'Page not found'));
const linkNotFound = () => new NotFoundException(coded('LINK_NOT_FOUND', 'Link not found'));

@Injectable()
export class PublicService {
  private readonly logger = new Logger(PublicService.name);

  constructor(
    private readonly trees: TreeDaoService,
    private readonly links: LinkDaoService,
    private readonly analytics: AnalyticsDaoService,
  ) {}

  /** Names that fail the pattern are a plain 404, so arbitrary input never reaches Firestore. */
  private async resolveName(rawName: string): Promise<string> {
    const name = rawName.trim().toLowerCase();
    if (!TREE_NAME_PATTERN.test(name)) throw treeNotFound();
    const id = await this.trees.findIdByName(name);
    if (!id) throw treeNotFound();
    return id;
  }

  async getTree(rawName: string): Promise<PublicTree> {
    const id = await this.resolveName(rawName);
    const [tree, links] = await Promise.all([this.trees.findById(id), this.links.list(id)]);
    if (!tree) throw treeNotFound();
    const { name, title, bio, avatarUrl, socials, theme, hideFromSearch, updatedAt } = tree;
    const now = new Date();
    return {
      tree: { id, name, title, bio, avatarUrl, socials, theme, hideFromSearch, updatedAt },
      links: links.filter((l) => isLive(l, now)).map(({ id, type, title, url, featured }) => ({ id, type, title, url, featured })),
    };
  }

  /** Names of pages search engines may index (sitemap protocol limit: 50,000 URLs). */
  sitemap(): Promise<{ pages: SitemapEntry[] }> {
    return this.trees.listIndexable(SITEMAP_LIMIT).then((pages) => ({ pages }));
  }

  async recordView(rawName: string): Promise<void> {
    const id = await this.resolveName(rawName);
    await this.analytics.recordView(id);
  }

  /** The URL to redirect to, after counting the click. Counting failures never block the visitor. */
  async resolveClick(treeId: string, linkId: string): Promise<string> {
    if (!ID_PATTERN.test(treeId) || !ID_PATTERN.test(linkId)) throw linkNotFound();
    const link = await this.links.findById(treeId, linkId);
    // Same rule as the public page: a hidden or out-of-window link is a plain 404. Headers and dividers
    // are not clickable.
    if (!link || link.type !== 'link' || !isLive(link, new Date()) || !/^https?:\/\//i.test(link.url)) {
      throw linkNotFound();
    }

    try {
      await this.analytics.recordClick(treeId, linkId);
    } catch (err) {
      this.logger.warn(`Click not counted for ${treeId}/${linkId}: ${String(err)}`);
    }
    return link.url;
  }
}
