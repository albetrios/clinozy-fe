import { appInstant, appToday } from './app-time.ts';
import type { AppointmentRecord } from './appointments-contracts.ts';
import type { InvoiceListParams, InvoiceRecord } from './invoices-contracts.ts';
import { type OfferingRecord, offeringsFor } from './offerings-contracts.ts';
import { basePrice } from './offerings-pricing.ts';

/*
 * The fee of a booked consultation at its checkout (fix-visit-bill D2, D3). The booking form saves
 * a consultation without its offering and an invoice names no booking (PAY-G12), so both answers
 * are worked out here, over what the rooms already read: which consultation the visit bills, and
 * whether a bill has it already.
 */

/** What a visit's consultation still asks of its bill. */
export interface VisitConsultation {
  /**
   * `none` — nothing to bill: no consultation booked, one that costs nothing, or a branch that
   * lists none. `billed` — a bill has it. `ready` — its fee goes on the bill. `pick` — the branch
   * lists several, so the desk picks.
   */
  state: 'none' | 'billed' | 'ready' | 'pick';
  /** The consultation it bills; null when there is none to name. */
  offering: OfferingRecord | null;
  /** The invoice that has it, for a `billed` one; empty otherwise. */
  invoices: InvoiceRecord[];
}

/** A visit with no consultation to bill. */
const NO_CONSULTATION: VisitConsultation = {
  state: 'none',
  offering: null,
  invoices: [],
};

/**
 * The consultation a booking bills (D2): its own offering while that is a consultation the branch
 * can bill, else the branch's one active consultation; null with none or several — never a guess.
 */
export function consultationFeeOf({
  offeringId,
  branchId,
  offerings,
}: {
  offeringId: string | null;
  branchId: string;
  offerings: readonly OfferingRecord[];
}): OfferingRecord | null {
  const listed = offeringsFor(offerings, 'consultation', branchId);
  const own = listed.find((offering) => offering.id === offeringId);
  return own ?? (listed.length === 1 ? (listed[0] ?? null) : null);
}

/** What a booking form can promise of a consultation's fee at checkout. */
export type ConsultationPromise = 'added' | 'pick' | 'none';

/**
 * What checkout does with a consultation's fee: adds it, asks the desk to pick among several, or
 * nothing at a branch that lists no consultation.
 */
export function consultationPromiseOf(
  input: Parameters<typeof consultationFeeOf>[0],
): ConsultationPromise {
  if (consultationFeeOf(input)) return 'added';
  const listed = offeringsFor(input.offerings, 'consultation', input.branchId);
  return listed.length > 0 ? 'pick' : 'none';
}

/**
 * The invoices that can have billed a booking's consultation: every one of its person's up to the
 * day of the visit — the earlier ones tell whose fee each was.
 */
export function consultationInvoiceParams(
  booking: Pick<AppointmentRecord, 'contactId' | 'date'>,
): InvoiceListParams & { dayTo: string } {
  return { contactId: booking.contactId, dayTo: booking.date };
}

/** The consultations an invoice bills, one entry each, by offering; a Medical one none. */
function consultationsOn(
  invoice: InvoiceRecord,
  consultationIds: ReadonlySet<string>,
): (string | null)[] {
  if (invoice.type === 'medical') return [];
  return invoice.items
    .filter(
      ({ offeringId }) =>
        offeringId !== null &&
        (invoice.type === 'consultation' || consultationIds.has(offeringId)),
    )
    .flatMap((line) => Array.from({ length: line.qty }, () => line.offeringId));
}

/** When a visit was checked in; its slot for one completed without a check-in. */
const arrivedAt = (visit: AppointmentRecord) =>
  Date.parse(visit.checkedInAt ?? appInstant(visit.date, visit.startTime));

/** Whether a visit took place: checked in, or completed since. */
const tookPlace = (visit: AppointmentRecord) =>
  visit.status === 'checked_in' || visit.status === 'completed';

/** The clinic day a visit's fee can first be paid: the day it was booked, or its own. */
function firstDay(visit: AppointmentRecord): string {
  const booked = appToday(new Date(visit.createdAt));
  return booked < visit.date ? booked : visit.date;
}

/** Visits by arrival; two at the same instant by id. */
const byArrival = (a: AppointmentRecord, b: AppointmentRecord) =>
  a.date.localeCompare(b.date) || arrivedAt(a) - arrivedAt(b) || a.id.localeCompare(b.id);

/**
 * The visit a consultation on `invoice` is for, among the `waiting` ones that have none yet (in
 * order of arrival) — by when it was billed: the visit open then, else the one that day just over,
 * else one still to come that day, else the person's last visit before, paid late, else the next
 * one booked by then, paid ahead.
 */
