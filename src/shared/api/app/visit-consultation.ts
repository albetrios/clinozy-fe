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
   * `none` — nothing to bill: no consultation booked, or one that costs nothing. `billed` — a
   * bill has it. `ready` — its fee goes on the bill. `pick` — the branch lists none or several,
   * so the desk picks.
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

/**
 * The invoices that can have billed a booking's consultation: every one of its person's up to the
 * day of the visit — the earlier ones tell whose fee each was.
 */
export function consultationInvoiceParams(
  booking: Pick<AppointmentRecord, 'contactId' | 'date'>,
): InvoiceListParams & { dayTo: string } {
  return { contactId: booking.contactId, dayTo: booking.date };
}

/** How many consultations an invoice bills; a Medical one none. */
function consultationUnits(
  invoice: InvoiceRecord,
  consultationIds: ReadonlySet<string>,
): number {
  if (invoice.type === 'medical') return 0;
  return invoice.items
    .filter(
      ({ offeringId }) =>
        offeringId !== null &&
        (invoice.type === 'consultation' || consultationIds.has(offeringId)),
    )
    .reduce((sum, line) => sum + line.qty, 0);
}

/** When a visit was checked in; its slot for one completed without a check-in. */
const arrivedAt = (visit: AppointmentRecord) =>
  Date.parse(visit.checkedInAt ?? appInstant(visit.date, visit.startTime));

/** Whether a visit took place: checked in, or completed since. */
const tookPlace = (visit: AppointmentRecord) =>
  visit.status === 'checked_in' || visit.status === 'completed';

/** The clinic day a visit's fee can first be paid: the day it was booked, or its own if recorded later. */
function firstDay(visit: AppointmentRecord): string {
  const booked = appToday(new Date(visit.createdAt));
  return booked < visit.date ? booked : visit.date;
}

/** The order visits take their fees in: by day, by arrival, one not here yet last, then by id. */
function byArrival(a: AppointmentRecord, b: AppointmentRecord): number {
  return (
    a.date.localeCompare(b.date) ||
    Number(tookPlace(b)) - Number(tookPlace(a)) ||
    arrivedAt(a) - arrivedAt(b) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * The invoice that bills this consultation (D3), or null: each consultation billed to the person,
 * oldest first, goes to the earliest of their consultation visits it can be for — booked by that
 * day and not over yet — that has none. So a visit never takes another's fee, no fee counts
 * twice, and a fee paid ahead is the visit's it was paid for.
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
  const waiting = [booking, ...others].sort(byArrival);
  const oldestFirst = [...invoices].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.seq - b.seq,
  );
  for (const invoice of oldestFirst) {
    for (let left = consultationUnits(invoice, consultationIds); left > 0; left -= 1) {
      const index = waiting.findIndex(
        (visit) => firstDay(visit) <= invoice.date && invoice.date <= visit.date,
      );
      if (index === -1) break;
      if (waiting[index]?.id === booking.id) return invoice;
      waiting.splice(index, 1);
    }
  }
  return null;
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
  const offering = consultationFeeOf({
    offeringId: booking.offeringId,
    branchId: booking.branchId,
    offerings,
  });
  if (offering && basePrice(offering) === 0) return NO_CONSULTATION;
  const invoice = billingInvoice(input);
  if (invoice) return { state: 'billed', offering, invoices: [invoice] };
  return { state: offering ? 'ready' : 'pick', offering, invoices: [] };
}
