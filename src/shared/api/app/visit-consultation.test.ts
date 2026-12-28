import { describe, expect, it } from 'vitest';

import { appointmentRow, TEST_BRANCH_ID } from '@/tests/utils/appointment-doubles.ts';
import { offeringRecord } from '@/tests/utils/offering-doubles.ts';
import { invoiceRecord } from '@/tests/utils/payments-doubles.ts';

import type { AppointmentRecord } from './appointments-contracts.ts';
import type { InvoiceLine, InvoiceRecord } from './invoices-contracts.ts';
import type { OfferingRecord } from './offerings-contracts.ts';
import {
  consultationInvoiceParams,
  consultationPromiseOf,
  consultationToBill,
  type ConsultationToBillInput,
} from './visit-consultation.ts';

const BOOKED_DAY = '2026-10-01';
const DAY_BETWEEN = '2026-10-02';
const VISIT_DAY = '2026-10-04';

const FEE = offeringRecord({
  id: 'off_consult',
  name: 'Consultation',
  category: 'consultation',
  price: 500,
  offerPrice: null,
  branchIds: [],
});
const SENIOR = offeringRecord({ ...FEE, id: 'off_senior', name: 'Senior consultation' });
const PEEL = offeringRecord({ branchIds: [] });

/** The visit: a consultation booked on 1 Oct for 4 Oct, checked in at 10:30. */
const visit = (overrides: Partial<AppointmentRecord> = {}) =>
  appointmentRow({
    date: VISIT_DAY,
    createdAt: `${BOOKED_DAY}T08:00:00.000Z`,
    status: 'checked_in',
    checkedInAt: `${VISIT_DAY}T05:00:00.000Z`,
    ...overrides,
  });
const VISIT = visit();
/** The same person's second consultation of the day, an hour later. */
const LATER = visit({
  id: 'appt_later',
  createdAt: `${VISIT_DAY}T03:00:00.000Z`,
  checkedInAt: `${VISIT_DAY}T06:00:00.000Z`,
});

const [BASE_LINE] = invoiceRecord().items;
const line = (offeringId: string, qty = 1): InvoiceLine => ({
  ...BASE_LINE!,
  offeringId,
  qty,
});
const bill = (id: string, items: InvoiceLine[], overrides: Partial<InvoiceRecord> = {}) =>
  invoiceRecord({
    id,
    type: 'clinic',
    date: VISIT_DAY,
    createdAt: `${VISIT_DAY}T07:00:00.000Z`,
    items,
    ...overrides,
  });

const ask = (input: Partial<ConsultationToBillInput> = {}) =>
  consultationToBill({
    booking: VISIT,
    bookings: [VISIT],
    invoices: [],
    offerings: [PEEL, FEE],
    ...input,
  });

