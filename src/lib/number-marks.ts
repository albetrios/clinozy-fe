/*
 * The marks figures are written with: digits of any script, and the decimal and grouping marks of
 * the person's format locale. The one place that decides what a comma, a dot or a space in a typed
 * figure means — the money and number boxes, the quantity cells and the quick lines all read
 * through `readFigure`, and what a box shows (`shownFigure`) always reads back as the same figure.
 */

/** One decimal digit of any script. */
const ANY_DIGIT = /\p{Nd}/u;

/** The invisible direction marks a copied Arabic figure or date carries. */
const DIRECTION_MARKS = /[\u200e\u200f\u061c]/g;

/** A digit of any script as 0–9: Unicode keeps a script's ten in one run that starts at its zero. */
function plainDigit(digit: string): string {
  const code = digit.codePointAt(0) ?? 0;
  let start = code;
  while (ANY_DIGIT.test(String.fromCodePoint(start - 1))) start -= 1;
  return String((code - start) % 10);
}

/**
 * A text with every script's digits — Arabic ١٢, Persian ۱۲, Devanagari १२ — as 0–9 and without
 * invisible direction marks; everything else stays as typed.
 */
export function foldDigits(text: string): string {
  return text.replace(DIRECTION_MARKS, '').replace(/[^\P{Nd}0-9]/gu, plainDigit);
}

/** How a locale writes a figure in 0–9 digits. */
export interface NumberMarks {
  decimal: '.' | ',';
  /** What may stand between its groups: a dot, a comma, an apostrophe, a space (any width). */
  groups: readonly string[];
}

/** "1,250.50" — also what a stored figure is written in. */
export const ENGLISH_MARKS: NumberMarks = { decimal: '.', groups: [','] };

/** Arabic's own marks: each means one thing in any locale. */
const ARABIC_DECIMAL = '٫';
const ARABIC_GROUP = '٬';

/** The widths of a space, the shapes of an apostrophe and other scripts' commas, as one each. */
const plainMarks = (text: string) =>
  text.replace(/\s+/g, ' ').replace(/’/g, "'").replace(/[،，]/g, ',').replace(/．/g, '.');

const marksByLocale = new Map<string, NumberMarks>();

/** The marks `Intl` writes a locale's plain figures and its money with. */
function marksFromIntl(formatLocale: string): NumberMarks {
  // In 0–9 digits: an Arabic keyboard types "." and "," as the locale writes them there.
  const parts = [{}, { style: 'currency', currency: 'EUR' } as const].flatMap((shape) =>
    new Intl.NumberFormat(formatLocale, {
      ...shape,
      numberingSystem: 'latn',
    }).formatToParts(1_234_567.5),
  );
  const marks = (type: 'decimal' | 'group') => [
    ...new Set(
      parts.filter((part) => part.type === type).map(({ value }) => plainMarks(value)),
    ),
  ];
  const decimal = marks('decimal')[0] === ',' ? ',' : '.';
  return { decimal, groups: marks('group').filter((mark) => mark !== decimal) };
}

/**
 * The marks of a format locale, read off `Intl` once and kept.
 *
 * @param formatLocale - The person's format locale (`useLocaleStore`), a BCP 47 tag.
 */
export function numberMarksOf(formatLocale: string): NumberMarks {
  const known = marksByLocale.get(formatLocale);
  if (known) return known;
  let marks = ENGLISH_MARKS;
  try {
    marks = marksFromIntl(formatLocale);
  } catch {
    // A locale `Intl` refuses is written the English way.
  }
  marksByLocale.set(formatLocale, marks);
  return marks;
}

/** A stored figure's text ("1250.5") as a box shows it: the locale's decimal mark, no groups. */
export function shownFigure(figure: string, marks: NumberMarks): string {
  return figure.replace('.', marks.decimal);
}

/** What the marks of a typed figure come to. */
interface FigureReading {
  /** The figure as it is stored — plain digits, "." before its part; `null` when it is not clear. */
  text: string | null;
  /** False for a likely decimal comma where commas group ("2,5"): it may be a half-typed 2,500. */
  sure: boolean;
  /** A group may still be on its way ("1.25" in German): what is typed next can change it all. */
  open: boolean;
}

/** Whether the parts between a figure's grouping marks are groups: thousands, or lakhs. */
function isGrouped(parts: readonly string[], last: (length: number) => boolean): boolean {
  const [first = '', ...groups] = parts;
  const end = groups.pop();
  if (end === undefined) return true;
  // "0,750" is a part of one, and no thousand anywhere.
  if (first === '' || first.length > 3 || first.startsWith('0')) return false;
  const middle = groups[0]?.length ?? 3;
  const even = middle === 2 || middle === 3;
  return even && groups.every((group) => group.length === middle) && last(end.length);
}

const isFull = (length: number) => length === 3;
const isStarted = (length: number) => length < 3;

/** A figure whose only mark is a dot or a comma that is not its locale's decimal mark. */
function readOtherMark(mark: string, whole: string, part: string): FigureReading {
  const open = isGrouped([whole, part], isStarted);
  const text = `${whole}.${part}`;
  // The number pad's dot: here it can group nothing, so it is the decimal point.
  if (mark === '.') return { text, sure: true, open };
  const likely = part.length <= 1 || whole === '' || whole.startsWith('0');
  return { text: likely ? text : null, sure: false, open };
}

const unclear = (open = false): FigureReading => ({ text: null, sure: false, open });
const clear = (text: string): FigureReading => ({ text, sure: true, open: false });

/** A figure without its locale's decimal mark: groups, a group being typed, or a part after all. */
function readGroups(group: string, parts: readonly string[], known: boolean) {
  // French "1.250": no French group, and as a decimal it would be a thousand times less.
  if (isGrouped(parts, isFull)) return known ? clear(parts.join('')) : unclear(true);
  const [whole = '', part = ''] = parts;
  return parts.length === 2 && (group === '.' || group === ',')
    ? readOtherMark(group, whole, part)
    : unclear(isGrouped(parts, isStarted));
}

/**
 * Read a typed figure: digits and the marks between them, as the locale writes them. The locale's
 * decimal mark is always one; its grouping marks and spaces group whole groups only; a dot that can
 * be no group is the decimal point everywhere. Whatever is not clear — any other character too —
 * has no text: no mark is ever just dropped.
 *
 * @param typed - The figure alone, its digits folded ({@link foldDigits}).
 * @param marks - The format locale's marks.
 */
export function readFigure(typed: string, marks: NumberMarks): FigureReading {
  const figure = plainMarks(typed.trim());
  const typedMarks: readonly string[] = figure.match(/\D/g) ?? [];
  const parts = figure.split(/\D/);
  const last = typedMarks.at(-1);
  if (last === undefined) return clear(figure);

  const groupMarks: readonly string[] = [' ', ARABIC_GROUP, ...marks.groups];
  const isDecimal = (mark: string) => mark === ARABIC_DECIMAL || mark === marks.decimal;
  const grouping = isDecimal(last) ? typedMarks.slice(0, -1) : typedMarks;
  const [group = last] = grouping;
  const known = groupMarks.includes(group);
  // One mark groups a figure throughout: "1.250 500" and "1,25,5" in German are none.
  const even = grouping.every((mark) => mark === group && !isDecimal(mark));
  const isMark = known || '.,'.includes(group) || isDecimal(group);
  if (!(even && isMark)) return unclear();
  if (!isDecimal(last)) return readGroups(group, parts, known);
  const part = parts.pop() ?? '';
  return isGrouped(parts, isFull) ? clear(`${parts.join('')}.${part}`) : unclear();
}
