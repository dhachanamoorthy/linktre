import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Auth } from 'firebase-admin/auth';
import { FIREBASE_AUTH } from '../firebase/firebase.constants';
import { AuthUser } from './auth-user';
import { IS_PUBLIC } from './decorators';
import { coded } from './errors';

/**
 * Global guard (registered as APP_GUARD). Every route needs
 * `Authorization: Bearer <Firebase ID token>` unless it is marked `@Public()`.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(FIREBASE_AUTH) private readonly auth: Auth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException(coded('TOKEN_MISSING', 'Missing bearer token'));
    }

    try {
      const decoded = await this.auth.verifyIdToken(token, true);
      req.user = {
        uid: decoded.uid,
        email: decoded.email ?? null,
        phone: decoded.phone_number ?? null,
        name: typeof decoded.name === 'string' ? decoded.name : null,
        picture: decoded.picture ?? null,
        authTime: decoded.auth_time ?? 0,
      };
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === 'auth/id-token-revoked') {
        throw new UnauthorizedException(coded('TOKEN_REVOKED', 'Token revoked; sign in again'));
      }
      throw new UnauthorizedException(coded('TOKEN_INVALID', 'Invalid or expired token'));
    }
  }
}
