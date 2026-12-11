import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  DocumentSnapshot,
  FieldValue,
  Firestore,
  Timestamp,
  type UpdateData,
} from 'firebase-admin/firestore';
import { coded } from '../../common/errors';
import { toIso } from '../../common/time';
import { COLLECTIONS, FIRESTORE, TREE_SUBCOLLECTIONS } from '../../firebase/firebase.constants';
import { MAX_LINKS_PER_TREE } from '../tree/tree.constants';
import { Link, LinkDoc, LinkPatch } from './link.types';

const linkNotFound = () => new NotFoundException(coded('LINK_NOT_FOUND', 'Link not found'));

/** ISO string (validated by the DTO) to a Timestamp; null stays null. */
const toTimestamp = (iso: string | null): Timestamp | null =>
  iso ? Timestamp.fromDate(new Date(iso)) : null;

/** Firestore access for `trees/{treeId}/links`. Callers check tree ownership first. */
@Injectable()
export class LinkDaoService {
  constructor(@Inject(FIRESTORE) private readonly db: Firestore) {}

  private treeRef(treeId: string) {
    return this.db.collection(COLLECTIONS.trees).doc(treeId);
  }

  private links(treeId: string) {
    return this.treeRef(treeId).collection(TREE_SUBCOLLECTIONS.links);
  }

  static toLink(snap: DocumentSnapshot): Link {
    const d = snap.data() as LinkDoc;
    return {
      id: snap.id,
      type: d.type ?? 'link',
      title: d.title ?? '',
      url: d.url ?? '',
      embedUrl: d.embedUrl ?? null,
      featured: d.featured ?? false,
      enabled: d.enabled ?? true,
      position: d.position ?? 0,
      clicks: d.clicks ?? 0,
      startsAt: toIso(d.startsAt),
      endsAt: toIso(d.endsAt),
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  }

  /** All links of the tree, by position. */
  async list(treeId: string): Promise<Link[]> {
    const snap = await this.links(treeId).orderBy('position').get();
    return snap.docs.map((doc) => LinkDaoService.toLink(doc));
  }

  async findById(treeId: string, linkId: string): Promise<Link | null> {
    const snap = await this.links(treeId).doc(linkId).get();
    return snap.exists ? LinkDaoService.toLink(snap) : null;
  }

  /**
   * Appends the link after the current last one. The 100 cap counts every row (headers and
   * dividers too); the tree's `linkCount` counts plain links only.
   */
  async create(
    treeId: string,
    input: Pick<
      Link,
      'type' | 'title' | 'url' | 'embedUrl' | 'featured' | 'enabled' | 'startsAt' | 'endsAt'
    >,
  ): Promise<Link> {
    const treeRef = this.treeRef(treeId);
    const linkRef = this.links(treeId).doc();

    await this.db.runTransaction(async (tx) => {
      const tree = await tx.get(treeRef);
      if (!tree.exists) throw new NotFoundException(coded('TREE_NOT_FOUND', 'Page not found'));
      const rows = await tx.get(this.links(treeId).count());
      if (rows.data().count >= MAX_LINKS_PER_TREE) {
        throw new BadRequestException(
          coded(
            'LINK_LIMIT_REACHED',
            `A page can have at most ${MAX_LINKS_PER_TREE} links, headers and dividers`,
          ),
        );
      }
      const last = await tx.get(this.links(treeId).orderBy('position', 'desc').limit(1));
      const position = last.empty ? 0 : ((last.docs[0].data() as LinkDoc).position ?? 0) + 1;

      const now = Timestamp.now();
      tx.create(linkRef, {
        ...input,
        startsAt: toTimestamp(input.startsAt),
        endsAt: toTimestamp(input.endsAt),
        position,
        clicks: 0,
        createdAt: now,
        updatedAt: now,
      } satisfies LinkDoc);
      tx.update(treeRef, {
        ...(input.type === 'link' ? { linkCount: FieldValue.increment(1) } : {}),
        updatedAt: now,
      });
    });

    return LinkDaoService.toLink(await linkRef.get());
  }

  async update(treeId: string, linkId: string, patch: LinkPatch): Promise<Link> {
    const ref = this.links(treeId).doc(linkId);
    const { startsAt, endsAt, ...rest } = patch;
    const data: UpdateData<LinkDoc> = { ...rest, updatedAt: FieldValue.serverTimestamp() };
    if (startsAt !== undefined) data.startsAt = toTimestamp(startsAt);
    if (endsAt !== undefined) data.endsAt = toTimestamp(endsAt);
    try {
      await ref.update(data);
    } catch (err) {
      // gRPC NOT_FOUND: the document does not exist.
      if ((err as { code?: number }).code === 5) throw linkNotFound();
      throw err;
    }
    return LinkDaoService.toLink(await ref.get());
  }

  async delete(treeId: string, linkId: string): Promise<void> {
    const treeRef = this.treeRef(treeId);
    const ref = this.links(treeId).doc(linkId);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw linkNotFound();
      tx.delete(ref);
      const isPlainLink = ((snap.data() as LinkDoc).type ?? 'link') === 'link';
      tx.update(treeRef, {
        ...(isPlainLink ? { linkCount: FieldValue.increment(-1) } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  }

  /** Sets position = index for each id. The caller passes exactly the tree's link ids. */
  async reorder(treeId: string, ids: string[]): Promise<void> {
    const batch = this.db.batch();
    ids.forEach((id, position) => batch.update(this.links(treeId).doc(id), { position }));
    await batch.commit();
  }
}
