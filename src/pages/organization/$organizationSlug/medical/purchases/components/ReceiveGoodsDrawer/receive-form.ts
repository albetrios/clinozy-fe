import { paiseOfRupees, rupeesOfPaise } from '@/lib/number-text.ts';
import {
  BATCH_PACKS_MAX,
  isPastExpiry,
  readExpiryMonth,
} from '@/shared/api/app/medicines-contracts.ts';

import type { PurchaseOrderRow } from '../../../shared/medical-contracts.ts';
import type { ReceiveInput } from '../../../shared/medical-records-contracts.ts';
import type { OrderLineMedicine } from '../PurchaseOrderDrawer/order-medicine.ts';
import {
  lineAtGst,
  lineMoney,
  orderFormOf,
  orderLineInputOf,
  percentOnTop,
  rateOfCost,
  type SuggestedRate,
  typedMedicineName,
} from '../PurchaseOrderDrawer/purchase-order-form.ts';

/*
 * Receive goods' form (`medical.md:269–279`) — pure, so the drawer and its
 * check read one set of rules. An unexpected line's rate is paise, the money
 * cell's unit, sent as the API's rupees; an ordered line is sent by its id.
 */

/**
 * One line: an ordered one — whether it arrived, and the batch and expiry it
 * came with — or one "+ Add unexpected item" adds (H:5388), whose medicine,
 * counts and rate are typed here.
 */
export interface ReceiveLineValues {
  /** The ordered line's id (`mpoi_…`); none on an unexpected one. */
  lineId: string | null;
  /** The ordered line's medicine; an unexpected line's once picked — or a typed one's key. */
  medicineId: string | null;
  name: string;
  qty: number;
  free: number;
  /** The packs that came — an ordered line's, the ordered `qty` until changed (feat-short-delivery D3). */
  received: number;
  /** The free packs that came — the ordered `free` until changed. */
  receivedFree: number;
  /** The purchase rate per unit, paise — the order's on an ordered line. */
  rate: number;
  /** The MRP printed on the packs, paise — the order line's until changed; 0 when not known (D8). */
  mrp: number;
  /** The GST rate as the picker keeps it (`'18'`) — the order's on an ordered line; blank until an unexpected one's medicine is picked. */
  gst: string;
  /** Whether the rate includes its GST, else it comes on top — each ordered line's own. */
  gstInclusive: boolean;
  /** An unexpected line's rate as filled in from the supplier's price; null once there is none. */
  suggested: SuggestedRate | null;
  arrived: boolean;
  batchNo: string;
  /** "MM/YY". */
  expiry: string;
  /** Not on the order: it came anyway ("+ Add unexpected item"). */
  unexpected: boolean;
}

/** The drawer's form: the order's lines in its order, then the unexpected ones. */
export interface ReceiveFormValues {
  lines: ReceiveLineValues[];
  /** The order's note, written as the goods arrive (D10). */
  note: string;
  /** The order's "Rates include GST", for an unexpected medicine not on the order; not changed here. */
  gstInclusive: boolean;
}

/** The order's one GST switch, by the order drawer's own rule: inclusive unless every line is exclusive. */
export const orderGstInclusive = (order: PurchaseOrderRow) =>
  orderFormOf(order).gstInclusive;

/** Every line of the order, ticked as arrived, with no batch or expiry yet. */
export function receiveFormOf(order: PurchaseOrderRow): ReceiveFormValues {
  return {
    lines: order.lines.map((line) => ({
      lineId: line.id,
      medicineId: line.medicineId,
      name: line.medicineName,
      qty: line.qty,
      free: line.free,
      received: line.qty,
      receivedFree: line.free,
      rate: paiseOfRupees(line.rate),
      mrp: paiseOfRupees(line.mrp ?? 0),
      gst: String(line.gstPercent),
      gstInclusive: line.gstInclusive,
      suggested: null,
      arrived: true,
      batchNo: '',
      expiry: '',
      unexpected: false,
    })),
    note: order.note ?? '',
    gstInclusive: orderGstInclusive(order),
  };
}

/**
 * The ordered lines whose MRP starts at their medicine's (F5), paise: a line the order gave no MRP
 * takes the medicine's current one, so the batch it goes into records the price printed on it. A
 * line with an MRP, an unexpected line and a medicine not in the catalogue keep what they have.
 */
export function medicineMrpPrefills(
  lines: readonly ReceiveLineValues[],
  mrpOf: (medicineId: string) => number | undefined,
): { index: number; mrp: number }[] {
  return lines.flatMap((line, index) => {
    if (line.unexpected || line.mrp > 0 || !line.medicineId) return [];
    const mrp = paiseOfRupees(mrpOf(line.medicineId) ?? 0);
    return mrp > 0 ? [{ index, mrp }] : [];
  });
}

