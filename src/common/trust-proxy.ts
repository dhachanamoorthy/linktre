import type { INestApplication } from '@nestjs/common';

/** Proxies in front of the API when TRUST_PROXY is unset: Cloud Run's or Render's front end. */
export const DEFAULT_TRUST_PROXY_HOPS = 1;
const MAX_HOPS = 10;

/**
 * TRUST_PROXY: how many proxies in front of the API append to `X-Forwarded-For`. Express then takes
 * the client IP that many entries from the right, so what a client writes into the header itself is
 * ignored. Too high and clients can pick their own IP (and dodge per-IP rate limits); too low and every
 * visitor shares the proxy's IP. 0 = clients connect directly.
 */
export function trustProxyHops(raw: string | undefined): number {
  const value = (raw ?? '').trim();
  if (value === '') return DEFAULT_TRUST_PROXY_HOPS;
  if (!/^\d+$/.test(value) || Number(value) > MAX_HOPS) {
    throw new Error(`TRUST_PROXY must be a whole number of proxy hops from 0 to ${MAX_HOPS}, got "${raw}"`);
  }
  return Number(value);
}

/** Sets Express's `trust proxy` from TRUST_PROXY. Used by main.ts and the e2e tests. */
export function applyTrustProxy(app: INestApplication, env: NodeJS.ProcessEnv = process.env): number {
  const hops = trustProxyHops(env.TRUST_PROXY);
  (app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void }).set('trust proxy', hops);
  return hops;
}
