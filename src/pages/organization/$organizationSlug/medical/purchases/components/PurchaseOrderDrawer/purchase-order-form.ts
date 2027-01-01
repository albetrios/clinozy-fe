import type { FieldPath } from 'react-hook-form';

import { paiseOfRupees, rupeesOfPaise } from '@/lib/number-text.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { reorderPacks } from '@/shared/api/app/medicine-stock.ts';
import {
  BATCH_PACKS_MAX,
  type MedicineRow,
} from '@/shared/api/app/medicines-contracts.ts';
import {
  GST_PERCENT_VALUES,
  type GstPercent,
} from '@/shared/api/app/offerings-contracts.ts';

import type { PurchaseOrderRow } from '../../../shared/medical-contracts.ts';
import type {
  PurchaseOrderInput,
  PurchaseOrderLineInput,
} from '../../../shared/medical-records-contracts.ts';

/*
 * New / Edit purchase order's form (`medical.md:254–267`) — pure, so the
 * drawer, its steps' heads, its Quick fill and its checks read one set of
 * rules. A line's rate is paise, the money cell's unit, converted to the
 * API's rupees at the edge: a saved order's rupees in, the input's rupees out.
 * The totals here preview what is being typed; a saved order's are the
 * server's.
 */

/** What marks a line's medicine as typed, not picked: `new:Azel cream`. */
const TYPED_MEDICINE_PREFIX = 'new:';

/**
 * A medicine typed on a line that the store does not stock yet (MD26): its
 * line holds this key until the save, which sends the name and the server
 * adds it as a quick medicine — "Needs MRP and composition".
 */
export const typedMedicineKey = (name: string) =>
  `${TYPED_MEDICINE_PREFIX}${name.trim()}`;

/** The typed name a line's medicine key holds; null for a medicine the store stocks. */
export function typedMedicineName(medicineId: string | null): string | null {
  if (!medicineId?.startsWith(TYPED_MEDICINE_PREFIX)) return null;
  return medicineId.slice(TYPED_MEDICINE_PREFIX.length) || null;
}

/**
 * One line of the order: the medicine (or a typed one's key), how many packs, the free packs, the
 * rate and the MRP printed on the packs.
 */
export interface OrderLineValues {
  /** A medicine's id, or {@link typedMedicineKey} for one typed on the line. */
  medicineId: string | null;
  qty: number;
  free: number;
  /** The purchase rate per pack, paise. */
  rate: number;
  /** The MRP printed on the packs, paise — 0 when not known (change-pharmacy-record-fields D8). */
  mrp: number;
  /** The line's GST rate as the picker keeps it (`'12'`); blank until a medicine is picked. */
  gst: string;
  /** The rate filled in from the supplier's price; null for one the desk typed or saved. */
  suggested: SuggestedRate | null;
}

/**
 * A rate filled in for a line: what the pack costs, GST included, and the rate it was filled in as.
 * While the line still holds that rate it follows the order's GST switch ({@link switchedLines}).
 */
export interface SuggestedRate {
  /** Paise, GST included. */
  cost: number;
  /** Paise, as the rate cell got it. */
  rate: number;
}

/** The drawer's form. */
export interface PurchaseOrderFormValues {
  supplierId: string | null;
  billNo: string;
  date: string;
  /** The desk's note on the order — "30 DAYS DUE" (D10). */
  note: string;
  lines: OrderLineValues[];
  /** "Rates include GST" — one switch for the order, sent on every line (D3). */
  gstInclusive: boolean;
}

/**
 * The GST rate a medicine added as typed gets — clinozy-be's `MEDICINE_DEFAULT_GST_PERCENT`, the
 * rate the server gives a quick medicine.
 */
export const TYPED_MEDICINE_GST: GstPercent = 12;

/** A GST picker key as the rate it names; null for a blank or unknown key. */
function gstPercentOf(key: string): GstPercent | null {
  return GST_PERCENT_VALUES.find((value) => String(value) === key) ?? null;
}

/** clinozy-be's limit on an order's note (change-pharmacy-record-fields D9). */
export const ORDER_NOTE_MAX = 500;

