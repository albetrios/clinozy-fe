import type { InvoiceLine, InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import type { PatientPackageRow } from '@/shared/api/app/patient-packages-contracts.ts';
import {
  TREATMENT_LIMITS,
  type TreatmentRecord,
} from '@/shared/api/app/treatments-contracts.ts';
import type { VisitConsultation } from '@/shared/api/app/visit-consultation.ts';
import type { TreatmentNextVars } from '@/shared/hooks/useTreatments/index.ts';

import { VISIT_FLOW_STEPS, type VisitFlowStep } from './visit-flow.constants.ts';

/** A 32px step button with a hairline (H:759–766): the props a `Button` spreads. */
export const OUTLINE_BUTTON = {
  variant: 'outline',
  size: 'sm',
  className: 'text-foreground hover:bg-muted text-detail shadow-none',
} as const;

/** A 32px dark step button ("✓ Complete visit"): the props a `Button` spreads. */
export const DARK_BUTTON = { size: 'sm', className: 'text-detail' } as const;

/** Where a step stands: done (✓), current (the first not done after the done ones), or later. */
export type VisitFlowStepState = 'done' | 'current' | 'later';

/**
 * Each shown step's state (H:4880–4886): a step is done by its record at the visit — the three
 * checks' notes, an Rx, a session — and the current one is the first not done whose steps before
 * it are all done. Every card stays open; only Treatment waits for the checks.
 */
export function stepStates(
  done: Readonly<Partial<Record<VisitFlowStep, boolean>>>,
): Partial<Record<VisitFlowStep, VisitFlowStepState>> {
  const states: Partial<Record<VisitFlowStep, VisitFlowStepState>> = {};
  let before = true;
  for (const step of VISIT_FLOW_STEPS) {
    const isDone = done[step];
    if (isDone === undefined) continue;
    if (isDone) states[step] = 'done';
    else states[step] = before ? 'current' : 'later';
    before = before && isDone;
  }
  return states;
}

/** What the visit still has to bill, and the invoices that billed it (D156). */
export interface VisitBill {
  /**
   * The visit's invoices, as the list has them: those of the visit's day whose lines bill a session
   * recorded at it — the server links a session to the line that bills it
   * (`patient_treatment_ids`, B28) — and those that bill its consultation. A second treatment after
   * the first bill makes a second one.
   */
  invoices: InvoiceRecord[];
  /** The visit's sessions still to bill: of an offering, on no package (`is_billed` false). */
  toBill: TreatmentRecord[];
  /** The visit's sessions of no offering — a name typed freely — no bill made by hand has yet. */
  unlisted: TreatmentRecord[];
  /** The consultation the visit was booked for: its fee to bill, billed, or none. */
  consultation: VisitConsultation;
  /** Every session the visit billed came out of a purchase made before: nothing to bill. */
  covered: boolean;
  /** Covered by single treatments billed ahead, not by a package. */
  billedAhead: boolean;
  /** The invoices of those purchases that still owe. */
  owingBefore: InvoiceRecord[];
}

/**
 * The bill made by hand for each session of a name off the price list, by the session's id: such
 * a session links to no line, so it takes one unit of a line that sold a single treatment after
 * it and is still unspent — not a consultation's, nor a package sold beside it. Each unit goes to
 * one session, the oldest first.
 */
function billsByHand({
  sessions,
  invoices,
  purchases,
}: {
  sessions: readonly TreatmentRecord[];
  invoices: readonly InvoiceRecord[];
  purchases: readonly PatientPackageRow[];
}): ReadonlyMap<string, InvoiceRecord> {
  const at = (row: { createdAt: string }) => Date.parse(row.createdAt);
  const unspent = (line: InvoiceLine) =>
    line.treatmentIds.length === 0 &&
    purchases.some(
      (row) =>
        row.id === line.patientOfferingId &&
        row.sessionsTotal === line.qty &&
        row.sessionsUsed === 0,
    );
  const units = invoices
    .map((invoice) => ({
      invoice,
      left: invoice.items.filter(unspent).reduce((sum, line) => sum + line.qty, 0),
    }))
    .sort((a, b) => at(a.invoice) - at(b.invoice));
  const bills = new Map<string, InvoiceRecord>();
  for (const session of [...sessions].sort((a, b) => at(a) - at(b))) {
    const unit = units.find(({ invoice, left }) => left > 0 && at(invoice) > at(session));
    if (!unit) continue;
    unit.left -= 1;
    bills.set(session.id, unit.invoice);
  }
  return bills;
}

/**
 * The visit's bill from its sessions (done at its booking) and the patient's invoices of its day:
 * every invoice whose lines carry one of the sessions or its consultation, what is still to bill,
 * and whether purchases made before covered it all — with what those still owe.
 */
export function visitBill({
  sessions,
  invoices,
  consultation,
  purchases,
  openInvoices,
}: {
  sessions: readonly TreatmentRecord[];
  invoices: readonly InvoiceRecord[];
  consultation: VisitConsultation;
  /** The patient's bought offerings — the ones the sessions spent name the invoice that sold them. */
  purchases: readonly PatientPackageRow[];
  /** The patient's invoices that still owe. */
  openInvoices: readonly InvoiceRecord[];
}): VisitBill {
  const ids = new Set(sessions.map((session) => session.id));
  const billed = invoices.filter((candidate) =>
    candidate.items.some((line) => line.treatmentIds.some((id) => ids.has(id))),
  );
  const known = new Set(billed.map((invoice) => invoice.id));
  billed.push(...consultation.invoices.filter((invoice) => !known.has(invoice.id)));
  const spent = purchases.filter((row) =>
    sessions.some((session) => session.packageId === row.id),
  );
  const toBill = sessions.filter((session) => session.isBilled === false);
  const free = sessions.filter((session) => session.isBilled === null);
  const byHand = billsByHand({ sessions: free, invoices, purchases });
  for (const invoice of new Set(byHand.values())) {
    if (!billed.some((row) => row.id === invoice.id)) billed.push(invoice);
  }
  const covered =
    billed.length === 0 &&
    toBill.length === 0 &&
    sessions.some((session) => session.isBilled === true);
  return {
    invoices: billed,
    toBill,
    unlisted: free.filter((session) => !byHand.has(session.id)),
    consultation,
    covered,
    billedAhead:
      covered && spent.length > 0 && spent.every((row) => row.sessionsTotal === 1),
    owingBefore: openInvoices.filter(
      (invoice) =>
        spent.some((row) => row.invoiceId === invoice.id) &&
        !billed.some((visitInvoice) => visitInvoice.id === invoice.id),
    ),
  };
}

/** How many items "Create invoice from visit" fills in: the sessions still to bill and the fee. */
export function itemsToBill(bill: VisitBill): number {
  return bill.toBill.length + (bill.consultation.state === 'ready' ? 1 : 0);
}

/** Whether the visit is billed: nothing left to bill, and an invoice or a purchase took it all. */
export function isVisitBilled(bill: VisitBill): boolean {
  return (
    itemsToBill(bill) === 0 &&
    bill.unlisted.length === 0 &&
    bill.consultation.state !== 'pick' &&
    (bill.invoices.length > 0 || bill.covered)
  );
}

/**
 * The invoices behind the visit that still owe — its own and those that sold what it used —
 * Collect takes them one at a time, the oldest first.
 */
export function owingInvoices(bill: VisitBill): InvoiceRecord[] {
  return [...bill.owingBefore, ...bill.invoices]
    .filter((invoice) => invoice.due > 0)
    .sort((a, b) => a.seq - b.seq);
}

/**
 * "Remembered for this patient: Soprano Ice · 10 J · 3 Hz · 810 nm · Type IV" (H:4875): the last
 * session's machine, power, wavelength and skin type, as its parameters hold them.
 */
export function rememberedSettings(treatment: TreatmentRecord | null): string {
  if (!treatment) return '';
  const { machine, power, wavelength, skinType } = treatment.parameters;
  return [machine, power, wavelength ? `${wavelength} nm` : null, skinType]
    .filter(Boolean)
    .join(' · ');
}

/** A repeated session as it is sent: its offering and purchase are the save's to find. */
type TreatmentNextInput = TreatmentNextVars['input'];

/** The session after `last`, as the client numbers one off a package (at most the API's 999). */
export function nextSessionNumber(last: Pick<TreatmentRecord, 'sessionNumber'>): number {
  return Math.min(last.sessionNumber + 1, TREATMENT_LIMITS.session.max);
}

/**
 * "⚡ Repeat" (H:4875): the last session again at this visit, with its settings, areas and team —
 * as its next one; the save puts it on the purchase that pays it (`useCreateNextTreatment`).
 * Aftercare follows the last session's.
 */
export function repeatedSession(
  last: TreatmentRecord,
  appointmentId: string,
): TreatmentNextInput {
  return {
    name: last.name,
    template: last.template,
    doctorId: last.doctorId,
    therapistId: last.therapistId,
    bodyParts: last.bodyParts,
    sessionNumber: nextSessionNumber(last),
    parameters: { ...last.parameters },
    remark: null,
    aftercareCall: last.aftercareCall,
    appointmentId,
  };
}
