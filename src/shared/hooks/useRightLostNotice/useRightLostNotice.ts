import { useEffect, useRef } from 'react';

import { notify } from '@/shared/notify/index.ts';

/**
 * Tell the member, once, that their role lost the right to save the form they have open: the
 * form stays, view only, and `message` says why. Nothing for a member who never held it, or
 * whose access is not known yet.
 *
 * @param held Whether the member may save this form; undefined while that is not known.
 */
export function useRightLostNotice(held: boolean | undefined, message: string): void {
  const had = useRef(false);
  useEffect(() => {
    if (held === undefined) return;
    if (had.current && !held) notify.warning(message);
    had.current = held;
  }, [held, message]);
}
