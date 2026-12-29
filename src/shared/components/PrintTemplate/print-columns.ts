/**
 * How wide an items table's columns print. Every column keeps its design width
 * while its figures stay clear of their neighbours; a figure that would touch
 * one widens its column, the room taken from the item name first, then from
 * what the other columns leave empty. Only when that is not enough do the
 * table's figures print smaller, all by one factor. The widths are worked out
 * from the texts, not measured: a sheet renders in the print host and is
 * printed at once.
 */

/** The sheets' text size (`PrintSheet`), in millimetres. */
const TEXT_SIZE = 3.25;

/** The clear room between two neighbouring cells' texts, in millimetres. */
const CLEAR_GAP = 1.5;

/** Room for a printer's own cut of Arial, or the font standing in for it. */
const SAFETY = 1.03;

/** The figures never print smaller than this share of the sheet's text. */
const SMALLEST_SCALE = 0.35;
const SCALE_STEP = 0.01;

/** Rounding left over from adding up widths, in millimetres. */
const ROUNDING = 0.001;

/** One column of an items table, as the design draws it (millimetres). */
export interface PrintColumn {
  /** Its design width; the last column leaves it out and takes the rest. */
  width?: number;
  /** The cell's inline padding. */
  start: number;
  end: number;
  align: 'start' | 'center' | 'end';
  /** Its text wraps inside the cell. Any other column prints on one line. */
  wraps?: boolean;
  /** How far a column that wraps widens to keep its longest word whole; left out, it never does. */
  widest?: number;
  /** It gives its room first, down to this width: the item name. */
  minimum?: number;
}

/** What an items table prints with. */
export interface PrintColumnPlan {
  /** Every column's width in millimetres, in order; together the table's width. */
  widths: number[];
  /** The figures' text size against the sheet's: 1 unless even the item name's room is not enough. */
  scale: number;
}

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

