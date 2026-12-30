import type { NumberMarks } from '@/lib/number-marks.ts';

import { nameNumbers, type QuickLineSearchable, wordFit } from './quick-line-match.ts';

/*
 * "Item + quantity" (bug 52): whether a bare number in a line is part of an item's name ("sunscreen
 * 50", "peel package 4") or how many ("chemical peel 4"). One rule for every line that takes a
 * quantity; the lines hand over their catalogue and nothing else.
 */

/** A part of a line that is no shorthand: a word, or a bare number that may be the quantity. */
export interface QuickLinePart {
  text: string;
  /** The number's plain digits; null for a word. */
  digits: string | null;
}

/** From here a number after a name the list lacks is a strength ("Flubolt 400"), not a count. */
const STRENGTH_MIN = 100;

/** How closely an entry has to fit: its own name, then its keywords too, then letters in order. */
const FITS = ['label', 'keywords', 'letters'] as const;

/** Whether a name carries all these numbers — each of the name's stands for one of the line's. */
function allCarried(numbers: readonly string[], carried: readonly string[]): boolean {
  const left = [...carried];
  return numbers.every((number) => {
    const at = left.indexOf(number);
    if (at === -1) return false;
    left.splice(at, 1);
    return true;
  });
}

/**
 * Which part of a line is its quantity, or -1 for none. Closest fit first — so no number is kept
 * for an item that only shares some letters while another is named — an item whose name has every
 * number wins; else one number, the last that leaves a match, is the quantity. For a name the list
 * lacks: a second number is the quantity, and so is a lone one under {@link STRENGTH_MIN} that no
 * listed name carries.
 */
export function quantityPart(
  parts: readonly QuickLinePart[],
  catalog: readonly QuickLineSearchable[],
  marks: NumberMarks,
): number {
  const words = parts.filter((part) => part.digits === null).map((part) => part.text);
  const numbers = parts.flatMap(({ digits }, index) =>
    digits === null ? [] : [{ digits, index }],
  );
  const last = numbers.at(-1);
  if (!last) return -1;

  for (const fit of FITS) {
    const names = catalog
      .filter((entry) => words.every((word) => wordFit(word, entry, fit)))
      .map((entry) => nameNumbers(entry.label, marks));
    const carries = (without: number) => {
      const kept = numbers.filter(({ index }) => index !== without);
      return names.some((name) =>
        allCarried(
          kept.map(({ digits }) => digits),
          name,
        ),
      );
    };
    if (carries(-1)) return -1;
    const quantity = [...numbers].reverse().find(({ index }) => carries(index));
    if (quantity) return quantity.index;
  }

  if (numbers.length > 1) return last.index;
  const isStrength =
    Number(last.digits) >= STRENGTH_MIN ||
    catalog.some((entry) => nameNumbers(entry.label, marks).includes(last.digits));
  return isStrength ? -1 : last.index;
}
