import { useCallback, useMemo, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';

import type {
  RxCatalog,
  RxCatalogMedicine,
} from '@/shared/api/app/prescriptions-contracts.ts';

import type { RxFormValues } from '../rx-form.ts';
import { readableRxPadLines, readRxPad, RX_PAD_LINES_MAX } from '../rx-pad.ts';
import { useRxAddLines } from '../use-rx-add-lines.ts';
import { type RxPadText, rxPadTextAfterAdd } from './rx-pad-text.ts';
import type { RxPadHoldProps } from './RxPadHold.tsx';

/** The Pad's medicines while the store is read. */
const NO_MEDICINES: readonly RxCatalogMedicine[] = [];

/** The Pad's text and the question a save asks about it. */
export interface RxPadSaveHold {
  /** The Pad's text, for the drawer to hand the Pad ({@link RxPadTextContext}). */
  padText: RxPadText;
  /** The Pad holds text: closing the drawer would lose it ("Discard changes?"). */
  hasPadText: boolean;
  /**
   * The drawer save's question (`useDrawerSave`'s `ask`, after the allergy check and the rules):
   * true when it asks — `go` saves once it is answered, the allergy check first again.
   */
  ask: (go: () => void) => boolean;
  /**
   * A save would ask: the Pad holds lines its question has not been answered for. A save with no
   * medicine in the form then asks, in place of "Add a medicine".
   */
  asks: () => boolean;
  /** The question's props (closed when not asking). */
  question: RxPadHoldProps;
  /**
   * The save is checking or writing (M2): the Pad is read-only until it is done, so nothing is
   * written in it that the save would not see. The drawer's composer sets it each render.
   */
  lock: (busy: boolean) => void;
}

/**
 * The Rx Pad at a save (bug 158): the Pad's text is the drawer's, so a save sees it. An empty Pad
 * saves at once; lines in it stop the save with a question — "Add and save" adds the readable
 * ones as "Add N medicines" does (toast, the 30 cap) and then saves, the allergy check looking at
 * them too; "Save without them" saves the form as it is. Lines that name no medicine, and lines
 * past the ones the Pad reads, are said in the question, never dropped unsaid. The question knows
 * the room the prescription has left: when not every line fits, it says how many do and offers to
 * add those without saving — the rest stay in the Pad — or, with no room, only to save without
 * them. While the save checks or writes the Pad is read-only ({@link RxPadSaveHold.lock}). It is one step of
 * the drawer's one save: a second press while it asks, or a second answer, does nothing; ×, Esc or
 * the backdrop saves nothing. Once answered, the Pad's text as it was left is not asked about again
 * — a save the allergy check then holds goes on without the question; a Pad written in since asks
 * again.
 */
export function useRxPadSaveHold({
  form,
  catalog,
}: {
  form: UseFormReturn<RxFormValues>;
  /** The medicines the Pad reads its lines against; undefined while they are read. */
  catalog: RxCatalog | undefined;
}): RxPadSaveHold {
  const medicines = catalog?.medicines ?? NO_MEDICINES;
  const [shownText, setShownText] = useState('');
  // The text as last set, for a save that reads it after a wait (the allergy check's read).
  const textNow = useRef('');
  const setText = useCallback((next: string) => {
    textNow.current = next;
    setShownText(next);
  }, []);
  const [readOnly, setReadOnly] = useState(false);
  const padText = useMemo(
    () => ({ text: shownText, setText, readOnly }),
    [shownText, setText, readOnly],
  );
  const [open, setOpen] = useState(false);
  // The save waiting on the answer; taken by the first answer, so a second one does nothing.
  const waiting = useRef<(() => void) | null>(null);
  // The Pad's text the question was last answered for.
  const answered = useRef<string | null>(null);
  const { addPadLines, room } = useRxAddLines(form);

  const asks = () =>
    textNow.current !== answered.current &&
    readRxPad(textNow.current, medicines).lines.length > 0;

  const answer = (add: boolean) => {
    const go = waiting.current;
    if (!go) return;
    waiting.current = null;
    setOpen(false);
    let rest = textNow.current;
    if (add) {
      const read = readRxPad(rest, medicines);
      const readable = readableRxPadLines(read);
      const fitsAll = readable.length <= room();
      const count = addPadLines(readable, read.unread.length);
      rest = rxPadTextAfterAdd(readable, count, read.unread);
      setText(rest);
      // Only some fitted: they are added, the rest stay in the Pad and nothing is saved (M3)
      if (!fitsAll) return;
    }
    answered.current = rest;
    go();
  };

  const pad = open ? readRxPad(shownText, medicines) : null;
  const readable = pad ? readableRxPadLines(pad).length : 0;
  return {
    padText,
    hasPadText: shownText.trim() !== '',
    ask: (go) => {
      if (waiting.current) return true;
      if (!asks()) return false;
      waiting.current = go;
      setOpen(true);
      return true;
    },
    asks,
    question: {
      open,
      readable,
      // The room is read as the question shows: the form does not change under it
      fits: open ? Math.min(readable, room()) : 0,
      unreadable: pad
        ? pad.lines.flatMap((line) => (line.kind === 'unreadable' ? [line.text] : []))
        : [],
      unread: pad?.unread.length ?? 0,
      readMax: RX_PAD_LINES_MAX,
      onAdd: () => answer(true),
      onWithout: () => answer(false),
      onDismiss: () => {
        waiting.current = null;
        setOpen(false);
      },
    },
    lock: (busy) => {
      if (busy !== readOnly) setReadOnly(busy);
    },
  };
}