/** A blank line: "+ Add medicine". */
export const emptyOrderLine = (): OrderLineValues => ({
  medicineId: null,
  qty: 1,
  free: 0,
  rate: 0,
  mrp: 0,
  gst: '',
  suggested: null,
});

/** A line with no medicine yet: the quick line's next add fills it. */
export const isBlankOrderLine = (line: OrderLineValues) => line.medicineId === null;

/** A line's (or an order's) money, paise. */
export interface OrderMoney {
  taxable: number;
  gst: number;
  /** Taxable + GST. */
  amount: number;
}

/**
 * A line's money, paise — clinozy-be's invoice calculation (PG4): qty × rate (free units cost
 * nothing, `S:830`); inclusive, the taxable value is that ÷ (1 + GST ÷ 100) to the paisa and GST
 * the rest; exclusive, GST on top. A preview — a saved order's figures are the server's.
 */
export function lineMoney(line: OrderLineValues, inclusive: boolean): OrderMoney {
  const gross = line.medicineId ? Math.round(line.qty * line.rate) : 0;
  const percent = gstPercentOf(line.gst) ?? 0;
  if (inclusive) {
    const taxable = Math.round((gross * 100) / (100 + percent));
    return { taxable, gst: gross - taxable, amount: gross };
  }
  const gst = Math.round((gross * percent) / 100);
  return { taxable: gross, gst, amount: gross + gst };
}

/** The order's totals, paise — its lines' sums: "Taxable ₹3,782 · GST ₹454", total "₹4,236". */
export function orderMoney(
  lines: readonly OrderLineValues[],
  inclusive: boolean,
): OrderMoney {
  return lines.reduce<OrderMoney>(
    (sum, line) => {
      const money = lineMoney(line, inclusive);
      return {
        taxable: sum.taxable + money.taxable,
        gst: sum.gst + money.gst,
        amount: sum.amount + money.amount,
      };
    },
    { taxable: 0, gst: 0, amount: 0 },
  );
}

/** The lines with a medicine picked or typed. */
export const pickedLines = (lines: readonly OrderLineValues[]) =>
  lines.filter((line) => line.medicineId !== null);

/** Whether the supplier prices a medicine — "From K R Medical Agency" (`medical.md:261`). */
export const pricedBy = (
  medicine: Pick<MedicineRow, 'supplierRates'>,
  supplierId: string | null,
) => medicine.supplierRates.some((rate) => rate.supplierId === supplierId);

/**
 * What a pack costs from this supplier, else at the best price, else nothing (0) — paise, GST
 * included, as the server keeps every price (fix-medicine-stock-returns MS7).
 */
export function supplierCostOf(
  medicine: Pick<MedicineRow, 'supplierRates' | 'bestRate'> | undefined,
  supplierId: string | null,
): number {
  if (!medicine) return 0;
  const own = medicine.supplierRates.find((rate) => rate.supplierId === supplierId);
  return paiseOfRupees(own?.rate ?? medicine.bestRate?.rate ?? 0);
}

/** The GST percent that comes on top of a line's rate: none while its rate includes it. */
export const percentOnTop = (gstPercent: number, gstInclusive: boolean): number =>
  gstInclusive ? 0 : gstPercent;

/**
 * A pack's cost as the rate an order takes: without the GST that comes on top ({@link
 * percentOnTop}), so either way the order comes to that cost.
 */
export function rateOfCost(cost: number, onTop: number): number {
  return Math.round((cost * 100) / (100 + onTop));
}

/** The rate a medicine starts at on an order: its cost from this supplier by the order's GST switch. */
export function suggestedRateOf(
  medicine: Pick<MedicineRow, 'supplierRates' | 'bestRate' | 'gstPct'>,
  supplierId: string | null,
  gstInclusive: boolean,
): SuggestedRate {
  const cost = supplierCostOf(medicine, supplierId);
  return { cost, rate: rateOfCost(cost, percentOnTop(medicine.gstPct, gstInclusive)) };
}

