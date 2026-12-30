import { ENGLISH_MARKS, foldDigits, type NumberMarks } from '@/lib/number-marks.ts';

import { digitsOf, figureOf } from './quick-line-figures.ts';
import type { QuickLineSearchable } from './quick-line-match.ts';
import { quantityPart, type QuickLinePart } from './quick-line-quantity.ts';

/*
 * The item lines' shorthand (H:3861 `__czQlMods`) — the one grammar the
 * Invoice drawer's, the purchase order's and the clinic purchase's quick lines
 * share: "azel 20 +2 @180" — Azelan, twenty, two free, at ₹180; "lhr face 1
 * 10%" — one, 10% off. `N%` is the discount, `@N` the rate in rupees, `+N`
 * the free units, `xN` — or a bare number once the name has a word, unless it
 * is part of an item's name ("spf 50", `quantityPart`) — the quantity. Figures are
 * read as in every number box: any script's digits, grouped or not ("@1,250"), in
 * the marks of the person's format locale. A line reads the
 * terms its rows hold ("20 = qty · +2 = free · @180 = rate"); a term it does
 * not read stays a search word. Pure: the pills are the host's words
 * (`useQuickLineTerms`). The Rx line has a grammar of its own (H:3864).
 */

/** The shorthand terms, in the order the pills show them (H:3863). */
const QUICK_LINE_TERMS = ['qty', 'free', 'rate', 'discount'] as const;

/** One shorthand term. */
export type QuickLineTerm = (typeof QUICK_LINE_TERMS)[number];

/** What a line's shorthand set — the rate in paise. */
export interface QuickLineTermValues {
  qty?: number;
  /** Free units on top of the quantity ("+2"). */
  free?: number;
  /** Paise. */
  rate?: number;
  discountPct?: number;
}

/** A typed line: the words to search with, and what the shorthand set. */
interface ParsedQuickLineTerms {
  words: string[];
  values: QuickLineTermValues;
}

/** How a line reads its shorthand. */
export interface QuickLineTermOptions {
  /** What the line searches: a bare number that is part of a listed name stays in the name. */
  catalog?: readonly QuickLineSearchable[];
  /** The marks of the person's format locale. */
  marks?: NumberMarks;
  /** The terms this line reads — every one unless named. */
  terms?: readonly QuickLineTerm[];
  /** The rows' count cap: the quantity and the free units are held to it. */
  max?: number;
}

/** A no-break space inside a figure ("1 250,50" as a French page writes it): its group, joined. */
const joinGroups = (text: string) =>
  text.replace(/(?<=\p{Nd})[\u00a0\u2009\u202f](?=\p{Nd}{3}(?!\p{Nd}))/gu, '');

/**
 * A price grouped by an ordinary space ("@1 250,50"), where the locale groups so: joined, never a
 * price of 1 and 250 pieces. A quantity goes before such a price, or after it as `x100`.
 */
const SPACED_PRICE =
  /(?<!\S)@(?:₹\s*)?(?!0)\p{Nd}{1,3}(?:\s+\p{Nd}{3}){1,3}(?![\p{L}\p{Nd}%])/gu;
const joinPrice = (text: string, marks: NumberMarks) =>
  marks.groups.includes(' ')
    ? text.replace(SPACED_PRICE, (price) => price.replace(/\s+/g, ''))
    : text;

/** How a part's figures are read: in the locale's marks, held to the rows' cap. */
interface Reading {
  marks: NumberMarks;
  max: number;
}

/** Reads one part as a term into `values`; false when it is not one. */
type TermReader = (
  part: string,
  values: QuickLineTermValues,
  reading: Reading,
) => boolean;

/** Each term's shorthand, tried in the prototype's order. */
const TERM_READERS: readonly (readonly [QuickLineTerm, TermReader])[] = [
  [
    // "10%", "12.5%", held to 100.
    'discount',
    (part, values, { marks }) => {
      const figure = part.endsWith('%') ? figureOf(part.slice(0, -1), marks) : null;
      if (figure === null) return false;
      values.discountPct = Math.min(100, figure);
      return true;
    },
  ],
  [
    // "@500", "@499.50": rupees to paise.
    'rate',
    (part, values, { marks }) => {
      const figure = part.startsWith('@')
        ? figureOf(part.slice(1).replace(/^₹/, ''), marks)
        : null;
      if (figure === null) return false;
      values.rate = Math.round(figure * 100);
      return true;
    },
  ],
  [
    // "+2": free units, held to the cap.
    'free',
    (part, values, { marks, max }) => {
      const digits = part.startsWith('+') ? digitsOf(part.slice(1), marks) : null;
      if (digits === null) return false;
      values.free = Math.min(max, Number(digits));
      return true;
    },
  ],
];

/** A part's quantity in so many words: `x2` after a name word — at least one, held to the cap. */
const readQty: TermReader = (part, values, { marks, max }) => {
  const digits = part.startsWith('x') ? digitsOf(part.slice(1), marks) : null;
  if (digits === null || Number(digits) < 1) return false;
  values.qty = Math.min(max, Number(digits));
  return true;
};

/** A bare number that can be a count — at least one — as plain digits, or null. */
function countOf(part: string, marks: NumberMarks): string | null {
  const digits = digitsOf(part, marks);
  return digits !== null && Number(digits) >= 1 ? digits : null;
}

/**
 * Read a typed line into its search words and the values of the terms the
 * line reads (H:3861): each part is tried as a discount, a rate, free units,
 * then a quantity — in the prototype's order — and is otherwise a word. A bare
 * number is the quantity only where it is no part of an item's name, and never
 * beside an `xN`, which already says how many.
 */
export function parseQuickLineTerms(
  text: string,
  {
    catalog = [],
    marks = ENGLISH_MARKS,
    terms = QUICK_LINE_TERMS,
    max = Number.POSITIVE_INFINITY,
  }: QuickLineTermOptions = {},
): ParsedQuickLineTerms {
  const reading: Reading = { marks, max };
  const readers = TERM_READERS.filter(([term]) => terms.includes(term));
  const parts: QuickLinePart[] = [];
  const values: QuickLineTermValues = {};
  for (const typed of joinPrice(joinGroups(text), marks)
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)) {
    const part = foldDigits(typed);
    if (readers.some(([, read]) => read(part, values, reading))) continue;
    // Only what follows a name word can be the quantity.
    const counts = parts.length > 0 && terms.includes('qty');
    if (counts && readQty(part, values, reading)) continue;
    parts.push({ text: typed, digits: counts ? countOf(part, marks) : null });
  }
  const quantity = values.qty === undefined ? quantityPart(parts, catalog, marks) : -1;
  const count = parts[quantity]?.digits;
  if (count) values.qty = Math.min(max, Number(count));
  return {
    words: parts.filter((_part, index) => index !== quantity).map((part) => part.text),
    values,
  };
}
