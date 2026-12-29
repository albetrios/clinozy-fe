import type { InvoiceTotals } from '@/shared/api/app/app-money.ts';
import type { SalePacks } from '@/shared/api/app/medicines-contracts.ts';

import { type InvoiceLineForm, namedLines } from './invoice-form.ts';
import type { InvoiceCatalogItem } from './invoice-lines.ts';

/*
 * What a Medical sale comes to, worked out as clinozy-be does when it saves it
 * (`invoices.amounts.ts`): a medicine's units come from its batches, the earliest expiry first,
 * each batch is a line at its own MRP, and every line's discount is rounded to the paisa. So the
 * bill on the screen, and what "Paid now" is filled with, is the bill saved.
 */

/** The catalogue by medicine. */
type ByKey = ReadonlyMap<string, InvoiceCatalogItem>;

/** One medicine of a sale, as it is sent. */
export interface SaleItem {
  medicineId: string;
  qty: number;
  discountPct: number;
  description: string | null;
}

/**
 * The packs `row` takes once `skip` units of its medicine are taken. Units the stock does not have
 * are at the last batch's price — the save refuses them — and a medicine the list lacks is at the
 * price the row was filled with.
 */
function drawPacks(
  item: InvoiceCatalogItem | undefined,
  row: Pick<InvoiceLineForm, 'qty' | 'rate'>,
  skip = 0,
): SalePacks[] {
  const drawn: SalePacks[] = [];
  let toSkip = skip;
  let left = row.qty;
  for (const { qty, rate } of item?.packs ?? []) {
    const skipped = Math.min(toSkip, qty);
    toSkip -= skipped;
    const taken = Math.min(left, qty - skipped);
    left -= taken;
    if (taken > 0) drawn.push({ qty: taken, rate });
  }
  if (left > 0) {
    drawn.push({ qty: left, rate: item?.packs.at(-1)?.rate ?? item?.price ?? row.rate });
  }
  return drawn;
}

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

const grossOf = (packs: readonly SalePacks[]): number =>
  sum(packs.map(({ qty, rate }) => qty * rate));

/** What a discount takes off packs, each batch's rounded to the paisa. */
const discountOf = (packs: readonly SalePacks[], discountPct: number): number =>
  sum(
    packs.map(({ qty, rate }) =>
      Math.round((qty * rate * Math.round(discountPct * 100)) / 10_000),
    ),
  );

/** The packs of a sale's row: what the rows of the same medicine above it leave. */
export function rowPacks(
  rows: readonly InvoiceLineForm[],
  index: number,
  byKey: ByKey,
): SalePacks[] {
  const row = rows[index];
  if (!row) return [];
  const above = rows
    .slice(0, index)
    .filter(({ medicineId }) => medicineId !== null && medicineId === row.medicineId);
  const item = row.medicineId ? byKey.get(row.medicineId) : undefined;
  return drawPacks(item, row, sum(above.map(({ qty }) => qty)));
}

/** The packs by price, for the Rate cell: batches at one price are one entry. */
export function packsByRate(packs: readonly SalePacks[]): SalePacks[] {
  const byRate = new Map<number, number>();
  for (const { qty, rate } of packs) byRate.set(rate, (byRate.get(rate) ?? 0) + qty);
  return [...byRate].map(([rate, qty]) => ({ rate, qty }));
}

/** What a row of a sale comes to. */
export const packsFinal = (packs: readonly SalePacks[], discountPct: number): number =>
  grossOf(packs) - discountOf(packs, discountPct);

/** The discount, two places as it is sent, that brings a row's packs to a typed Final. */
export function discountForPacksFinal(
  packs: readonly SalePacks[],
  final: number,
): number {
  const full = grossOf(packs);
  if (full <= 0) return 0;
  const wanted = Math.min(full, Math.max(0, final));
  return Math.round((1 - wanted / full) * 10_000) / 100;
}

/**
 * The sale's lines, one per medicine — clinozy-be takes each medicine once (`eachMedicineOnce`),
 * while the quick line, Browse and a prescription can each add a medicine's row again. Rows of one
 * medicine add up their packs; their discount is the share of their price the rows take off, so
 * the bill stays what the rows showed; their description is the first one typed (trimmed).
 */
export function saleItemsOf(items: readonly InvoiceLineForm[], byKey: ByKey): SaleItem[] {
  const rows = namedLines(items);
  const merged = new Map<
    string,
    { qty: number; gross: number; off: number; description: string | null }
  >();
  for (const [index, row] of rows.entries()) {
    if (!row.medicineId) continue;
    const held = merged.get(row.medicineId) ?? {
      qty: 0,
      gross: 0,
      off: 0,
      description: null,
    };
    const gross = grossOf(rowPacks(rows, index, byKey));
    merged.set(row.medicineId, {
      qty: held.qty + row.qty,
      gross: held.gross + gross,
      off: held.off + gross * row.discountPct,
      description: held.description ?? (row.description.trim() || null),
    });
  }
  return [...merged].map(([medicineId, { qty, gross, off, description }]) => ({
    medicineId,
    qty,
    discountPct: gross > 0 ? Math.round((off / gross) * 100) / 100 : 0,
    description,
  }));
}

/** A sale's totals, in paise, with an overall discount of `overallPct` percent (Q-G7). */
export function saleTotals(
  items: readonly InvoiceLineForm[],
  overallPct: number,
  byKey: ByKey,
): InvoiceTotals {
  const rateOf = new Map(items.map((row) => [row.medicineId, row.rate]));
  let subtotal = 0;
  let lineDiscount = 0;
  for (const { medicineId, qty, discountPct } of saleItemsOf(items, byKey)) {
    const rate = rateOf.get(medicineId) ?? 0;
    const packs = drawPacks(byKey.get(medicineId), { qty, rate });
    subtotal += grossOf(packs);
    lineDiscount += discountOf(packs, discountPct);
  }
  const lineNet = subtotal - lineDiscount;
  const overallDiscount = Math.round((lineNet * overallPct) / 100);
  return {
    subtotal,
    lineDiscount,
    gst: 0,
    lineNet,
    overallDiscount,
    bill: lineNet - overallDiscount,
  };
}
