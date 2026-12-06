import type { Timestamp } from 'firebase-admin/firestore';

/** `trees/{treeId}/links/{linkId}` as stored. */
export interface LinkDoc {
  title: string;
  url: string;
  /** Disabled links are hidden from the public page and their redirect returns 404. */
  enabled: boolean;
  /** Sort key, 0-based; rewritten by reorder. */
  position: number;
  clicks: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Link {
  id: string;
  title: string;
  url: string;
  enabled: boolean;
  position: number;
  clicks: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export type LinkPatch = Partial<Pick<Link, 'title' | 'url' | 'enabled'>>;
