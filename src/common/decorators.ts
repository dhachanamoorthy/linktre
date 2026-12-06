import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { AuthUser } from './auth-user';

export const IS_PUBLIC = 'isPublic';
/** Skips the global AuthGuard for a route or controller. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const RESPONSE_MESSAGE = 'responseMessage';
export interface ResponseMessageMeta {
  code: string;
  msg: string;
}
/** Sets `code` and `msg` in the success envelope built by ResponseInterceptor. */
export const ResponseMessage = (code: string, msg: string) =>
  SetMetadata(RESPONSE_MESSAGE, { code, msg } satisfies ResponseMessageMeta);

/** The verified caller set by AuthGuard. Only use it on authenticated routes. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
  return req.user;
});
