import { describe, expect, it } from 'vitest';

import { doneSessionsOf, sessionNumberOf } from './treatment-sessions.ts';
import type { TreatmentRecord } from './treatments-contracts.ts';

const LHR = { offeringId: 'off_lhr', name: 'LHR Full Face' };

/** A done session of LHR on no package. */
const session = (overrides: Partial<TreatmentRecord> = {}): TreatmentRecord => ({
  id: 'trt_lhr',
  patientId: 'pat_kavya',
  appointmentId: null,
  ...LHR,
  template: 'skin',
  performedAt: '2026-12-10T05:00:00Z',
  doctorId: null,
  therapistId: null,
  bodyParts: ['face'],
  sessionNumber: 1,
  parameters: {},
  remark: null,
  aftercareCall: 'next_day',
  packageId: null,
  isBilled: null,
  status: 'done',
  reversedReason: null,
  reversedAt: null,
  latestCheckIn: null,
  createdAt: '2026-12-10T05:00:00Z',
  updatedAt: '2026-12-10T05:00:00Z',
  ...overrides,
});

describe('sessionNumberOf', () => {
  it('numbers a session after the done ones of that same treatment, else 1', () => {
    const rows = doneSessionsOf(
      [
        session({ sessionNumber: 9, status: 'reversed' }),
        session({ sessionNumber: 3 }),
        session({ name: 'Glow', offeringId: 'off_glow', sessionNumber: 5 }),
      ],
      [],
    );
    expect(sessionNumberOf(rows, { offeringId: 'off_lhr', name: 'x' })).toBe(4);
    expect(sessionNumberOf(rows, { offeringId: 'off_other', name: 'Glow' })).toBe(1);
    expect(sessionNumberOf(rows, { offeringId: null, name: 'glow ' })).toBe(6);
    expect(sessionNumberOf(rows, { offeringId: null, name: 'New one' })).toBe(1);
  });

  it('goes above every number, when the newest session holds a freed, lower one (bug 24)', () => {
    const onPack = (sessionNumber: number) =>
      session({ packageId: 'poff_pack', sessionNumber });
    expect(sessionNumberOf([onPack(2), onPack(3), onPack(1)], LHR)).toBe(4);
  });

  it('goes on from the last package, not from an older one', () => {
    const rows = [
      session({ packageId: 'poff_new', sessionNumber: 3 }),
      session({ packageId: 'poff_old', sessionNumber: 6 }),
    ];
    expect(sessionNumberOf(rows, LHR)).toBe(4);
  });

  it('never repeats a session on no package, however old', () => {
    const rows = [
      session({ packageId: 'poff_new', sessionNumber: 1 }),
      session({ sessionNumber: 2 }),
    ];
    expect(sessionNumberOf(rows, LHR)).toBe(3);
  });

  it('counts sessions kept by name alone, once the offering is off the list or its list unread', () => {
    const rows = doneSessionsOf(
      [
        session({ offeringId: null, name: 'lhr  full face', sessionNumber: 4 }),
        session({ sessionNumber: 3 }),
        session({ offeringId: null, name: 'Glow', sessionNumber: 9 }),
      ],
      null,
    );
    expect(sessionNumberOf(rows, LHR)).toBe(5);
    expect(sessionNumberOf(rows, { ...LHR, offeringId: null })).toBe(5);
  });

  it('stops at the API’s last session', () => {
    expect(sessionNumberOf([session({ sessionNumber: 999 })], LHR)).toBe(999);
  });
});