/** What a filled-in rate follows: the line's rate, its GST percent and what was filled in. */
type FilledInLine = Pick<OrderLineValues, 'rate' | 'gst' | 'suggested'>;

/**
 * A line with its filled-in rate worked out again from the cost, by its GST percent and the order's
 * switch. A typed rate stays as typed, and is no longer a filled-in one, whatever is typed next.
 */
function refilledLine<T extends FilledInLine>(line: T, gstInclusive: boolean): T {
  if (line.suggested === null) return line;
  if (line.rate !== line.suggested.rate) return { ...line, suggested: null };
  const { cost } = line.suggested;
  const rate = rateOfCost(cost, percentOnTop(gstPercentOf(line.gst) ?? 0, gstInclusive));
  return { ...line, rate, suggested: { cost, rate } };
}

/**
 * An order's lines once its GST switch moved: a rate filled in and not touched since keeps its cost
 * (₹118 with GST is ₹100 with 18 % on top); a typed one stays as typed.
 */
export function switchedLines(
  lines: readonly OrderLineValues[],
  gstInclusive: boolean,
): OrderLineValues[] {
  return lines.map((line) => refilledLine(line, gstInclusive));
}

/**
 * A line once its GST percent changed: a rate filled in and not touched since keeps its cost
 * (₹118 is ₹100 with 18 % on top, ₹112.38 with 5 %); a typed one stays as typed.
 */
export function lineAtGst<T extends FilledInLine>(
  line: T,
  gst: string,
  gstInclusive: boolean,
): T {
  return refilledLine({ ...line, gst }, gstInclusive);
}

/**
 * Every medicine the server reads at or below its reorder level — Out included
 * (H:5436): the "Low stock" chips.
 */
export const lowStockMedicines = <T extends Pick<MedicineRow, 'stockLevel'>>(
  medicines: readonly T[],
) => medicines.filter((row) => row.stockLevel !== 'ok');

/**
 * A medicine's line as the quick line, Browse and "Reorder low stock" add it
 * (H:5389 `addP`, H:5436): the typed quantity, else the packs that fill it up
 * to its fill-up level — stock counts units, an order buys packs (D5); the
 * typed free units; the typed rate, else the supplier's by the order's GST switch; the medicine's MRP as
 * the packs' printed MRP until the desk changes it (D8).
 */
export function orderLineFor(
  medicine: Pick<
    MedicineRow,
    | 'id'
    | 'stockParts'
    | 'maxStock'
    | 'unitsPerPack'
    | 'mrp'
    | 'supplierRates'
    | 'bestRate'
    | 'gstPct'
  >,
  supplierId: string | null,
  gstInclusive: boolean,
  values: { qty?: number; free?: number; rate?: number } = {},
): OrderLineValues {
  const suggested = suggestedRateOf(medicine, supplierId, gstInclusive);
  return {
    medicineId: medicine.id,
    qty:
      values.qty ??
      // Expired packs fill no shelf: what can be sold is what an order fills up
      reorderPacks(
        medicine.stockParts.sellable,
        medicine.maxStock,
        medicine.unitsPerPack,
      ),
    free: values.free ?? 0,
    rate: values.rate ?? suggested.rate,
    mrp: paiseOfRupees(medicine.mrp),
    gst: String(medicine.gstPct),
    suggested: values.rate === undefined ? suggested : null,
  };
}

/**
 * The supplier most of the low medicines buy from (H:5436): the one listed on
 * most of their supplier prices — the first listed breaking a tie — else none.
 */
