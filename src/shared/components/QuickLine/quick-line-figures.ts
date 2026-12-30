import { ENGLISH_MARKS, type NumberMarks, readFigure } from '@/lib/number-marks.ts';

/*
 * The figures of the item lines' shorthand — "@1,250", "12.5%", "x20" — read as every number box
 * reads them (`number-marks.ts`): in the marks of the person's format locale, and only when clear.
 */

/** A part's figure as it is stored ("1250.50"), or null for anything that is not clearly one. */
function clearFigure(text: string, marks: NumberMarks): string | null {
  if (!/\d/.test(text)) return null;
  const read = readFigure(text, marks);
  return read.sure ? read.text : null;
}

/** A whole number as typed, its groups joined ("1,250" → "1250"; German "1.250"), or null. */
export function digitsOf(
  text: string,
  marks: NumberMarks = ENGLISH_MARKS,
): string | null {
  const figure = clearFigure(text, marks);
  return figure === null || figure.includes('.') ? null : figure;
}

/** A figure as typed — "12.5", "1,250.50"; German "80,50" — or null. */
export function figureOf(
  text: string,
  marks: NumberMarks = ENGLISH_MARKS,
): number | null {
  const figure = clearFigure(text, marks);
  return figure === null ? null : Number.parseFloat(figure);
}
