import { rupeesOfPaise } from '@/lib/number-text.ts';
import {
  balanceOf,
  type InvoiceBalance,
  type InvoiceTotals,
} from '@/shared/api/app/app-money.ts';
import type { MoneySplit } from '@/shared/api/app/payments-contracts.ts';
import {
  type PrescriptionRecord,
  rxNewQuantity,
} from '@/shared/api/app/prescriptions-contracts.ts';

import {
  type InvoiceFormValues,
  paidNowMoney,
  paidNowTotal,
  percentOf,
} from './invoice-form.ts';
import { type SaleItem, saleItemsOf, saleTotals } from './sale-bill.ts';
import type { InvoiceCatalog } from './use-invoice-catalog.ts';

/*
 * Medical's New sale in the shared drawer (`type: 'medical'`): the Medical room writes it
 * (`POST /app/medical-sales`, handed in as {@link InvoiceSaleWrite} — shared code reads no
 * room). The server draws each medicine from its batches by earliest expiry and prices it; the
 * drawer works its bill out the same way (`sale-bill.ts`), in paise like every form's money. No
 * rate, free line or sale date is sent (MD19).
 */

/**
 * The id a new customer carries until the sale saves their contact ("Add contact “q”") — not a
 * record id, so nothing reads it as one.
 */
export const NEW_CUSTOMER_ID = 'new-customer';

/** A sale's figures: the totals, and the balance once "Paid now" lands. */
export interface SaleDraftFigures {
  totals: InvoiceTotals;
  /** The overall discount the percent asks for, in paise (Q-G7). */
  overallDiscount: number;
  balance: InvoiceBalance;
  paidNow: number;
}

/** A sale's totals and balance, from its rows. */
export function draftFigures(
  values: Pick<InvoiceFormValues, 'items' | 'overallDiscountPct' | 'paidNow'>,
  { byKey }: Pick<InvoiceCatalog, 'byKey'>,
): SaleDraftFigures {
  const totals = saleTotals(values.items, percentOf(values.overallDiscountPct), byKey);
  const paidNow = paidNowTotal(values.paidNow);
  return {
    totals,
    overallDiscount: totals.overallDiscount,
    balance: balanceOf(totals.bill, paidNow),
    paidNow,
  };
}

/**
 * A sale as the drawer hands the Medical room's write: the branch, the buyer's contact, each
 * medicine with its quantity and discount, the overall discount (rupees), the team, the
 * prescription it fills, the remark and "Paid now" (rupees).
 */
export interface SaleDraft {
  branchId: string;
  /** The buyer's contact (`con_…`). */
  contactId: string;
  /** Each medicine once; its description lands on every batch line it draws. */
  items: SaleItem[];
  /** Off the whole bill, rupees. */
  overallDiscount: number;
  memberIds: string[];
  prescriptionId: string | null;
  remark: string | null;
  payment: { splits: MoneySplit[] } | null;
}

/** What a written sale answers the drawer: its invoice, and the number its toast names. */
export interface SaleDraftOutcome {
  invoiceId: string;
  seq: number;
}

/** Medical's New sale: the room's write, handed in (`POST /app/medical-sales`). */
export interface InvoiceSaleWrite {
  create: (draft: SaleDraft) => Promise<SaleDraftOutcome>;
}

/** What a sale's save hands the room's write, for the buyer's contact. */
export function saleDraftOf(
  values: InvoiceFormValues,
  {
    contactId,
    fallbackBranchId,
    catalog,
  }: {
    contactId: string;
    fallbackBranchId: string;
    catalog: Pick<InvoiceCatalog, 'byKey'>;
  },
): SaleDraft {
  const remark = values.remark.trim();
  const splits = paidNowMoney(values.paidNow);
  return {
    branchId: values.branchId ?? fallbackBranchId,
    contactId,
    items: saleItemsOf(values.items, catalog.byKey),
    overallDiscount: rupeesOfPaise(draftFigures(values, catalog).overallDiscount),
    memberIds: values.teamIds,
    prescriptionId: values.prescriptionId,
    remark: remark === '' ? null : remark,
    payment: splits.length > 0 ? { splits } : null,
  };
}

/** A prescription as a sale fills it: its number, its patient and its medicines. */
export interface SalePrescription {
  id: string;
  seq: number;
  /** The patient it was written for — a sale from it bills them. */
  patientId: string;
  medicines: { medicineId: string | null; name: string; qty: number }[];
}

/** A patient's prescription (clinozy-be's) as a sale reads it. */
export function salePrescriptionOf(record: PrescriptionRecord): SalePrescription {
  return {
    id: record.id,
    seq: record.seq,
    patientId: record.patientId,
    medicines: record.items.map((item) => ({
      medicineId: item.medicineId,
      name: item.medicineName,
      qty: Math.max(1, rxNewQuantity(item)),
    })),
  };
}