/** Character widths in Arial, in ems — letters as in bold, the wider; the first match counts. */
const CHARACTER_WIDTHS: readonly (readonly [RegExp, number])[] = [
  // A direction mark and a combining sign take no room.
  [/[\p{Cf}\p{Mn}]/u, 0],
  // Every space, the no-break ones between a figure and its currency included.
  [/[\s.,:;'’|!/\\Iijl]/u, 0.278],
  [/[-()[\]rtf·]/u, 0.389],
  [/[%mMW@]/u, 0.95],
  [/[FLTZ]/u, 0.611],
  [/[EPSVXY]/u, 0.667],
  [/[A-Zw&]/u, 0.778],
  [/[a-z]/u, 0.611],
  [/[\d$£€¥₹*+#"]/u, 0.556],
  // Chinese, Japanese, Korean and full-width signs fill their square.
  [/[\u2e80-\uffef]/u, 1],
];

/** Any other character: another script's digits and letters. */
const OTHER_CHARACTER = 0.75;

/** How wide a text's longest line prints at the sheet's size, in millimetres (a safe estimate). */
export function printTextWidth(text: string): number {
  if (text.includes('\n')) return Math.max(...text.split('\n').map(printTextWidth));
  const ems = Array.from(
    text,
    (character) =>
      CHARACTER_WIDTHS.find(([pattern]) => pattern.test(character))?.[1] ??
      OTHER_CHARACTER,
  );
  return sum(ems) * TEXT_SIZE * SAFETY;
}

/** A text's longest word: what a cell that wraps needs. */
const longestWord = (text: string) =>
  Math.max(0, ...text.split(/\s+/).map(printTextWidth));

/** Whether a column that wraps would break its longest word, and may widen for it. */
function breaksWord(column: PrintColumn, width: number, word: number): boolean {
  const room = width - column.start - column.end;
  return column.widest !== undefined && word / SAFETY > room;
}

/** Where a cell's text prints inside its column: its two edges from the column's start. */
function textEdges(column: PrintColumn, width: number, textWidth: number) {
  const room = width - column.start - column.end;
  const printed = column.wraps ? Math.min(textWidth, room) : textWidth;
  // A line wider than its cell starts at the cell's start and runs out at its end.
  const spare = Math.max(0, room - printed);
  const share = { start: 0, center: 0.5, end: 1 }[column.align];
  const left = column.start + spare * share;
  return { left, right: left + printed };
}

/**
 * The one-line columns whose text runs out of its cell, or comes too near a neighbour's or the
 * table's edge, in any row. Beside a text that wraps, that cell's own padding is room enough.
 */
function crowdedColumns(
  columns: readonly PrintColumn[],
  widths: readonly number[],
  rows: readonly (readonly number[])[],
): Set<number> {
  const crowded = new Set<number>();
  const flag = (index: number) => {
    if (index >= 0 && !columns[index]?.wraps) crowded.add(index);
  };
  const starts = widths.map((_, index) => sum(widths.slice(0, index)));
  const table = sum(widths);
  for (const row of rows) {
    let before = { index: -1, right: -CLEAR_GAP };
    const printed = [...columns.entries()].filter(([index]) => (row[index] ?? 0) > 0);
    for (const [index, column] of printed) {
      const start = starts[index] ?? 0;
      // A figure that runs out of its own cell no longer lines up with the others.
      if ((row[index] ?? 0) / SAFETY > (widths[index] ?? 0)) flag(index);
      const edges = textEdges(column, widths[index] ?? 0, row[index] ?? 0);
      const wrapped = column.wraps || columns[before.index]?.wraps;
      const clear = wrapped ? CLEAR_GAP / 2 : CLEAR_GAP;
      if (start + edges.left - before.right < clear - ROUNDING) {
        flag(before.index);
        flag(index);
      }
      before = { index, right: start + edges.right };
    }
    if (table - before.right < CLEAR_GAP / 2 - ROUNDING) flag(before.index);
  }
  return crowded;
}

/**
 * The widths an items table prints with: the design's, until a figure needs more.
 *
 * `header` and each of `rows` hold one text per column as it prints (an upper-case
 * cell's in upper case), '' for an empty cell. The header keeps the sheet's text
 * size whatever the figures' scale. `tableWidth` is what the columns share.
 */
export function planPrintColumns({
  columns,
  header,
  rows,
  tableWidth,
}: {
  columns: readonly PrintColumn[];
  header: readonly string[];
  rows: readonly (readonly string[])[];
  tableWidth: number;
}): PrintColumnPlan {
  const drawn = sum(columns.map((column) => column.width ?? 0));
  const design = columns.map((column) => column.width ?? tableWidth - drawn);
  const headerWidths = header.map(printTextWidth);
  const rowWidths = rows.map((row) => row.map(printTextWidth));

  const longest = columns.map((column, index) => {
    const measure = column.wraps ? longestWord : printTextWidth;
    return {
      header: measure(header[index] ?? ''),
      text: Math.max(0, ...rows.map((row) => measure(row[index] ?? ''))),
    };
  });

  /** What each column needs: its longest text, with half the clear gap at least on both sides. */
  const needsAt = (scale: number) =>
    columns.map((column, index) => {
      const { header: title = 0, text = 0 } = longest[index] ?? {};
      const need =
        Math.max(title, column.wraps ? text : text * scale) +
        Math.max(column.start, CLEAR_GAP / 2) +
        Math.max(column.end, CLEAR_GAP / 2);
      return column.wraps ? Math.min(need, column.widest ?? design[index] ?? 0) : need;
    });

  const widened = new Set<number>(
    columns.flatMap((column, index) =>
      breaksWord(column, design[index] ?? 0, longest[index]?.text ?? 0) ? [index] : [],
    ),
  );
  for (;;) {
    /** Each column's wished width and the least it can do with, at a scale. */
    const boundsAt = (scale: number) => {
      const needs = needsAt(scale);
      const wished = design.map((width, index) =>
        widened.has(index) ? Math.max(width, needs[index] ?? 0) : width,
      );
      const least = wished.map((width, index) =>
        Math.min(width, columns[index]?.minimum ?? needs[index] ?? 0),
      );
      return { wished, least };
    };
    let scale = 1;
    let bounds = boundsAt(scale);
    while (sum(bounds.least) > tableWidth + ROUNDING && scale > SMALLEST_SCALE) {
      scale = Math.max(SMALLEST_SCALE, scale - SCALE_STEP);
      bounds = boundsAt(scale);
    }
    const widths = giveRoom(columns, bounds, tableWidth);
    const crowded = crowdedColumns(columns, widths, [
      headerWidths,
      ...rowWidths.map((row) =>
        row.map((width, index) => (columns[index]?.wraps ? width : width * scale)),
      ),
    ]);
    const more = [...crowded].filter((index) => !widened.has(index));
    if (more.length === 0) return { widths, scale };
    for (const index of more) widened.add(index);
  }
}

/** The wished widths brought down to the table's: the item name gives first, then what stands empty. */
function giveRoom(
  columns: readonly PrintColumn[],
  { wished, least }: { wished: readonly number[]; least: readonly number[] },
  tableWidth: number,
): number[] {
  let extra = sum(wished) - tableWidth;
  const widths = [...wished];
  for (const first of [true, false]) {
    const spare = widths.map((width, index) =>
      (columns[index]?.minimum !== undefined) === first
        ? Math.max(0, width - (least[index] ?? 0))
        : 0,
    );
    const taken = Math.min(1, Math.max(0, extra) / (sum(spare) || 1));
    for (const [index, room] of spare.entries()) {
      widths[index] = (widths[index] ?? 0) - room * taken;
    }
    extra -= sum(spare) * taken;
  }
  return widths;
}
