/*
 * The text of a typed number (H:3811): what may be typed, what it stands for in
 * the field's own unit, and what the field shows at rest — the items rows'
 * cells and the drawers' number fields alike. A money field types rupees and
 * stores integer paise (S:4). What a comma, a dot or a space means in a figure is
 * the format locale's (`number-marks.ts`); the text the forms keep never is — plain
 * digits with "." before their part.
 */

import {
  evaluateAmountExpression,
  holdsAmountShorthand,
  isAmountExpression,
  isAmountShorthand,
} from './amount-expression.ts';
import {
  ENGLISH_MARKS,
  foldDigits,
  type NumberMarks,
  readFigure,
  shownFigure,
} from './number-marks.ts';

/** Paise in a rupee — the scale of a money cell. */
export const MONEY_SCALE = 100;

/**
 * Rupees as clinozy-be sends them (a JSON number with two places) → whole paise, the unit the
 * money formatter and the number fields work in; rounded, so `0.1 + 0.2` rupees is 30 paise.
 */
export function paiseOfRupees(rupees: number): number {
  return Math.round(rupees * MONEY_SCALE);
}

/** Whole paise from a money field → rupees with two places, as clinozy-be takes them. */
export function rupeesOfPaise(paise: number): number {
  return Math.round(paise) / MONEY_SCALE;
}

/** The most digits of rupees a money field takes: clinozy-be's ₹9,999,999,999.99. */
export const MONEY_DIGITS = 10;

/**
 * An amount's text without the words money is written with: "₹", "Rs.", "INR", "rupees", "रु." and
 * a closing "/-" or "only". Their points and slashes are no part of the figure (bug 82), and no
 * point that closes a word is a decimal point.
 */
function withoutCurrencyWords(text: string): string {
  return (
    text
      .replace(/[₹₨]|रु(?:पये|पए)?\.?/gu, '')
      .replaceAll('लाख', 'lakh')
      .replace(/(^|[^a-z])(?:rs|inr|rupees?)(?![a-z])\.?/gi, '$1')
      .replace(/\/[-=](?!\s*\d)/g, '')
      // The x of "3x.5" is no word: its mark begins a part.
      .replace(/(?<=[\p{L}\p{M}])(?<!\d\s*x)[.,]/giu, '')
      .trimEnd()
      .replace(/ only$/i, '')
  );
}

/** `value` rounded to `places` decimals. */
const roundTo = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/**
 * The value typed text stands for, in the field's unit (`scale` × the figure):
 * '' is 0. Whole by default — money is whole paise — or kept to `places`
 * decimals of the unit (a 12.5 Disc %).
 */
export function numberFromText(text: string, scale: number, places = 0): number {
  const parsed = Number.parseFloat(text);
  return Number.isFinite(parsed) ? roundTo(parsed * scale, places) : 0;
}

/**
 * What a number cell shows at rest: nothing for 0, so the placeholder ("0",
 * "₹ 0") reads instead; otherwise the plain figure, without grouping — to at
 * most `places` decimals when given (a back-solved 11.7232…% reads 11.72).
 */
export function textFromNumber(value: number, scale: number, places?: number): string {
  if (value === 0) return '';
  const figure = value / scale;
  return String(places === undefined ? figure : roundTo(figure, places));
}

/** A form value as a number: anything that is not a finite number counts as 0. */
export function cellNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** `value` kept between `min` and `max`. */
export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * What a quantity's typed text reads as — the whole text, never a cleaned copy
 * of it: stripping a point would make "0.75" 75 and "1.5" 15 (INV-001,
 * FIN-003). `fraction` is a part typed where only whole counts are taken,
 * `places` more decimals than the count keeps. `open` is one of these while a group may still be
 * on its way ("1,50" to "1,500"): refused all the same, said once the cell is left. A figure has
 * its stored text, for the cell to show once nothing typed next can change it (not `open`).
 */
export type QuantityText =
  | { kind: 'empty' }
  | { kind: 'figure'; value: number; text: string; open: boolean }
  | { kind: 'fraction' | 'places' | 'malformed'; open: boolean };

