import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { numberMarksOf } from '@/lib/number-marks.ts';

import { quickLineMatches, quickLineTypedName } from './quick-line-match.ts';
import { parseQuickLineTerms, type QuickLineTerm } from './quick-line-terms.ts';
import { useQuickLineTerms } from './use-quick-line-terms.ts';

const CATALOG = [
  'LHR Full Face · B4G7',
  'Back Peeling',
  'Admosh UV Sunscreen 60g',
  'Sunscreen SPF 50',
  'Flubolt 400',
].map((label) => ({ label }));

/** The invoice line's terms (`payments.md:140`): no free units. */
const INVOICE: readonly QuickLineTerm[] = ['qty', 'discount', 'rate'];
/** The clinic purchase's (`clinic-stock.md:149`): "10 = qty · @250 = rate". */
const STOCK: readonly QuickLineTerm[] = ['qty', 'rate'];

describe('parseQuickLineTerms (H:3861 `__czQlMods`)', () => {
  it('reads the purchase order’s example: "azel 20 +2 @180" — twenty, two free, at ₹180', () => {
    expect(parseQuickLineTerms('azel 20 +2 @180')).toEqual({
      words: ['azel'],
      values: { qty: 20, free: 2, rate: 18_000 },
    });
  });

  it('reads free units anywhere — before the name too — and holds them to the cap', () => {
    expect(parseQuickLineTerms('+3 azel')).toEqual({
      words: ['azel'],
      values: { free: 3 },
    });
    expect(parseQuickLineTerms('azel +12000', { max: 9999 }).values).toEqual({
      free: 9999,
    });
    expect(parseQuickLineTerms('azel +0').values).toEqual({ free: 0 });
    // Not a free term: a sign with no digits, or digits after a word sign.
    expect(parseQuickLineTerms('azel + +x2').words).toEqual(['azel', '+', '+x2']);
  });

  it('reads only the terms the line names; the rest stay search words', () => {
    expect(parseQuickLineTerms('azel 2 +2 10%', { terms: INVOICE })).toEqual({
      words: ['azel', '+2'],
      values: { qty: 2, discountPct: 10 },
    });
    expect(parseQuickLineTerms('gloves 10 @250 +2 5%', { terms: STOCK })).toEqual({
      words: ['gloves', '+2', '5%'],
      values: { qty: 10, rate: 25_000 },
    });
  });

  describe('the invoice line (H:3861, `payments.md:140`)', () => {
    const invoice = (text: string, max = 999) =>
      parseQuickLineTerms(text, { catalog: CATALOG, terms: INVOICE, max });

    it('reads the example: "lhr face 1 10%" — one, 10% off', () => {
      expect(invoice('lhr face 1 10%')).toEqual({
        words: ['lhr', 'face'],
        values: { qty: 1, discountPct: 10 },
      });
    });

    it('reads a quantity after the name, a rate in rupees and a fractional discount', () => {
      expect(invoice('sun 2')).toEqual({ words: ['sun'], values: { qty: 2 } });
      expect(invoice('peel @499.50 12.5%')).toEqual({
        words: ['peel'],
        values: { rate: 49_950, discountPct: 12.5 },
      });
    });

    it('keeps a number the catalogue’s names carry in the search, unless it is x-prefixed', () => {
      expect(invoice('spf 50')).toEqual({ words: ['spf', '50'], values: {} });
      expect(invoice('spf 50 x3').values).toEqual({ qty: 3 });
    });

    it('takes no quantity before a name word, nor below one, and holds it to the cap', () => {
      expect(invoice('2 sun')).toEqual({ words: ['2', 'sun'], values: {} });
      expect(invoice('sun 0').words).toEqual(['sun', '0']);
      expect(invoice('sun 5000').values.qty).toBe(999);
      expect(invoice('sun 150%').values.discountPct).toBe(100);
    });

    it('reads an empty line as nothing, and a malformed figure as a word', () => {
      expect(invoice('   ')).toEqual({ words: [], values: {} });
      expect(invoice('peel @4.9.9 1.2.3%').words).toEqual(['peel', '@4.9.9', '1.2.3%']);
    });
  });
});

