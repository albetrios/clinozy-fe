import { useLocation, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

/**
 * Whether the member is still on the page this was read on — asked by a way out that a late answer
 * takes. On a slow connection a save can be answered after the member opened something else: the
 * record is saved, but its "close" belongs to the page it was pressed on, and must not move the one
 * on screen now (bug 62: a save for one patient closing the next patient's file).
 *
 * The question keeps the path of the render it came from, so a save's callback asks about the page
 * it was started on. Not for a toast's own link ("Open file"): that one is pressed on purpose.
 *
 * @param within A path it holds for, everything under it included — a whole patient's file; without
 * one, the open page alone.
 */
export function useIsStillAt(within?: string): () => boolean {
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  const path = within ?? pathname;
  return useCallback(() => {
    const now = router.state.location.pathname;
    return now === path || (within !== undefined && now.startsWith(`${path}/`));
  }, [router, path, within]);
}
