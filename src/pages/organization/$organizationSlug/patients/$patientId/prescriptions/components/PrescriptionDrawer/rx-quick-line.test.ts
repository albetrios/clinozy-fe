import { describe, expect, it } from 'vitest';

import type { RxCatalogMedicine } from '@/shared/api/app/prescriptions-contracts.ts';
import { QUICK_LINE_MATCH_LIMIT } from '@/shared/components/QuickLine/index.ts';

import {
  browseRxMedicines,
  dosesPerDay,
  matchRxMedicines,
  parseRxLine,
  typedRxName,
} from './rx-quick-line.ts';

function medicine(
  name: string,
  fields: Partial<RxCatalogMedicine> = {},
): RxCatalogMedicine {
  return {
    name,
    medicineId: null,
    composition: null,
    stock: null,
    form: /lotion|shampoo|cream|gel|sunscreen/i.test(name) ? 'topical' : 'oral',
    last: null,
    ...fields,
  };
}

const CATALOG = [
  medicine('Clonix-B Lotion', { composition: 'Clobetasol + Salicylic acid' }),
  medicine('Densyl-AD Shampoo'),
  medicine('Flubolt 400', { composition: 'Fluconazole' }),
  medicine('Sunscreen SPF 50'),
  medicine('Tranexa 500', { composition: 'Tranexamic acid' }),
];

describe('parseRxLine — the shorthand (H:3864)', () => {
  it('reads the design’s example: flu 0-0-1 af 10d', () => {
    expect(parseRxLine('flu 0-0-1 af 10d')).toEqual({
      words: ['flu'],
      values: {
        dose: [0, 0, 1],
        when: { kind: 'meal', meal: 'after' },
        days: 10,
        qty: 10,
      },
    });
  });

  it('turns od · bd · tds · hs · sos into doses', () => {
    expect(parseRxLine('a od').values.dose).toEqual([1, 0, 0]);
    expect(parseRxLine('a bd').values.dose).toEqual([1, 0, 1]);
    expect(parseRxLine('a tds').values.dose).toEqual([1, 1, 1]);
    expect(parseRxLine('a sos').values.dose).toBe('sos');
  });

  it('makes hs a night dose taken at night, unless a timing is set', () => {
    expect(parseRxLine('a hs').values).toEqual({
      dose: [0, 0, 1],
      when: { kind: 'timing', timing: 'night' },
    });
    expect(parseRxLine('a af hs').values.when).toEqual({ kind: 'meal', meal: 'after' });
  });

  it('reads meals and timings in short and long words', () => {
    expect(parseRxLine('a bf').values.when).toEqual({ kind: 'meal', meal: 'before' });
    expect(parseRxLine('a before').values.when).toEqual({ kind: 'meal', meal: 'before' });
    expect(parseRxLine('a am').values.when).toEqual({
      kind: 'timing',
      timing: 'morning',
    });
    expect(parseRxLine('a pm').values.when).toEqual({ kind: 'timing', timing: 'night' });
  });

  it('reads the places it knows', () => {
    for (const place of ['face', 'scalp', 'body', 'hair', 'underarm'] as const) {
      expect(parseRxLine(`cream ${place}`).values.where).toBe(place);
    }
  });

  it('reads days and weeks, and multiplies them into a quantity', () => {
    expect(parseRxLine('a 1-0-1 5d').values).toMatchObject({ days: 5, qty: 10 });
    expect(parseRxLine('a 1-1-1 2w').values).toMatchObject({ days: 14, qty: 42 });
  });

  it('keeps a quantity typed with the days', () => {
    expect(parseRxLine('a 1-0-1 5d x3').values).toMatchObject({ days: 5, qty: 3 });
  });

  it('sets no quantity from days without a tap dose', () => {
    expect(parseRxLine('a sos 5d').values).toEqual({ dose: 'sos', days: 5 });
  });

  it('takes x8 after the name as the quantity', () => {
    expect(parseRxLine('epriva x8').values.qty).toBe(8);
    expect(parseRxLine('flubolt 400 x2')).toEqual({
      words: ['flubolt', '400'],
      values: { qty: 2 },
    });
  });

  it('keeps a bare number in the name — a strength is never a quantity (bug 19)', () => {
    expect(parseRxLine('Azithral 500 1-0-0 af 3d')).toEqual({
      words: ['azithral', '500'],
      values: {
        dose: [1, 0, 0],
        when: { kind: 'meal', meal: 'after' },
        days: 3,
        qty: 3,
      },
    });
    expect(parseRxLine('epriva 8')).toEqual({ words: ['epriva', '8'], values: {} });
    // After the shorthand too, where the store lists another strength of it.
    expect(parseRxLine('flubolt od 150').words).toEqual(['flubolt', '150']);
  });

  it('reads no quantity before a name word', () => {
    expect(parseRxLine('8 epriva')).toEqual({ words: ['8', 'epriva'], values: {} });
  });

  it('ignores case and spacing', () => {
    expect(parseRxLine('  Flu   0-0-1  AF ')).toEqual(parseRxLine('flu 0-0-1 af'));
  });

  it('counts doses a day, none for SOS', () => {
    expect(dosesPerDay([1, 1, 1])).toBe(3);
    expect(dosesPerDay('sos')).toBe(0);
    expect(dosesPerDay(undefined)).toBe(0);
  });
});

