import { describe, expect, it } from 'vitest';

import type { AppointmentTreatment } from '@/shared/api/app/appointments-contracts.ts';

import { namesOffered } from './treatment-names.ts';

const MAIN = 'brn_main0000000000000000';
const NORTH = 'brn_north000000000000000';

const treatment = (id: string, branchIds: string[]): AppointmentTreatment => ({
  id,
  name: id,
  durationMin: 30,
  specialty: 'skin',
  tone: 'sage',
  branchIds,
});
const PICO = treatment('off_pico', [NORTH]);
const PEEL = treatment('off_peel', []);

describe('the treatments New treatment offers (bug 198)', () => {
  it('offers only what the session’s branch sells, as the appointment form and the bill do', () => {
    expect(namesOffered([PEEL, PICO], { branchId: MAIN, editing: false })).toEqual([
      PEEL,
    ]);
    expect(namesOffered([PEEL, PICO], { branchId: NORTH, editing: false })).toEqual([
      PEEL,
      PICO,
    ]);
  });

  it('keeps every one on an edit — an old session keeps its treatment — and while no branch is known', () => {
    expect(namesOffered([PEEL, PICO], { branchId: MAIN, editing: true })).toEqual([
      PEEL,
      PICO,
    ]);
    expect(namesOffered([PEEL, PICO], { branchId: null, editing: false })).toEqual([
      PEEL,
      PICO,
    ]);
  });
});
