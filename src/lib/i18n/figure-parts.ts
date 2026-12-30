/**
 * The parts `Intl` writes a locale's plain figure and its money in — what a typed figure's marks are
 * read from (`number-marks.ts`). In 0–9 digits: an Arabic keyboard types "." and "," as the locale
 * writes them there. Throws for a tag `Intl` refuses.
 */
export const figureParts = (formatLocale: string): Intl.NumberFormatPart[] =>
  [{}, { style: 'currency', currency: 'EUR' } as const].flatMap((shape) =>
    new Intl.NumberFormat(formatLocale, {
      ...shape,
      numberingSystem: 'latn',
    }).formatToParts(1_234_567.5),
  );
