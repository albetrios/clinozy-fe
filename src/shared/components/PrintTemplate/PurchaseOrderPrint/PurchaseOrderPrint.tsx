import { cn } from '@/lib/utils.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import {
  purchaseLineAmount,
  purchaseLineArrived,
  purchaseOrderDue,
  purchaseOrderTotal,
} from '@/shared/api/app/app-money.ts';
import type {
  Branch,
  MedicalPurchaseOrder,
  Organization,
  PurchaseItem,
  Supplier,
} from '@/shared/api/app/app-schema.ts';
import {
  planPrintColumns,
  type PrintColumn,
} from '@/shared/components/PrintTemplate/print-columns.ts';
import {
  usePrintFormat,
  usePrintTranslation,
} from '@/shared/components/PrintTemplate/print-format.ts';
import {
  PRINT_TEMPLATE_KEYS,
  PRINT_TEMPLATE_TEST_IDS,
} from '@/shared/components/PrintTemplate/print-template.constants.ts';
import {
  BILL_TABLE_WIDTH,
  PRINT_FIGURE,
  PrintBox,
  PrintField,
  PrintFooter,
  PrintItemsTable,
  PrintSheet,
} from '@/shared/components/PrintTemplate/PrintTemplate.tsx';

const keys = PRINT_TEMPLATE_KEYS.purchaseOrder;
const words = PRINT_TEMPLATE_KEYS.invoice;

/** Medicine Name · Batch · Expiry · Qty · Free · Rate · Amount, in millimetres; the last takes the rest. */
const COLUMNS: readonly PrintColumn[] = [
  { width: 52, start: 4.4, end: 1, align: 'start', wraps: true, minimum: 32 },
  // A long batch number wraps inside its cell, clear of the expiry.
  { width: 24, start: 0.75, end: 0.75, align: 'center', wraps: true },
  { width: 16, start: 0, end: 0, align: 'center' },
  { width: 13, start: 0, end: 0, align: 'center' },
  { width: 13, start: 0, end: 0, align: 'center' },
  { width: 22, start: 0, end: 2, align: 'end' },
  { start: 0, end: 4.4, align: 'end' },
];

type PrintFormat = ReturnType<typeof usePrintFormat>;

/** What the purchase order sheet prints from. */
export interface PurchaseOrderPrintProps {
  /**
   * The order: its number and date, its stage, the supplier's bill number, its lines, what is
   * paid and what the supplier's credits set off (paise; none when left out), and its note.
   */
  order: Pick<
    MedicalPurchaseOrder,
    'seq' | 'date' | 'stage' | 'supplierBillNo' | 'paid'
  > & {
    /**
     * The lines — each with the server's `amount` (paise, GST included) when it has one. Once
     * received, `qty` and `free` are what came and a line with `received: false` never came.
     */
    items: readonly (MedicalPurchaseOrder['items'][number] & { amount?: number })[];
    credited?: number;
    /** What the desk noted ("30 DAYS DUE"); none prints "No additional notes". */
    note?: string | null;
  };
  /** Each line's medicine name, in the order's order. */
  itemNames: readonly string[];
  /** Who the order is to: the supplier's name, phone and GSTIN. */
  supplier: Pick<Supplier, 'name' | 'phone' | 'gstNumber'>;
  /** The clinic it is from: its name for the footer, its currency. */
  organization: Pick<Organization, 'name' | 'specialties' | 'currency'>;
  /** The branch whose phone and GSTIN the footer prints. */
  branch: Pick<Branch, 'phone' | 'gstNumber'>;
}

/**
 * The A4 purchase order (Q-M7; the prototype only toasts "Printing PO #428",
 * H:5421) on the shared sheet: the supplier and the order's details, the
 * medicine lines — batch and expiry as received, qty, free units, rate and
 * amount — with their totals, the notes, the payment summary through the money
 * module (integer paise) and the clinic's footer. Presentational — the caller
 * passes every record; nothing is fetched here.
 */
