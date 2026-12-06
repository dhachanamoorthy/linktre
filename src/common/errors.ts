/**
 * Body for a Nest HttpException that carries a machine-readable code, e.g.
 * `throw new NotFoundException(coded('TREE_NOT_FOUND', 'Page not found'))`.
 * AllExceptionsFilter copies `code` and `message` into the error envelope.
 */
export function coded(code: string, message: string): { code: string; message: string } {
  return { code, message };
}
