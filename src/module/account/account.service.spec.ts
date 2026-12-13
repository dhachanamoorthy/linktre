import type { Auth } from 'firebase-admin/auth';
import type { AuthUser } from '../../common/auth-user';
import type { AnalyticsDaoService } from '../analytics/analytics.dao.service';
import type { LinkDaoService } from '../link/link.dao.service';
import type { TreeDaoService } from '../tree/tree.dao.service';
import type { UserDaoService } from '../user/user.dao.service';
import { AccountService, RECENT_SIGN_IN_SECONDS } from './account.service';
import type { UserFilesService } from './user-files.service';

const NOW = new Date('2026-05-01T12:00:00Z');
const signedIn = (secondsAgo: number) =>
  ({ uid: 'u1', authTime: NOW.getTime() / 1000 - secondsAgo }) as AuthUser;

describe('AccountService', () => {
  let calls: string[];
  let configured: boolean;
  let revoke: jest.Mock;
  let service: AccountService;

  const record = (name: string) =>
    jest.fn((...args: unknown[]) => {
      const id = typeof args[0] === 'string' ? args[0] : (args[0] as { id: string }).id;
      calls.push(`${name} ${id}`);
      return Promise.resolve();
    });

  beforeEach(() => {
    calls = [];
    configured = true;
    revoke = record('revoke');
    service = new AccountService(
      { delete: record('profile'), findByUid: () => Promise.resolve(null) } as unknown as UserDaoService,
      {
        findByOwner: () => Promise.resolve([{ id: 't1' }, { id: 't2' }]),
        delete: record('tree'),
      } as unknown as TreeDaoService,
      { list: (id: string) => Promise.resolve([{ id: `${id}-link` }]) } as unknown as LinkDaoService,
      {
        dailySince: () => Promise.resolve(new Map([['2026-04-30', { date: '2026-04-30', views: 2 }]])),
      } as unknown as AnalyticsDaoService,
      { isConfigured: () => configured, deleteAll: record('files') } as unknown as UserFilesService,
      { revokeRefreshTokens: revoke, deleteUser: record('sign-in') } as unknown as Auth,
    );
  });

  it('exports each page with its links and analytics', async () => {
    const data = await service.export('u1');
    expect(data.pages).toEqual([
      { id: 't1', links: [{ id: 't1-link' }], dailyAnalytics: [{ date: '2026-04-30', views: 2 }] },
      { id: 't2', links: [{ id: 't2-link' }], dailyAnalytics: [{ date: '2026-04-30', views: 2 }] },
    ]);
  });

  it('ends sessions first and removes the sign-in last', async () => {
    await service.delete(signedIn(10), NOW);
    expect(calls).toEqual(['revoke u1', 'files u1', 'tree t1', 'tree t2', 'profile u1', 'sign-in u1']);
  });

  it('refuses an old sign-in and deletes nothing', async () => {
    await expect(service.delete(signedIn(RECENT_SIGN_IN_SECONDS + 1), NOW)).rejects.toMatchObject({
      response: { code: 'REAUTH_REQUIRED' },
    });
    expect(calls).toEqual([]);
  });

  it('refuses without a storage bucket, rather than leaving the images behind', async () => {
    configured = false;
    await expect(service.delete(signedIn(10), NOW)).rejects.toMatchObject({
      response: { code: 'ACCOUNT_DELETION_UNAVAILABLE' },
    });
    expect(calls).toEqual([]);
  });

  it('deletes nothing when the service may not change Auth users', async () => {
    revoke.mockRejectedValue(new Error('PERMISSION_DENIED'));
    await expect(service.delete(signedIn(10), NOW)).rejects.toThrow('PERMISSION_DENIED');
    expect(calls).toEqual([]);
  });
});