/** A form whose lines without an MRP start at their medicine's ({@link medicineMrpPrefills}). */
export function withMedicineMrps(
  values: ReceiveFormValues,
  mrpOf: (medicineId: string) => number | undefined,
): ReceiveFormValues {
  const mrps = new Map(
    medicineMrpPrefills(values.lines, mrpOf).map(({ index, mrp }) => [index, mrp]),
  );
  return {
    ...values,
    lines: values.lines.map((line, index) => ({
      ...line,
      mrp: mrps.get(index) ?? line.mrp,
    })),
  };
}

/** "+ Add unexpected item": a line with no medicine yet, one unit, arrived, by the order's GST switch. */
export const emptyUnexpectedLine = (gstInclusive: boolean): ReceiveLineValues => ({
  lineId: null,
  medicineId: null,
  name: '',
  qty: 1,
  free: 0,
  received: 0,
  receivedFree: 0,
  rate: 0,
  mrp: 0,
  gst: '',
  gstInclusive,
  suggested: null,
  arrived: true,
  batchNo: '',
  expiry: '',
  unexpected: true,
});

/** What an unexpected line takes from its picked medicine. */
type PickedMedicine = Pick<
  ReceiveLineValues,
  'medicineId' | 'name' | 'rate' | 'mrp' | 'gst' | 'gstInclusive' | 'suggested'
>;

/** The first ordered line of a medicine: its GST is an unexpected line's too, as on the server. */
const orderedLineOf = (lines: readonly ReceiveLineValues[], medicineId: string | null) =>
  lines.find(
    (line) => !line.unexpected && medicineId !== null && line.medicineId === medicineId,
  );

/**
 * An unexpected line's medicine: its name, rate, MRP and GST — the ordered line's when the medicine
 * is on the order too, else its own rate by the order's switch. A rate filled in keeps the pack's
 * cost at that GST.
 */
export function pickedMedicineOf(
  medicine: OrderLineMedicine,
  { lines, gstInclusive }: Pick<ReceiveFormValues, 'lines' | 'gstInclusive'>,
): PickedMedicine {
  const ordered = orderedLineOf(lines, medicine.id);
  const isInclusive = ordered?.gstInclusive ?? gstInclusive;
  const gst = ordered?.gst ?? String(medicine.gstPercent);
  const cost = medicine.suggested?.cost;
  const rate =
    cost === undefined
      ? medicine.rate
      : rateOfCost(cost, percentOnTop(Number(gst), isInclusive));
  return {
    medicineId: medicine.id,
    name: medicine.name,
    rate,
    mrp: medicine.mrp,
    gst,
    gstInclusive: isInclusive,
    suggested: cost === undefined ? null : { cost, rate },
  };
}

/** A ticked line: an ordered one, or an unexpected one with its medicine picked. */
const isTicked = (line: ReceiveLineValues) =>
  line.arrived && (!line.unexpected || line.medicineId !== null);

/**
 * A line that comes into stock: an ordered one ticked ✓ with a pack or a free
 * pack of it — free packs alone are a delivery too (bug 57), none at all is not
 * (feat-short-delivery SD8) — and an unexpected one ticked ✓ with its medicine
 * picked; one left blank is not sent, as an order's blank line is not.
 */
const comesIn = (line: ReceiveLineValues) =>
  isTicked(line) && (line.unexpected || line.received + line.receivedFree > 0);

/** What is wrong with an arrived line's expiry: none typed, or not "MM/YY". */
type ExpiryProblem = 'missing' | 'invalid';

/** One arrived line's expiry problem. */
export interface LineExpiryProblem {
  index: number;
  problem: ExpiryProblem;
}

/** Each arrived line's expiry problem, by index (AMBER: an arrived line needs its expiry). */
export function expiryProblems(lines: readonly ReceiveLineValues[]): LineExpiryProblem[] {
  return lines.flatMap((line, index): LineExpiryProblem[] => {
    if (!comesIn(line)) return [];
    if (!line.expiry.trim()) return [{ index, problem: 'missing' }];
    return readExpiryMonth(line.expiry) === null ? [{ index, problem: 'invalid' }] : [];
  });
}

/** The lines coming in with an expiry month already past, as "Is this right?" names them (bug 87). */
export const pastExpiryLines = (
  lines: readonly ReceiveLineValues[],
): { name: string; expiry: string }[] =>
  lines.filter(comesIn).flatMap((line) => {
    const expiry = readExpiryMonth(line.expiry);
    return expiry !== null && isPastExpiry(expiry)
      ? [{ name: receiveLineName(line) ?? '', expiry }]
      : [];
  });

