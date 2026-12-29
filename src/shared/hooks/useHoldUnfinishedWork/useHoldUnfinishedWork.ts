import { useEffect } from 'react';

import { holdUnfinishedWork } from '@/lib/unfinished-work.ts';

/**
 * Keeps an automatic update waiting while `active`: text typed outside a drawer, a step that a
 * reload would lose. A drawer needs none, its open form already holds.
 */
export function useHoldUnfinishedWork(active: boolean): void {
  useEffect(() => (active ? holdUnfinishedWork() : undefined), [active]);
}
