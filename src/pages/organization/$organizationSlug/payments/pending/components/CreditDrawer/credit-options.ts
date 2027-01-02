import type { TFunction } from 'i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import type { CreditPartyRow } from '@/shared/api/app/credits-contracts.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { invoiceShownStatus } from '@/shared/app/app-invoice-status.ts';
import { formatAppPhone } from '@/shared/app/app-phone.ts';
import { personInitials } from '@/shared/components/Cells/index.ts';
import type { PickerOption } from '@/shared/components/Picker/index.ts';

import { PAYMENTS_KEYS } from '../../../payments.constants.ts';
import { type CreditParty, partyOf } from './credit-form.ts';

const K = PAYMENTS_KEYS.credit;

/** The key "No invoice" holds in the For invoice picker. */
export const NO_INVOICE = 'none';

/** A party's line under its name: "Patient · #3441", "Contact · +91 …", "Clinic vendor". */
function partySub(row: CreditPartyRow, t: TFunction): string {
  if (row.kind === 'patient')
    return t(K.parties.patient, { id: isolateText(displayId.patient(row.seq)) });
  if (row.kind === 'contact') {
    return row.phone
      ? t(K.parties.contactPhone, { phone: isolateText(formatAppPhone(row.phone)) })
      : t(K.parties.contact);
  }
  return t(row.kind === 'vendor' ? K.parties.vendor : K.parties.supplier);
}

/** The group a party is listed under: Patients · Contacts · Suppliers & vendors. */
function partyGroup(row: CreditPartyRow, t: TFunction): string {
  if (row.kind === 'patient') return t(K.groups.patients);
  if (row.kind === 'contact') return t(K.groups.contacts);
  return t(K.groups.suppliers);
}

/**
 * One row of the Who picker (`payments.md:157`; H:4024): a patient on its
 * avatar with the "P" badge, a contact on a plain one, a supplier on a dot —
 * each under its group, keyed as the form keeps it.
 */
export function creditPartyOption(
  row: CreditPartyRow,
  t: TFunction,
): PickerOption<CreditPartyRow> {
  const base = {
    key: partyOf(row).key,
    label: row.name,
    sub: partySub(row, t),
    group: partyGroup(row, t),
    data: row,
  };
  if (row.kind === 'patient') {
    return {
      ...base,
      tone: 'sage',
      leading: { kind: 'avatar', initials: personInitials(row.name), patient: true },
    };
  }
  if (row.kind === 'contact') {
    return {
      ...base,
      tone: 'mint',
      leading: { kind: 'avatar', initials: personInitials(row.name) },
    };
  }
  return { ...base, tone: 'stone' };
}

/**
 * The picked party as the trigger shows it before its page has loaded: a person on their avatar
 * (a patient with the "P" badge), a supplier on a dot.
 */
export function pickedPartyOption(party: CreditParty): PickerOption<CreditPartyRow> {
  if (party.contactId === null)
    return { key: party.key, label: party.name, tone: 'stone' };
  return {
    key: party.key,
    label: party.name,
    tone: party.patientId ? 'sage' : 'mint',
    leading: {
      kind: 'avatar',
      initials: personInitials(party.name),
      patient: party.patientId !== null,
    },
  };
}

/**
 * An invoice's line under its number: "₹1,000 · ₹600 due" while it owes, "₹1,534 · paid" when
 * settled — or, a settled bill whose money was given back, "₹500 · Refunded" / "₹1,000 · Part
 * refunded" in the words every list uses (`invoiceShownStatus`, bug 197).
 */
function invoiceSub(
  invoice: InvoiceRecord,
  t: TFunction,
  formatRupees: (rupees: number) => string,
): string {
  const bill = formatRupees(invoice.total);
  if (invoice.due > 0) return t(K.invoiceDue, { bill, due: formatRupees(invoice.due) });
  const shown = invoiceShownStatus(invoice);
  if (shown === 'refunded' || shown === 'partRefunded') {
    return t(K.invoiceStatus, {
      bill,
      status: t(APP_KEYS.invoiceStatuses[shown], { ns: APP_NS }),
    });
  }
  return t(K.invoicePaid, { bill });
}

/**
 * The For invoice picker (`payments.md:160`): "No invoice", then the person's
 * invoices newest first — "Invoice #772", "₹1,000 · ₹600 due", "₹1,534 ·
 * paid" or "₹500 · Refunded" (the server's total, due and refunds), the day at the end.
 */
export function invoiceOptions({
  invoices,
  t,
  formatRupees,
  formatDay,
}: {
  invoices: readonly InvoiceRecord[];
  t: TFunction;
  formatRupees: (rupees: number) => string;
  formatDay: (day: string) => string;
}): PickerOption[] {
  return [
    { key: NO_INVOICE, label: t(K.noInvoice), tone: 'lav' },
    ...invoices.map((invoice): PickerOption => ({
      key: invoice.id,
      label: t(PAYMENTS_KEYS.pending.invoice, { seq: invoice.seq }),
      sub: invoiceSub(invoice, t, formatRupees),
      meta: formatDay(invoice.date),
      tone: 'lav',
    })),
  ];
}