/** The indexes of the unexpected lines coming in that a check names: no count, too many packs, or no rate. */
export function unexpectedProblems(lines: readonly ReceiveLineValues[]): {
  qty: number[];
  packs: number[];
  rate: number[];
} {
  const coming = lines.flatMap((line, index) =>
    line.unexpected && comesIn(line) ? [{ line, index }] : [],
  );
  return {
    qty: coming.filter(({ line }) => line.qty < 1).map(({ index }) => index),
    // One line fills one batch: at most its packs, the free ones included (bug 58).
    packs: coming
      .filter(({ line }) => line.qty + line.free > BATCH_PACKS_MAX)
      .map(({ index }) => index),
    rate: coming.filter(({ line }) => line.rate <= 0).map(({ index }) => index),
  };
}

/** What keeps a delivery from being one: no line ticked, or ticked lines with no pack at all. */
export function nothingArrived(
  lines: readonly ReceiveLineValues[],
): 'unticked' | 'noPacks' | null {
  if (lines.some(comesIn)) return null;
  return lines.some(isTicked) ? 'noPacks' : 'unticked';
}

/** The indexes of the ticked lines with neither a pack nor a free pack. */
export const emptyLines = (lines: readonly ReceiveLineValues[]) =>
  lines.flatMap((line, index) => (isTicked(line) && !comesIn(line) ? [index] : []));

/** The lines the badge counts ("2 items", H:5394): the order's and each unexpected one coming in. */
export const receiveLineCount = (lines: readonly ReceiveLineValues[]) =>
  lines.filter((line) => !line.unexpected || comesIn(line)).length;

/** Whether an ordered line came short: fewer packs, or fewer free packs (feat-short-delivery). */
export const isShortLine = (line: ReceiveLineValues) =>
  !line.unexpected &&
  line.arrived &&
  (line.received < line.qty || line.receivedFree < line.free);

/**
 * The indexes of the ordered lines whose count is more than was ordered (feat-short-delivery D3):
 * the extra is an unexpected line.
 */
export const overOrderedLines = (lines: readonly ReceiveLineValues[]) =>
  lines.flatMap((line, index) =>
    !line.unexpected &&
    line.arrived &&
    (line.received > line.qty || line.receivedFree > line.free)
      ? [index]
      : [],
  );

/**
 * The bill once received (the summary, `medical.md:277`), paise: each line that came, as the server
 * bills it — the packs that came × the rate, by the line's own GST; free units cost nothing. A
 * preview: the server bills the receipt.
 */
export function receiveTotal(lines: readonly ReceiveLineValues[]): number {
  return lines.filter(comesIn).reduce((sum, line) => {
    const qty = line.unexpected ? line.qty : line.received;
    return sum + lineMoney({ ...line, qty }, line.gstInclusive).amount;
  }, 0);
}

/** A line's medicine as the checks name it: its name, or a typed one's. */
export function receiveLineName(
  line: Pick<ReceiveLineValues, 'name' | 'medicineId'>,
): string | undefined {
  if (line.name) return line.name;
  return typedMedicineName(line.medicineId) ?? undefined;
}

/**
 * The contract's fields: every ordered line by its id — an empty batch is the
 * server's "NEW-<seq>" — and each unexpected line coming in as `extras`, sent
 * without an id (MD26): its medicine, or a typed one's name for the server to
 * add, its rate in rupees and its GST. A batch and an expiry go only with packs that come in —
 * the lines whose expiry was checked. `updatedAt` is the order's as read: one changed since is
 * refused.
 */
export function receiveInputOf(
  values: ReceiveFormValues,
  updatedAt: string,
): ReceiveInput {
  const trimmed = (text: string) => text.trim() || null;
  const batchOf = (line: ReceiveLineValues) =>
    comesIn(line)
      ? { batchNo: trimmed(line.batchNo), expiry: readExpiryMonth(line.expiry) }
      : { batchNo: null, expiry: null };
  return {
    lines: values.lines
      .filter((line) => !line.unexpected)
      .map((line) => ({
        id: line.lineId ?? '',
        arrived: line.arrived,
        ...(line.arrived
          ? { received: line.received, receivedFree: line.receivedFree }
          : {}),
        ...batchOf(line),
        mrp: line.arrived && line.mrp > 0 ? rupeesOfPaise(line.mrp) : null,
      })),
    extras: values.lines
      .filter((line) => line.unexpected && comesIn(line))
      .map((line) => ({
        ...orderLineInputOf(line, line.gstInclusive),
        ...batchOf(line),
      })),
    note: trimmed(values.note),
    expectedUpdatedAt: updatedAt,
  };
}

