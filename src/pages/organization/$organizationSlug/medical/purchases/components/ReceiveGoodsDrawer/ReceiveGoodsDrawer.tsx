import type { ReactNode } from 'react';
import {
  useController,
  type UseFormReturn,
  useFormState,
  useWatch,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { cn } from '@/lib/utils.ts';
import { BATCH_PACKS_MAX } from '@/shared/api/app/medicines-contracts.ts';
import { GST_PERCENT_VALUES } from '@/shared/api/app/offerings-contracts.ts';
import { SECTION_TONES, TONE_CLASSES } from '@/shared/app/app-tones.ts';
import {
  DrawerField,
  DrawerFieldGrid,
  DrawerTextarea,
} from '@/shared/components/DrawerField/index.ts';
import {
  type DrawerBadge,
  RecordDrawer,
  RecordDrawerPending,
} from '@/shared/components/RecordDrawer/index.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import {
  ITEMS_QTY_MAX,
  type ItemsColumn,
  ItemsField,
  ItemsNumberCell,
  ItemsPickerCell,
  ItemsReadCell,
  type ItemsRowContext,
  ItemsTextCell,
} from '@/shared/forms/ItemsField/index.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';
import { useViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { Check, X } from '@/shared/icons/index.ts';

import { MEDICAL_KEYS } from '../../../medical.constants.ts';
import { ExpiryCell } from '../../../shared/components/ExpiryCell/index.ts';
import { useReceivePurchaseOrder } from '../../../shared/hooks/useMedicalFlows/index.ts';
import type { OpenMedicalChild } from '../../../shared/hooks/useMedicalStack/index.ts';
import { usePastExpiryQuestion } from '../../../shared/hooks/usePastExpiryQuestion/index.ts';
import type { PurchaseOrderRow } from '../../../shared/medical-contracts.ts';
import { useMedicalDrawerAccess } from '../../../shared/medical-drawer-form.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';
import {
  packsMessage,
  rateMessage,
  useMedicineOptions,
} from '../PurchaseOrderDrawer/order-medicine.ts';
import { OrderMedicineCell } from '../PurchaseOrderDrawer/OrderMedicineCell.tsx';
import { lineAtGst, ORDER_NOTE_MAX } from '../PurchaseOrderDrawer/purchase-order-form.ts';
import {
  emptyLines,
  emptyUnexpectedLine,
  expiryProblems,
  nothingArrived,
  orderGstInclusive,
  overOrderedLines,
  pastExpiryLines,
  pickedMedicineOf,
  type ReceiveFormValues,
  receiveInputOf,
  receiveLineCount,
  receiveLineName,
  receiveTotal,
  unexpectedProblems,
} from './receive-form.ts';
import { useReceiveForm } from './use-receive-form.ts';

const K = MEDICAL_DRAWER_KEYS.receive;
const F = MEDICAL_DRAWER_KEYS.purchaseOrder.fields;

/** The failed save's toast, and the failed Reload's: one takes the other's place. */
const TOAST_ID = 'receive-goods-save-failed';

/** Item rows: 840px (`medical.md:334`). */
const CONTENT_PROFILE = { fieldCount: 1, hasItems: true } as const;

/** A batch number's longest text (the medicine drawer's). */
const BATCH_MAX = 30;

/** Props of {@link ReceiveGoodsDrawer}. */
export interface ReceiveGoodsDrawerProps {
  open: boolean;
  /** Every exit, and after the goods are received. */
  onClose: () => void;
  /** The Ordered order once read; the drawer shimmers until then. */
  order: PurchaseOrderRow | undefined;
  /** Why it could not be read, shown in the skeleton's place. */
  failure?: LoadFailure | null;
  /** An unexpected line's "New medicine · “q”" opens it on top (`medical.md:319`). */
  openChild?: OpenMedicalChild;
  testId?: string;
}

type LineContext = ItemsRowContext<ReceiveFormValues, 'lines'>;

/** A line's Arrived ✓ / ✗ (`medical.md:271`): a 32px toggle, ✓ in sage, ✗ muted. */
function ArrivedCell({
  form,
  index,
  disabled,
  testId,
}: {
  form: UseFormReturn<ReceiveFormValues>;
  index: number;
  disabled: boolean;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const { field } = useController({
    control: form.control,
    name: `lines.${index}.arrived`,
  });
  const Icon = field.value ? Check : X;
  return (
    <button
      type="button"
      aria-pressed={field.value}
      aria-label={t(field.value ? K.arrived : K.notArrived)}
      disabled={disabled}
      onClick={() => field.onChange(!field.value)}
      data-testid={testId}
      className={cn(
        'flex size-8 items-center justify-center rounded-md border transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50',
        field.value
          ? cn(TONE_CLASSES.sage.surface, 'border-current')
          : 'bg-muted text-muted-foreground border-transparent',
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </button>
  );
}

/**
 * An unexpected line's figure on a phone, where the table drops its header
 * row: the column's name before it, as the header reads (10.5px uppercase).
 * The control carries the same name as its accessible name.
 */
function PhoneCaption({ label, children }: { label: string; children: ReactNode }) {
  if (useViewportTier() !== 'phone') return children;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span
        aria-hidden="true"
        className="text-tiny text-muted-foreground font-semibold tracking-[0.04em] uppercase"
      >
        {label}
      </span>
      {children}
    </span>
  );
}

/** What the columns read beside the form. */
interface ColumnsContext {
  form: UseFormReturn<ReceiveFormValues>;
  readOnly: boolean;
  order: PurchaseOrderRow;
  openChild?: OpenMedicalChild;
  /** An unexpected line is in the table: the Rate and GST columns join it. */
  priced: boolean;
}

type LineColumn = ItemsColumn<ReceiveFormValues, 'lines'>;

/**
 * The columns' tracks. Beside Rate and GST the others give up width, so the medicine's name keeps
 * its room in the 840px drawer.
 */
const TRACKS = {
  plain: { arrived: '64px', count: '56px', mrp: '90px', batch: '120px', expiry: '90px' },
  priced: { arrived: '56px', count: '48px', mrp: '76px', batch: '84px', expiry: '62px' },
} as const;

/**
 * The GST column: an unexpected line picks its rate as the purchase order's rows do, an ordered one
 * reads the order's — "18%" inside the rate, "18% extra" on top of it, each line by its own. A new
 * rate keeps the pack's cost while the line's price is still the one filled in.
 */
function useGstColumn(
  form: UseFormReturn<ReceiveFormValues>,
  order: PurchaseOrderRow,
  locked: (row: LineContext) => boolean,
): LineColumn {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const isAllInside = order.lines.every((line) => line.gstInclusive);
  const words = (value: string | number, inside: boolean) =>
    t(inside ? F.gstRate : MEDICAL_DRAWER_KEYS.orderView.gstOnTopRate, { value });
  const optionsOf = (inside: boolean) =>
    GST_PERCENT_VALUES.map((value) => ({
      key: String(value),
      label: words(value, inside),
      // No dot: the cell has room for "18% extra" only without one
      leading: { kind: 'none' as const },
    }));
  return {
    id: 'gst',
    header: t(F.gst),
    track: isAllInside ? '88px' : '108px',
    cell: (row) => (
      <PhoneCaption label={row.label}>
        {row.row.unexpected ? (
          <ItemsPickerCell<ReceiveFormValues>
            {...row.bind('gst')}
            options={optionsOf(row.row.gstInclusive)}
            placeholder={t(F.gst)}
            disabled={locked(row)}
            onPick={(option) => {
              if (!option) return;
              const line = `lines.${row.index}` as const;
              const refitted = lineAtGst(row.row, option.key, row.row.gstInclusive);
              form.setValue(`${line}.rate`, refitted.rate, { shouldDirty: true });
              form.setValue(`${line}.suggested`, refitted.suggested);
            }}
          />
        ) : (
          <ItemsReadCell>
            <span data-testid={`${row.testId}-ordered`}>
              {words(row.row.gst, row.row.gstInclusive)}
            </span>
          </ItemsReadCell>
        )}
      </PhoneCaption>
    ),
  };
}

/**
 * Arrived · Medicine · Qty · Free · Batch · Expiry (`medical.md:271–275`;
 * H:5388). An ordered line reads its medicine, counts and rate from the
 * order; an unexpected line picks its medicine (the purchase order's picker,
 * "New medicine" included) and types its counts, rate and GST — the Rate and
 * GST columns show while one is in the table, read-only on the ordered lines.
 */
function useColumns({
  form,
  readOnly,
  order,
  openChild,
  priced,
}: ColumnsContext): LineColumn[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const gstInclusive = orderGstInclusive(order);
  const options = useMedicineOptions(
    order.supplier.id,
    order.supplier.name,
    gstInclusive,
  );
  const tracks = priced ? TRACKS.priced : TRACKS.plain;
  // A line that did not come takes no batch, expiry or figures.
  const locked = (row: LineContext) => readOnly || !row.row.arrived;
  // An unexpected line types its counts; an ordered one the packs that came, the ordered ones
  // until changed and never more (feat-short-delivery D3).
  const count = (key: 'qty' | 'free') => (row: LineContext) => {
    const came = key === 'qty' ? 'received' : 'receivedFree';
    return (
      <PhoneCaption label={row.label}>
        <ItemsNumberCell
          {...row.bind(row.row.unexpected ? key : came)}
          max={row.row.unexpected ? ITEMS_QTY_MAX : row.row[key]}
          maxLength={4}
          readOnly={locked(row)}
          className="max-md:w-14"
        />
      </PhoneCaption>
    );
  };
  const gst = useGstColumn(form, order, locked);
  const rate: LineColumn = {
    id: 'rate',
    header: t(F.rate),
    track: '76px',
    align: 'end',
    cell: (row) =>
      row.row.unexpected ? (
        <PhoneCaption label={row.label}>
          <ItemsNumberCell
            {...row.bind('rate')}
            money
            // Typed is no longer filled in, also when it is the same number
            onTyped={() => form.setValue(`lines.${row.index}.suggested`, null)}
            placeholder={t(F.rate)}
            readOnly={locked(row)}
            className="max-md:w-24"
          />
        </PhoneCaption>
      ) : (
        <ItemsReadCell>{formatPaise(row.row.rate)}</ItemsReadCell>
      ),
  };
  return [
    {
      id: 'arrived',
      header: t(K.arrived),
      track: tracks.arrived,
      cell: (row) => (
        <ArrivedCell
          form={form}
          index={row.index}
          disabled={!row.editable}
          testId={row.testId}
        />
      ),
    },
    {
      id: 'medicine',
      header: t(K.medicine),
      track: 'minmax(0,2fr)',
      cell: (row) =>
        row.row.unexpected ? (
          <OrderMedicineCell<ReceiveFormValues>
            binding={row.bind('medicineId')}
            options={options}
            supplierId={order.supplier.id}
            gstInclusive={gstInclusive}
            openChild={openChild}
            disabled={locked(row)}
            onMedicine={(medicine) => {
              const line = `lines.${row.index}` as const;
              const picked = pickedMedicineOf(medicine, form.getValues());
              form.setValue(`${line}.medicineId`, picked.medicineId, {
                shouldDirty: true,
              });
              form.setValue(`${line}.name`, picked.name);
              form.setValue(`${line}.rate`, picked.rate, { shouldDirty: true });
              form.setValue(`${line}.mrp`, picked.mrp, { shouldDirty: true });
              form.setValue(`${line}.gst`, picked.gst, { shouldDirty: true });
              form.setValue(`${line}.gstInclusive`, picked.gstInclusive);
              form.setValue(`${line}.suggested`, picked.suggested);
            }}
          />
        ) : (
          <div className="flex min-w-0 flex-col">
            <ItemsReadCell strong>{row.row.name}</ItemsReadCell>
            <span
              className="text-caption text-muted-foreground tabular-nums"
              data-testid={`${row.testId}-ordered`}
            >
              {row.row.free > 0
                ? t(K.orderedWithFree, { qty: row.row.qty, free: row.row.free })
                : t(K.ordered, { qty: row.row.qty })}
            </span>
          </div>
        ),
    },
    {
      id: 'qty',
      header: t(K.qty),
      track: tracks.count,
      align: 'end',
      cell: count('qty'),
    },
    {
      id: 'free',
      header: t(K.free),
      track: tracks.count,
      align: 'end',
      cell: count('free'),
    },
    ...(priced ? [rate, gst] : []),
    {
      // The MRP printed on the packs — the batch they go into takes it (D8)
      id: 'mrp',
      header: t(K.mrp),
      track: tracks.mrp,
      align: 'end',
      cell: (row) => (
        <ItemsNumberCell
          {...row.bind('mrp')}
          money
          placeholder={t(K.mrp)}
          readOnly={locked(row)}
        />
      ),
    },
    {
      id: 'batch',
      header: t(K.batch),
      track: tracks.batch,
      cell: (row) => (
        <ItemsTextCell
          {...row.bind('batchNo')}
          placeholder={t(K.batch)}
          maxLength={BATCH_MAX}
          readOnly={locked(row)}
        />
      ),
    },
    {
      id: 'expiry',
      header: t(K.expiry),
      track: tracks.expiry,
      cell: (row) => (
        <ExpiryCell
          {...row.bind('expiry')}
          placeholder={t(K.expiryPlaceholder)}
          readOnly={locked(row)}
        />
      ),
    },
  ];
}

/**
 * Mark received — something must have come: nothing ticked says "Tick what
 * arrived", ticks with no pack at all "Enter how many packs came". Then each
 * arrived line's expiry: an empty one is red with "Enter the expiry", one that
 * is no month with "Enter the expiry as MM/YY"
 * (AMBER: the prototype invents "12/27"); then an unexpected line's count
 * ("Enter a quantity"; at most 9999 packs, free ones included) and rate ("Enter
 * the rate for Epriva Tab", as the purchase order asks). An expiry month already
 * past asks "Is this right?" before anything is sent. An order changed since it was
 * read is refused, and the toast offers "Reload".
 */
function useReceiveSave(
  { form, order, reload, noteRefusal }: ReturnType<typeof useReceiveForm>,
  onClose: () => void,
) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const { ask, question } = usePastExpiryQuestion();
  const receive = useReceivePurchaseOrder({
    oneRecord: true,
    notifyOnError: false,
    successMessage: t(K.saved),
  });
  const drawerSave = useDrawerSave<ReceiveFormValues, PurchaseOrderRow>({
    form,
    fieldOrder: ['lines'],
    toastId: TOAST_ID,
    check: (current) => {
      form.clearErrors('lines');
      const nothing = nothingArrived(current.lines);
      if (nothing === 'unticked') return { fields: [], message: t(K.tickArrived) };
      const expiry = expiryProblems(current.lines);
      const unexpected = unexpectedProblems(current.lines);
      const expiryMessage = (problem: string) =>
        problem === 'missing'
          ? t(K.enterExpiry)
          : t(MEDICAL_DRAWER_KEYS.medicine.batches.expiryInvalid);
      const flag = (
        field: 'expiry' | 'qty' | 'rate' | 'received',
        index: number,
        message: string,
      ) => form.setError(`lines.${index}.${field}`, { type: 'client', message });
      if (nothing === 'noPacks') {
        const message = t(K.enterCame);
        for (const index of emptyLines(current.lines)) flag('received', index, message);
        return { fields: [], message };
      }
      const over = overOrderedLines(current.lines);
      for (const index of over) flag('received', index, t(K.overOrdered));
      if (over.length) return { fields: [], message: t(K.overOrdered) };
      for (const { index, problem } of expiry)
        flag('expiry', index, expiryMessage(problem));
      for (const index of unexpected.qty) flag('qty', index, t(K.enterQuantity));
      for (const index of unexpected.packs)
        flag('qty', index, t(F.tooManyPacks, { max: BATCH_PACKS_MAX }));
      for (const index of unexpected.rate) flag('rate', index, t(F.enterRate));
      const namesOf = (indexes: readonly number[]) =>
        indexes.map((index) => {
          const line = current.lines[index];
          return line ? receiveLineName(line) : undefined;
        });
      const [first] = expiry;
      if (first) return { fields: [], message: expiryMessage(first.problem) };
      if (unexpected.qty.length) return { fields: [], message: t(K.enterQuantity) };
      if (unexpected.packs.length) {
        return { fields: [], message: packsMessage(namesOf(unexpected.packs), t) };
      }
      if (unexpected.rate.length) {
        return { fields: [], message: rateMessage(namesOf(unexpected.rate), t) };
      }
      return null;
    },
    ask: (current, go) => ask(pastExpiryLines(current.lines), go),
    // One section: every field is in view.
    onField: () => undefined,
    onStale: reload,
    write: async () => {
      try {
        return await receive.mutateAsync({
          id: order.id,
          input: receiveInputOf(form.getValues(), order.updatedAt),
        });
      } catch (error) {
        noteRefusal(error);
        throw error;
      }
    },
    onDone: () => onClose(),
  });
  return { ...drawerSave, question };
}

/** One opening of the drawer on an Ordered order: it keeps the order it opened on until "Reload". */
function ReceiveSession({
  open,
  onClose,
  order: opened,
  openChild,
  testId,
}: Omit<ReceiveGoodsDrawerProps, 'order' | 'testId'> & {
  order: PurchaseOrderRow;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const { readOnly } = useMedicalDrawerAccess(true);
  const session = useReceiveForm(opened, TOAST_ID);
  const { form, order } = session;
  const lines = useWatch({ control: form.control, name: 'lines' });
  const { isDirty } = useFormState({ control: form.control });
  const { saveState, save, question } = useReceiveSave(session, onClose);
  const columns = useColumns({
    form,
    readOnly,
    order,
    openChild,
    priced: lines.some((line) => line.unexpected),
  });
  const total = formatPaise(receiveTotal(lines));
  // The supplier, the lines and their bill, which follow the unexpected ones (H:5394).
  const badges: DrawerBadge[] = [
    { id: 'supplier', label: order.supplier.name, tone: 'sky' },
    {
      id: 'items',
      label: t(MEDICAL_KEYS.purchases.items, { count: receiveLineCount(lines) }),
    },
    { id: 'total', label: total },
  ];
  return (
    <>
      <RecordDrawer
        open={open}
        onClose={onClose}
        title={t(K.title)}
        tag={`#${order.seq}`}
        sub={t(K.sub, { supplier: isolateText(order.supplier.name) })}
        badges={badges}
        content={CONTENT_PROFILE}
        tone={SECTION_TONES.medical}
        summary={total}
        readOnly={readOnly}
        saveLabel={t(K.save)}
        onSave={() => void save()}
        saveState={saveState}
        dirty={isDirty}
        testId={testId}
      >
        {/* One section, under its heading "Tick what arrived" (H:5388). */}
        <DrawerFieldGrid title={t(K.section)}>
          <ItemsField
            control={form.control}
            name="lines"
            label={t(K.section)}
            columns={columns}
            newRow={() => emptyUnexpectedLine(orderGstInclusive(order))}
            addLabel={t(K.addUnexpected)}
            readOnly={readOnly}
            removable={(line) => line.unexpected}
            testId={`${testId}-lines`}
          />
          <DrawerField span="full" label={t(K.note)} htmlFor={`${testId}-note-input`}>
            <DrawerTextarea
              id={`${testId}-note-input`}
              {...form.register('note')}
              rows={2}
              maxLength={ORDER_NOTE_MAX}
              placeholder={t(F.notePlaceholder)}
              autoComplete="off"
              readOnly={readOnly}
              data-testid={`${testId}-note`}
            />
          </DrawerField>
        </DrawerFieldGrid>
      </RecordDrawer>
      {question}
    </>
  );
}

/**
 * Receive goods (KICKOFF §6.7 Drawers; `medical.md:269–279`; H:5387–5392) on
 * an Ordered order, 840px: under the header the supplier, the lines and their
 * bill as chips (H:5394), then one section — "Tick what arrived": each line
 * Arrived ✓ (by default) or ✗, its medicine, qty and free units, and the batch
 * and expiry it came with. "+ Add unexpected item" adds a line for what came
 * but was not ordered — its medicine, counts, rate, GST, batch and expiry; × drops
 * it (the prototype's button adds nothing, H:5388). "Mark received" adds every
 * arrived line to stock — qty + free into its batch ("NEW-430" when none is
 * typed) — and the order becomes a bill to pay, the unexpected lines on it
 * (sent without an id, MD26; a typed medicine is added by the server):
 * "Goods received · stock and free quantity added". The summary is that bill.
 * An order a colleague changed meanwhile is refused with "Reload", which shows
 * the new items and keeps what was typed ({@link useReceiveForm}).
 */
export function ReceiveGoodsDrawer({ testId: id, ...props }: ReceiveGoodsDrawerProps) {
  const { session } = useDrawerSession(props.open);
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const testId = id ?? MEDICAL_DRAWER_TEST_IDS.receive;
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
  return (
    <ReceiveSession
      key={`${session}-${props.order.id}`}
      {...props}
      order={props.order}
      testId={testId}
    />
  );
}
