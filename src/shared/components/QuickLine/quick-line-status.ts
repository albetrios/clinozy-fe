import type { QuickLineStatus } from './quick-line.types.ts';

/** A list's read as the quick line takes it: rows read before stay searchable when a refresh fails. */
export function quickLineStatusOf(read: {
  data: unknown;
  isError: boolean;
}): QuickLineStatus {
  if (read.data !== undefined) return 'ready';
  return read.isError ? 'failed' : 'loading';
}
