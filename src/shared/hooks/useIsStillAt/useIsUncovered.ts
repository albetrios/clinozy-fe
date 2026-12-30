import { type ParsedLocation, useLocation, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

import { CROSS_ROOM_PARAM } from '@/shared/app/app-referrer.ts';

import { useIsStillAt } from './useIsStillAt.ts';

/** What the URL opens over a page: another room's drawer in its search, Settings in its hash. */
const openedOver = ({ search, hash }: ParsedLocation): string =>
  JSON.stringify([(search as Record<string, unknown>)[CROSS_ROOM_PARAM] ?? '', hash]);

/**
 * {@link useIsStillAt}, and nothing opened over the page since — asked by a late answer that opens
 * something new (a smart note's prescription, a kit's, a started visit). The page's address is the
 * same under another room's drawer or Settings, and moving on would take the form open there away
 * (bug 62). A drawer's own close asks `useIsStillAt`: it leaves what is over it in place.
 */
export function useIsUncovered(within?: string): () => boolean {
  const router = useRouter();
  const isStillAt = useIsStillAt(within);
  const over = useLocation({ select: openedOver });
  return useCallback(
    () => isStillAt() && openedOver(router.state.location) === over,
    [router, isStillAt, over],
  );
}
