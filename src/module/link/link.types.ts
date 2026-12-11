import type { Timestamp } from 'firebase-admin/firestore';

/** `link` is a button; `header` is a section title (no url); `divider` is a rule (no title, no url). */
export const LINK_TYPES = ['link', 'header', 'divider'] as const;
export type LinkType = (typeof LINK_TYPES)[number];

/** `trees/{treeId}/links/{linkId}` as stored. */
export interface LinkDoc {
  /** Missing on older links = 'link'. */
  type?: LinkType;
  /** '' for dividers. */
  title: string;
  /** '' for headers and dividers. */
  url: string;
  /** Highlighted button; only meaningful for type 'link'. Missing = false. */
  featured?: boolean;
  /** Disabled links are hidden from the public page and their redirect returns 404. */
  enabled: boolean;
  /** Sort key, 0-based; rewritten by reorder. */
  position: number;
  clicks: number;
  /** Shown from this moment on; null or missing = no start. See `isLive`. */
  startsAt?: Timestamp | null;
  /** Hidden from this moment on (exclusive); null or missing = no end. */
  endsAt?: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Link {
  id: string;
  type: LinkType;
  title: string;
  url: string;
  featured: boolean;
  enabled: boolean;
  position: number;
  clicks: number;
  /** ISO time the link starts showing on the public page; null = no start. */
  startsAt: string | null;
  /** ISO time the link stops showing (exclusive); null = no end. */
  endsAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** Writable link fields (`type` is fixed at creation). For `startsAt`/`endsAt`, null clears the value. */
export type LinkPatch = Partial<Pick<Link, 'title' | 'url' | 'featured' | 'enabled' | 'startsAt' | 'endsAt'>>;
