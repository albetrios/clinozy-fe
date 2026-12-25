import { onceAsync } from '@/lib/lazy-module.ts';

/**
 * The early reads' own chunk (see `shell-data-prefetch.ts`): asked for by the shell route's
 * loader and by a sign-in, both in the entry chunk, which must not carry the reads.
 */
export const loadShellDataPrefetch = onceAsync(() => import('./shell-data-prefetch.ts'));
