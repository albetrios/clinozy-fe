import { numberFromText } from '@/lib/number-text.ts';
import type { Tone } from '@/shared/api/app/app-schema.ts';
import { toneForLabel } from '@/shared/app/app-tone-label.ts';

import type { StockItemRecord } from './stock-contracts.ts';
import type { StockMovementInputType } from './stock-records-contracts.ts';
import {
  balanceMilli,
  fromMilli,
  isBalance,
  MILLI,
  type QuantityMode,
  type StockAmount,
  type StockBalance,
} from './stock-units.ts';

/*
 * The arithmetic the Use popover and the movement drawer share
 * (`clinic-stock.md:89–140`; H:5265, H:5286–5295): a quantity typed in the
 * item's unit or — for an item with contents — in its measure, the steps and
 * quick chips each offers, and the stock after the movement — a preview of
 * what the member is typing; the saved movement's balance is the server's
 * (`afterMilli`). An amount is compared, taken off and sent in what it was
 * typed in: 10 g of a 30 g tube is 10 g, never 0.333 of a tube.
 */

/** Movements that take stock out (`IS_MT`, H:3727). */
const TAKES_OUT: ReadonlySet<StockMovementInputType> = new Set([
  'used',
  'damaged',
  'returned',
]);

/** The "Used for" chips (`clinic-stock.md:96`): the names stored, each in its label's tone. */
export const TREATMENTS = [
  { key: 'lhr', name: 'LHR' },
  { key: 'peel', name: 'Peel' },
  { key: 'facial', name: 'Facial' },
  { key: 'mole', name: 'Mole removal' },
  { key: 'general', name: 'General' },
] as const;

/** One "Used for" chip. */
type Treatment = (typeof TREATMENTS)[number];

/** A chip's tone — the prototype hashes its English name (H:5290). */
export const treatmentTone = (treatment: Treatment): Tone => toneForLabel(treatment.name);

/** An item's contents in its measure — 30 for a 30 g tube; `null` without them. */
export function contentsOf(item: Pick<StockItemRecord, 'sizePerUnit'>): number | null {
  return item.sizePerUnit ? fromMilli(item.sizePerUnit) : null;
}

/** Whether the item can be counted in its measure (it has contents). */
export const hasMeasure = (item: Pick<StockItemRecord, 'sizePerUnit' | 'measureUnit'>) =>
  Boolean(item.sizePerUnit && item.measureUnit);

/**
 * A typed quantity as it is sent: in the unit, or in the measure of an item with contents. The
 * figure on screen is the whole balance — using up "0.33 tube" leaves nothing, and counting it
 * changes nothing — while a receipt adds what was typed.
 */
export function amountOf(
  text: string,
  mode: QuantityMode,
  item: StockBalance,
  type: StockMovementInputType,
): StockAmount {
  const countedIn = item.sizePerUnit ? mode : 'unit';
  const milli = numberFromText(text, MILLI);
  return {
    mode: countedIn,
    milli:
      type !== 'received' && isBalance(milli, item, countedIn)
        ? balanceMilli(countedIn, item)
        : milli,
  };
}

/**
 * The stepper's step (`clinic-stock.md:94`): half a unit, or in the measure
 * 10 with 100 or more contents, 5 with 20 or more, else 1.
 */
export function quantityStep(
  mode: QuantityMode,
  item: Pick<StockItemRecord, 'sizePerUnit'>,
): number {
  const contents = contentsOf(item);
  if (mode === 'unit' || contents === null) return 0.5;
  if (contents >= 100) return 10;
  return contents >= 20 ? 5 : 1;
}

/**
 * The quick chips (`clinic-stock.md:95, 131`): units 0.25 · 0.5 · 1 · 2 (the
 * drawer adds 5), or in the measure 1 · 5 · 10 · 25 · 50 up to the contents.
 */
export function quickQuantities(
  mode: QuantityMode,
  item: Pick<StockItemRecord, 'sizePerUnit'>,
  surface: 'popover' | 'drawer',
): number[] {
  const contents = contentsOf(item);
  if (mode === 'measure' && contents !== null) {
    return [1, 5, 10, 25, 50].filter((value) => value <= contents);
  }
  return surface === 'drawer' ? [0.25, 0.5, 1, 2, 5] : [0.25, 0.5, 1, 2];
}

/**
 * Where a quantity starts: one unit, or in the measure min(contents, 10) (`clinic-stock.md:93`) —
 * and a count at what the shelf holds.
 */
export function startQuantity(
  mode: QuantityMode,
  item: StockBalance,
  type: StockMovementInputType = 'used',
): number {
  if (type === 'adjust') return fromMilli(balanceMilli(mode, item));
  const contents = contentsOf(item);
  return mode === 'measure' && contents !== null ? Math.min(contents, 10) : 1;
}

/**
 * The stock after a movement of `amount` (Adjust: the counted quantity), in units ×1000 and never
 * below 0. What is left is worked out in what was typed, so 20 g less 10 g is 10 g.
 */
export function stockAfter(
  type: StockMovementInputType,
  item: StockBalance,
  { mode, milli }: StockAmount,
): number {
  const units = (amount: number) =>
    mode === 'measure' && item.sizePerUnit ? (amount * MILLI) / item.sizePerUnit : amount;
  if (type === 'received') return item.qtyMilli + units(milli);
  if (type === 'adjust') {
    return isBalance(milli, item, mode) ? item.qtyMilli : units(milli);
  }
  const balance = balanceMilli(mode, item);
  if (milli >= balance) return 0;
  return mode === 'measure' ? units(balance - milli) : item.qtyMilli - milli;
}

/** More is being taken out than the shelf holds ("Only 3 tube · 90 g in stock"). */
export const exceedsStock = (
  type: StockMovementInputType,
  item: StockBalance,
  { mode, milli }: StockAmount,
) => TAKES_OUT.has(type) && milli > balanceMilli(mode, item);
