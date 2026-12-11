import type { NextFunction, Request, Response } from 'express';

/**
 * Headers for every response (applied in AppModule). The API serves JSON and the Swagger UI, never
 * pages meant to be framed. No Referrer-Policy: it would also apply to the `/r/` redirect and change
 * what destination sites see as the referrer.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}
