import {
  clampNumber,
  MONEY_SCALE,
  numberFromText,
  paiseOfRupees,
  rupeesOfPaise,
} from '@/lib/number-text.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { expiryDaysLeft, unitsCostPaise } from '@/shared/api/app/medicine-stock.ts';
import type { MedicineRow } from '@/shared/api/app/medicines-contracts.ts';

import type { SupplierRow } from '../../../shared/medical-contracts.ts';
import type { ExpiringReturnInput } from '../../../shared/medical-records-contracts.ts';

/*
 * What a return of expiring stock is worth, as clinozy-be works it out (MS8, MS9, MS18): the units'
 * share of a pack's price, rounded once — the batch's purchase rate, else the chosen supplier's
 * price, else the price typed here. A price that leaves the return at ₹0 counts as none.
 */

/** The form: the supplier once picked, the units and a pack's price as typed. */
export interface ExpiringReturnFormValues {
  /** `null` until one is picked — the form's own suggestion counts until then. */
  supplierId: string | null;
  qty: number;
  packPrice: string;
}

type Batch = MedicineRow['batches'][number];

/** A medicine as last read, with the batch that goes back. */
export interface ReturningBatch {
  medicine: MedicineRow;
  batch: Batch;
}

/** The batch that expires first, or `null` when nothing is in stock. */
export function expiringBatch(medicine: MedicineRow): Batch | null {
  const batchNo = medicine.nearest?.batchNo;
  return medicine.batches.find((row) => row.batchNo === batchNo) ?? null;
}

/** The same batch on a fresh read, or `null` once it is empty or gone. */
export function batchStillInStock(medicine: MedicineRow, batchId: string): Batch | null {
  return medicine.batches.find((row) => row.id === batchId && row.qty > 0) ?? null;
}

/** The batch's days to expiry — the server's own while it is the nearest one. */
export function batchDaysLeft({ medicine, batch }: ReturningBatch): number {
  return medicine.nearest?.batchNo === batch.batchNo
    ? medicine.nearest.daysLeft
    : expiryDaysLeft(batch.expiry, appToday());
}

/** A supplier the stock can go back to, with this medicine's price when it has one, rupees. */
export interface ReturnSupplier {
  id: string;
  name: string;
  rate: number | null;
}

/** The medicine's priced suppliers, cheapest first, then every other supplier of the clinic. */
export function returnSuppliers(
  medicine: MedicineRow,
  catalogue: readonly SupplierRow[],
): ReturnSupplier[] {
  const priced = medicine.supplierRates
    .filter((price) => price.rate > 0)
    .sort((a, b) => a.rate - b.rate)
    .map((price) => ({
      id: price.supplierId,
      name: price.supplierName,
      rate: price.rate,
    }));
  const pricedIds = new Set(priced.map((supplier) => supplier.id));
  return [
    ...priced,
    ...catalogue
      .filter((supplier) => !pricedIds.has(supplier.id))
      .map((supplier) => ({ id: supplier.id, name: supplier.name, rate: null })),
  ];
}

/**
 * Who the stock goes to: the picked supplier while still on the list; until one is picked, the
 * cheapest priced one, else the one the batch came from.
 */
export function chosenSupplier(
  suppliers: readonly ReturnSupplier[],
  batch: Batch,
  picked: string | null,
): ReturnSupplier | null {
  const byId = (id: string | null) =>
    suppliers.find((supplier) => supplier.id === id) ?? null;
  if (picked !== null) return byId(picked);
  const [first] = suppliers;
  return first && first.rate !== null ? first : byId(batch.supplierId);
}

/** What the return comes to, and whether a pack's price has to be typed for it. */
export interface ReturnQuote {
  /** Neither the batch nor the supplier has a price. */
  asksPrice: boolean;
  /** The typed pack price, paise — 0 when none is needed. */
  typedPaise: number;
  creditPaise: number;
}

/** The credit for `values`, priced as the server prices it. */
export function returnQuote(
  { medicine, batch }: ReturningBatch,
  supplier: ReturnSupplier | null,
  values: Pick<ExpiringReturnFormValues, 'qty' | 'packPrice'>,
): ReturnQuote {
  const creditAt = (packPaise: number) =>
    unitsCostPaise(values.qty, packPaise, medicine.unitsPerPack);
  // `||`, not `??`: a price that leaves the return at ₹0 is no price.
  const knownPaise =
    creditAt(paiseOfRupees(batch.purchaseRate ?? 0)) ||
    creditAt(paiseOfRupees(supplier?.rate ?? 0));
  const asksPrice = knownPaise <= 0;
  const typedPaise = asksPrice ? numberFromText(values.packPrice, MONEY_SCALE) : 0;
  return { asksPrice, typedPaise, creditPaise: knownPaise || creditAt(typedPaise) };
}

/** The contract's fields: the credit on screen, and the typed price only when it was needed. */
export function returnInputOf(
  { batch }: ReturningBatch,
  supplierId: string,
  qty: number,
  quote: ReturnQuote,
): ExpiringReturnInput {
  return {
    supplierId,
    batchId: batch.id,
    qty,
    ...(quote.asksPrice && { packRate: rupeesOfPaise(quote.typedPaise) }),
    expectedAmount: rupeesOfPaise(quote.creditPaise),
  };
}

/** The units kept within what the batch holds now. */
export const unitsWithin = (qty: number, batch: Batch) => clampNumber(qty, 1, batch.qty);
