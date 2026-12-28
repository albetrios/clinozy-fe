import { describe, expect, it } from 'vitest';

import type { PatientPackageRow } from '@/shared/api/app/patient-packages-contracts.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import { offeringRecord } from '@/tests/utils/offering-doubles.ts';
import { invoiceRecord } from '@/tests/utils/payments-doubles.ts';

import {
  isVisitBilled,
  itemsToBill,
  nextSessionNumber,
  owingInvoices,
  rememberedSettings,
  repeatedSession,
  stepStates,
  visitBill as wholeVisitBill,
} from './visit-flow.ts';

/** Priya's last laser session — session 3, on her package. */
const LAST = {
  id: 'trt_last00000000000000000',
  patientId: 'pat_priya0000000000000000',
  appointmentId: 'appt_old000000000000000000',
  offeringId: 'off_lhr00000000000000000',
  name: 'Laser hair reduction',
  template: 'skin',
  performedAt: '2026-09-20T05:00:00.000Z',
  doctorId: 'mem_nisha0000000000000000',
  therapistId: 'mem_riya00000000000000000',
  bodyParts: ['legs'],
  sessionNumber: 3,
  parameters: {
    machine: 'GentleMax',
    power: '18 J/cm²',
    wavelength: '755',
    skinType: 'IV',
    areas: 'Legs',
  },
  remark: 'Mild redness',
  aftercareCall: 'in_two_days',
  packageId: 'poff_lhr0000000000000000',
  isBilled: false,
  status: 'done',
  reversedReason: null,
  reversedAt: null,
  latestCheckIn: null,
  createdAt: '2026-09-20T05:00:00.000Z',
  updatedAt: '2026-09-20T05:00:00.000Z',
} satisfies TreatmentRecord;

/** Her LHR package: 3 of 6 used. */
const PACKAGE = {
  id: 'poff_lhr0000000000000000',
  offeringId: 'off_lhrpack000000000000000',
  name: 'LHR Legs · 6 sessions',
  sessionsTotal: 6,
  sessionsUsed: 3,
  sessionsLeft: 3,
  status: 'active',
  validUntil: null,
  invoiceId: 'invc_lhr0000000000000000',
  createdAt: '2026-09-01T05:00:00.000Z',
  updatedAt: '2026-09-20T05:00:00.000Z',
} satisfies PatientPackageRow;

describe('stepStates (H:4880–4886)', () => {
  it('makes the first step current while nothing is done', () => {
    expect(stepStates({ checks: false, rx: false, treatment: false })).toEqual({
      checks: 'current',
      rx: 'later',
      treatment: 'later',
    });
  });

  it('marks the done ones and moves current to the first one not done after them', () => {
    expect(stepStates({ checks: true, rx: false, treatment: false })).toEqual({
      checks: 'done',
      rx: 'current',
      treatment: 'later',
    });
    expect(stepStates({ checks: true, rx: true, treatment: true })).toEqual({
      checks: 'done',
      rx: 'done',
      treatment: 'done',
    });
  });

  it('keeps a later step done without making it current — no step after a gap is current', () => {
    expect(stepStates({ checks: false, rx: true, treatment: false })).toEqual({
      checks: 'current',
      rx: 'done',
      treatment: 'later',
    });
  });

  it('leaves out a step the member does not see', () => {
    expect(stepStates({ rx: false, treatment: false })).toEqual({
      rx: 'current',
      treatment: 'later',
    });
  });
});

describe('rememberedSettings (H:4875)', () => {
  it('reads the last session’s machine, power, wavelength and skin type', () => {
    expect(rememberedSettings(LAST)).toBe('GentleMax · 18 J/cm² · 755 nm · IV');
  });

  it('leaves out what was not set, and is empty without a session', () => {
    expect(rememberedSettings({ ...LAST, parameters: { machine: 'Soprano Ice' } })).toBe(
      'Soprano Ice',
    );
    expect(rememberedSettings(null)).toBe('');
  });
});

describe('repeatedSession (H:4875)', () => {
  it('is the last session again at this visit — its settings, areas and team', () => {
    expect(repeatedSession(LAST, 'appt_today00000000000000')).toEqual({
      name: 'Laser hair reduction',
      template: 'skin',
      doctorId: 'mem_nisha0000000000000000',
      therapistId: 'mem_riya00000000000000000',
      bodyParts: ['legs'],
      sessionNumber: 4,
      parameters: LAST.parameters,
      remark: null,
      aftercareCall: 'in_two_days',
      appointmentId: 'appt_today00000000000000',
    });
  });
});