/** The places of the lines each key names, in order. */
function placesBy(
  lines: readonly ReceiveLineValues[],
  keyOf: (line: ReceiveLineValues) => string,
): Map<string, number[]> {
  const places = new Map<string, number[]>();
  lines.forEach((line, index) => {
    const key = keyOf(line);
    places.set(key, [...(places.get(key) ?? []), index]);
  });
  return places;
}

const medicineKey = (line: ReceiveLineValues) => line.medicineId ?? '';

/** All an ordered line says: two lines with one key cannot be told apart. */
const wholeLineKey = (line: ReceiveLineValues) =>
  [
    line.medicineId,
    line.qty,
    line.free,
    line.rate,
    line.mrp,
    line.gst,
    line.gstInclusive,
  ].join('|');

/**
 * For each line of the order read again, the place of the same line before; null when there is
 * none, or when it may be another one. A medicine on both once is the same line, whatever changed
 * on it. One ordered on several lines pairs only the lines that match in full, and only when there
 * are as many of them on both sides.
 */
function earlierPlaces(
  before: readonly ReceiveLineValues[],
  after: readonly ReceiveLineValues[],
): (number | null)[] {
  const medicines = {
    before: placesBy(before, medicineKey),
    after: placesBy(after, medicineKey),
  };
  const whole = {
    before: placesBy(before, wholeLineKey),
    after: placesBy(after, wholeLineKey),
  };
  return after.map((line, index) => {
    const was = medicines.before.get(medicineKey(line)) ?? [];
    const is = medicines.after.get(medicineKey(line)) ?? [];
    if (was.length === 1 && is.length === 1) return was[0] ?? null;
    const twinsBefore = whole.before.get(wholeLineKey(line)) ?? [];
    const twinsAfter = whole.after.get(wholeLineKey(line)) ?? [];
    if (twinsBefore.length !== twinsAfter.length) return null;
    return twinsBefore[twinsAfter.indexOf(index)] ?? null;
  });
}

/**
 * The open form over the order read again ("Reload"), keeping what was typed: the batch and expiry
 * of every line still on the order; its counts (one above the new
 * order stays, for the save to ask about — {@link overOrderedLines}), MRP and tick
 * only where the user changed them; the unexpected lines; the note once changed. The rest is the
 * new order's. An unexpected line's GST is inside or on top as the new order has it, and its
 * percent the new ordered line's unless another was picked: when that moved, a rate filled in and
 * not touched is re-fitted, as the order's own lines are.
 *
 * @param current The form as it stands.
 * @param filled The form as the earlier order filled it — what tells a changed cell.
 * @param fresh The form as the order read again fills it.
 */
export function reloadedForm(
  current: ReceiveFormValues,
  filled: ReceiveFormValues,
  fresh: ReceiveFormValues,
): ReceiveFormValues {
  const places = earlierPlaces(filled.lines, fresh.lines);
  const ordered = fresh.lines.map((line, index) => {
    const place = places[index] ?? null;
    // The ordered lines come first and none can be removed, so both forms hold one at its place.
    const typed = place === null ? undefined : current.lines[place];
    const was = place === null ? undefined : filled.lines[place];
    if (!typed || !was) return line;
    const kept = <TKey extends 'received' | 'receivedFree' | 'mrp' | 'arrived'>(
      key: TKey,
    ) => (typed[key] === was[key] ? line[key] : typed[key]);
    return {
      ...line,
      received: kept('received'),
      receivedFree: kept('receivedFree'),
      mrp: kept('mrp'),
      arrived: kept('arrived'),
      batchNo: typed.batchNo,
      expiry: typed.expiry,
    };
  });
  const unexpected = current.lines
    .filter((line) => line.unexpected)
    .map((line) => {
      const was = orderedLineOf(filled.lines, line.medicineId);
      const is = orderedLineOf(fresh.lines, line.medicineId);
      const gstInclusive = is?.gstInclusive ?? fresh.gstInclusive;
      // The percent only while it still is its ordered line's: another one was picked here.
      const gst = is && was?.gst === line.gst ? is.gst : line.gst;
      if (gstInclusive === line.gstInclusive && gst === line.gst) return line;
      return { ...lineAtGst(line, gst, gstInclusive), gstInclusive };
    });
  return {
    lines: [...ordered, ...unexpected],
    note: current.note === filled.note ? fresh.note : current.note,
    gstInclusive: fresh.gstInclusive,
  };
}
