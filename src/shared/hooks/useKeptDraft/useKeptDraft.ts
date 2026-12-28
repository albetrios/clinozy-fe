import { useCallback, useSyncExternalStore } from 'react';

import { readDraft, subscribeDrafts, writeDraft } from './kept-drafts.ts';

/**
 * A text box's value that outlives the box: kept under `key` while the member looks at another
 * section or person, and back when they return (`kept-drafts.ts`). Boxes with the same key
 * share one text.
 *
 * @returns The text and its setter, as `useState` does.
 */
export function useKeptDraft(key: string): [string, (text: string) => void] {
  const text = useSyncExternalStore(subscribeDrafts, () => readDraft(key));
  const setText = useCallback((next: string) => writeDraft(key, next), [key]);
  return [text, setText];
}
