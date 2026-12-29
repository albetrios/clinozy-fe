import { numberFromText } from '@/lib/number-text.ts';
import type { StockCategory, Tone } from '@/shared/api/app/app-schema.ts';

import type { STOCK_MOVEMENT_KINDS, STOCK_PURCHASE_STATUSES } from '../stock.search.ts';

/*
 * The Clinic stock arithmetic the screens still do themselves (KICKOFF §6.8
 * Data; api-integration §7): pure, so the tables, the Use popover, the
 * movement drawer and Stock check read one set of rules. What clinozy-be
 * derives — an item's level and runway, a purchase's status and due, a
 * movement's change and the balance it left — is read from the API, never
 * worked out here. The room keeps quantities ×1000 (`qtyMilli`,
 * `usagePerWeekMilli`, `sizePerUnit`; the mapper converts the API's decimals):
 * a tube and a half is 1500. What a member types has three decimals; a balance
 * used up in its measure has nine (20 g of a 30 g tube is 666.666667), so it
 * is never rounded before it is shown or compared.
 */

/** The most digits before the point a stock amount takes: clinozy-be's 999,999,999.999. */
export const STOCK_QUANTITY_DIGITS = 9;

/** Stored quantities are thousandths of a unit. */
export const MILLI = 1000;

/** A stored quantity in units: 1500 → 1.5. */
export const fromMilli = (milli: number): number => milli / MILLI;

/** The API's nine decimals of a unit, as parts of a stored thousandth. */
const MILLI_PLACES = 6;
const MILLI_PARTS = 10 ** MILLI_PLACES;

/** A quantity in units as stored, every decimal the API sends kept: 1.5 → 1500, 0.666666667 → 666.666667. */
export const toMilli = (quantity: number): number =>
  Math.round(quantity * MILLI * MILLI_PARTS) / MILLI_PARTS;

/** What a quantity counts: the item's unit ("tube") or its measure ("g"). */
export type QuantityMode = 'unit' | 'measure';

/** An amount as a member types it: thousandths of the item's unit, or of its measure — never one turned into the other. */
export interface StockAmount {
  mode: QuantityMode;
  milli: number;
}

/** An item's stock on the list: Out at 0, Low at or below its minimum, else OK. */
export type StockLevel = 'ok' | 'low' | 'out';

/** Each level's tone — the stock bar and the row's edge (`clinic-stock.md:29`). */
export const STOCK_LEVEL_TONES: Readonly<Record<StockLevel, Tone>> = {
  ok: 'sage',
  low: 'butter',
  out: 'blush',
};

/** The bar's fill: stock ÷ the maximum, a whole percent capped at 100. */
export function stockBarPercent(qtyMilli: number, maxQty: number): number {
  if (maxQty <= 0) return qtyMilli > 0 ? 100 : 0;
  return Math.min(100, Math.round((qtyMilli / toMilli(maxQty)) * 100));
}

/**
 * What a stock is in the item's measure ("90 g" of 3 tubes of 30 g), to its three decimals — a
 * balance of 0.666666667 tube is 20 g, not 20.00000001; `null` without contents.
 */
export function measuredQuantity(
  qtyMilli: number,
  sizePerUnit: number | null,
): number | null {
  if (!sizePerUnit) return null;
  return fromMilli(balanceMilli('measure', { qtyMilli, sizePerUnit }));
}

/** What an amount is compared with: the item's balance and its contents. */
export interface StockBalance {
  qtyMilli: number;
  sizePerUnit: number | null;
}

/** The digits a product keeps: one fewer than a float holds exactly, so its own error is dropped. */
const PRODUCT_DIGITS = 15;

/**
 * What the shelf holds in units, or in the measure of an item with contents — ×1000, not yet
 * rounded. The product is cleaned of its float error first: 0.29628 tube of 12.5 g is 3.7035 g,
 * not 3.70349999, so it rounds to the 3.704 g the server's decimals give.
 */
const heldIn = (mode: QuantityMode, { qtyMilli, sizePerUnit }: StockBalance): number =>
  mode === 'measure' && sizePerUnit
    ? Number(((qtyMilli * sizePerUnit) / MILLI).toPrecision(PRODUCT_DIGITS))
    : qtyMilli;

