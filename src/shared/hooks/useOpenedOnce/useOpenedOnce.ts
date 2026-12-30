import { useState } from 'react';

/**
 * Whether a form may show: from the first moment what it starts from is `ready`, until its
 * `opening` changes — a read that starts over behind it never closes what it opened, with
 * everything typed there.
 *
 * @remarks
 * What a member may read is read again when their role changes, and loses its data when the
 * server does not answer (`shared/tenancy/organization-queries.ts`), so "read once" is never
 * "still there". A host that draws a skeleton or nothing while its data is pending asks this
 * instead of the data. A refused record is not kept here: `useDialogRouteRecord` drops it.
 *
 * @param opening What one opening is — `useDrawerSession`'s number for a drawer that stays
 * mounted between two; leave it out for a host mounted per opening.
 */
export function useOpenedOnce(ready: boolean, opening: number | string = ''): boolean {
  const [openedAt, setOpenedAt] = useState<number | string | null>(null);
  if (ready && openedAt !== opening) setOpenedAt(opening);
  return ready || openedAt === opening;
}
