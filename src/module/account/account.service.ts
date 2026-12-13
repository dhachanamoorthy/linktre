import { ForbiddenException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Auth } from 'firebase-admin/auth';
import type { AuthUser } from '../../common/auth-user';
import { coded } from '../../common/errors';
import { FIREBASE_AUTH } from '../../firebase/firebase.constants';
import { AnalyticsDaoService, DailyDoc } from '../analytics/analytics.dao.service';
import { LinkDaoService } from '../link/link.dao.service';
import { Link } from '../link/link.types';
import { TreeDaoService } from '../tree/tree.dao.service';
import { Tree } from '../tree/tree.types';
import { UserDaoService } from '../user/user.dao.service';
import { User } from '../user/user.types';
import { UserFilesService } from './user-files.service';

/** Deleting an account needs a sign-in at most this old, so a session left open is not enough. */
export const RECENT_SIGN_IN_SECONDS = 5 * 60;

export interface AccountExport {
  exportedAt: string;
  profile: User | null;
  pages: (Tree & { links: Link[]; dailyAnalytics: DailyDoc[] })[];
}

/** Everything the API holds about one user. Only ever acts on the caller's own uid. */
@Injectable()
export class AccountService {
  constructor(
    private readonly users: UserDaoService,
    private readonly trees: TreeDaoService,
    private readonly links: LinkDaoService,
    private readonly analytics: AnalyticsDaoService,
    private readonly files: UserFilesService,
    @Inject(FIREBASE_AUTH) private readonly auth: Auth,
  ) {}

  /** The visitor markers are left out: they are hashes about other people, deleted after two days. */
  async export(uid: string): Promise<AccountExport> {
    const [profile, trees] = await Promise.all([this.users.findByUid(uid), this.trees.findByOwner(uid)]);
    const pages = await Promise.all(
      trees.map(async (tree) => {
        const [links, daily] = await Promise.all([
          this.links.list(tree.id),
          this.analytics.dailySince(tree.id, '0000-00-00'),
        ]);
        return { ...tree, links, dailyAnalytics: [...daily.values()] };
      }),
    );
    return { exportedAt: new Date().toISOString(), profile, pages };
  }

  /**
   * Deletes the account: images, pages (freeing their names), profile, then the sign-in itself.
   * The sign-in goes last, so after a failure the user can sign in again and repeat the request.
   */
  async delete(user: AuthUser, now = new Date()): Promise<void> {
    if (now.getTime() / 1000 - user.authTime > RECENT_SIGN_IN_SECONDS) {
      throw new ForbiddenException(
        coded('REAUTH_REQUIRED', 'Sign out, sign in again, then delete your account'),
      );
    }
    if (!this.files.isConfigured()) {
      throw new ServiceUnavailableException(
        coded('ACCOUNT_DELETION_UNAVAILABLE', 'Account deletion is not available right now'),
      );
    }

    // Ends every session, so another tab can't add data meanwhile. It also needs the same Auth
    // write access as deleteUser, so a missing role fails here, before anything is deleted.
    await this.auth.revokeRefreshTokens(user.uid);
    await this.files.deleteAll(user.uid);
    for (const tree of await this.trees.findByOwner(user.uid)) {
      await this.trees.delete(tree);
    }
    await this.users.delete(user.uid);
    await this.auth.deleteUser(user.uid);
  }
}
