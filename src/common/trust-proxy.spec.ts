import { DEFAULT_TRUST_PROXY_HOPS, trustProxyHops } from './trust-proxy';

describe('trustProxyHops', () => {
  it('defaults to one proxy', () => {
    expect(trustProxyHops(undefined)).toBe(DEFAULT_TRUST_PROXY_HOPS);
    expect(trustProxyHops(' ')).toBe(1);
  });

  it.each([
    ['0', 0],
    ['2', 2],
    [' 3 ', 3],
  ])('reads %j as %d', (raw, hops) => {
    expect(trustProxyHops(raw)).toBe(hops);
  });

  it.each(['true', '-1', '1.5', '11', 'loopback', '10.0.0.0/8'])('rejects %j', (raw) => {
    expect(() => trustProxyHops(raw)).toThrow(/TRUST_PROXY/);
  });
});
