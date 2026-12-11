import { NotFoundException } from '@nestjs/common';
import { isDocId, LinkIdPipe, TreeIdPipe } from './ids';

describe('isDocId', () => {
  it.each(['aB3dE6gH9jK2mN5pQ8sT', 'seed-demo-creator', 'a_b', 'x'])('accepts %s', (id) => {
    expect(isDocId(id)).toBe(true);
  });

  it.each(['', '.', '..', 'a/b', '../trees/x', '__x__', '__name__', 'a b', 'é', 'a'.repeat(129)])(
    'rejects %j',
    (id) => {
      expect(isDocId(id)).toBe(false);
    },
  );

  it('rejects non-strings', () => {
    expect(isDocId(undefined)).toBe(false);
    expect(isDocId(['abc'])).toBe(false);
  });
});

describe('id pipes', () => {
  it('pass valid ids through', () => {
    expect(TreeIdPipe.transform('abc')).toBe('abc');
  });

  it('turn impossible ids into the usual 404', () => {
    expect(() => TreeIdPipe.transform('__x__')).toThrow(NotFoundException);
    let error: unknown;
    try {
      LinkIdPipe.transform('a/b');
    } catch (err) {
      error = err;
    }
    expect((error as NotFoundException).getResponse()).toEqual({ code: 'LINK_NOT_FOUND', message: 'Link not found' });
  });
});
