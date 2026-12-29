/*
 * The text of a typed number (H:3811): what may be typed, what it stands for in
 * the field's own unit, and what the field shows at rest — the items rows'
 * cells and the drawers' number fields alike. A money field types rupees and
 * stores integer paise (S:4).
 */

import {
  evaluateAmountExpression,
  holdsAmountShorthand,
  isAmountExpression,
  isAmountShorthand,
} from './amount-expression.ts';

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
  return text
    .replace(/[₹₨]|रु(?:पये|पए)?\.?/gu, '')
    .replace(/(^|[^a-z])(?:rs|inr|rupees?)(?![a-z])\.?/gi, '$1')
    .replace(/\/[-=](?!\s*\d)/g, '')
    .replace(/([\p{L}\p{M}])\./gu, '$1')
    .trimEnd()
    .replace(/ only$/i, '');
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
 * `places` more decimals than the count keeps.
 */
export type QuantityText =
  | { kind: 'empty' }
  | { kind: 'figure'; value: number }
  | { kind: 'fraction' }
  | { kind: 'places' }
  | { kind: 'malformed' };

/** Only digits — what each side of a quantity's separator may hold. */
const DIGITS = /^\d*$/;

/** "1,250" as 1250, like every money box; any other comma stays — some locales' decimal point. */
const withoutGrouping = (text: string) =>
  text.includes(',') && groupingOf(text) === 'grouped' ? text.replaceAll(',', '') : text;

/**
 * Read a typed quantity: a count of whole units, or of parts of one to
 * `places` decimals. A lone separator in a count that takes decimals is not a
 * figure yet (".75" is being typed); anything that is not a plain figure —
 * a sign, a letter, a second separator — is malformed.
 *
 * @param text - The field's raw text.
 * @param places - Digits the count keeps after the point; 0 for whole units.
 * @returns What the text reads as.
 */
export function readQuantityText(text: string, places: number): QuantityText {
  const typed = withoutGrouping(text.trim());
  if (typed === '') return { kind: 'empty' };
  // At most one separator: a point, or the comma some locales write.
  const [whole = '', fraction, ...more] = typed.split(/[.,]/);
  if (more.length > 0 || !DIGITS.test(whole) || !DIGITS.test(fraction ?? ''))
    return { kind: 'malformed' };
  if (fraction === undefined) return { kind: 'figure', value: Number(whole) };
  if (places === 0) return { kind: 'fraction' };
  if (whole === '' && fraction === '') return { kind: 'empty' };
  if (fraction.length > places) return { kind: 'places' };
  return { kind: 'figure', value: Number(`${whole || '0'}.${fraction || '0'}`) };
}

/** The characters a typed sum keeps: figures, operators, the shorthands' letters and spaces. */
const SUM_CHARACTERS = /[^\d.+\-*/xX×÷kKlLaAcChHsS ]/g;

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
 * the same, but not said until the field is left or saved.
 */
export type TypedNumber =
  | { kind: 'figure'; text: string }
  | { kind: 'sum'; typed: string; result: number }
  | { kind: 'refused'; typed: string; why: NumberRefusal; open: boolean };

/**
 * Whether a figure's commas group its thousands or lakhs ("1,500", "1,00,000.55"): `open` while the
 * last group is not typed in full, `null` when they group nothing ("12,5" — which may well mean
 * 12.5, so it is never read as 125).
 */
function groupingOf(core: string): 'grouped' | 'open' | null {
  const [whole = '', fraction] = core.split('.');
  const [first, ...groups] = whole.split(',');
  const last = groups.pop();
  // "0,750" is a part of one in some locales, and no thousand anywhere.
  if (!first || first.startsWith('0')) return null;
  if (last === undefined || fraction?.includes(',')) return null;
  if (!groups.every((group) => group.length === 2 || group.length === 3)) return null;
  if (last.length === 3) return 'grouped';
  return last.length < 3 && fraction === undefined ? 'open' : null;
}

