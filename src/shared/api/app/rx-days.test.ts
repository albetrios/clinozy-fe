import { describe, expect, it } from 'vitest';

import { I18N_LOCALES } from '@/lib/i18n/locales.ts';

import { rxDaysIn, rxNoteBeyondDays, rxSplitDays } from './rx-days.ts';

/** Every locale's patient-file copy — where an older note's day words came from. */
const COPY = import.meta.glob<{ rx: Record<string, string> }>(
  '/src/locales/*/patient-file.json',
  { eager: true, import: 'default' },
);

/** "7 days" as the drawer of `locale` wrote it into a note. */
function writtenDays(locale: string, days: number): string {
  const rx = COPY[`/src/locales/${locale}/patient-file.json`]?.rx ?? {};
  const form = new Intl.PluralRules(locale).select(days);
  return (rx[`daysNote_${form}`] ?? rx.daysNote_other ?? '').replace(
    '{{count}}',
    String(days),
  );
}

describe('rxSplitDays — an older note’s days, whoever wrote it (48)', () => {
  it.each(I18N_LOCALES)('reads every count the %s drawer wrote', (locale) => {
    for (const days of [1, 2, 3, 7, 10, 14, 30, 100, 365]) {
      const written = writtenDays(locale, days);
      expect(written, `${locale} ${days}`).not.toBe('');
      expect(rxSplitDays(written)).toEqual({ days, note: '' });
      expect(rxSplitDays(`${written} · thin layer`)).toEqual({
        days,
        note: 'thin layer',
      });
    }
  });

  it('keeps the count written last when a note holds two', () => {
    expect(rxSplitDays('10 days · 7 दिन')).toEqual({ days: 10, note: '' });
    expect(rxSplitDays('10 days · 7 दिन · with milk')).toEqual({
      days: 10,
      note: 'with milk',
    });
  });

  it('never takes a number the doctor wrote for the patient', () => {
    expect(rxSplitDays('5 days · 2 days gap, then again')).toEqual({
      days: 5,
      note: '2 days gap, then again',
    });
    expect(rxSplitDays('5 days · then 3 times a week')).toEqual({
      days: 5,
      note: 'then 3 times a week',
    });
    for (const note of ['apply for 5 days', '2 drops', '0 days', '400 days', '']) {
      expect(rxSplitDays(note)).toEqual({ days: null, note });
    }
  });

  it.each([
    '3 days a week',
    '2 days gap',
    '1 day before procedure',
    '2 days/week',
    '7 days on, 7 days off',
    '3日1回',
    'يوم واحد في الأسبوع',
  ])('keeps an instruction whole, never as a course: %s', (note) => {
    expect(rxSplitDays(note)).toEqual({ days: null, note });
  });

  it('reads native digits and common spellings', () => {
    expect(rxSplitDays('٧ أيام')).toEqual({ days: 7, note: '' });
    expect(rxSplitDays('७ दिन · पानी के साथ')).toEqual({ days: 7, note: 'पानी के साथ' });
    expect(rxSplitDays('15 يوماً')).toEqual({ days: 15, note: '' });
    expect(rxSplitDays('يومين')).toEqual({ days: 2, note: '' });
  });

  it('reads the shorthand and other joints', () => {
    expect(rxSplitDays('5d')).toEqual({ days: 5, note: '' });
    expect(rxSplitDays('10 days, apply thin layer')).toEqual({
      days: 10,
      note: 'apply thin layer',
    });
  });
});

describe('days inside a typed note', () => {
  it('finds them anywhere, in any language', () => {
    expect(rxDaysIn('for 5d')).toBe(5);
    expect(rxDaysIn('10 Tage')).toBe(10);
    expect(rxDaysIn('10 dosage')).toBeNull();
    expect(rxDaysIn('avoid sun')).toBeNull();
  });

  it.each([
    ['10 days', ''],
    ['10 days, apply thin layer', 'apply thin layer'],
    ['Apply thin layer for 5d', 'Apply thin layer for'],
    ['7 Tage, abends', 'abends'],
    ['Leave on 5 minutes', 'Leave on 5 minutes'],
    ['', ''],
  ])('%s says %s beyond them', (remarks, note) => {
    expect(rxNoteBeyondDays(remarks)).toBe(note);
  });
});
