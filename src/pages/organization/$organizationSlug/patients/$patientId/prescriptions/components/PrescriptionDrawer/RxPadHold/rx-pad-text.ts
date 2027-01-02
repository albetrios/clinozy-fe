import { createContext, useContext } from 'react';

import type { ReadableRxPadLine } from '../rx-pad.ts';

/** The Rx Pad's text, held by the drawer (bug 158). */
export interface RxPadText {
  text: string;
  setText: (text: string) => void;
  /** The save is checking or writing: the Pad takes no text and adds nothing until it is done. */
  readOnly: boolean;
}

/**
 * The Pad's text as the drawer holds it — its save asks about lines not added, its close counts
 * them as changes. The Pad is still a scratch box: nothing in it is saved, and it is not kept
 * across a reload.
 */
export const RxPadTextContext = createContext<RxPadText | null>(null);

/**
 * The Pad's text, which the drawer holds. There is no Pad of its own: text a save and a close
 * cannot see is the bug it fixes (158), so a Pad outside the drawer's provider is a mistake.
 */
export function useRxPadText(): RxPadText {
  const held = useContext(RxPadTextContext);
  if (!held)
    throw new Error('The Rx Pad is rendered outside the drawer’s RxPadTextContext');
  return held;
}

/**
 * What the Pad keeps once its readable lines are added: the lines that did not fit (`added` of
 * them went in) and the lines past the ones it reads. A line that names no medicine goes.
 */
export const rxPadTextAfterAdd = (
  readable: readonly ReadableRxPadLine[],
  added: number,
  unread: readonly string[],
): string => [...readable.slice(added).map((line) => line.text), ...unread].join('\n');