describe('which consultation a visit bills (D2)', () => {
  it('has the branch’s one consultation ready when the booking names none', () => {
    expect(ask()).toEqual({ state: 'ready', offering: FEE, invoices: [] });
  });

  it('takes the booking’s own consultation among several', () => {
    expect(
      ask({
        booking: visit({ offeringId: SENIOR.id }),
        offerings: [FEE, SENIOR],
      }),
    ).toMatchObject({ state: 'ready', offering: { id: SENIOR.id } });
  });

  it.each([
    ['inactive', { isActive: false }],
    ['another branch’s', { branchIds: ['brn_other'] }],
  ])('passes over the booking’s own when it is %s', (_why, patch) => {
    const own = { ...SENIOR, ...patch };
    const booking = visit({ offeringId: own.id });
    expect(ask({ booking, offerings: [FEE, own] }).offering?.id).toBe(FEE.id);
    expect(ask({ booking, offerings: [own] }).offering).toBeNull();
  });

  it('passes over an offering that is no consultation', () => {
    expect(ask({ booking: visit({ offeringId: PEEL.id }) }).offering?.id).toBe(FEE.id);
  });

  it('leaves the pick to the desk with several on the list', () => {
    expect(ask({ offerings: [FEE, SENIOR] })).toMatchObject({
      state: 'pick',
      offering: null,
    });
  });

  it('counts a branch’s own list: one here, one elsewhere', () => {
    const here = { ...FEE, branchIds: [TEST_BRANCH_ID] };
    const elsewhere = { ...SENIOR, branchIds: ['brn_other'] };
    expect(ask({ offerings: [here, elsewhere] }).offering?.id).toBe(FEE.id);
  });

  it('asks for nothing at a branch that lists no consultation, unless one was billed', () => {
    expect(ask({ offerings: [PEEL] }).state).toBe('none');
    const byHand = bill('invc_hand', [line('off_deleted')], { type: 'consultation' });
    expect(ask({ offerings: [PEEL], invoices: [byHand] }).state).toBe('billed');
  });

  it('tells the booking form what checkout does with the fee', () => {
    const promise = (offerings: OfferingRecord[]) =>
      consultationPromiseOf({ offeringId: null, branchId: TEST_BRANCH_ID, offerings });
    expect(promise([FEE])).toBe('added');
    expect(promise([FEE, SENIOR])).toBe('pick');
    expect(promise([PEEL])).toBe('none');
  });

  it('has nothing to bill for a consultation that costs nothing', () => {
    expect(ask({ offerings: [{ ...FEE, price: 0 }] }).state).toBe('none');
  });

  it.each(['follow_up', 'treatment', 'package_session', 'other'] as const)(
    'has nothing to bill for a %s visit',
    (type) => {
      expect(ask({ booking: visit({ type }) }).state).toBe('none');
    },
  );
});

