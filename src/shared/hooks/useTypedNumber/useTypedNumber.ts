import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  MONEY_DIGITS,
  type NumberRefusal,
  readTypedNumber,
  type TypedNumber,
} from '@/lib/number-text.ts';
import {
  ITEMS_FIELD_KEYS,
  ITEMS_FIELD_NS,
} from '@/shared/forms/ItemsField/items-field.constants.ts';
import { useNumberMarks } from '@/shared/hooks/useNumberMarks/index.ts';

/** Why each refusal refuses, in words. */
const REFUSAL_KEYS: Readonly<Record<NumberRefusal, string>> = {
  whole: ITEMS_FIELD_KEYS.qtyWhole,
  places: ITEMS_FIELD_KEYS.qtyPlaces,
  number: ITEMS_FIELD_KEYS.qtyNumber,
  least: ITEMS_FIELD_KEYS.qtyAtLeast,
  long: ITEMS_FIELD_KEYS.numberLong,
};

/** The longest word remembered from an empty box ("rupees"), with room to spare. */
const WORD_MAX_LENGTH = 20;

/** What {@link useTypedNumber} gives a number control. */
export interface TypedNumberField<TValue> {
  /** What is refused, as typed, for the box to go on showing; `null` when nothing is. */
  refused: string | null;
  /** Why it is refused, in words, for the box to say — not while it is still being typed. */
  message: string | undefined;
  /** Why it is refused, for what holds a save (`refused-number.ts`) — said there at any time. */
  reason: string | undefined;
  /**
   * Read a keystroke or a paste. `shown` is what the box showed before it. A refused read is
   * remembered here, and the form gets back the value from before the typing began — once the box
   * is left when it is still `open`.
   */
  read: (typed: string, shown: string) => TypedNumber;
  /** Refuse a read the control itself cannot take. */
  refuse: (typed: string, why: NumberRefusal, open?: boolean) => void;
  /** The box took the focus: `value` is what a refusal gives back. */
  enter: (value: TValue) => void;
  /**
   * The box lost the focus. A refusal stays, said now, until it is corrected.
   *
   * @returns True while something is refused: whatever saves on leaving must not.
   */
  leave: () => boolean;
  /** The control set a value itself (a step, a quick pick): nothing is refused any more. */
  accept: () => void;
}

/**
 * The typing half of every number box — the drawers' number field and stepper, the items rows'
 * cell — so all of them read, and refuse, alike: what is typed is held whole or refused in words,
 * never changed in silence — in the digits of any script and the marks of the person's format locale.
 *
 * @remarks
 * Two things need memory between keystrokes. Letters are dropped from an empty box as they are
 * typed, so the word they began is kept and read with what follows: "Rs.500" typed key by key is
 * 500, not .500. And a refusal holds the value the form keeps meanwhile; once the box is left it
 * lapses by itself when the form's value moves on from that one (a quick pick, a reset). Never while
 * the person is in the box: a value may answer late (an invoice's Final waits for the server).
 */
export function useTypedNumber<TValue>({
  value,
  restore,
  decimals,
  digits = MONEY_DIGITS,
  min = 0,
}: {
  /** The form's value now. */
  value: TValue;
  /** Give the form back the value from before what is refused was typed. */
  restore: (value: TValue) => void;
  decimals: number;
  /** The most digits before the point. */
  digits?: number;
  /** The least the box takes, for its words. */
  min?: number;
}): TypedNumberField<TValue> {
  const { t } = useTranslation(ITEMS_FIELD_NS);
  const marks = useNumberMarks();
  const word = useRef('');
  const entered = useRef<{ value: TValue } | null>(null);
  const [focused, setFocused] = useState(false);
  const [refusal, setRefusal] = useState<{
    typed: string;
    why: NumberRefusal;
    held: TValue;
    open: boolean;
    /** The form's value has come back to `held`: from now on, any other value is a new one. */
    settled: boolean;
  } | null>(null);
  const before = () => (entered.current ? entered.current.value : value);
  // What is still being typed leaves the form as it is; the rest takes it back to the start.
  const refuse = (typed: string, why: NumberRefusal, open = false) => {
    setRefusal({
      typed,
      why,
      open,
      held: open ? value : before(),
      settled: false,
    });
    if (!open) restore(before());
  };
  if (refusal && !focused) {
    // The value may come back late (an invoice's Final); only a move on from it lapses the refusal.
    if (refusal.held === value && !refusal.settled)
      setRefusal({ ...refusal, settled: true });
    else if (refusal.held !== value && refusal.settled) setRefusal(null);
  }
  const reason = refusal
    ? t(REFUSAL_KEYS[refusal.why], { digits, places: decimals, min })
    : undefined;
  return {
    refused: refusal?.typed ?? null,
    message: refusal?.open ? undefined : reason,
    reason,
    read: (typed, shown) => {
      const text = shown === '' ? word.current + typed : typed;
      const read = readTypedNumber(text, decimals, digits, marks);
      const nothing = read.kind === 'figure' && read.text === '' && typed !== '';
      word.current = nothing ? text.slice(-WORD_MAX_LENGTH) : '';
      if (read.kind === 'refused') refuse(read.typed, read.why, read.open);
      else setRefusal(null);
      return read;
    },
    refuse,
    enter: (current) => {
      // Back in a box still refusing, the value from before it stands.
      if (!refusal) entered.current = { value: current };
      setFocused(true);
    },
    leave: () => {
      word.current = '';
      setFocused(false);
      if (refusal?.open) refuse(refusal.typed, refusal.why);
      return refusal !== null;
    },
    accept: () => {
      word.current = '';
      setRefusal(null);
    },
  };
}
