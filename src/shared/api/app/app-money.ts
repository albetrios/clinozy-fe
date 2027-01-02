import type {
  Invoice,
  InvoiceItem,
  MedicalPurchaseOrder,
  Payment,
  PoStage,
  PurchaseItem,
} from '@/shared/api/app/app-schema.ts';

/**
 * The clinic money module (KICKOFF §3.6, §6.9 "Money math"): the values the
 * contract derives and never stores for an invoice (`S:622`) and its lines
 * (`S:635`), in integer paise. One module serves the invoice drawer, print and
 * ledger; the server computes the same totals on save and this mirrors them.
 *
 * A line's discount comes off its base and GST is charged on what is left. The
 * stored overall discount (paise, converted against the subtotal after line
 * discounts — Q-G7) comes off the bill. Line amounts stay unrounded so a total
 * is rounded once, to the paisa (Q-X3).
 */

/** A line's fields the money module reads. */
type LineFields = Pick<InvoiceItem, 'qty' | 'rate' | 'discountPct' | 'gstPct'>;

/** One invoice line's amounts, in paise — unrounded; round where it is shown. */
export interface InvoiceLineAmounts {
  /** Quantity × rate, before any discount. */
  base: number;
  /** The line discount: base × discount %. */
  discount: number;
  /** GST on the discounted amount. */
  gst: number;
  /** What the line comes to: base − discount + GST. */
  net: number;
}

/** A line's amounts: the discount comes off the base, GST is charged on the rest. */
export function invoiceLineAmounts(item: LineFields): InvoiceLineAmounts {
  const base = item.qty * item.rate;
  const discount = (base * item.discountPct) / 100;
  const gst = ((base - discount) * item.gstPct) / 100;
  return { base, discount, gst, net: base - discount + gst };
}

/** An invoice's totals, in paise. Sums are unrounded; the bill is whole paise. */
export interface InvoiceTotals {
  /** Σ quantity × rate. */
  subtotal: number;
  /** Σ line discounts. */
  lineDiscount: number;
  /** Σ line GST. */
  gst: number;
  /** Σ line nets — the bill before the overall discount. */
  lineNet: number;
  /** The overall discount, as stored. */
  overallDiscount: number;
  /** Subtotal − line and overall discounts + GST, rounded to the paisa, never below zero. */
  bill: number;
}

/** The subtotal, discounts, GST and bill of an invoice — or of the drawer's draft. */
export function invoiceTotals(invoice: {
  items: readonly LineFields[];
  overallDiscount: Invoice['overallDiscount'];
}): InvoiceTotals {
  let subtotal = 0;
  let lineDiscount = 0;
  let gst = 0;
  for (const item of invoice.items) {
    const line = invoiceLineAmounts(item);
    subtotal += line.base;
    lineDiscount += line.discount;
    gst += line.gst;
  }
  const lineNet = subtotal - lineDiscount + gst;
  return {
    subtotal,
    lineDiscount,
    gst,
    lineNet,
    overallDiscount: invoice.overallDiscount,
    bill: Math.max(0, Math.round(lineNet - invoice.overallDiscount)),
  };
}

/**
 * What has been paid against an invoice, in paise: its receipts less its
 * refunds (`S:622`). Deleted ledger entries do not count.
 */
export function invoicePaid(invoiceId: string, payments: readonly Payment[]): number {
  let paid = 0;
  for (const payment of payments) {
    if (payment.invoiceId !== invoiceId || payment.deletedAt !== null) continue;
    if (payment.direction === 'received') paid += payment.amount;
    else if (payment.kind === 'refund') paid -= payment.amount;
  }
  return paid;
}

/** An invoice's status pill (`S:622`): "Paid", "Partly paid" or "Due" (H:3633). */
export type InvoiceStatus = 'paid' | 'partial' | 'unpaid';

/** An invoice's bill against what has been paid, in paise. */
export interface InvoiceBalance {
  /** The bill (`invoiceTotals`). */
  bill: number;
  /** Receipts less refunds (`invoicePaid`). */
  paid: number;
  /** What is still owed — never below zero. */
  due: number;
  /** Paid when nothing is due, partial when something was paid, else unpaid. */
  status: InvoiceStatus;
}

/**
 * A bill against what has been paid on it (H:3633): what is still due — never
 * below zero — and the status, "Paid" once nothing is due, "Partly paid" once
 * something was paid, else "Due". The invoice drawer's draft reads it too.
 */