export function reorderSupplier(medicines: readonly MedicineRow[]): string | null {
  const counts = new Map<string, number>();
  for (const row of lowStockMedicines(medicines)) {
    for (const rate of row.supplierRates) {
      counts.set(rate.supplierId, (counts.get(rate.supplierId) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  for (const [supplierId, count] of counts) {
    if (best === null || count > (counts.get(best) ?? 0)) best = supplierId;
  }
  return best;
}

/**
 * "⚡ Reorder low stock" (`medical.md:265`; H:5436): every medicine at or
 * below its reorder level, qty = fill-up − stock (at least one), at the
 * order's supplier's rate.
 */
export function reorderLines(
  medicines: readonly MedicineRow[],
  supplierId: string | null,
  gstInclusive: boolean,
): OrderLineValues[] {
  return lowStockMedicines(medicines).map((row) =>
    orderLineFor(row, supplierId, gstInclusive),
  );
}

/**
 * "⚡ Reorder low stock" on an order already begun: the typed rows stay as they are — a blank row
 * counts when any figure on it was changed — and the low medicines not on the order yet come below
 * them (bug 117). A second tap adds nothing.
 *
 * @returns The order's rows, at most {@link ORDER_LINES_MAX}, and whether every low medicine fitted.
 */
export function withReorderLines(
  lines: readonly OrderLineValues[],
  medicines: readonly MedicineRow[],
  supplierId: string | null,
  gstInclusive: boolean,
): { lines: OrderLineValues[]; allFit: boolean } {
  const blank = emptyOrderLine();
  const typed = lines.filter(
    (line) =>
      !isBlankOrderLine(line) ||
      line.qty !== blank.qty ||
      line.free !== blank.free ||
      line.rate !== blank.rate ||
      line.mrp !== blank.mrp ||
      line.gst !== blank.gst,
  );
  const ordered = new Set(typed.map((line) => line.medicineId));
  // A medicine typed by its name is that medicine: the server reads the name whatever its case.
  const typedNames = new Set(
    typed.flatMap((line) => {
      const name = typedMedicineName(line.medicineId);
      return name ? [name.trim().toLowerCase()] : [];
    }),
  );
  const nameOf = new Map(medicines.map((medicine) => [medicine.id, medicine.name]));
  const low = reorderLines(medicines, supplierId, gstInclusive).filter(
    (line) =>
      !ordered.has(line.medicineId) &&
      !typedNames.has((nameOf.get(line.medicineId ?? '') ?? '').trim().toLowerCase()),
  );
  const room = Math.max(0, ORDER_LINES_MAX - typed.length);
  return { lines: [...typed, ...low.slice(0, room)], allFit: low.length <= room };
}

/** A new order: the supplier given (or none yet), today, the lines given. */
export function newOrderForm(
  supplierId: string | null,
  lines: OrderLineValues[] = [],
): PurchaseOrderFormValues {
  return {
    supplierId,
    billNo: '',
    date: appToday(),
    note: '',
    lines,
    gstInclusive: true,
  };
}

/** A saved order's form — its rupees as the rate cells' paise. */
export function orderFormOf(order: PurchaseOrderRow): PurchaseOrderFormValues {
  return {
    supplierId: order.supplier.id,
    billNo: order.supplierBillNo ?? '',
    date: order.date,
    note: order.note ?? '',
    lines: order.lines.map((line) => ({
      medicineId: line.medicineId,
      qty: line.qty,
      free: line.free,
      rate: paiseOfRupees(line.rate),
      mrp: paiseOfRupees(line.mrp ?? 0),
      gst: String(line.gstPercent),
      suggested: null,
    })),
    // One switch for the order: inclusive unless every line was saved exclusive
    gstInclusive:
      order.lines.length === 0 || order.lines.some((line) => line.gstInclusive),
  };
}

/** The indexes of picked lines with no rate ("Enter the purchase rate", validated before save). */
export const linesMissingRate = (lines: readonly OrderLineValues[]) =>
  lines.flatMap((line, index) => (line.medicineId && line.rate <= 0 ? [index] : []));

/**
 * The indexes of the lines whose medicine is over what one batch holds — all of its lines together,
 * free packs included (bug 58): an order that can be saved can be received in one batch.
 */
export function linesOverPacks(lines: readonly OrderLineValues[]): number[] {
  // A name typed twice is one medicine, whatever its case.
  const keyOf = (line: OrderLineValues) => line.medicineId?.toLowerCase() ?? '';
  const packs = new Map<string, number>();
  for (const line of pickedLines(lines)) {
    packs.set(keyOf(line), (packs.get(keyOf(line)) ?? 0) + line.qty + line.free);
  }
  return lines.flatMap((line, index) =>
    (packs.get(keyOf(line)) ?? 0) > BATCH_PACKS_MAX ? [index] : [],
  );
}

/** clinozy-be's `MEDICAL_PURCHASE_ORDER_ITEMS_MAX`: an order takes 1–50 medicines. */
export const ORDER_LINES_MAX = 50;

/** Why an order's lines cannot be sent: none picked, more than the API takes, too many packs, a rate missing. */
export type OrderLinesProblem = 'empty' | 'tooMany' | 'packs' | 'rate';

/**
 * The one rule an order's lines answer to — the API's `items` (1–50), at most 9999 packs of a
 * medicine, each line with its rate: the
 * save's check and the Items step's head both read it. `null` when the lines can be sent.
 */
export function orderLinesProblem(
  lines: readonly OrderLineValues[],
): OrderLinesProblem | null {
  const count = pickedLines(lines).length;
  if (count === 0) return 'empty';
  if (count > ORDER_LINES_MAX) return 'tooMany';
  if (linesOverPacks(lines).length > 0) return 'packs';
  return linesMissingRate(lines).length > 0 ? 'rate' : null;
}

/**
 * A line as the API's input takes it, rupees: the medicine — or a typed one's
 * name, which the server adds (MD26).
 */
export function orderLineInputOf(
  line: Pick<OrderLineValues, 'medicineId' | 'qty' | 'free' | 'rate' | 'mrp'> & {
    gst?: string;
  },
  gstInclusive?: boolean,
): PurchaseOrderLineInput {
  const typed = typedMedicineName(line.medicineId);
  const gstPercent = gstPercentOf(line.gst ?? '');
  return {
    medicineId: typed === null ? line.medicineId : null,
    ...(typed === null ? {} : { newMedicineName: typed }),
    qty: line.qty,
    free: line.free,
    rate: rupeesOfPaise(line.rate),
    mrp: line.mrp > 0 ? rupeesOfPaise(line.mrp) : null,
    ...(gstPercent === null ? {} : { gstPercent }),
    ...(gstInclusive === undefined ? {} : { gstInclusive }),
  };
}

/** The contract's fields for a form; lines without a medicine are left out. */
export function orderInputOf(values: PurchaseOrderFormValues): PurchaseOrderInput {
  return {
    supplierId: values.supplierId ?? '',
    supplierBillNo: values.billNo.trim() || null,
    date: values.date,
    note: values.note.trim() || null,
    items: pickedLines(values.lines).map((line) =>
      orderLineInputOf(line, values.gstInclusive),
    ),
  };
}

/** A field of the drawer's form a refused save can name. */
type OrderField = FieldPath<PurchaseOrderFormValues>;

/**
 * The API's names for the form's fields (`supplierBillNumber` → `billNo`), and
 * each sent line's by its row — blank rows are not sent, so `items.1` may be
 * the third row: a refused save outlines the cell it names.
 */
export function orderServerFields(
  lines: readonly OrderLineValues[],
): Record<string, OrderField> {
  const fields: Record<string, OrderField> = {
    supplierId: 'supplierId',
    supplierBillNumber: 'billNo',
    orderDate: 'date',
    note: 'note',
    items: 'lines',
  };
  const sent = lines.flatMap((line, row) => (line.medicineId === null ? [] : [row]));
  sent.forEach((row, index) => {
    fields[`items.${index}`] = `lines.${row}.medicineId`;
    fields[`items.${index}.medicineId`] = `lines.${row}.medicineId`;
    fields[`items.${index}.newMedicineName`] = `lines.${row}.medicineId`;
    fields[`items.${index}.quantity`] = `lines.${row}.qty`;
    fields[`items.${index}.freeQuantity`] = `lines.${row}.free`;
    fields[`items.${index}.rate`] = `lines.${row}.rate`;
    fields[`items.${index}.mrp`] = `lines.${row}.mrp`;
    fields[`items.${index}.gstPercent`] = `lines.${row}.gst`;
  });
  return fields;
}