describe('whether a bill has it already (D3)', () => {
  it('finds it on a consultation invoice made by hand, whatever offering it names', () => {
    const byHand = bill('invc_hand', [line('off_deleted')], { type: 'consultation' });
    expect(ask({ invoices: [byHand] })).toEqual({
      state: 'billed',
      offering: FEE,
      invoices: [byHand],
    });
  });

  it('finds it on a clinic invoice with a consultation line, one switched off since too', () => {
    const clinic = bill('invc_clinic', [line(PEEL.id), line(SENIOR.id)]);
    expect(
      ask({ invoices: [clinic], offerings: [FEE, { ...SENIOR, isActive: false }] }),
    ).toMatchObject({ state: 'billed', invoices: [{ id: 'invc_clinic' }] });
  });

  it('does not take a bill of treatments, or a Medical one, for it', () => {
    const treatments = bill('invc_peel', [line(PEEL.id)]);
    const medical = bill('invc_medical', [line(FEE.id)], { type: 'medical' });
    expect(ask({ invoices: [treatments, medical] }).state).toBe('ready');
  });

  it('counts a fee paid ahead, from the day it was booked — not one from before', () => {
    const on = (date: string) =>
      bill('invc_ahead', [line(FEE.id)], { date, createdAt: `${date}T09:00:00.000Z` });
    expect(ask({ invoices: [on(BOOKED_DAY)] }).state).toBe('billed');
    expect(ask({ invoices: [on(DAY_BETWEEN)] }).state).toBe('billed');
    expect(ask({ invoices: [on('2026-09-30')] }).state).toBe('ready');
    // Paid the day after: this visit's too.
    expect(ask({ invoices: [on('2026-10-05')] }).state).toBe('billed');
  });

  it('leaves an earlier day’s fee to that day’s own visit', () => {
    const before = visit({
      id: 'appt_before',
      date: BOOKED_DAY,
      status: 'completed',
      checkedInAt: `${BOOKED_DAY}T05:00:00.000Z`,
    });
    const paid = bill('invc_before', [line(FEE.id)], { date: BOOKED_DAY });
    expect(ask({ bookings: [VISIT, before], invoices: [paid] }).state).toBe('ready');
    // A visit nobody came to took no fee.
    const missed = { ...before, status: 'no_show' as const, checkedInAt: null };
    expect(ask({ bookings: [VISIT, missed], invoices: [paid] }).state).toBe('billed');
  });

  it('asks two visits of a day for two fees at most, the first bill the first visit’s', () => {
    const bookings = [LATER, VISIT];
    const first = bill('invc_first', [line(FEE.id)]);
    const second = bill('invc_second', [line(FEE.id)], {
      createdAt: `${VISIT_DAY}T08:00:00.000Z`,
    });
    const both = (invoices: InvoiceRecord[]) =>
      [VISIT, LATER].map((booking) => ask({ booking, bookings, invoices }));

    expect(both([]).map((answer) => answer.state)).toEqual(['ready', 'ready']);
    expect(both([first]).map((answer) => answer.state)).toEqual(['billed', 'ready']);
    expect(both([second, first]).map((answer) => answer.invoices[0]?.id)).toEqual([
      'invc_first',
      'invc_second',
    ]);
    // One bill of two units has both.
    const together = bill('invc_both', [line(FEE.id, 2)]);
    expect(both([together]).map((answer) => answer.invoices[0]?.id)).toEqual([
      'invc_both',
      'invc_both',
    ]);
  });

  it('gives a fee to the visit it was billed at, not to an earlier one already over', () => {
    const over = { ...VISIT, completedAt: `${VISIT_DAY}T05:30:00.000Z` };
    const bookings = [over, LATER];
    const billedAt = (time: string) => [
      bill('invc_one', [line(FEE.id)], { createdAt: `${VISIT_DAY}T${time}:00.000Z` }),
    ];
    const states = (time: string) =>
      bookings.map(
        (booking) => ask({ booking, bookings, invoices: billedAt(time) }).state,
      );
    // Billed while the second is open, though the first was never billed.
    expect(states('07:00')).toEqual(['ready', 'billed']);
    // Between the two, and while the first was open: the first's.
    expect(states('05:45')).toEqual(['billed', 'ready']);
    expect(states('05:10')).toEqual(['billed', 'ready']);
  });

  it('gives a fee paid late to the visit before, not to the next one booked', () => {
    const before = visit({
      id: 'appt_before',
      date: BOOKED_DAY,
      status: 'completed',
      checkedInAt: `${BOOKED_DAY}T05:00:00.000Z`,
      completedAt: `${BOOKED_DAY}T06:00:00.000Z`,
    });
    const late = bill('invc_late', [line(FEE.id)], {
      date: DAY_BETWEEN,
      createdAt: `${DAY_BETWEEN}T05:00:00.000Z`,
    });
    const onTime = bill('invc_before', [line(FEE.id)], {
      date: BOOKED_DAY,
      createdAt: `${BOOKED_DAY}T05:30:00.000Z`,
    });
    const bookings = [VISIT, before];
    expect(ask({ bookings, invoices: [late] }).state).toBe('ready');
    // The visit before was billed on its day: the later fee is paid ahead for this one.
    expect(ask({ bookings, invoices: [onTime, late] })).toMatchObject({
      state: 'billed',
      invoices: [{ id: 'invc_late' }],
    });
  });

  it('leaves a fee paid ahead for the visit that costs, not for a free one before', () => {
    const free = offeringRecord({ ...FEE, id: 'off_free', price: 0 });
    const before = visit({
      id: 'appt_free',
      offeringId: free.id,
      date: '2026-09-20',
      createdAt: '2026-09-20T05:00:00.000Z',
      status: 'completed',
      checkedInAt: '2026-09-20T05:00:00.000Z',
    });
    const ahead = bill('invc_ahead', [line(FEE.id)], { date: BOOKED_DAY });
    const booking = visit({ offeringId: FEE.id });
    expect(
      ask({
        booking,
        bookings: [booking, before],
        invoices: [ahead],
        offerings: [FEE, free],
      }).state,
    ).toBe('billed');
  });

  it('leaves an earlier visit its own day’s bill, though it would cost nothing now', () => {
    const nowFree = offeringRecord({ ...FEE, id: 'off_free', price: 0 });
    const before = visit({
      id: 'appt_before',
      offeringId: nowFree.id,
      date: BOOKED_DAY,
      status: 'completed',
      checkedInAt: `${BOOKED_DAY}T05:00:00.000Z`,
    });
    const paid = bill('invc_before', [line(nowFree.id)], { date: BOOKED_DAY });
    const booking = visit({ offeringId: FEE.id });
    expect(
      ask({
        booking,
        bookings: [booking, before],
        invoices: [paid],
        offerings: [FEE, nowFree],
      }).state,
    ).toBe('ready');
  });

  it('leaves a fee paid ahead on the day of a free visit to the visit it is for', () => {
    const free = offeringRecord({ ...FEE, id: 'off_free', price: 0 });
    const freeVisit = visit({
      id: 'appt_free',
      offeringId: free.id,
      date: BOOKED_DAY,
      status: 'completed',
      checkedInAt: `${BOOKED_DAY}T05:00:00.000Z`,
    });
    const booking = visit({ offeringId: FEE.id });
    expect(
      ask({
        booking,
        bookings: [booking, freeVisit],
        invoices: [bill('invc_ahead', [line(FEE.id)], { date: BOOKED_DAY })],
        offerings: [FEE, free],
      }).state,
    ).toBe('billed');
  });

  it('never asks for a third fee when the first of two was paid ahead', () => {
    const ahead = bill('invc_ahead', [line(FEE.id)], { date: DAY_BETWEEN });
    const later = bill('invc_later', [line(FEE.id)]);
    const states = [VISIT, LATER].map(
      (booking) =>
        ask({ booking, bookings: [VISIT, LATER], invoices: [ahead, later] }).invoices[0]
          ?.id,
    );
    expect(states).toEqual(['invc_ahead', 'invc_later']);
  });

  it('never lets one fee paid ahead cover two visits', () => {
    const next = visit({ id: 'appt_next', date: '2026-10-08' });
    const ahead = bill('invc_ahead', [line(FEE.id)], { date: DAY_BETWEEN });
    const bookings = [next, { ...VISIT, status: 'completed' as const }];
    expect(ask({ bookings, invoices: [ahead] }).state).toBe('billed');
    expect(ask({ booking: next, bookings, invoices: [ahead] }).state).toBe('ready');
  });

  it('tells two visits checked in at the same instant apart by id', () => {
    const twin = { ...LATER, checkedInAt: VISIT.checkedInAt };
    const invoices = [bill('invc_first', [line(FEE.id)])];
    const bookings = [VISIT, twin];
    const states = [VISIT, twin].map(
      (booking) => ask({ booking, bookings, invoices }).state,
    );
    expect([...states].sort((a, b) => a.localeCompare(b))).toEqual(['billed', 'ready']);
  });
});

describe('the invoices it can be on', () => {
  it('are the person’s, up to the visit’s day', () => {
    expect(consultationInvoiceParams(VISIT)).toEqual({
      contactId: VISIT.contactId,
      dayTo: VISIT_DAY,
    });
  });

  it('counts from the clinic’s day of booking, or the visit’s own when recorded later', () => {
    const paid = bill('invc_ahead', [line(FEE.id)], { date: BOOKED_DAY });
    // 20:00 UTC on 1 Oct is already 2 Oct at the clinic.
    const booking = visit({ createdAt: '2026-10-01T20:00:00.000Z' });
    expect(ask({ booking, invoices: [paid] }).state).toBe('ready');
    const recordedLater = visit({ createdAt: '2026-10-06T08:00:00.000Z' });
    const today = bill('invc_today', [line(FEE.id)]);
    expect(ask({ booking: recordedLater, invoices: [today] }).state).toBe('billed');
  });
});