describe('useQuickLineTerms (H:3863)', () => {
  it('shows the pills in the prototype’s order: ×qty · +free · @ rate · % off', () => {
    const { result } = renderHook(() => useQuickLineTerms({ max: 9999 }));
    expect(result.current('azel 20 +2 @180 5%')).toEqual({
      words: ['azel'],
      tags: ['×20', '+2 free', '@ ₹180', '5% off'],
      values: { qty: 20, free: 2, rate: 18_000, discountPct: 5 },
    });
  });

  it('shows no pill for what the line did not set, nor for zero free', () => {
    const { result } = renderHook(() => useQuickLineTerms({ terms: STOCK }));
    expect(result.current('gloves').tags).toEqual([]);
    const free = renderHook(() => useQuickLineTerms({})).result.current('azel +0');
    expect(free.tags).toEqual([]);
    expect(free.values).toEqual({ free: 0 });
  });
});

describe('figures with commas', () => {
  it.each([
    ['peel @1,250', { rate: 125_000 }],
    ['peel @₹1,250', { rate: 125_000 }],
    ['peel @1,250.50', { rate: 125_050 }],
    ['peel @1,00,000', { rate: 10_000_000 }],
    ['peel @100,000', { rate: 10_000_000 }],
    ['peel 1,000 +1,200', { qty: 1000, free: 1200 }],
    ['peel x1,000', { qty: 1000 }],
  ])('%s', (text, values) => {
    expect(parseQuickLineTerms(text, { catalog: [{ label: 'Peel' }] })).toEqual({
      words: ['peel'],
      values,
    });
  });

  it.each(['@1,25', '@1,2,500', '@,250', '@1,250,', '@1,00,000,000', '@'])(
    'leaves a price that is not one — %s — as typed',
    (part) => {
      expect(parseQuickLineTerms(`peel ${part}`)).toEqual({
        words: ['peel', part],
        values: {},
      });
    },
  );
});

describe('a strength with commas in a listed name', () => {
  const catalog = [
    { label: 'Uprise D3 60,000 IU' },
    { label: 'Flubolt 400' },
    { label: 'Zinc (50)' },
  ];

  it.each(['uprise 60,000', 'uprise 60000', 'flubolt 400', 'zinc 50'])(
    'keeps %s in the name',
    (text) => {
      const { words, values } = parseQuickLineTerms(text, { catalog });
      expect(words).toEqual(text.split(' '));
      expect(values).toEqual({});
      expect(quickLineMatches(catalog, words)).toHaveLength(1);
    },
  );

  it('still reads it as the quantity when it says so', () => {
    expect(parseQuickLineTerms('uprise x60,000', { catalog, max: 999 }).values).toEqual({
      qty: 999,
    });
  });
});

