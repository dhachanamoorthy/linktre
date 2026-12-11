import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  DocumentSnapshot,
  FieldValue,
  Firestore,
  Timestamp,
  type UpdateData,
} from 'firebase-admin/firestore';
import { coded } from '../../common/errors';
import { toIso } from '../../common/time';
import { COLLECTIONS, FIRESTORE } from '../../firebase/firebase.constants';
import { DEFAULT_THEME, MAX_TREES_PER_USER } from './tree.constants';
import { SitemapEntry, Tree, TreeDoc, TreeNameDoc, TreePatch } from './tree.types';

/** Firestore access for `trees` and `treeNames`. No ownership checks here: see TreeService. */
@Injectable()
export class TreeDaoService {
  constructor(@Inject(FIRESTORE) private readonly db: Firestore) {}

  private treeRef(id: string) {
    return this.db.collection(COLLECTIONS.trees).doc(id);
  }

  private nameRef(name: string) {
    return this.db.collection(COLLECTIONS.treeNames).doc(name);
  }

  static toTree(snap: DocumentSnapshot): Tree {
    const d = snap.data() as TreeDoc;
    return {
      id: snap.id,
      ownerUid: d.ownerUid,
      name: d.name,
      title: d.title ?? d.name,
      bio: d.bio ?? '',
      avatarUrl: d.avatarUrl ?? null,
      socials: d.socials ?? {},
      theme: { ...DEFAULT_THEME, ...d.theme },
      hideFromSearch: d.hideFromSearch ?? false,
      views: d.views ?? 0,
      clicks: d.clicks ?? 0,
      linkCount: d.linkCount ?? 0,
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  }

  async findById(id: string): Promise<Tree | null> {
    const snap = await this.treeRef(id).get();
    return snap.exists ? TreeDaoService.toTree(snap) : null;
  }

  /** Newest first. Sorted in memory (a user has at most MAX_TREES_PER_USER) to avoid a composite index. */
  async findByOwner(ownerUid: string): Promise<Tree[]> {
    const snap = await this.db.collection(COLLECTIONS.trees).where('ownerUid', '==', ownerUid).get();
    return snap.docs
      .map((doc) => TreeDaoService.toTree(doc))
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }

  /**
   * Every page that may be indexed, for the public sitemap. Reads only two fields per tree;
   * trees without `hideFromSearch` (created before it existed) count as indexable.
   */
  async listIndexable(limit: number): Promise<SitemapEntry[]> {
    const snap = await this.db.collection(COLLECTIONS.trees).select('name', 'updatedAt', 'hideFromSearch').limit(limit).get();
    return snap.docs
      .filter((doc) => doc.get('hideFromSearch') !== true)
      .map((doc) => ({ name: doc.get('name') as string, updatedAt: toIso(doc.get('updatedAt')) }));
  }

  /** Tree id for a public name, or null. `name` must already match TREE_NAME_PATTERN. */
  async findIdByName(name: string): Promise<string | null> {
    const snap = await this.nameRef(name).get();
    return snap.exists ? (snap.data() as TreeNameDoc).treeId : null;
  }

  /**
   * Claims the name and creates the tree in one transaction, so names stay unique and parallel
   * requests cannot take an owner past MAX_TREES_PER_USER (the count is read in the transaction).
   */
  async create(ownerUid: string, name: string, title: string): Promise<Tree> {
    const treeRef = this.db.collection(COLLECTIONS.trees).doc();
    const nameRef = this.nameRef(name);
    const now = Timestamp.now();
    const doc: TreeDoc = {
      ownerUid,
      name,
      title,
      bio: '',
      avatarUrl: null,
      socials: {},
      theme: DEFAULT_THEME,
      hideFromSearch: false,
      views: 0,
      clicks: 0,
      linkCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await this.db.runTransaction(async (tx) => {
      const owned = await tx.get(this.db.collection(COLLECTIONS.trees).where('ownerUid', '==', ownerUid).count());
      if (owned.data().count >= MAX_TREES_PER_USER) {
        throw new BadRequestException(
          coded('TREE_LIMIT_REACHED', `You can have at most ${MAX_TREES_PER_USER} pages`),
        );
      }
      const taken = await tx.get(nameRef);
      if (taken.exists) {
        throw new ConflictException(coded('TREE_NAME_TAKEN', `The name "${name}" is taken`));
      }
      tx.create(nameRef, { treeId: treeRef.id, ownerUid } satisfies TreeNameDoc);
      tx.create(treeRef, doc);
    });

    return TreeDaoService.toTree(await treeRef.get());
  }

  /** Updates fields; when `newName` differs, moves the name claim in the same transaction. */
  async update(id: string, patch: TreePatch, newName?: string): Promise<Tree> {
    const treeRef = this.treeRef(id);
    const data: UpdateData<TreeDoc> = { ...patch, updatedAt: FieldValue.serverTimestamp() };

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(treeRef);
      if (!snap.exists) throw new NotFoundException(coded('TREE_NOT_FOUND', 'Page not found'));
      const current = snap.data() as TreeDoc;

      if (newName && newName !== current.name) {
        const newNameRef = this.nameRef(newName);
        const taken = await tx.get(newNameRef);
        if (taken.exists) {
          throw new ConflictException(coded('TREE_NAME_TAKEN', `The name "${newName}" is taken`));
        }
        tx.delete(this.nameRef(current.name));
        tx.create(newNameRef, { treeId: id, ownerUid: current.ownerUid } satisfies TreeNameDoc);
        data.name = newName;
      }
      tx.update(treeRef, data);
    });

    return TreeDaoService.toTree(await treeRef.get());
  }

  /** Frees the name first, then deletes the tree with its links and analytics. */
  async delete(tree: Tree): Promise<void> {
    await this.nameRef(tree.name).delete();
    await this.db.recursiveDelete(this.treeRef(tree.id));
  }
}
