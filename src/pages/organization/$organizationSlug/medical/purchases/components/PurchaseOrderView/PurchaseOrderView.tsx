import { useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { isolateText } from '@/lib/bidi-isolate.ts';
import { paiseOfRupees } from '@/lib/number-text.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import {
  DrawerField,
  DrawerFieldGrid,
  DrawerInfo,
  DrawerTextarea,
} from '@/shared/components/DrawerField/index.ts';
import {
  printDocument,
  PurchaseOrderPrint,
  type PurchaseOrderPrintProps,
} from '@/shared/components/PrintTemplate/index.ts';
import {
  RecordDrawer,
  RecordDrawerPending,
} from '@/shared/components/RecordDrawer/index.ts';
import {
  RECORD_DRAWER_KEYS,
  RECORD_DRAWER_NS,
} from '@/shared/components/RecordDrawer/record-drawer.constants.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import {
  type ItemsColumn,
  ItemsField,
  ItemsReadCell,
} from '@/shared/forms/ItemsField/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

import { useMedicalDates } from '../../../shared/components/MedicalCells/medical-dates.ts';
import { useUpdatePurchaseOrderNote } from '../../../shared/hooks/useMedicalFlows/index.ts';
import {
  fetchPurchaseOrderSheet,
  medicalQueryKeys,
} from '../../../shared/medical-api.ts';
import type {
  PurchaseOrderLine,
  PurchaseOrderRow,
  PurchaseOrderSheet,
} from '../../../shared/medical-contracts.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';
import { ORDER_NOTE_MAX } from '../PurchaseOrderDrawer/purchase-order-form.ts';

const K = MEDICAL_DRAWER_KEYS.orderView;
const F = MEDICAL_DRAWER_KEYS.purchaseOrder.fields;

/** Item rows: 840px (`medical.md:334`). */
const CONTENT_PROFILE = { fieldCount: 3, hasItems: true } as const;

/** Props of {@link PurchaseOrderView}. */
export interface PurchaseOrderViewProps {
  open: boolean;
  onClose: () => void;
  /** The received or paid order once read; the drawer shimmers until then. */
  order: PurchaseOrderRow | undefined;
  /** Why it could not be read, shown in the skeleton's place. */
  failure?: LoadFailure | null;
  /**
   * "Pay ₹2,980" on a received order with something due (Q-M1): Send payment
   * on its bill. Passed only to members who may pay.
   */
  onPay?: (order: PurchaseOrderRow) => void;
  testId?: string;
}

/** The read-only table's own form: the order's lines, never sent. */
interface LinesForm {
  lines: PurchaseOrderLine[];
}

/**
 * Whether a line of a received order never came: the server ticks it off (`is_received` false) and
 * keeps its ordered amount, but leaves it out of the order's total (bug 212).
 */
const notArrived = (line: PurchaseOrderLine) => line.received === false;

/**
 * A short line's note, from the server's received counts: "Short · 6 of 10" when packs are
 * missing, "free 0 of 2" when free packs are, both joined when both are (bug 212).
 */
function shortNote(line: PurchaseOrderLine, t: TFunction): string {
  const received = line.receivedQty ?? 0;
  const receivedFree = line.receivedFree ?? 0;
  return [
    ...(received < line.qty ? [t(K.short, { received, ordered: line.qty })] : []),
    ...(receivedFree < line.free
      ? [t(K.freeShort, { received: receivedFree, ordered: line.free })]
      : []),
  ].join(' · ');
}