function visitBilledBy(
  invoice: InvoiceRecord,
  {
    waiting,
    visits,
    asks,
    offeringId,
  }: {
    waiting: readonly AppointmentRecord[];
    visits: readonly AppointmentRecord[];
    /** Whether a visit has a fee by today's price list: only those take one of another day. */
    asks: (visit: AppointmentRecord) => boolean;
    /** The consultation the line bills. */
    offeringId: string | null;
  },
): AppointmentRecord | undefined {
  const billedAt = Date.parse(invoice.createdAt);
  const thatDay = waiting.filter((visit) => visit.date === invoice.date);
  // One that is free by now may have been charged then: its own consultation's line alone is its.
  const asking = thatDay.filter(asks);
  const sameDay =
    asking.length > 0
      ? asking
      : thatDay.filter((visit) => visit.offeringId === offeringId);
  const here = sameDay.filter(
    (visit) => tookPlace(visit) && arrivedAt(visit) <= billedAt,
  );
  const isOver = (visit: AppointmentRecord) =>
    visit.completedAt !== null && Date.parse(visit.completedAt) < billedAt;
  const lastBefore = visits
    .filter((visit) => visit.date < invoice.date && asks(visit))
    .at(-1);
  return (
    here.find((visit) => !isOver(visit)) ??
    here.at(-1) ??
    sameDay[0] ??
    waiting.find((visit) => visit.id === lastBefore?.id) ??
    waiting.find(
      (visit) =>
        asks(visit) && firstDay(visit) <= invoice.date && invoice.date < visit.date,
    )
  );
}

/**
 * The invoice that bills this consultation (D3, D11), or null: each consultation billed to the
 * person, oldest first, goes to one of their consultation visits that has none
 * ({@link visitBilledBy}). So a visit never takes another's fee and no fee counts twice.
 */
function billingInvoice({
  booking,
  bookings,
  invoices,
  offerings,
}: ConsultationToBillInput): InvoiceRecord | null {
  const consultationIds = new Set(
    offerings.filter((row) => row.category === 'consultation').map((row) => row.id),
  );
  const others = bookings.filter(
    (row) => row.id !== booking.id && row.type === 'consultation' && tookPlace(row),
  );
  const visits = [booking, ...others].sort(byArrival);
  let waiting = visits;
  const oldestFirst = [...invoices].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.seq - b.seq,
  );
  for (const invoice of oldestFirst) {
    for (const offeringId of consultationsOn(invoice, consultationIds)) {
      const billed = visitBilledBy(invoice, {
        waiting,
        visits,
        asks: (visit) => visit.id === booking.id || asksFee(visit, offerings),
        offeringId,
      });
      if (!billed) continue;
      if (billed.id === booking.id) return invoice;
      waiting = waiting.filter((visit) => visit !== billed);
    }
  }
  return null;
}

/** Whether a consultation visit has a fee at all — not one that costs nothing, or a branch without. */
function asksFee(
  visit: AppointmentRecord,
  offerings: readonly OfferingRecord[],
): boolean {
  const input = { offeringId: visit.offeringId, branchId: visit.branchId, offerings };
  const fee = consultationFeeOf(input);
  return fee ? basePrice(fee) > 0 : consultationPromiseOf(input) === 'pick';
}

/** What {@link consultationToBill} reads. */
export interface ConsultationToBillInput {
  booking: AppointmentRecord;
  /** The person's bookings, this one among them or not. */
  bookings: readonly AppointmentRecord[];
  /** The person's invoices ({@link consultationInvoiceParams}). */
  invoices: readonly InvoiceRecord[];
  /** The whole catalogue, inactive offerings too: an old bill may name one. */
  offerings: readonly OfferingRecord[];
}

/**
 * What the visit's consultation still asks of its bill: nothing for any other type of visit (a
 * follow-up is free) or a consultation that costs nothing; the invoice that has it; else the fee
 * that is ready to bill, or a pick for the desk.
 */
export function consultationToBill(input: ConsultationToBillInput): VisitConsultation {
  const { booking, offerings } = input;
  if (booking.type !== 'consultation') return NO_CONSULTATION;
  const { offeringId, branchId } = booking;
  const offering = consultationFeeOf({ offeringId, branchId, offerings });
  if (offering && basePrice(offering) === 0) return NO_CONSULTATION;
  const invoice = billingInvoice(input);
  if (invoice) return { state: 'billed', offering, invoices: [invoice] };
  // A clinic with no consultation on its price list charges none: nothing to ask for.
  const promise = consultationPromiseOf({ offeringId, branchId, offerings });
  if (promise === 'none') return NO_CONSULTATION;
  return { state: offering ? 'ready' : 'pick', offering, invoices: [] };
}