export function PurchaseOrderPrint({
  order,
  itemNames,
  supplier,
  organization,
  branch,
}: PurchaseOrderPrintProps) {
  const { t } = usePrintTranslation();
  const format = usePrintFormat(organization.currency);
  const boxClassName = 'min-h-[26.5mm] px-[2.28mm] pt-[2.3mm]';

  return (
    <PrintSheet
      kind="purchaseOrder"
      testId={PRINT_TEMPLATE_TEST_IDS.purchaseOrder}
      running={{
        name: supplier.name || '—',
        number: displayId.purchaseOrder(order.seq),
        date: format.date(order.date),
      }}
    >
      <div className="grid grid-cols-[80.5mm_80.2mm] gap-x-[8.8mm]">
        <PrintBox
          title={t(keys.supplierInformation)}
          className={boxClassName}
          titleClassName="pb-[1.6mm]"
        >
          <dl className="mt-[1.1mm] flex flex-col">
            <PrintField
              className="gap-[3mm]"
              label={t(PRINT_TEMPLATE_KEYS.name)}
              value={supplier.name || '—'}
              strong
              valueClassName="uppercase"
            />
            <PrintField
              className="gap-[3mm]"
              label={t(words.phone)}
              // "91" and the ten digits, as the sheets print a phone (H:4415).
              value={supplier.phone ? supplier.phone.replace(/^\+/, '') : '—'}
            />
            <PrintField
              className="gap-[3mm]"
              label={t(keys.gstin)}
              value={supplier.gstNumber || '—'} // NOSONAR(S6606): a blank GSTIN prints the dash
            />
          </dl>
        </PrintBox>
        <PrintBox
          title={t(keys.orderDetails)}
          className={boxClassName}
          titleClassName="pb-[1.6mm]"
        >
          <dl className="mt-[1.1mm] flex flex-col">
            <PrintField
              className="gap-[3mm]"
              label={t(keys.orderDate)}
              value={format.date(order.date)}
              strong
            />
            <PrintField
              className="gap-[3mm]"
              label={t(keys.orderNumber)}
              value={displayId.purchaseOrder(order.seq)}
              strong
            />
            <PrintField
              className="gap-[3mm]"
              label={t(keys.invoiceNumber)}
              value={order.supplierBillNo || '—'} // NOSONAR(S6606): a blank bill number prints the dash
            />
            <PrintField
              className="gap-[3mm]"
              label={t(words.status)}
              value={t(keys.stages[order.stage])}
              valueClassName="uppercase"
            />
          </dl>
        </PrintBox>
      </div>

      <div className="mt-[2.44mm] h-[3.9mm] leading-[3.9mm] font-bold">
        {t(words.medicineItems)}
      </div>
      <PurchaseItemsTable
        items={order.items}
        stage={order.stage}
        itemNames={itemNames}
        format={format}
      />

      <div className="mt-[4.55mm] grid grid-cols-[80.5mm_80.2mm] gap-x-[8.8mm]">
        <PrintBox
          title={t(words.notes)}
          className="min-h-[35.5mm] px-[2.28mm] pt-[2.3mm]"
          titleClassName="pb-[1.6mm]"
        >
          {order.note?.trim() ? (
            // A long note wraps inside its box — a word never runs off the page.
            <p
              className="mt-[1.95mm] leading-[3.9mm] wrap-anywhere whitespace-pre-line"
              data-testid={PRINT_TEMPLATE_TEST_IDS.purchaseOrderNote}
            >
              {order.note.trim()}
            </p>
          ) : (
            <p className="text-muted-foreground mt-[1.95mm] leading-[3.9mm]">
              {t(words.noNotes)}
            </p>
          )}
        </PrintBox>
        <PurchaseSummary order={order} format={format} />
      </div>

      <PrintFooter kind="purchaseOrder" organization={organization} branch={branch} />
    </PrintSheet>
  );
}

/**
 * The lines with their totals row: the units ordered — what came, once received — the free ones,
 * the amount. A received order's line that never came prints "Did not arrive" at 0 and ₹0, so the
 * lines add up to the server's total (bug 212).
 */