/** A figure ×1000 as the screens say it, with two decimals. */
const asShown = (milli: number): number => Math.round(milli / 10) * 10;

/** What the shelf holds, in the three decimals a member can type and the API takes. */
export const balanceMilli = (mode: QuantityMode, item: StockBalance): number =>
  Math.round(heldIn(mode, item));

/**
 * Whether a typed figure is the balance: to three decimals, as the API compares it, or to the two
 * the screens show — "0.67 tube" on a shelf that holds 0.666666667. A measure is shown from its
 * three decimals, so 20.7945 g reads 20.795, then "20.8 g". Nothing (0) is the balance of an empty
 * shelf alone: on one that holds any rest at all, however small, it is a change.
 */
export function isBalance(
  milli: number,
  item: StockBalance,
  mode: QuantityMode = 'unit',
): boolean {
  if (milli === 0) return item.qtyMilli === 0;
  const held = heldIn(mode, item);
  const figures = [held, Math.round(held), asShown(held)];
  if (mode === 'measure') figures.push(asShown(Math.round(held)));
  return figures.includes(milli);
}

/** The balance as a count box holds it: three decimals, or every one of a rest too small for them. */
export const balanceText = (item: StockBalance): string =>
  String(fromMilli(balanceMilli('unit', item) || item.qtyMilli));

/** A count box's text in units ×1000 — a balance copied into it keeps every decimal. */
export const countedMilliOf = (text: string): number =>
  numberFromText(text, MILLI, MILLI_PLACES);

/** The runway as the pill says it: "~5 days" up to a week, else "~6 weeks", or "No usage". */
export type Runway =
  { kind: 'days'; count: number } | { kind: 'weeks'; count: number } | { kind: 'none' };

/** The runway of `days` (H:5253: a week or less in days, longer in weeks). */
export function runwayOf(days: number | null): Runway {
  if (days === null) return { kind: 'none' };
  return days <= 7
    ? { kind: 'days', count: days }
    : { kind: 'weeks', count: Math.round(days / 7) };
}

/**
 * The runway's tone: ≤ 7 days blush, ≤ 21 butter, else sage; `null` with no
 * usage — the plain grey pill (H:5253).
 */
export function runwayTone(days: number | null): Tone | null {
  if (days === null) return null;
  if (days <= 7) return 'blush';
  return days <= 21 ? 'butter' : 'sage';
}

/** How many to order to fill up to the maximum — at least one (`clinic-stock.md:154`). */
export function reorderUnits(qtyMilli: number, maxQty: number): number {
  return Math.max(1, Math.ceil(maxQty - fromMilli(Math.round(qtyMilli))));
}

/** Each category's tone (`clinic-stock.md:29`). */
export const STOCK_CATEGORY_TONES: Readonly<Record<StockCategory, Tone>> = {
  creams_serums: 'sky',
  peels: 'blush',
  masks: 'lav',
  consumables: 'mint',
  equipment: 'butter',
  other: 'stone',
};

/**
 * A movement's type as clinozy-be names it (`type`): the five a member logs, an
 * item's `opening` quantity and a `reverted` undo.
 */
export type StockMovementKind = (typeof STOCK_MOVEMENT_KINDS)[number];

/** Each movement type's tone (`clinic-stock.md:61`); an opening reads as stock coming in. */
export const STOCK_MOVEMENT_TONES: Readonly<Record<StockMovementKind, Tone>> = {
  used: 'blush',
  received: 'sage',
  adjust: 'sky',
  damaged: 'butter',
  returned: 'lav',
  opening: 'mint',
  reverted: 'stone',
};

/** A purchase's settlement as clinozy-be names it (`payment_status`): Paid, Partly paid or Unpaid. */
export type StockPurchaseStatus = (typeof STOCK_PURCHASE_STATUSES)[number];

/** Each status's tone — the pill and the row's edge (`clinic-stock.md:45`). */
export const STOCK_PURCHASE_STATUS_TONES: Readonly<Record<StockPurchaseStatus, Tone>> = {
  paid: 'sage',
  partial: 'butter',
  unpaid: 'blush',
};