/**
 * Read a typed quantity: a count of whole units, or of parts of one to
 * `places` decimals. A lone separator in a count that takes decimals is not a
 * figure yet (".75" is being typed); anything that is not a plain figure —
 * a sign, a letter, a separator that is neither a group's nor a part's — is malformed. A likely
 * decimal comma ("2,5") counts, which a money box refuses: there it is as well a half-typed 2,500.
 *
 * @param text - The field's raw text.
 * @param places - Digits the count keeps after the point; 0 for whole units.
 * @param marks - The format locale's marks.
 * @returns What the text reads as.
 */
export function readQuantityText(
  text: string,
  places: number,
  marks: NumberMarks = ENGLISH_MARKS,
): QuantityText {
  const typed = foldDigits(text).trim();
  if (typed === '') return { kind: 'empty' };
  const { text: figure, open } = readFigure(typed, marks);
  if (figure === null) return { kind: 'malformed', open };
  const [whole = '', fraction] = figure.split('.');
  if (fraction === undefined)
    return { kind: 'figure', value: Number(whole), text: figure, open };
  if (places === 0) return { kind: 'fraction', open };
  if (whole === '' && fraction === '') return { kind: 'empty' };
  if (fraction.length > places) return { kind: 'places', open };
  const value = Number(`${whole || '0'}.${fraction || '0'}`);
  return { kind: 'figure', value, text: figure, open };
}

/**
 * Words a figure counts in that no shorthand reads: "2 crore" is refused, never 2. लाख is read once
 * whole; it is here for the keys on the way to it.
 */
const UNREAD_WORDS = ['thousand', 'crore', 'crores', 'हज़ार', 'हजार', 'लाख', 'करोड़'].map(
  (word) => word.normalize('NFC'),
);

/** The word a figure would lose: `whole` one typed in full, `open` one still being typed. */
function unreadWord(text: string): 'whole' | 'open' | null {
  const word = /\d\s*([\p{L}\p{M}]+)/u.exec(text.normalize('NFC'))?.[1]?.toLowerCase();
  if (word === undefined) return null;
  if (UNREAD_WORDS.includes(word)) return 'whole';
  return UNREAD_WORDS.some((unread) => unread.startsWith(word)) ? 'open' : null;
}

