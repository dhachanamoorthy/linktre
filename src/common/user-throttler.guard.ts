import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthUser } from './auth-user';

/**
 * Global rate limit (APP_GUARD, registered after AuthGuard so `req.user` is set). Signed-in callers are
 * counted per user id, so one account cannot run up Firestore writes from many IPs; public routes
 * (no user) per client IP, which honours `trust proxy` (main.ts). Limits are per route: the default in
 * app.module.ts, tightened with `@Throttle` on public routes; `@SkipThrottle()` opts out.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const uid = (req.user as AuthUser | undefined)?.uid;
    return Promise.resolve(uid ? `uid:${uid}` : String(req.ip ?? ''));
  }
}