/** Medicine · Qty · Free · Rate · Amount (H:5419) — the API's rupees, its amounts read. */
function useColumns(): ItemsColumn<LinesForm, 'lines'>[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  return [
    {
      id: 'medicine',
      header: t(F.medicine),
      track: 'minmax(0,2fr)',
      cell: ({ row, testId }) => (
        <div className="flex min-w-0 flex-col">
          <ItemsReadCell strong>{row.medicineName}</ItemsReadCell>
          {notArrived(row) ? (
            // The warning ink (`-foreground`), never the pale fill (bug 214).
            <span
              className="text-caption text-warning-foreground"
              data-testid={`${testId}-not-arrived`}
            >
              {t(K.notArrived)}
            </span>
          ) : null}
          {row.short ? (
            <span
              className="text-caption text-warning-foreground tabular-nums"
              data-testid={`${testId}-short`}
            >
              {shortNote(row, t)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'qty',
      header: t(F.qty),
      track: '64px',
      align: 'end',
      cell: ({ row }) => <ItemsReadCell>{String(row.qty)}</ItemsReadCell>,
    },
    {
      id: 'free',
      header: t(F.free),
      track: '64px',
      align: 'end',
      cell: ({ row }) => <ItemsReadCell>{String(row.free)}</ItemsReadCell>,
    },
    {
      id: 'rate',
      header: t(F.rate),
      track: '90px',
      align: 'end',
      cell: ({ row }) => <ItemsReadCell>{formatRupees(row.rate)}</ItemsReadCell>,
    },
    {
      // The MRP printed on the packs (D8)
      id: 'mrp',
      header: t(F.mrp),
      track: '90px',
      align: 'end',
      cell: ({ row }) => (
        <ItemsReadCell>{row.mrp === null ? '—' : formatRupees(row.mrp)}</ItemsReadCell>
      ),
    },
    {
      id: 'gst',
      header: t(F.gst),
      track: '72px',
      align: 'end',
      cell: ({ row }) => (
        <ItemsReadCell>
          {t(row.gstInclusive ? F.gstRate : K.gstOnTopRate, { value: row.gstPercent })}
        </ItemsReadCell>
      ),
    },
    {
      id: 'amount',
      header: t(F.amount),
      track: '100px',
      align: 'end',
      // A line that never came is ₹0 — the server keeps its ordered amount but not on the bill.
      cell: ({ row }) => (
        <ItemsReadCell strong>
          {formatRupees(notArrived(row) ? 0 : row.amount)}
        </ItemsReadCell>
      ),
    },
  ];
}

/**
 * A received order's note — the one field it still changes (change-pharmacy-record-fields D10):
 * the desk writes "30 DAYS DUE" after the goods arrive and saves it on its own. The box follows a
 * note someone else saved meanwhile (after "Reload"), so a save over it is always seen.
 */
function OrderNote({ order, testId }: { order: PurchaseOrderRow; testId: string }) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const [note, setNote] = useState(order.note ?? '');
  const [read, setRead] = useState(order.note);
  if (order.note !== read) {
    setRead(order.note);
    setNote(order.note ?? '');
  }
  const save = useUpdatePurchaseOrderNote({ successMessage: t(K.noteSaved) });
  const changed = note.trim() !== (order.note ?? '');
  return (
    <DrawerField span="full" label={t(K.note)} htmlFor={`${testId}-note-input`}>
      <DrawerTextarea
        id={`${testId}-note-input`}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={2}
        maxLength={ORDER_NOTE_MAX}
        placeholder={t(F.notePlaceholder)}
        autoComplete="off"
        data-testid={`${testId}-note`}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-2"
        disabled={!changed || save.isPending}
        onClick={() => save.mutate({ record: order, note: note.trim() || null })}
        data-testid={`${testId}-save-note`}
      >
        {t(K.saveNote)}
      </Button>
    </DrawerField>
  );
}

/** The order's lines as read-only item rows. */
function OrderLines({ order, testId }: { order: PurchaseOrderRow; testId: string }) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  const form = useForm<LinesForm>({ values: { lines: order.lines } });
  return (
    <>
      <ItemsField
        control={form.control}
        name="lines"
        label={t(F.items)}
        columns={useColumns()}
        total={formatRupees(order.total)}
        totalLabel={t(F.total)}
        readOnly
        removable={false}
        testId={`${testId}-lines`}
      />
      {order.shortCount > 0 ? (
        <p
          className="text-caption text-warning-foreground text-end"
          data-testid={`${testId}-short-count`}
        >
          {t(K.shortCount, { count: order.shortCount })}
        </p>
      ) : null}
      <p
        className="text-caption text-muted-foreground text-end tabular-nums"
        data-testid={`${testId}-gst-totals`}
      >
        {t(F.gstTotals, {
          taxable: formatRupees(order.taxableTotal),
          gst: formatRupees(order.gstTotal),
        })}
      </p>
    </>
  );
}

/**
 * "Payable ₹2,980", "Paid ₹1,296", "Paid ₹1,200 + ₹96 in supplier credits" or "Paid ₹1,200 of
 * ₹1,296" (`medical.md:334`, MD11) — the server's due, paid and credited, rupees.
 */
function summaryOf(
  order: PurchaseOrderRow,
  formatRupees: (rupees: number) => string,
  t: TFunction,
): string {
  if (order.stage === 'received')
    return t(K.payable, { amount: formatRupees(order.due) });
  if (order.paid + order.credited >= order.total) {
    if (order.credited <= 0) return t(K.paid, { amount: formatRupees(order.total) });
    return t(K.paidWithCredits, {
      paid: formatRupees(order.paid),
      credited: formatRupees(order.credited),
    });
  }
  return t(K.paidOf, {
    paid: formatRupees(order.paid),
    total: formatRupees(order.total),
  });
}

/**
 * The A4 sheet's props for an order as read (Q-M7): its lines as the sheet's items — the
 * API's rupees as the sheet's paise, what came (the server's received counts and amounts) once
 * received, batch and expiry as received — its note, and the clinic's footer. A line that never
 * came goes as not received, and the sheet prints it at ₹0 (bug 212).
 */
function purchaseOrderPrintOf({
  order,
  organization,
  branch,
}: PurchaseOrderSheet): PurchaseOrderPrintProps {
  return {
    order: {
      seq: order.seq,
      date: order.date,
      stage: order.stage,
      supplierBillNo: order.supplierBillNo,
      items: order.lines.map((line) => ({
        medicineId: line.medicineId,
        qty: line.receivedQty ?? line.qty,
        free: line.receivedFree ?? line.free,
        rate: paiseOfRupees(line.rate),
        amount: paiseOfRupees(line.amount),
        batchNo: line.batchNo,
        expiry: line.expiry,
        // No flag reads as came, as on the screen and in the total (bug 212).
        received: line.received !== false,
      })),
      paid: paiseOfRupees(order.paid),
      credited: paiseOfRupees(order.credited),
      note: order.note,
    },
    itemNames: order.lines.map((line) => line.medicineName),
    supplier: {
      name: order.supplier.name,
      phone: order.supplier.phone,
      gstNumber: order.supplier.gstNumber,
    },
    organization: {
      name: organization.name,
      specialties: organization.specialties,
      currency: organization.currency,
    },
    branch,
  };
}

/** An order's A4 purchase order — the browser's dialog 260ms after the sheet renders (H:4423). */
function printPurchaseOrder(sheet: PurchaseOrderSheet) {
  return printDocument(<PurchaseOrderPrint {...purchaseOrderPrintOf(sheet)} />);
}

/** "Print" on a paid order (Q-M7): its sheet read, then printed; a failed read is a toast. */
function usePrintOrder(order: PurchaseOrderRow) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  return () =>
    void readNow(queryClient, {
      queryKey: medicalQueryKeys.purchaseOrderSheet(organizationId, order.id),
      queryFn: () => fetchPurchaseOrderSheet(order.id),
    })
      .then(printPurchaseOrder)
      .catch((error: unknown) => notifyError(error));
}

/** One opening of the view on a read order. */
function OrderViewSession({
  open,
  onClose,
  order,
  onPay,
  testId,
}: Omit<PurchaseOrderViewProps, 'order' | 'testId'> & {
  order: PurchaseOrderRow;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const { t: tDrawer } = useTranslation(RECORD_DRAWER_NS);
  const formatRupees = useRupeeFormat();
  const dates = useMedicalDates();
  const print = usePrintOrder(order);
  const paid = order.stage === 'paid';
  // Paid: "Print" (`medical.md:339`). Received with a due: "Pay ₹2,980", for members who pay.
  let primary: (() => void) | undefined;
  if (paid) primary = print;
  else if (order.stage === 'received' && order.due > 0 && onPay) {
    primary = () => onPay(order);
  }
  return (
    <RecordDrawer
      open={open}
      onClose={onClose}
      title={t(K.title)}
      tag={`#${order.seq}`}
      sub={t(paid ? K.subPaid : K.subReceived, {
        supplier: isolateText(order.supplier.name),
      })}
      content={CONTENT_PROFILE}
      tone={SECTION_TONES.medical}
      summary={summaryOf(order, formatRupees, t)}
      dismissLabel={tDrawer(RECORD_DRAWER_KEYS.close)}
      saveLabel={paid ? t(K.print) : t(K.pay, { amount: formatRupees(order.due) })}
      onSave={primary}
      testId={testId}
    >
      <DrawerFieldGrid>
        <DrawerField span="half" label={t(F.supplier)}>
          <DrawerInfo testId={`${testId}-supplier`}>{order.supplier.name}</DrawerInfo>
        </DrawerField>
        <DrawerField span="third" label={t(F.billNo)}>
          <DrawerInfo testId={`${testId}-bill-no`}>
            {order.supplierBillNo ?? '—'}
          </DrawerInfo>
        </DrawerField>
        <DrawerField span="third" label={t(F.date)}>
          <DrawerInfo testId={`${testId}-date`}>{dates.day(order.date)}</DrawerInfo>
        </DrawerField>
        <OrderNote order={order} testId={testId} />
      </DrawerFieldGrid>
      <OrderLines order={order} testId={testId} />
    </RecordDrawer>
  );
}

/**
 * Purchase order (view) (KICKOFF §6.7 Drawers; `medical.md:333–334`;
 * H:5418–5421): a received or paid order, 840px and locked — its supplier,
 * bill and date, and its lines with the total. A received order with
 * something due offers "Pay ₹2,980", which opens Payments › Send payment on
 * its bill (Q-M1: the prototype marked it Paid with no ledger entry); the
 * summary reads "Payable ₹2,980", "Paid ₹1,296" or "Paid ₹1,200 of ₹1,296".
 * A paid order offers "Print": its A4 purchase order (Q-M7; the prototype
 * only toasts "Printing PO #428", H:5421).
 */
export function PurchaseOrderView({ testId: id, ...props }: PurchaseOrderViewProps) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const testId = id ?? MEDICAL_DRAWER_TEST_IDS.orderView;
  if (!props.order) {
    return (
      <RecordDrawerPending
        open={props.open}
        onClose={props.onClose}
        title={t(K.title)}
        recordLabel={t(MEDICAL_DRAWER_KEYS.records.purchaseOrder)}
        content={CONTENT_PROFILE}
        failure={props.failure}
        testId={testId}
      />
    );
  }
  return <OrderViewSession {...props} order={props.order} testId={testId} />;
}
