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
  /** Shown from this moment on; null or missing = no start. See `isLive`. */
  startsAt?: Timestamp | null;
  /** Hidden from this moment on (exclusive); null or missing = no end. */
  endsAt?: Timestamp | null;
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
  /** ISO time the link starts showing on the public page; null = no start. */
  startsAt: string | null;
  /** ISO time the link stops showing (exclusive); null = no end. */
  endsAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** Writable link fields. For `startsAt`/`endsAt`, null clears the value. */
export type LinkPatch = Partial<Pick<Link, 'title' | 'url' | 'enabled' | 'startsAt' | 'endsAt'>>;
