import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Auth } from 'firebase-admin/auth';
import { AuthGuard } from './auth.guard';
import { IS_PUBLIC } from './decorators';

function contextFor(headers: Record<string, string | undefined>) {
  const request: { headers: Record<string, string | undefined>; user?: unknown } = { headers };
  const ctx = {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { ctx, request };
}

describe('AuthGuard', () => {
  let reflector: Reflector;
  let verifyIdToken: jest.Mock;
  let guard: AuthGuard;

  beforeEach(() => {
    reflector = new Reflector();
    verifyIdToken = jest.fn();
    guard = new AuthGuard(reflector, { verifyIdToken } as unknown as Auth);
  });

  it('lets public routes through without a token', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => key === IS_PUBLIC);
    await expect(guard.canActivate(contextFor({}).ctx)).resolves.toBe(true);
    expect(verifyIdToken).not.toHaveBeenCalled();
  });

  it.each([{}, { authorization: 'Bearer' }, { authorization: 'Basic abc' }, { authorization: 'token abc' }])(
    'rejects %j as TOKEN_MISSING',
    async (headers) => {
      const err = await guard.canActivate(contextFor(headers).ctx).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(UnauthorizedException);
      expect((err as UnauthorizedException).getResponse()).toMatchObject({ code: 'TOKEN_MISSING' });
    },
  );

  it('verifies with revocation check and attaches the user', async () => {
    verifyIdToken.mockResolvedValue({
      uid: 'u1',
      email: 'a@b.c',
      phone_number: '+15550000000',
      name: 'Ann',
      picture: 'https://p.example.com/a.png',
      auth_time: 1_700_000_000,
    });
    const { ctx, request } = contextFor({ authorization: 'Bearer tok' });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(verifyIdToken).toHaveBeenCalledWith('tok', true);
    expect(request.user).toEqual({
      uid: 'u1',
      email: 'a@b.c',
      phone: '+15550000000',
      name: 'Ann',
      picture: 'https://p.example.com/a.png',
      authTime: 1_700_000_000,
    });
  });

  it('fills missing claims with null', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'u2', name: 42 });
    const { ctx, request } = contextFor({ authorization: 'Bearer tok' });
    await guard.canActivate(ctx);
    expect(request.user).toEqual({ uid: 'u2', email: null, phone: null, name: null, picture: null, authTime: 0 });
  });

  it.each([
    ['auth/id-token-revoked', 'TOKEN_REVOKED'],
    ['auth/id-token-expired', 'TOKEN_INVALID'],
    [undefined, 'TOKEN_INVALID'],
  ])('maps %s to %s', async (firebaseCode, code) => {
    verifyIdToken.mockRejectedValue(Object.assign(new Error('x'), { code: firebaseCode }));
    const err = await guard.canActivate(contextFor({ authorization: 'Bearer tok' }).ctx).catch((e: unknown) => e);
    expect((err as UnauthorizedException).getResponse()).toMatchObject({ code });
  });
});
