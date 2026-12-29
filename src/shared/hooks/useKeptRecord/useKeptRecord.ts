import { useState } from 'react';

import { isHttpError } from '@/shared/errors/HttpError.ts';

/** Whether the server will not give this record: the role does not open it, or it is not there. */
export function isReadRefused(error: unknown): boolean {
  return isHttpError(error) && (error.status === 403 || error.status === 404);
}

/**
 * The record an open form stands on, kept while its read starts over behind the form.
 *
 * @remarks
 * After a changed role a read without an answer loses its data
 * (`shared/tenancy/organization-queries.ts`); a drawer that closed for that would take what was
 * typed with it. The copy goes with the opening: another id, or the server's refusal
 * ({@link isReadRefused}), drops it.
 *
 * @param id What the form is open on; undefined while it is closed.
 */
export function useKeptRecord<T>(
  id: string | undefined,
  record: T | undefined,
  refused: boolean,
): T | undefined {
  const [kept, setKept] = useState<{ id: string; record: T } | null>(null);
  const usable = kept !== null && kept.id === id && !refused;
  if (id !== undefined && record !== undefined && !refused) {
    if (!usable || kept.record !== record) setKept({ id, record });
  } else if (kept !== null && !usable) setKept(null);
  return record ?? (usable ? kept.record : undefined);
}
