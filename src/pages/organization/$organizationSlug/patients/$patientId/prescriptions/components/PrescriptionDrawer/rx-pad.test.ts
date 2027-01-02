import { describe, expect, it } from 'vitest';

import type { RxCatalogMedicine } from '@/shared/api/app/prescriptions-contracts.ts';

import { emptyRxLine, withRxLines } from './rx-form.ts';
import {
  cleanRxPadLine,
  readableRxPadLines,
  readRxPad,
  RX_PAD_LINES_MAX,
  rxPadFormLine,
} from './rx-pad.ts';

function medicine(
  name: string,
  fields: Partial<RxCatalogMedicine> = {},
): RxCatalogMedicine {
  return {
    name,
    medicineId: `med_${name.length}`,
    composition: null,
    stock: 12,
    form: 'oral',
    last: null,
    ...fields,
  };
}

const CATALOG = [
  medicine('Flubolt 400', { composition: 'Fluconazole 400 mg' }),
  medicine('Ketoconazole 2% Shampoo', { form: 'topical' }),
  medicine('Minoxidil 5% Solution', { form: 'topical' }),
];

describe('cleanRxPadLine — what a written list leads a line with', () => {
  it.each([
    ['1. flu 0-0-1', 'flu 0-0-1'],
    ['2) keto scalp', 'keto scalp'],
    ['(3) minox hs', 'minox hs'],
    ['- flu 0-0-1', 'flu 0-0-1'],
    ['• flu 0-0-1', 'flu 0-0-1'],
    ['* flu', 'flu'],
    ['Tab. flu 0-0-1', 'flu 0-0-1'],
    ['TAB flu', 'flu'],
    ['1. Cap. flu bd', 'flu bd'],
    ['Syp cough 5d', 'cough 5d'],
    ['Oint. calamine body', 'calamine body'],
  ])('%s → %s', (raw, clean) => {
    expect(cleanRxPadLine(raw)).toBe(clean);
  });

  it('keeps a name that only starts like a dosage form', () => {
    expect(cleanRxPadLine('Tablo 20 od')).toBe('Tablo 20 od');
    expect(cleanRxPadLine('Capsaicin cream')).toBe('Capsaicin cream');
  });
});

describe('readRxPad — a whole prescription at once', () => {
  it('reads each line with the quick line’s grammar and search', () => {
    const pad = readRxPad(
      '1. Tab. flu 0-0-1 af 10d\n- keto scalp\nminox scalp hs\n',
      CATALOG,
    );
    expect(pad.unread).toEqual([]);
    expect(pad.lines.map((line) => line.kind)).toEqual(['found', 'found', 'found']);
    const [flu, keto, minox] = pad.lines;
    expect(flu).toMatchObject({
      kind: 'found',
      text: 'flu 0-0-1 af 10d',
      medicine: { name: 'Flubolt 400' },
      values: {
        dose: [0, 0, 1],
        when: { kind: 'meal', meal: 'after' },
        days: 10,
      },
    });
    expect(keto).toMatchObject({
      medicine: { name: 'Ketoconazole 2% Shampoo' },
      values: { where: 'scalp' },
    });
    expect(minox).toMatchObject({
      medicine: { name: 'Minoxidil 5% Solution' },
      values: {
        dose: [0, 0, 1],
        where: 'scalp',
        when: { kind: 'timing', timing: 'night' },
      },
    });
  });

  it('adds a name the list lacks as typed, and marks a line with no name unreadable', () => {
    const pad = readRxPad('kojic gel face hs\n0-0-1 af\n\n   \n', CATALOG);
    expect(pad.lines).toHaveLength(2);
    expect(pad.lines[0]).toMatchObject({ kind: 'typed', name: 'Kojic Gel' });
    expect(pad.lines[1]).toMatchObject({ kind: 'unreadable', text: '0-0-1 af' });
    expect(readableRxPadLines(pad)).toHaveLength(1);
  });

  it('reads a line with no letter in any script as naming no medicine (bug 158)', () => {
    const pad = readRxPad('???\n--- ---\n!!! 5\n…\nकेटो\n酮康唑\nflu od', CATALOG);
    expect(pad.lines.map((line) => line.kind)).toEqual([
      'unreadable',
      'unreadable',
      'unreadable',
      'unreadable',
      'typed',
      'typed',
      'found',
    ]);
    expect(readableRxPadLines(pad)).toHaveLength(3);
  });

  it('keeps a number the catalogue’s names carry in the name', () => {
    const [line] = readRxPad('flubolt 400 bd', CATALOG).lines;
    expect(line).toMatchObject({ kind: 'found', medicine: { name: 'Flubolt 400' } });
    expect(line?.values.qty).toBeUndefined();
  });

  it('reads Windows line ends', () => {
    expect(readRxPad('flu od\r\nketo scalp', CATALOG).lines).toHaveLength(2);
  });

  it(`reads at most ${RX_PAD_LINES_MAX} lines and keeps the rest`, () => {
    const text = Array.from({ length: RX_PAD_LINES_MAX + 4 }, () => 'flu od').join('\n');
    const pad = readRxPad(text, CATALOG);
    expect(pad.lines).toHaveLength(RX_PAD_LINES_MAX);
    expect(pad.unread).toHaveLength(4);
  });

  it('reads nothing from an empty pad', () => {
    expect(readRxPad('', CATALOG)).toEqual({ lines: [], unread: [] });
  });
});

describe('rxPadFormLine — adding the Pad to the form', () => {
  it('fills the blank row first, then appends, as the quick line adds', () => {
    const pad = readRxPad('flu 0-0-1 af 10d\nkojic gel face', CATALOG);
    const lines = withRxLines(
      [emptyRxLine()],
      readableRxPadLines(pad).map(rxPadFormLine),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      medicineName: 'Flubolt 400',
      medicineId: 'med_11',
      dose: '0-0-1',
      when: 'after',
      days: 10,
      qty: 10,
      remarks: '',
    });
    expect(lines[1]).toMatchObject({
      medicineName: 'Kojic Gel',
      medicineId: null,
      where: 'face',
      qty: 1,
    });
  });

  it('adds one tube for a gel with days, and counts a tablet beside it (43)', () => {
    const pad = readRxPad('clindac gel hs 30d\nflu 1-0-1 5d', CATALOG);
    const lines = withRxLines(
      [emptyRxLine()],
      readableRxPadLines(pad).map(rxPadFormLine),
    );
    expect(lines.map((line) => [line.days, line.qty])).toEqual([
      [30, 1],
      [5, 10],
    ]);
  });

  it('takes the patient’s last line when the Pad sets nothing', () => {
    const last = {
      ...CATALOG[0],
      last: {
        medicineName: 'Flubolt 400',
        medicineId: null,
        doseMorning: 1,
        doseAfternoon: 0,
        doseNight: 1,
        sos: false,
        meal: 'after',
        timing: null,
        timingText: null,
        bodyPart: null,
        bodyPartText: null,
        days: null,
        qty: 6,
        remarks: null,
      },
    } as RxCatalogMedicine;
    const pad = readRxPad('flu', [last]);
    const [line] = withRxLines([], readableRxPadLines(pad).map(rxPadFormLine));
    expect(line).toMatchObject({ dose: '1-0-1', when: 'after', qty: 6 });
  });
});
