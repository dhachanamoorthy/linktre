import {
  ArgumentsHost,
  BadRequestException,
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { RESPONSE_MESSAGE } from './decorators';
import { coded } from './errors';
import { ResponseInterceptor } from './response.interceptor';

describe('ResponseInterceptor', () => {
  const handler = () => undefined;
  const ctxFor = (method: string) =>
    ({
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => ({ method }) }),
    }) as unknown as ExecutionContext;
  const next = (data: unknown): CallHandler => ({ handle: () => of(data) });

  afterEach(() => {
    Reflect.deleteMetadata(RESPONSE_MESSAGE, handler);
    Reflect.deleteMetadata(HTTP_CODE_METADATA, handler);
  });

  it('wraps data with defaults', async () => {
    const interceptor = new ResponseInterceptor(new Reflector());
    await expect(lastValueFrom(interceptor.intercept(ctxFor('GET'), next({ a: 1 })))).resolves.toEqual({
      status: 200,
      code: 'OK',
      msg: 'Success',
      data: { a: 1 },
    });
  });

  it('uses 201 for POST, @HttpCode when set, and @ResponseMessage', async () => {
    const interceptor = new ResponseInterceptor(new Reflector());
    Reflect.defineMetadata(RESPONSE_MESSAGE, { code: 'MADE', msg: 'Made' }, handler);
    await expect(lastValueFrom(interceptor.intercept(ctxFor('POST'), next(null)))).resolves.toEqual({
      status: 201,
      code: 'MADE',
      msg: 'Made',
      data: null,
    });
    Reflect.defineMetadata(HTTP_CODE_METADATA, 202, handler);
    const res = await lastValueFrom(interceptor.intercept(ctxFor('POST'), next(undefined)));
    expect(res.status).toBe(202);
    expect(res.data).toBeNull();
  });
});

describe('AllExceptionsFilter', () => {
  function run(exception: unknown, headersSent = false) {
    const json = jest.fn();
    const res = { headersSent, status: jest.fn(() => ({ json })) };
    const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
    new AllExceptionsFilter().catch(exception, host);
    return { res, json };
  }

  it('uses coded bodies', () => {
    const { res, json } = run(new NotFoundException(coded('TREE_NOT_FOUND', 'Page not found')));
    expect(res.status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({ status: 404, code: 'TREE_NOT_FOUND', msg: 'Page not found', data: null });
  });

  it('names plain HTTP errors after their status', () => {
    const { json } = run(new HttpException('Slow down', HttpStatus.TOO_MANY_REQUESTS));
    expect(json).toHaveBeenCalledWith({ status: 429, code: 'TOO_MANY_REQUESTS', msg: 'Slow down', data: null });
  });

  it('lists validation messages', () => {
    const { json } = run(new BadRequestException(['name must be x', 'url must be y']));
    expect(json).toHaveBeenCalledWith({
      status: 400,
      code: 'VALIDATION_FAILED',
      msg: 'Validation failed',
      data: null,
      errors: ['name must be x', 'url must be y'],
    });
  });

  it('hides unexpected errors behind a 500', () => {
    const { json } = run(new Error('database password is hunter2'));
    expect(json).toHaveBeenCalledWith({ status: 500, code: 'INTERNAL_ERROR', msg: 'Internal server error', data: null });
  });

  it('does nothing when the response was already sent', () => {
    const { res } = run(new Error('late'), true);
    expect(res.status).not.toHaveBeenCalled();
  });
});