function PurchaseItemsTable({
  items,
  stage,
  itemNames,
  format,
}: {
  items: readonly (PurchaseItem & { amount?: number })[];
  stage: PurchaseOrderPrintProps['order']['stage'];
  itemNames: readonly string[];
  format: PrintFormat;
}) {
  const { t } = usePrintTranslation();
  // A line is known by its position — the order's own line identity; a
  // printed order never reorders.
  const lines = items.map((item, lineIndex) => {
    const arrived = purchaseLineArrived(item, stage);
    return {
      lineIndex,
      arrived,
      name: itemNames[lineIndex] ?? '',
      batch: item.batchNo ?? '—',
      expiry: item.expiry ?? '—',
      qty: arrived ? item.qty : 0,
      freeQty: arrived ? item.free : 0,
      rate: format.money(item.rate),
      amount: format.money(arrived ? purchaseLineAmount(item) : 0),
    };
  });
  const totals = {
    quantity: format.count(lines.reduce((sum, line) => sum + line.qty, 0)),
    free: format.count(lines.reduce((sum, line) => sum + line.freeQty, 0)),
    amount: format.money(purchaseOrderTotal({ stage, items })),
  };
  const plan = planPrintColumns({
    columns: COLUMNS,
    tableWidth: BILL_TABLE_WIDTH,
    header: [
      t(words.medicineName),
      t(keys.batch),
      t(keys.expiry),
      t(words.qty),
      t(keys.free),
      t(keys.rate),
      t(words.amount),
    ],
    rows: [
      ...lines.map((line) => [
        line.name.toUpperCase(),
        line.batch.toUpperCase(),
        line.expiry,
        format.count(line.qty),
        format.count(line.freeQty),
        line.rate,
        line.amount,
      ]),
      ['', '', '', totals.quantity, totals.free, '', totals.amount],
    ],
  });
  return (
    <PrintItemsTable testId={PRINT_TEMPLATE_TEST_IDS.purchaseOrderItems} plan={plan}>
      <thead>
        <tr className="*:border-border-strong h-[13mm] leading-[4.23mm] font-bold *:border-b">
          <th scope="col" className="ps-[4.4mm] text-start">
            {t(words.medicineName)}
          </th>
          <th scope="col" className="text-center">
            {t(keys.batch)}
          </th>
          <th scope="col" className="text-center">
            {t(keys.expiry)}
          </th>
          <th scope="col" className="text-center">
            {t(words.qty)}
          </th>
          <th scope="col" className="text-center">
            {t(keys.free)}
          </th>
          <th scope="col" className="pe-[2mm] text-end">
            {t(keys.rate)}
          </th>
          <th scope="col" className="pe-[4.4mm] text-end">
            {t(words.amount)}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr
            key={line.lineIndex}
            // A rule above every line but the first; its 1px comes out of the
            // padding so the row keeps the invoice's 7.65mm (H:443).
            className={cn(
              'h-[7.65mm] break-inside-avoid leading-[4.23mm] *:py-[1.7mm]',
              line.lineIndex > 0 && '*:border-border *:border-t *:pt-[calc(1.7mm-1px)]',
            )}
          >
            <td className="ps-[4.4mm] pe-[1mm] wrap-anywhere">
              <span className="uppercase">{line.name}</span>
              {line.arrived ? null : (
                <span className="text-muted-foreground block text-[2.9mm] leading-[3.6mm]">
                  {t(keys.notArrived)}
                </span>
              )}
            </td>
            <td className="px-[0.75mm] text-center wrap-anywhere uppercase">
              {line.batch}
            </td>
            <td className={cn('text-center', PRINT_FIGURE)}>{line.expiry}</td>
            <td className={cn('text-center', PRINT_FIGURE)}>{format.count(line.qty)}</td>
            <td className={cn('text-center', PRINT_FIGURE)}>
              {format.count(line.freeQty)}
            </td>
            <td className={cn('pe-[2mm] text-end', PRINT_FIGURE)}>{line.rate}</td>
            <td className={cn('pe-[4.4mm] text-end font-bold', PRINT_FIGURE)}>
              {line.amount}
            </td>
          </tr>
        ))}
      </tbody>
      {/* An ordinary row group: a long order's header repeats on every page,
            its totals print once, at the end. */}
      <tfoot className="table-row-group">
        <tr className="*:border-border-strong h-[8.8mm] font-bold *:border-t">
          <td colSpan={3} />
          <td className={cn('text-center', PRINT_FIGURE)}>{totals.quantity}</td>
          <td className={cn('text-center', PRINT_FIGURE)}>{totals.free}</td>
          <td />
          <td className={cn('pe-[4.4mm] text-end', PRINT_FIGURE)}>{totals.amount}</td>
        </tr>
      </tfoot>
    </PrintItemsTable>
  );
}

/**
 * Total, what is paid, what the supplier's credits set off and what is still due — a received
 * order's bill (`S:830`, MD11).
 */
function PurchaseSummary({
  order,
  format,
}: {
  order: PurchaseOrderPrintProps['order'];
  format: PrintFormat;
}) {
  const { t } = usePrintTranslation();
  const credited = order.credited ?? 0;
  return (
    <PrintBox
      title={t(words.paymentSummary)}
      className="min-h-[35.5mm] px-[2.28mm] pt-[2.3mm]"
      titleClassName="pb-[1.6mm]"
    >
      <div data-testid={PRINT_TEMPLATE_TEST_IDS.purchaseOrderSummary}>
        <dl className="border-border-strong mt-[1.3mm] flex flex-col border-b-[0.3mm] pb-[1.3mm] leading-[4.23mm]">
          <div className="flex justify-between gap-[3mm] font-bold">
            <dt>{t(words.totalAmount)}</dt>
            <dd className="text-end">{format.money(purchaseOrderTotal(order))}</dd>
          </div>
          <div className="flex justify-between gap-[3mm]">
            <dt>{t(keys.paid)}</dt>
            <dd className="text-end font-bold">{format.money(order.paid)}</dd>
          </div>
          {credited > 0 ? (
            <div className="flex justify-between gap-[3mm]">
              <dt>{t(keys.credited)}</dt>
              <dd className="text-end font-bold">{format.money(credited)}</dd>
            </div>
          ) : null}
        </dl>
        <dl className="flex flex-col leading-[4.7mm] font-bold">
          <div className="mt-[2.6mm] flex justify-between gap-[3mm] text-[3.6mm]">
            <dt>{t(words.balanceDue)}</dt>
            <dd className="text-end">
              {format.money(purchaseOrderDue({ ...order, paid: order.paid + credited }))}
            </dd>
          </div>
        </dl>
      </div>
    </PrintBox>
  );
}
