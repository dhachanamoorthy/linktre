import { NotFoundException, PipeTransform } from '@nestjs/common';
import { coded } from './errors';

/**
 * A document id from a URL. Firestore auto ids are 20 alphanumerics; the seed data uses readable ids
 * such as `seed-demo-creator`. Rejects anything else before it reaches Firestore: `/` (a path into
 * another collection), `.` and `..`, and the reserved `__name__` form, which Firestore answers with an
 * error (a 500) rather than "not found".
 */
export const DOC_ID_PATTERN = /^(?!__.*__$)[A-Za-z0-9_-]{1,128}$/;

export const isDocId = (value: unknown): value is string =>
  typeof value === 'string' && DOC_ID_PATTERN.test(value);

/** Route param pipe: an id that cannot exist is the same 404 as one that does not. */
class DocIdPipe implements PipeTransform<unknown, string> {
  constructor(
    private readonly code: string,
    private readonly msg: string,
  ) {}

  transform(value: unknown): string {
    if (!isDocId(value)) throw new NotFoundException(coded(this.code, this.msg));
    return value;
  }
}

export const TreeIdPipe = new DocIdPipe('TREE_NOT_FOUND', 'Page not found');
export const LinkIdPipe = new DocIdPipe('LINK_NOT_FOUND', 'Link not found');
