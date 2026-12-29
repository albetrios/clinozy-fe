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

/** Why each refusal refuses, in words. */
const REFUSAL_KEYS: Readonly<Record<NumberRefusal, string>> = {
  whole: ITEMS_FIELD_KEYS.qtyWhole,
  number: ITEMS_FIELD_KEYS.qtyNumber,
  long: ITEMS_FIELD_KEYS.numberLong,
};

/** The longest word remembered from an empty box ("rupees"), with room to spare. */
const WORD_MAX_LENGTH = 20;

/** What {@link useTypedNumber} gives a number control. */
export interface TypedNumberField<TValue> {
  /** The refused figure as typed, for the box to go on showing; `null` when none is refused. */
  refused: string | null;
  /** Why it is refused, in words. */
  message: string | undefined;
  /**
   * Read a keystroke or a paste. `shown` is what the box showed before it. A refused read is
   * remembered here, and the control gives its form {@link TypedNumberField.before} back.
   */
  read: (typed: string, shown: string) => TypedNumber;
  /** Refuse a read the control itself cannot take. */
  refuse: (typed: string, why: NumberRefusal) => void;
  /** The form's value from before the person began typing. */
  before: () => TValue;
  /** The box took the focus: `value` is what a refusal goes back to. */
  enter: (value: TValue) => void;
  /** The box lost the focus. A refusal stays until the figure is corrected. */
  leave: () => void;
  /** The control set a value itself (a step, a quick pick): nothing is refused any more. */
  accept: () => void;
}

/**
 * The typing half of every number box — the drawers' number field and stepper, the items rows'
 * cell — so all of them read, and refuse, a figure alike: what is typed is held whole or refused
 * in words, never changed in silence.
 *
 * @remarks
 * Two things need memory between keystrokes. Letters are dropped from an empty box as they are
 * typed, so the word they began is kept and read with what follows: "Rs.500" typed key by key is
 * 500, not .500. And a refusal holds the value from before the typing began; it lapses by itself
 * once the form's value moves on from that one (a quick pick, a reset).
 */
export function useTypedNumber<TValue>({
  value,
  decimals,
  digits = MONEY_DIGITS,
}: {
  /** The form's value now. */
  value: TValue;
  decimals: number;
  /** The most digits before the point. */
  digits?: number;
}): TypedNumberField<TValue> {
  const { t } = useTranslation(ITEMS_FIELD_NS);
  const word = useRef('');
  const entered = useRef<{ value: TValue } | null>(null);
  const [refusal, setRefusal] = useState<{
    typed: string;
    why: NumberRefusal;
    held: TValue;
  } | null>(null);
  const before = () => (entered.current ? entered.current.value : value);
  const refuse = (typed: string, why: NumberRefusal) =>
    setRefusal({ typed, why, held: before() });
  const standing = refusal?.held === value ? refusal : null;
  return {
    refused: standing?.typed ?? null,
    message: standing ? t(REFUSAL_KEYS[standing.why], { digits }) : undefined,
    read: (typed, shown) => {
      const text = shown === '' ? word.current + typed : typed;
      const read = readTypedNumber(text, decimals, digits);
      const nothing = read.kind === 'figure' && read.text === '' && typed !== '';
      word.current = nothing ? text.slice(-WORD_MAX_LENGTH) : '';
      if (read.kind === 'refused') refuse(read.typed, read.why);
      else setRefusal(null);
      return read;
    },
    refuse,
    before,
    enter: (current) => {
      // Back in a box still refusing, the value from before it stands.
      if (!standing) entered.current = { value: current };
    },
    leave: () => {
      word.current = '';
    },
    accept: () => {
      word.current = '';
      setRefusal(null);
    },
  };
}
