import type { Timestamp } from 'firebase-admin/firestore';
import { Socials, Theme } from './tree.constants';

/** `trees/{treeId}` as stored. */
export interface TreeDoc {
  ownerUid: string;
  name: string;
  title: string;
  bio: string;
  avatarUrl: string | null;
  socials: Socials;
  theme: Theme;
  /** Owner opted out of search engines: no sitemap entry, `noindex` on the page. Missing = false. */
  hideFromSearch?: boolean;
  views: number;
  clicks: number;
  linkCount: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** `treeNames/{name}`: makes names unique and maps a public name to its tree. */
export interface TreeNameDoc {
  treeId: string;
  ownerUid: string;
}

/** A tree as the API returns it to its owner. */
export interface Tree {
  id: string;
  ownerUid: string;
  name: string;
  title: string;
  bio: string;
  avatarUrl: string | null;
  socials: Socials;
  theme: Theme;
  hideFromSearch: boolean;
  views: number;
  clicks: number;
  linkCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

/** Fields an owner can change, after validation. */
export type TreePatch = Partial<Pick<Tree, 'title' | 'bio' | 'avatarUrl' | 'socials' | 'theme' | 'hideFromSearch'>>;

/** One indexable public page, for the sitemap. */
export interface SitemapEntry {
  name: string;
  updatedAt: string | null;
}
