import { describe, expect, it } from 'vitest';

import { FORMAT_LOCALE_TAGS } from './i18n/intl-config.ts';
import {
  ENGLISH_MARKS,
  foldDigits,
  numberMarksOf,
  readFigure,
  shownFigure,
} from './number-marks.ts';

const text = (typed: string, locale: string) =>
  readFigure(typed, numberMarksOf(locale)).text;

describe('foldDigits — any script’s digits as 0-9 (bug 61)', () => {
  it.each([
    ['٠١٢٣٤٥٦٧٨٩', '0123456789'],
    ['۰۱۲۳۴۵۶۷۸۹', '0123456789'],
    ['०१२३४५६७८९', '0123456789'],
    ['০১২৩৪৫৬৭৮৯', '0123456789'],
    ['０１２３４５６７８９', '0123456789'],
    ['𝟗𝟖', '98'],
    ['1٢३4', '1234'],
    ['٢٢\u200f/١١\u200f/٢٠٢٦', '22/11/2026'],
    ['Azelan ½ ²', 'Azelan ½ ²'],
  ])('%s → %s', (typed, folded) => {
    expect(foldDigits(typed)).toBe(folded);
  });
});

describe('numberMarksOf — how a format locale writes a figure', () => {
  it('reads them off Intl, once per locale', () => {
    expect(numberMarksOf('en-IN')).toEqual({ decimal: '.', groups: [','] });
    expect(numberMarksOf('de-DE')).toEqual({ decimal: ',', groups: ['.'] });
    expect(numberMarksOf('fr-FR')).toEqual({ decimal: ',', groups: [' '] });
    // Austria groups plain figures by a space and money by a dot.
    expect(numberMarksOf('de-AT').groups).toEqual([' ', '.']);
    expect(numberMarksOf('de-CH')).toEqual({ decimal: '.', groups: ["'"] });
    expect(numberMarksOf('ar-SA')).toEqual({ decimal: '.', groups: [','] });
    expect(numberMarksOf('de-DE')).toBe(numberMarksOf('de-DE'));
  });

  it('reads English for a locale Intl does not know', () => {
    expect(numberMarksOf('not a locale')).toEqual(ENGLISH_MARKS);
  });
});

describe('readFigure — every offered locale reads its own writing back', () => {
  const FIGURES = [
    1.5, 0.5, 12.25, 1.125, 1250, 1250.5, 12_500, 1_234_567.89, 100_000.125,
  ];

  it.each(FORMAT_LOCALE_TAGS.map(({ id }) => id))('%s', (locale) => {
    for (const figure of FIGURES) {
      // As the app writes it, digits and all, and as a box shows it at rest.
      const written = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(
        figure,
      );
      const marks = numberMarksOf(locale);
      expect(Number(text(foldDigits(written), locale)), written).toBe(figure);
      const rest = shownFigure(String(figure), marks);
      expect(readFigure(rest, marks), rest).toEqual({
        text: String(figure),
        sure: true,
        open: false,
      });
    }
  });
});

describe('readFigure — the other mark', () => {
  it.each([
    ['1.250', '1250'],
    ['1.234.567', '1234567'],
    ['1.250,50', '1250.50'],
    ['1 250,50', '1250.50'],
    ['0,5', '0.5'],
    [',5', '.5'],
    // A dot that can group nothing is the number pad's decimal point.
    ['12.5', '12.5'],
    ['1250.50', '1250.50'],
    ['1250.500', '1250.500'],
    ['0.750', '0.750'],
  ])('German %s → %s', (typed, figure) => {
    expect(readFigure(typed, numberMarksOf('de-DE'))).toMatchObject({
      text: figure,
      sure: true,
    });
  });

  it.each(['1,250.50', '1.25.5', '1,2,5', '12.50,5', '1.250 500', '1٬25'])(
    'German %s is no clear figure',
    (typed) => {
      expect(text(typed, 'de-DE')).toBeNull();
    },
  );

  it('never guesses where a dot is no group and may be either: French 1.250', () => {
    expect(readFigure('1.250', numberMarksOf('fr-FR'))).toMatchObject({
      text: null,
      open: true,
    });
    expect(text('1.250,50', 'fr-FR')).toBe('1250.50');
    expect(text('12.5', 'fr-FR')).toBe('12.5');
  });

  it.each(['1,00', '1,50', '12,50', '1250,50', '1250,500', '1.500,50', '1,00,000,000'])(
    'English %s is no clear figure (bug 53)',
    (typed) => {
      expect(text(typed, 'en-IN')).toBeNull();
    },
  );

  it('takes a comma for a likely decimal, and says it is not sure', () => {
    for (const typed of ['2,5', '0,75', '0,750', ',5'])
      expect(readFigure(typed, ENGLISH_MARKS)).toMatchObject({ sure: false });
    expect(text('2,5', 'en-US')).toBe('2.5');
    expect(text('0,750', 'en-US')).toBe('0.750');
  });

  it('says a group may still be on its way', () => {
    expect(readFigure('1.25', numberMarksOf('de-DE')).open).toBe(true);
    expect(readFigure('1250.5', numberMarksOf('de-DE')).open).toBe(false);
    expect(readFigure('0.5', numberMarksOf('de-DE')).open).toBe(false);
    expect(readFigure('1,25', ENGLISH_MARKS).open).toBe(true);
    expect(readFigure('1,25', numberMarksOf('de-DE')).open).toBe(false);
  });

  it('knows the Arabic marks for what they are, whatever the locale', () => {
    for (const locale of ['ar-SA', 'en-IN', 'de-DE', 'fr-FR']) {
      expect(text('1٬250', locale)).toBe('1250');
      expect(text('1٬250٫50', locale)).toBe('1250.50');
      expect(text('1٫500', locale)).toBe('1.500');
    }
  });
});
