import { paiseOfRupees } from '@/lib/number-text.ts';
import type { Tone } from '@/shared/api/app/app-schema.ts';

import type {
  RefundMode,
  SaleReturnReason,
  SaleRow,
} from '../../../shared/medical-contracts.ts';
import type { SaleReturnInput } from '../../../shared/medical-records-contracts.ts';

/*
 * Return from patient's form (`medical.md:283–295`) — pure, so the drawer, its
 * steps' heads, its Save label and its check read one set of rules. Its money
 * is paise, as every form's (W0). A line's refund is the server's own rule: the
 * line's amount for the packs back so far and these, less what it gave back
 * before — so its returns add up to exactly what it cost (bug 53) — and over the
 * whole sale never more than the packs back came to.
 */

/** One sold line that can come back: what is still out of it, what it cost and what it gave back. */
export interface ReturnLineValues {
  /** The sale's invoice line (`iitm_…`) — what the return names. */
  invoiceItemId: string;
  name: string;
  batchNo: string | null;
  /** Units still with the customer: sold less what the server counts as back already. */
  sold: number;
  /** Units back already, over every earlier return. */
  returned: number;
  /** What the whole line cost, paise. */
  amount: number;
  /** What the earlier returns gave back for it, paise. */
  givenBack: number;
  /** Units coming back (0 – sold). */
  qty: number;
}

/** The drawer's form. */
export interface SaleReturnFormValues {
  lines: ReturnLineValues[];
  /**
   * What the lines already all back cost, less what they gave back, paise: 0, or a paisa or two
   * either way on a sale returned under the old rounding.
   */
  settled: number;
  reason: SaleReturnReason;
  mode: RefundMode;
}

/** Each reason chip's tone (AMBER: the source draws them untoned). */
export const RETURN_REASON_TONES: Readonly<Record<SaleReturnReason, Tone>> = {
  unused: 'sage',
  reaction: 'blush',
  doctor_changed: 'sky',
  wrong_item: 'butter',
  damaged: 'lav',
};

/**
 * The form a sale opens with: every sold line with something still out — the
 * server's `returned_quantity` taken off — nothing coming back yet, the reason
 * "Unused" and the refund in Cash (`medical.md:288–290`).
 */
export function saleReturnFormOf(
  sale: Pick<SaleRow, 'lines' | 'returns'>,
): SaleReturnFormValues {
  const givenBack = (invoiceItemId: string) =>
    sale.returns
      .flatMap((entry) => entry.items)
      .filter((item) => item.invoiceItemId === invoiceItemId)
      .reduce((sum, item) => sum + paiseOfRupees(item.amount), 0);
  const isBack = (line: SaleRow['lines'][number]) => line.qty <= line.returnedQty;
  const settled = sale.lines
    .filter(isBack)
    .reduce(
      (sum, line) => sum + paiseOfRupees(line.amount) - givenBack(line.invoiceItemId),
      0,
    );
  const lines = sale.lines.flatMap((line) => {
    if (isBack(line)) return [];
    const sold = line.qty - line.returnedQty;
    return [
      {
        invoiceItemId: line.invoiceItemId,
        name: line.name,
        batchNo: line.batchNo,
        sold,
        returned: line.returnedQty,
        amount: paiseOfRupees(line.amount),
        givenBack: givenBack(line.invoiceItemId),
        qty: 0,
      },
    ];
  });
  return { lines, settled, reason: 'unused', mode: 'cash' };
}

/** What the form's money reads: its lines, and what the lines already all back are out by. */
type ReturnMoney = Pick<SaleReturnFormValues, 'lines' | 'settled'>;

/** What a line owes once these packs are back: its amount's share for them all, less what it gave back. */
const owedOf = ({ amount, returned, sold, qty, givenBack }: ReturnLineValues) =>
  Math.round((amount * (returned + qty)) / (returned + sold)) - givenBack;

/**
 * What each line refunds, paise, in the lines' order — the server's rule. What earlier returns of the
 * sale gave back beyond its price comes off these lines in turn, never below 0. A line with packs
 * still out settles its own rounding when they come back; until then it counts only for what it gave
 * beyond its whole amount.
 */
export function lineRefunds({ lines, settled }: ReturnMoney): number[] {
  const refunds = lines.map((line) => (line.qty > 0 ? Math.max(0, owedOf(line)) : 0));
  let excess = lines.reduce((sum, line, index) => {
    const over = line.givenBack + (refunds[index] ?? 0) - line.amount;
    return sum + (line.qty === line.sold ? over : Math.max(0, over));
  }, -settled);
  return refunds.map((refund) => {
    const off = Math.min(refund, Math.max(0, excess));
    excess -= off;
    return refund - off;
  });
}

/** What the return is worth: Σ each line's refund, paise — the server's figure replaces it. */
export const returnAmount = (values: ReturnMoney) =>
  lineRefunds(values).reduce((sum, refund) => sum + refund, 0);

/** The lines with something coming back. */
export const linesBack = (lines: readonly ReturnLineValues[]) =>
  lines.filter((line) => line.qty > 0);

/** Only packs given free are coming back (bug 65): they go back to stock and no money moves. */
export const nothingToRefund = (values: ReturnMoney) =>
  linesBack(values.lines).length > 0 && returnAmount(values) === 0;

/** "⚡ Return everything": every line back in full. */
export const everythingBack = (lines: readonly ReturnLineValues[]) =>
  lines.map((line) => ({ ...line, qty: line.sold }));

/**
 * The return as `useReturnSale` takes it: the lines coming back by their invoice line, no note.
 * One with nothing to refund goes as Cash — the API asks for a mode, and none was offered.
 */
export function saleReturnInputOf(values: SaleReturnFormValues): SaleReturnInput {
  return {
    lines: linesBack(values.lines).map((line) => ({
      invoiceItemId: line.invoiceItemId,
      qty: line.qty,
    })),
    reason: values.reason,
    mode: nothingToRefund(values) ? 'cash' : values.mode,
    note: null,
  };
}