describe('nextSessionNumber', () => {
  it('is one on, at most the API’s 999', () => {
    expect(nextSessionNumber({ sessionNumber: 3 })).toBe(4);
    expect(nextSessionNumber({ sessionNumber: 999 })).toBe(999);
  });
});

describe('visitBill (D156)', () => {
  /** The bill of `sessions` and `invoices`, with nothing bought before and no consultation. */
  const visitBill = (input: Partial<Parameters<typeof wholeVisitBill>[0]>) =>
    wholeVisitBill({
      sessions: [],
      invoices: [],
      consultation: { state: 'none', offering: null, invoices: [] },
      purchases: [],
      openInvoices: [],
      ...input,
    });
  const TODAY = { ...LAST, id: 'trt_today0000000000000000', packageId: null };
  /** An invoice whose one line bills `ids`. */
  const billing = (ids: string[], id = 'invc_visit0000000000000000') => {
    const invoice = invoiceRecord({ id });
    return {
      ...invoice,
      items: invoice.items.map((line) => ({ ...line, treatmentIds: ids })),
    };
  };

  it('finds the visit’s invoice by a session its lines bill', () => {
    const other = billing(['trt_other0000000000000000'], 'invc_other0000000000000000');
    const mine = billing([TODAY.id]);
    expect(visitBill({ sessions: [TODAY], invoices: [other, mine] })).toMatchObject({
      invoices: [mine],
      toBill: [TODAY],
      covered: false,
    });
  });

  it('keeps every invoice of the visit, so a second bill never hides its own due (bug 1)', () => {
    const second = { ...TODAY, id: 'trt_second000000000000000', isBilled: true };
    const paid = { ...billing([TODAY.id]), seq: 7, due: 0 };
    const owing = {
      ...billing([second.id], 'invc_second00000000000000'),
      seq: 9,
      due: 500,
    };
    const older = {
      ...billing([second.id], 'invc_older000000000000000'),
      seq: 8,
      due: 40,
    };
    const bill = visitBill({
      sessions: [{ ...TODAY, isBilled: true }, second],
      invoices: [owing, older, paid],
    });
    expect(bill.invoices).toHaveLength(3);
    expect(isVisitBilled(bill)).toBe(true);
    expect(owingInvoices(bill).map((invoice) => invoice.seq)).toEqual([8, 9]);
  });

  it('is not billed while one session is still to bill, whatever was billed before (bug 1)', () => {
    const bill = visitBill({
      sessions: [
        { ...TODAY, isBilled: true },
        { ...TODAY, id: 'trt_second000000000000000' },
      ],
      invoices: [billing([TODAY.id])],
    });
    expect(bill.toBill.map((session) => session.id)).toEqual([
      'trt_second000000000000000',
    ]);
    expect(isVisitBilled(bill)).toBe(false);
  });

  it('lists the sessions still to bill while no invoice carries them', () => {
    expect(visitBill({ sessions: [TODAY], invoices: [billing([])] })).toMatchObject({
      invoices: [],
      toBill: [TODAY],
      covered: false,
    });
  });

  it('is covered when a package bought before took every session; empty with none', () => {
    const onPackage = { ...TODAY, isBilled: true, packageId: PACKAGE.id };
    expect(visitBill({ sessions: [onPackage], invoices: [] })).toMatchObject({
      invoices: [],
      toBill: [],
      covered: true,
    });
    // A session of no offering bills nothing — and covers nothing.
    expect(
      visitBill({ sessions: [{ ...TODAY, isBilled: null }], invoices: [] }),
    ).toMatchObject({
      invoices: [],
      toBill: [],
      covered: false,
    });
    expect(visitBill({ sessions: [], invoices: [] }).covered).toBe(false);
  });

  it('counts the consultation’s fee beside the sessions, and its own bill once made (bug 4)', () => {
    const fee = { offering: offeringRecord({ category: 'consultation' }), invoices: [] };
    const ready = visitBill({ consultation: { ...fee, state: 'ready' } });
    expect(itemsToBill(ready)).toBe(1);
    expect(isVisitBilled(ready)).toBe(false);
    expect(
      itemsToBill(
        visitBill({ sessions: [TODAY], consultation: { ...fee, state: 'ready' } }),
      ),
    ).toBe(2);
    const invoice = invoiceRecord();
    const billed = visitBill({
      invoices: [invoice],
      consultation: { ...fee, state: 'billed', invoices: [invoice] },
    });
    expect(billed.invoices).toEqual([invoice]);
    expect(isVisitBilled(billed)).toBe(true);
    // One bill with the session and the fee is one bill.
    const both = billing([TODAY.id]);
    expect(
      visitBill({
        sessions: [{ ...TODAY, isBilled: true }],
        invoices: [both],
        consultation: { ...fee, state: 'billed', invoices: [both] },
      }).invoices,
    ).toHaveLength(1);
    expect(isVisitBilled(visitBill({ consultation: { ...fee, state: 'pick' } }))).toBe(
      false,
    );
  });

  it('is not billed while a name off the price list waits, even beside a paid bill (bug 3)', () => {
    const free = { ...TODAY, id: 'trt_free', offeringId: null, isBilled: null };
    const bill = visitBill({
      sessions: [free, { ...TODAY, isBilled: true }],
      invoices: [billing([TODAY.id])],
    });
    expect(bill.unlisted).toEqual([free]);
    expect(isVisitBilled(bill)).toBe(false);
  });

  it('takes a bill made by hand since then for a name off the price list (bug 3)', () => {
    const free = { ...TODAY, id: 'trt_free', offeringId: null, isBilled: null };
    const SOLD = { ...PACKAGE, id: 'poff_sold', sessionsUsed: 0 };
    /** The bill of a line made by hand at `createdAt`, which sold `purchase` (none: a consultation). */
    const madeAt = (createdAt: string, purchase: PatientPackageRow | null) => {
      const invoice = billing([]);
      const items = invoice.items.map((line) => ({
        ...line,
        qty: 1,
        patientOfferingId: purchase?.id ?? null,
      }));
      return visitBill({
        sessions: [free],
        invoices: [{ ...invoice, items, createdAt }],
        purchases: purchase ? [purchase] : [],
      });
    };
    const LATER = '2026-09-20T06:00:00.000Z';
    const single = { ...SOLD, sessionsTotal: 1, sessionsLeft: 1 };
    const byHand = madeAt(LATER, single);
    expect(byHand.unlisted).toEqual([]);
    expect(byHand.invoices).toHaveLength(1);
    expect(isVisitBilled(byHand)).toBe(true);
    // Made before it, a consultation's, a package's, or a treatment already used: not its bill.
    for (const other of [
      madeAt('2026-09-20T04:00:00.000Z', single),
      madeAt(LATER, null),
      madeAt(LATER, SOLD),
      madeAt(LATER, { ...single, sessionsUsed: 1, sessionsLeft: 0 }),
    ]) {
      expect(other.unlisted).toEqual([free]);
      expect(other.invoices).toEqual([]);
    }
  });

  it('gives one bill made by hand to one free name, the oldest first (bug 3)', () => {
    const free = (id: string, createdAt: string) => ({
      ...TODAY,
      id,
      createdAt,
      offeringId: null,
      isBilled: null,
    });
    const first = free('trt_first', '2026-09-20T05:00:00.000Z');
    const second = free('trt_second', '2026-09-20T05:10:00.000Z');
    const forUnits = (qty: number) => {
      const invoice = billing([]);
      return visitBill({
        sessions: [second, first],
        invoices: [
          {
            ...invoice,
            createdAt: '2026-09-20T06:00:00.000Z',
            items: invoice.items.map((line) => ({
              ...line,
              qty,
              patientOfferingId: 'poff_sold',
            })),
          },
        ],
        purchases: [{ ...PACKAGE, id: 'poff_sold', sessionsTotal: qty, sessionsUsed: 0 }],
      });
    };
    expect(forUnits(1).unlisted).toEqual([second]);
    expect(isVisitBilled(forUnits(1))).toBe(false);
    expect(forUnits(2).unlisted).toEqual([]);
  });

  it('tells a treatment billed ahead from a package, and what either still owes (bugs 1, 2)', () => {
    const single = {
      ...PACKAGE,
      id: 'poff_one',
      sessionsTotal: 1,
      invoiceId: 'invc_ahead',
    };
    const onSingle = { ...TODAY, isBilled: true, packageId: single.id };
    const owes = invoiceRecord({ id: 'invc_ahead', due: 500 });
    const other = invoiceRecord({ id: 'invc_unrelated', due: 90 });
    const bill = visitBill({
      sessions: [onSingle],
      purchases: [single, PACKAGE],
      openInvoices: [other, owes],
    });
    expect(bill).toMatchObject({ covered: true, billedAhead: true });
    expect(owingInvoices(bill)).toEqual([owes]);
    expect(
      visitBill({
        sessions: [{ ...onSingle, packageId: PACKAGE.id }],
        purchases: [PACKAGE],
      }).billedAhead,
    ).toBe(false);
  });
});
