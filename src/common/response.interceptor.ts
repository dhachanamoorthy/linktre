import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { map, Observable } from 'rxjs';
import { RESPONSE_MESSAGE, ResponseMessageMeta } from './decorators';

export interface Envelope<T> {
  status: number;
  code: string;
  msg: string;
  data: T | null;
}

/**
 * Wraps every successful handler result as `{ status, code, msg, data }`.
 * Handlers return plain data; set code/msg with `@ResponseMessage()`.
 * Handlers that use `@Res()` (the click redirect) send their own response.
 */
@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, Envelope<T>> {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<Envelope<T>> {
    const handler = context.getHandler();
    const meta = this.reflector.getAllAndOverride<ResponseMessageMeta | undefined>(
      RESPONSE_MESSAGE,
      [handler, context.getClass()],
    ) ?? { code: 'OK', msg: 'Success' };
    // Nest sets the status code only after interceptors run, so derive it here.
    const method = context.switchToHttp().getRequest<Request>().method;
    const status =
      this.reflector.get<number | undefined>(HTTP_CODE_METADATA, handler) ??
      (method === 'POST' ? 201 : 200);

    return next.handle().pipe(map((data) => ({ status, ...meta, data: data ?? null })));
  }
}