describe('parseRxLine — numbers beside a listed medicine', () => {
  it('reads a number after the whole listed name as the count, never as a second strength', () => {
    expect(parseRxLine('flubolt 400 bd 5d 10', CATALOG)).toMatchObject({
      words: ['flubolt', '400'],
      values: { days: 5, qty: 10 },
    });
    expect(parseRxLine('flubolt 150', CATALOG).words).toEqual(['flubolt', '150']);
    expect(parseRxLine('flubolt 400', CATALOG).values.qty).toBeUndefined();
  });

  it('reads the spaced forms: x 8 · 3 days · 2 weeks', () => {
    expect(parseRxLine('epriva x 8')).toEqual({ words: ['epriva'], values: { qty: 8 } });
    expect(parseRxLine('azithral 500 od 3 days')).toEqual({
      words: ['azithral', '500'],
      values: { dose: [1, 0, 0], days: 3, qty: 3 },
    });
    expect(parseRxLine('a bd 2 weeks').values).toMatchObject({ days: 14, qty: 28 });
  });
});

describe('matchRxMedicines — the quick line’s matches', () => {
  it('never finds another strength for a typed number', () => {
    expect(matchRxMedicines(CATALOG, ['flubolt', '40'])).toEqual([]);
    expect(matchRxMedicines(CATALOG, ['tranexa', '50'])).toEqual([]);
    expect(matchRxMedicines(CATALOG, ['flubolt', '400'])).toHaveLength(1);
  });

  it('finds by the name’s start, a word’s start, anywhere, then letters in order', () => {
    expect(matchRxMedicines(CATALOG, ['flu']).map((row) => row.name)).toEqual([
      'Flubolt 400',
    ]);
    expect(matchRxMedicines(CATALOG, ['tranexamic']).map((row) => row.name)).toEqual([
      'Tranexa 500',
    ]);
    expect(matchRxMedicines(CATALOG, ['spf']).map((row) => row.name)).toEqual([
      'Sunscreen SPF 50',
    ]);
    expect(matchRxMedicines(CATALOG, ['dnsl']).map((row) => row.name)).toEqual([
      'Densyl-AD Shampoo',
    ]);
  });

  it('needs every word to match, and ranks the closer matches first', () => {
    expect(
      matchRxMedicines(CATALOG, ['lotion', 'clonix']).map((row) => row.name),
    ).toEqual(['Clonix-B Lotion']);
    const ranked = matchRxMedicines(
      [medicine('Acnelak Soap'), medicine('Soap Free Wash')],
      ['soap'],
    );
    expect(ranked.map((row) => row.name)).toEqual(['Soap Free Wash', 'Acnelak Soap']);
  });

  it('lists the catalogue in its order while nothing is typed (no "Often prescribed", G4)', () => {
    expect(matchRxMedicines(CATALOG, []).map((row) => row.name)).toEqual([
      'Clonix-B Lotion',
      'Densyl-AD Shampoo',
      'Flubolt 400',
      'Sunscreen SPF 50',
      'Tranexa 500',
    ]);
  });

  it('lists at most eight', () => {
    const many = Array.from({ length: 12 }, (_, index) => medicine(`Cream ${index}`));
    expect(matchRxMedicines(many, ['cream'])).toHaveLength(QUICK_LINE_MATCH_LIMIT);
  });

  it('finds nothing for a word no medicine has', () => {
    expect(matchRxMedicines(CATALOG, ['zzz'])).toEqual([]);
  });
});

describe('typedRxName — “Not in the list · add as typed”', () => {
  it('capitalises each word of an unlisted name', () => {
    expect(typedRxName(CATALOG, ['minoxin', '5%'])).toBe('Minoxin 5%');
  });

  it('offers nothing for a listed name or an empty line', () => {
    expect(typedRxName(CATALOG, ['flubolt', '400'])).toBeNull();
    expect(typedRxName(CATALOG, [])).toBeNull();
  });
});

describe('browseRxMedicines — Browse’s tiles', () => {
  it('splits Oral and Topical, and shows them all', () => {
    expect(browseRxMedicines(CATALOG, 'oral', []).map((row) => row.name)).toEqual([
      'Flubolt 400',
      'Tranexa 500',
    ]);
    expect(browseRxMedicines(CATALOG, 'topical', [])).toHaveLength(3);
    expect(browseRxMedicines(CATALOG, 'all', [])).toHaveLength(CATALOG.length);
  });

  it('narrows to the medicines holding every typed word', () => {
    expect(browseRxMedicines(CATALOG, 'all', ['acid']).map((row) => row.name)).toEqual([
      'Clonix-B Lotion',
      'Tranexa 500',
    ]);
  });
});

describe('the Rx line in other digits (bug 61)', () => {
  it('reads flu ٠-٠-١ af ١٠d as it reads 0-0-1 and 10d', () => {
    expect(parseRxLine('flu ٠-٠-١ af ١٠d')).toEqual(parseRxLine('flu 0-0-1 af 10d'));
    expect(parseRxLine('flu x१०').values.qty).toBe(10);
  });
});