/** A text from its first digit or point to its last digit, point or comma: the words around go. */
function figurePart(text: string): string {
  const start = text.search(/[\d.]/);
  let end = text.length;
  while (end > start && !/[\d.,]/.test(text.charAt(end - 1))) end -= 1;
  return start === -1 ? '' : text.slice(start, end);
}

/**
 * The one figure in a text, its grouping commas taken out: words around it ("Amt. 500", "12 days",
 * "12.5%") are no part of it, and a point that closes a word is no decimal point. `null` for what
 * is no single figure — a letter or a second point inside it, a comma that groups nothing — and
 * `open` for a group being typed.
 */
function plainFigure(text: string): { text: string } | 'open' | null {
  const part = figurePart(text);
  // Spaces may group a figure too ("1 500"); two figures side by side are no one figure.
  const spaced = part.split(/\s+/);
  if (spaced.length > 1 && ((spaced[0] ?? '').length > 3 || part.includes(',')))
    return null;
  const core = spaced.join(',');
  if (!/^[\d.,]*$/.test(core) || core.split('.').length > 2) return null;
  const grouping = core.includes(',') ? groupingOf(core) : 'grouped';
  return grouping === 'grouped' ? { text: core.replaceAll(',', '') } : grouping;
}

/** A sum's text and its result, or why it has none. */
function readSum(amount: string, decimals: number, digits: number): TypedNumber {
  const typed = amount.trim().slice(0, SUM_MAX_LENGTH);
  const refused = (why: NumberRefusal, open: boolean): TypedNumber => ({
    kind: 'refused',
    typed,
    why,
    open,
  });
  const parts = typed.split(/[+\-*/x×÷]/i).map((part) => {
    // A word that is no shorthand ("5 kg + 3") says nothing a sum can work with.
    const word = part.slice(part.search(/\d\D*$/) + 1).replace(/[\s.,]/g, '');
    return word === '' || isAmountShorthand(word) ? plainFigure(part) : null;
  });
  if (parts.includes(null)) return refused('number', false);
  const kept = typed.replace(SUM_CHARACTERS, '');
  const value = parts.includes('open') ? null : evaluateAmountExpression(kept);
  if (value === null || value < 0) return refused('number', true);
  const result = roundTo(value, decimals);
  return result >= 10 ** digits
    ? refused('long', false)
    : { kind: 'sum', typed: kept, result };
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
 * words, spaces and grouping commas aside; or a sum or a shorthand (`1500+300`, `3x500`, `1.5k`,
 * `2L`), kept as typed, with its result rounded to `decimals`. Anything else is refused as typed:
 * no character that changes the value is dropped (bugs 5, 82, 91).
 *
 * @param typed - The field's raw text.
 * @param decimals - Digits the field keeps after the point; 0 takes whole numbers only.
 * @param digits - The most digits before the point.
 * @returns The figure's text, the sum as typed with its result, or why it is refused.
 */
export function readTypedNumber(
  typed: string,
  decimals: number,
  digits: number = Number.POSITIVE_INFINITY,
): TypedNumber {
  const amount = withoutCurrencyWords(typed);
  if (isAmountExpression(amount)) return readSum(amount, decimals, digits);
  // "2 lakh approx": a shorthand with more after it is no 2.
  const figure = holdsAmountShorthand(amount) ? null : plainFigure(amount);
  const shown = amount.trim().slice(0, SUM_MAX_LENGTH);
  if (figure === null || figure === 'open')
    return { kind: 'refused', typed: shown, why: 'number', open: figure === 'open' };
  const why = misfit(figure.text, decimals, digits);
  if (why) return { kind: 'refused', typed: figure.text, why, open: false };
  const [whole = '', fraction] = figure.text.split('.');
  return {
    kind: 'figure',
    text: fraction === undefined ? whole : `${whole}.${fraction.slice(0, decimals)}`,
  };
}
