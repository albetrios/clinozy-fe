import { describe, expect, it } from 'vitest';

import type { PrescriptionItem } from './app-schema.ts';
import {
  prescriptionBodyOf,
  type PrescriptionFields,
  type PrescriptionRecord,
  rxCatalogOf,
  rxNewQuantity,
  type RxStoreMedicine,
} from './prescriptions-contracts.ts';

const line = (medicineName: string, fields: Partial<PrescriptionItem> = {}) => ({
  medicineId: null,
  medicineName,
  doseMorning: 0,
  doseAfternoon: 0,
  doseNight: 1,
  sos: false,
  meal: null,
  timing: null,
  timingText: null,
  bodyPart: null,
  bodyPartText: null,
  qty: 1,
  remarks: null,
  ...fields,
});

const rx = (seq: number, items: PrescriptionItem[]): PrescriptionRecord => ({
  id: `rx_${seq}`,
  seq,
  patientId: 'pat_priya0000000000000000',
  appointmentId: null,
  doctorId: 'mem_nisha0000000000000000',
  date: '2026-10-01',
  items,
  advice: null,
  labReport: null,
  procedureToday: null,
  followUpDate: null,
  status: 'draft',
  approvedAt: null,
  approvedById: null,
  createdAt: '2026-10-01T05:00:00.000Z',
  updatedAt: '2026-10-01T05:00:00.000Z',
});

const STORE: RxStoreMedicine[] = [
  { id: 'med_tranexa', name: 'Tranexa 500', composition: 'Tranexamic acid', stock: 0 },
  { id: 'med_flubolt', name: 'Flubolt 400', composition: 'Fluconazole', stock: 8 },
];

describe('rxCatalogOf — the Rx drawer’s medicines', () => {
  it('offers the store’s medicines A to Z with their stock and the patient’s last line', () => {
    const newest = line('flubolt 400', { qty: 8, meal: 'after' });
    const older = line('Flubolt 400', { qty: 4 });
    const { medicines } = rxCatalogOf(STORE, [rx(501, [newest]), rx(500, [older])]);
    expect(medicines.map((medicine) => medicine.name)).toEqual([
      'Flubolt 400',
      'Tranexa 500',
    ]);
    expect(medicines[0]).toMatchObject({
      medicineId: 'med_flubolt',
      composition: 'Fluconazole',
      stock: 8,
      form: 'oral',
      last: newest,
    });
    expect(medicines[1]).toMatchObject({ stock: 0, last: null });
  });

  it('adds the names only the patient’s prescriptions carry, without a store medicine', () => {
    const { medicines } = rxCatalogOf(STORE, [rx(500, [line('Clonix-B Lotion')])]);
    expect(medicines.map((medicine) => medicine.name)).toEqual([
      'Clonix-B Lotion',
      'Flubolt 400',
      'Tranexa 500',
    ]);
    expect(medicines[0]).toMatchObject({
      medicineId: null,
      composition: null,
      stock: null,
      form: 'topical',
      last: expect.objectContaining({ medicineName: 'Clonix-B Lotion' }),
    });
  });

  it('is the patient’s own names alone without the store (no medicine:read)', () => {
    expect(rxCatalogOf([], []).medicines).toEqual([]);
    expect(
      rxCatalogOf([], [rx(500, [line('Flubolt 400')])]).medicines.map(
        (medicine) => medicine.name,
      ),
    ).toEqual(['Flubolt 400']);
  });
});

describe('rxNewQuantity — what is made from an older line (43)', () => {
  const line = {
    medicineName: 'Clindac A Gel',
    doseMorning: 0,
    doseAfternoon: 0,
    doseNight: 1,
    sos: false,
    days: 30,
    qty: 30,
  };

  it('makes one tube of thirty, and keeps a written number and a tablet’s count', () => {
    expect(rxNewQuantity(line)).toBe(1);
    expect(rxNewQuantity({ ...line, qty: 2 })).toBe(2);
    expect(rxNewQuantity({ ...line, medicineName: 'Dolo 650' })).toBe(30);
    expect(rxNewQuantity({ ...line, days: null, qty: 3 })).toBe(3);
  });
});

describe('prescriptionBodyOf — the follow-up date (bug 190)', () => {
  /** A write that does not name a follow-up. */
  const unsaid: PrescriptionFields = {
    doctorId: 'mem_nisha0000000000000000',
    date: '2027-01-01',
    items: [],
    advice: null,
    labReport: null,
    procedureToday: null,
  };
  const fields: PrescriptionFields = { ...unsaid, followUpDate: '2027-01-11' };

  it('writes the date as `follow_up_date`, the same on a retried save', () => {
    expect(prescriptionBodyOf(fields)).toMatchObject({ follow_up_date: '2027-01-11' });
    expect(prescriptionBodyOf(fields)).toEqual(prescriptionBodyOf(fields));
  });

  it('writes none as null, clearing a draft’s', () => {
    expect(prescriptionBodyOf({ ...fields, followUpDate: null })).toMatchObject({
      follow_up_date: null,
    });
  });

  it('leaves it out when a write does not say (the server keeps what it has)', () => {
    expect(prescriptionBodyOf(unsaid)).not.toHaveProperty('follow_up_date');
  });
});