/** The characters a typed sum keeps: figures, operators, the shorthands' letters and spaces. */
const SUM_CHARACTERS = /[^\d.,'’٫٬،，．+\-*/xX×÷kKlLaAcChHsS\s]/g;

/** The longest sum a field keeps as typed. */
const SUM_MAX_LENGTH = 40;

/**
 * Why a number field refuses what was typed: a part where only whole numbers are taken, more
 * decimals or more digits than it holds, less than its least, or no figure at all.
 */
export type NumberRefusal = 'whole' | 'places' | 'long' | 'least' | 'number';

/**
 * What a number field holds as typed: a plain figure, a sum and what it comes to, or something the
 * field cannot hold — shown as typed and refused in words, never changed to one that fits.
 * `open` is a figure or a sum still being typed ("1,5" on the way to "1,500", "12+"): refused all
 * the same, but not said until the field is left or saved. A figure's own `typed` is there only
 * while what follows may still make a group of its part (German "1.25" on the way to "1.250"): the
 * field goes on showing it, for writing 1,25 there would change what the next key means.
 */
export type TypedNumber =
  | { kind: 'figure'; text: string; typed?: string }
  | { kind: 'sum'; typed: string; result: number }
  | { kind: 'refused'; typed: string; why: NumberRefusal; open: boolean };

/**
 * A text from its first digit, or the mark a part begins with, to its last digit or mark: the
 * words around go.
 */
function figurePart(text: string): string {
  const start = text.search(/\d|[.,٫](?=\d|$)/);
  let end = text.length;
  while (end > start && !/[\d.,٫٬،]/.test(text.charAt(end - 1))) end -= 1;
  return start === -1 ? '' : text.slice(start, end);
}

/**
 * The one figure in a text as it is stored, its grouping marks taken out: words around it
 * ("Amt. 500", "12 days", "12.5%") are no part of it, and a point that closes a word is no decimal
 * point. `text` is `null` for what is no single figure — a letter or a second point inside it, a
 * comma that groups nothing ("12,5" may well mean 12.5, so it is never read as 125) — and `open`
 * is true while a group is being typed.
 */
function plainFigure(
  text: string,
  marks: NumberMarks,
): { text: string | null; open: boolean } {
  const read = readFigure(figurePart(text), marks);
  return { text: read.sure ? read.text : null, open: read.open };
}

/** A sum's text and its result, or why it has none. */
function readSum(
  amount: string,
  { decimals, digits, marks }: { decimals: number; digits: number; marks: NumberMarks },
): TypedNumber {
  const typed = amount.trim().slice(0, SUM_MAX_LENGTH);
  const refused = (why: NumberRefusal, open: boolean): TypedNumber => ({
    kind: 'refused',
    typed,
    why,
    open,
  });
  let unclear = false;
  let open = false;
  // The sum as it is worked out: its figures as they are stored, its operators and shorthands.
  const plain = typed.split(/([+\-*/x×÷])/i).map((part, index) => {
    if (index % 2 === 1) return part;
    // A word that is no shorthand ("5 kg + 3") says nothing a sum can work with.
    const word = part.slice(part.search(/\d\D*$/) + 1).replace(/[\s.,]/g, '');
    const figure =
      word === '' || isAmountShorthand(word)
        ? plainFigure(part, marks)
        : { text: null, open: false };
    if (figure.text !== null) return `${figure.text}${word}`;
    if (figure.open) open = true;
    else unclear = true;
    return '';
  });
  if (unclear) return refused('number', false);
  const value = open ? null : evaluateAmountExpression(plain.join(''));
  if (value === null || value < 0) return refused('number', true);
  const result = roundTo(value, decimals);
  return result >= 10 ** digits
    ? refused('long', false)
    : { kind: 'sum', typed: typed.replace(SUM_CHARACTERS, ''), result };
}

/** Why a plain figure does not fit its field, or `null` when it does. */
function misfit(figure: string, decimals: number, digits: number): NumberRefusal | null {
  const [whole = '', fraction] = figure.split('.');
  if (fraction !== undefined && decimals === 0) return 'whole';
  // Zeros past the last place change nothing: "2.500" is 2.50.
  if (/[1-9]/.test((fraction ?? '').slice(decimals))) return 'places';
  return whole.replace(/^0+/, '').length > digits ? 'long' : null;
}

/**
 * Read what was typed into a number field (feat-write-less, D9): a plain figure, its currency
 * words, spaces and grouping marks aside; or a sum or a shorthand (`1500+300`, `3x500`, `1.5k`,
 * `2L`), kept as typed, with its result rounded to `decimals`. Anything else is refused as typed:
 * no character that changes the value is dropped (bugs 5, 82, 91).
 *
 * @param typed - The field's raw text.
 * @param decimals - Digits the field keeps after the point; 0 takes whole numbers only.
 * @param digits - The most digits before the point.
 * @param marks - The format locale's marks: what a comma, a dot or a space means.
 * @returns The figure's text, the sum as typed with its result, or why it is refused.
 */
export function readTypedNumber(
  typed: string,
  decimals: number,
  digits: number = Number.POSITIVE_INFINITY,
  marks: NumberMarks = ENGLISH_MARKS,
): TypedNumber {
  const amount = withoutCurrencyWords(foldDigits(typed));
  if (isAmountExpression(amount)) return readSum(amount, { decimals, digits, marks });
  const shown = amount.trim().slice(0, SUM_MAX_LENGTH);
  // "2 lakh approx": a shorthand with more after it is no 2.
  const unread = unreadWord(amount);
  const { text, open } =
    unread || holdsAmountShorthand(amount)
      ? { text: null, open: unread === 'open' }
      : plainFigure(amount, marks);
  if (text === null) return { kind: 'refused', typed: shown, why: 'number', open };
  const why = misfit(text, decimals, digits);
  if (why)
    return { kind: 'refused', typed: open ? shown : shownFigure(text, marks), why, open };
  const [whole = '', fraction] = text.split('.');
  const figure =
    fraction === undefined ? whole : `${whole}.${fraction.slice(0, decimals)}`;
  return open
    ? { kind: 'figure', text: figure, typed: shown }
    : { kind: 'figure', text: figure };
}