describe('a bare number: part of the name first, else the quantity (bug 52)', () => {
  const list = [
    { label: 'Peel package of 4', keywords: 'chemical peels' },
    { label: 'Nirvana Azelaic 10' },
    { label: 'Sunscreen SPF 500 ml' },
    { label: 'Sunscreen SPF 50' },
    { label: 'Chemical Peel' },
    { label: 'Norazel' },
    { label: 'Azithral 500' },
    { label: 'LHR Full Face · B4G7' },
  ];
  /** What the line does with it: the first match, or the name it would add, and the quantity. */
  const line = (text: string, locale = 'en-IN') => {
    const { words, values } = parseQuickLineTerms(text, {
      catalog: list,
      marks: numberMarksOf(locale),
    });
    const [first] = quickLineMatches(list, words);
    return [first?.label ?? `+ ${quickLineTypedName(list, words)}`, values.qty ?? 1];
  };

  it.each([
    ['chemical peel 4', 'Chemical Peel', 4],
    ['norazel 10', 'Norazel', 10],
    ['sunscreen 50', 'Sunscreen SPF 50', 1],
    ['peel package 4', 'Peel package of 4', 1],
    ['peel package 4 4', 'Peel package of 4', 4],
    ['sunscreen 50 4', 'Sunscreen SPF 50', 4],
    ['sunscreen 4 50', 'Sunscreen SPF 50', 4],
    ['sunscreen 50 x4', 'Sunscreen SPF 50', 4],
    ['chemical peel x4', 'Chemical Peel', 4],
    ['azithral 500 10', 'Azithral 500', 10],
    ['azithral 50', 'Azithral 500', 50],
    ['lhr face 4', 'LHR Full Face · B4G7', 4],
    // Letters in order still find an item.
    ['azthrl 4', 'Azithral 500', 4],
    ['snscrn 50 2', 'Sunscreen SPF 50', 2],
  ])('%s → %s × %d', (text, label, qty) => {
    expect(line(text)).toEqual([label, qty]);
  });

  it.each([
    // Three digits are a strength, one or two a count — unless a listed name has that number.
    ['flubolt 400', '+ Flubolt 400', 1],
    ['flubolt 400 10', '+ Flubolt 400', 10],
    ['flubolt 2', '+ Flubolt', 2],
    ['flubolt 50', '+ Flubolt 50', 1],
    ['flubolt x400', '+ Flubolt', 400],
    ['flubolt 20 x3', '+ Flubolt 20', 3],
  ])('a name the list lacks: %s → %s × %d', (text, label, qty) => {
    expect(line(text)).toEqual([label, qty]);
  });

  it('reads the digits and marks of the locale (bugs 59, 61)', () => {
    expect(line('chemical peel ٤', 'ar-SA')).toEqual(['Chemical Peel', 4]);
    expect(line('sunscreen ५०', 'hi-IN')).toEqual(['Sunscreen SPF 50', 1]);
    expect(line('norazel 1.000', 'de-DE')).toEqual(['Norazel', 1000]);
    expect(line('norazel x१०', 'hi-IN')).toEqual(['Norazel', 10]);
  });
});

describe('figures in the marks of the locale', () => {
  it.each([
    ['de-DE', 'peel @80,50', { rate: 8050 }],
    ['de-DE', 'peel @80.50', { rate: 8050 }],
    ['de-DE', 'peel @1.250,50 12,5%', { rate: 125_050, discountPct: 12.5 }],
    ['fr-FR', 'peel @1\u202f250,50', { rate: 125_050 }],
    ['en-IN', 'peel @80.50', { rate: 8050 }],
    ['ar-SA', 'peel @١٬٢٥٠ +٢ ١٠%', { rate: 125_000, free: 2, discountPct: 10 }],
  ])('%s %s', (locale, text, values) => {
    expect(
      parseQuickLineTerms(text, {
        catalog: [{ label: 'Peel' }],
        marks: numberMarksOf(locale),
      }),
    ).toEqual({ words: ['peel'], values });
  });

  it('leaves what is not clear as typed', () => {
    const marks = numberMarksOf('fr-FR');
    expect(parseQuickLineTerms('peel @1.250', { marks }).words).toEqual([
      'peel',
      '@1.250',
    ]);
  });
});

describe('a rate grouped by an ordinary space', () => {
  const read = (locale: string, text: string) =>
    parseQuickLineTerms(text, {
      catalog: [{ label: 'Peel' }],
      marks: numberMarksOf(locale),
    }).values;

  it.each([
    ['peel @1 250', { rate: 125_000 }],
    ['peel @₹ 1 250', { rate: 125_000 }],
    ['peel 3 @1 250,50', { rate: 125_050, qty: 3 }],
    ['peel @₹1 250 000 x100', { rate: 125_000_000, qty: 100 }],
    ['peel @१ २५०', { rate: 125_000 }],
    // No group of three: a quantity still.
    ['peel @80 10', { rate: 8000, qty: 10 }],
    ['peel @1 2500', { rate: 100, qty: 2500 }],
  ])('French %s', (text, values) => {
    expect(read('fr-FR', text)).toEqual(values);
  });

  it('leaves English and German lines as they are', () => {
    for (const locale of ['en-IN', 'de-DE'])
      expect(read(locale, 'peel @50 100')).toEqual({ rate: 5000, qty: 100 });
  });
});
