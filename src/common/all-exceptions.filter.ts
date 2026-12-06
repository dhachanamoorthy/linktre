import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Turns every error into `{ status, code, msg, data: null, errors? }`.
 * `code` comes from `coded()` bodies, otherwise from the HTTP status name (e.g. NOT_FOUND).
 * Validation failures put the individual messages in `errors`.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let msg = 'Internal server error';
    let errors: string[] | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = HttpStatus[status] ?? 'ERROR';
      const body = exception.getResponse();
      if (typeof body === 'string') {
        msg = body;
      } else if (body && typeof body === 'object') {
        const b = body as { code?: unknown; message?: unknown };
        if (typeof b.code === 'string') code = b.code;
        if (Array.isArray(b.message)) {
          code = 'VALIDATION_FAILED';
          msg = 'Validation failed';
          errors = b.message.map(String);
        } else if (typeof b.message === 'string') {
          msg = b.message;
        }
      }
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : exception);
    }

    res.status(status).json({ status, code, msg, data: null, ...(errors && { errors }) });
  }
}