export function balanceOf(bill: number, paid: number): InvoiceBalance {
  const due = Math.max(0, bill - paid);
  let status: InvoiceStatus = 'unpaid';
  if (due === 0) status = 'paid';
  else if (paid > 0) status = 'partial';
  return { bill, paid, due, status };
}

/** The bill, what has been paid, what is due and the status of an invoice. */
export function invoiceBalance(
  invoice: Pick<Invoice, 'id' | 'items' | 'overallDiscount'>,
  payments: readonly Payment[],
): InvoiceBalance {
  return balanceOf(invoiceTotals(invoice).bill, invoicePaid(invoice.id, payments));
}

// ── The invoice drawer's figures (KICKOFF §6.9 Invoice drawer) ──

const roundTo2 = (value: number) => Math.round(value * 100) / 100;

/** What the overall discount percent is taken of (Q-G7): the subtotal after the line discounts, before tax. */
export function discountableSubtotal(items: readonly LineFields[]): number {
  const { subtotal, lineDiscount } = invoiceTotals({ items, overallDiscount: 0 });
  return subtotal - lineDiscount;
}

/**
 * The percent a stored overall discount is of the subtotal after the line
 * discounts — the drawer's field when an invoice opens for an edit — to two
 * decimals; 0 when there is nothing to discount.
 */
export function overallDiscountPercent(
  items: readonly LineFields[],
  overallDiscount: number,
): number {
  const base = discountableSubtotal(items);
  if (base <= 0 || overallDiscount <= 0) return 0;
  return Math.min(100, roundTo2((overallDiscount / base) * 100));
}

/** Half a rupee: a Final that rounds to its floor is not below it (H:5059). */
const FLOOR_TOLERANCE = 50;

/**
 * Whether a line comes to less than its floor — the lowest Final it may come to, its floor per
 * unit times the quantity (H:5059).
 */
export function belowFloor(item: LineFields, floor: number | null): boolean {
  return floor !== null && invoiceLineAmounts(item).net + FLOOR_TOLERANCE < floor;
}

/**
 * A purchase line as the money reads it: qty and rate, the server's amount when known, and whether
 * it came — `false` on a line that did not arrive (absent reads as came).
 */
type PurchaseLineMoney = Pick<PurchaseItem, 'qty' | 'rate'> & {
  amount?: number;
  received?: boolean;
};

/**
 * A purchase line's amount, in paise: the server's when given (GST on top of an exclusive rate,
 * clinozy-be feat-purchase-line-gst), else qty × rate — free units cost nothing (`S:830`).
 */
export function purchaseLineAmount(item: PurchaseLineMoney): number {
  return item.amount ?? item.qty * item.rate;
}

/**
 * Whether a line counts on its order's bill: on an order not received yet every line does (what
 * was ordered); once received only the lines that came — the server keeps the ordered amount on a
 * line that did not arrive but leaves it out of its total (clinozy-be feat-short-delivery).
 */
export function purchaseLineArrived(item: PurchaseLineMoney, stage: PoStage): boolean {
  return (stage !== 'received' && stage !== 'paid') || item.received !== false;
}

/**
 * A Medical purchase order's bill, in paise (`S:830`, "bill → Σ qty × rate"):
 * free units cost nothing, and a received order bills only the lines that came — the server's
 * total. What is due is this less the order's `paid`.
 */
export function purchaseOrderTotal(order: {
  stage: PoStage;
  items: readonly PurchaseLineMoney[];
}): number {
  return order.items.reduce(
    (sum, item) =>
      purchaseLineArrived(item, order.stage) ? sum + purchaseLineAmount(item) : sum,
    0,
  );
}

/**
 * What is still owed on a Medical purchase order, in paise (`S:830`, "due →
 * bill − paid"): only a received order is billed and unsettled — an Ordered
 * one is not billed yet, a Paid one is settled (the prototype's "Paid ₹1,200
 * of ₹1,296" still owes nothing, H:5421).
 */
export function purchaseOrderDue(
  order: Pick<MedicalPurchaseOrder, 'stage' | 'paid'> & {
    items: readonly PurchaseLineMoney[];
  },
): number {
  if (order.stage !== 'received') return 0;
  return Math.max(0, purchaseOrderTotal(order) - order.paid);
}
