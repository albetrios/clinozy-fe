import type { UseQueryResult } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useId, useState } from 'react';
import { useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { BATCH_PACKS_MAX } from '@/shared/api/app/medicines-contracts.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import { DrawerStepBody } from '@/shared/components/DrawerField/index.ts';
import type { DrawerStep } from '@/shared/components/DrawerSteps/index.ts';
import {
  RecordDrawer,
  RecordDrawerPending,
} from '@/shared/components/RecordDrawer/index.ts';
import {
  hasFailed,
  type LoadFailure,
  loadFailureOf,
} from '@/shared/errors/load-failure.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import {
  type EditingRecordRead,
  useEditingRecord,
} from '@/shared/hooks/useEditingRecord/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { useMedicineCatalogue } from '@/shared/hooks/useMedicines/index.ts';
import { useOpenedOnce } from '@/shared/hooks/useOpenedOnce/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  MedicalFlowConfirm,
  type MedicalFlowTarget,
} from '../../../shared/components/MedicalFlowConfirm/index.ts';
import {
  useCreatePurchaseOrder,
  useUpdatePurchaseOrder,
} from '../../../shared/hooks/useMedicalFlows/index.ts';
import { useSupplierCatalogue } from '../../../shared/hooks/useMedicalLists/index.ts';
import {
  type MedicalPickers,
  useMedicalPickers,
} from '../../../shared/hooks/useMedicalPickers/index.ts';
import type { OpenMedicalChild } from '../../../shared/hooks/useMedicalStack/index.ts';
import { fetchPurchaseOrder, medicalQueryKeys } from '../../../shared/medical-api.ts';
import type { PurchaseOrderRow } from '../../../shared/medical-contracts.ts';
import { useMedicalDrawerAccess } from '../../../shared/medical-drawer-form.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';
import { packsMessage, rateMessage } from './order-medicine.ts';
import {
  linesMissingRate,
  linesOverPacks,
  newOrderForm,
  ORDER_LINES_MAX,
  orderFormOf,
  orderInputOf,
  type OrderLinesProblem,
  orderLinesProblem,
  orderMoney,
  orderServerFields,
  pickedLines,
  type PurchaseOrderFormValues,
  reorderLines,
  reorderSupplier,
  typedMedicineName,
  withReorderLines,
} from './purchase-order-form.ts';
import {
  ItemsFields,
  OrderFields,
  type OrderFieldsProps,
} from './PurchaseOrderFields.tsx';

const K = MEDICAL_DRAWER_KEYS.purchaseOrder;

/** Item rows: 840px (`medical.md:334`). */
const CONTENT_PROFILE = { fieldCount: 7, hasItems: true } as const;

/** A new order's prefill: `?supplier=` and "Reorder low stock"'s `?reorder=low` (`S:57`). */
export interface PurchaseOrderPrefill {
  supplierId?: string;
  reorder?: 'low';
}

/** What every use of the drawer passes. */
interface PurchaseOrderDrawerBaseProps {
  open: boolean;
  /** Every exit once the dirty guard lets it through — and after a save or a cancel. */
  onClose: () => void;
  /** Opens a supplier or medicine on top for "New supplier / medicine · “q”". */
  openChild?: OpenMedicalChild;
  testId?: string;
}

/** Props of {@link PurchaseOrderDrawer}: New purchase order, or an Ordered one to edit. */
export type PurchaseOrderDrawerProps = PurchaseOrderDrawerBaseProps &
  (
    | { mode: 'create'; prefill?: PurchaseOrderPrefill }
    | {
        mode: 'edit';
        order: PurchaseOrderRow | undefined;
        /** Why the record could not be read, shown in the skeleton's place. */
        failure?: LoadFailure | null;
      }
  );

/** The step that holds a field the save stopped on. */
const stepOfField = (field: string) =>
  field.startsWith('lines') || field.startsWith('items') ? 'items' : 'order';

/** What each lines problem says on the Items step's head; the save's toast for an empty or full order. */
function linesProblemMessage(problem: OrderLinesProblem, t: TFunction): string {
  if (problem === 'empty') return t(K.fields.addLine);
  if (problem === 'tooMany') return t(K.fields.tooManyLines, { max: ORDER_LINES_MAX });
  if (problem === 'packs') return t(K.fields.tooManyPacks, { max: BATCH_PACKS_MAX });
  return t(K.fields.enterRate);
}

/** The step cards: Order → Items (`medical.md:434`). */
function useSteps(
  body: OrderFieldsProps,
  values: PurchaseOrderFormValues,
  supplierName: string | undefined,
): DrawerStep[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const picked = pickedLines(values.lines);
  // A received order is read-only: its lines answer to nothing more.
  const linesProblem = body.readOnly ? null : orderLinesProblem(values.lines);
  const billNo = values.billNo.trim();
  return [
    {
      id: 'order',
      title: t(K.steps.order),
      peek: [
        { kind: 'value', label: t(K.fields.supplier), value: supplierName ?? '' },
        { kind: 'value', label: t(K.fields.billNo), value: billNo },
      ],
      missing: values.supplierId ? [] : [t(K.fields.supplier)],
      content: (
        <DrawerStepBody readOnly={body.readOnly}>
          <OrderFields {...body} />
        </DrawerStepBody>
      ),
    },
    {
      id: 'items',
      title: t(K.steps.items),
      peek: [
        {
          kind: 'value',
          label: t(K.fields.items),
          value:
            picked.length > 0
              ? t(K.fields.peek, {
                  count: picked.length,
                  amount: formatPaise(
                    orderMoney(values.lines, values.gstInclusive).amount,
                  ),
                })
              : undefined,
        },
      ],
      problems: linesProblem ? [linesProblemMessage(linesProblem, t)] : [],
      content: <ItemsFields {...body} />,
    },
  ];
}

/**
 * The order read again past the cache — a save refused as stale (`409 record_changed`, the
 * toast's "Reload") starts the form over on what was saved. The key is the one the page reads
 * the drawer's record under, so the page has the fresh copy too — and shows the order's
 * view instead when it was received meanwhile.
 */
const readPurchaseOrder = (
  order: PurchaseOrderRow,
  organizationId: string | null,
): EditingRecordRead<PurchaseOrderRow> => ({
  queryKey: medicalQueryKeys.purchaseOrder(organizationId, order.id),
  queryFn: () => fetchPurchaseOrder(order.id),
});

/**
 * The order's save — past the Order step's "Pick a supplier", which the drawer
 * asks first: {@link orderLinesProblem}, the rule the Items step's head reads
 * too — one medicine at least, at most 50, at most 9999 packs of each (free ones
 * included), and every picked line's rate, each
 * cell red with "Enter the purchase rate" and the toast naming the medicine
 * (validated before submit, §7.3); "Purchase order saved". A save over someone else's offers
 * "Reload": `record` is the order it saves against, read again.
 */
function useOrderSave({
  form,
  order,
  setOpenStep,
  onClose,
}: {
  form: UseFormReturn<PurchaseOrderFormValues>;
  order: PurchaseOrderRow | null;
  setOpenStep: (step: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const medicines = useMedicineCatalogue().data ?? [];
  const { record, reload } = useEditingRecord({
    record: order,
    form,
    formOf: orderFormOf,
    read: readPurchaseOrder,
  });
  const create = useCreatePurchaseOrder({
    oneRecord: true,
    notifyOnError: false,
    successMessage: t(K.saved),
  });
  const update = useUpdatePurchaseOrder({
    notifyOnError: false,
    successMessage: t(K.saved),
  });
  const drawerSave = useDrawerSave<PurchaseOrderFormValues, PurchaseOrderRow>({
    form,
    fieldOrder: ['supplierId', 'billNo', 'date', 'lines'],
    serverFields: orderServerFields(form.getValues('lines')),
    toastId: 'purchase-order-save-failed',
    onStale: record ? () => void reload() : undefined,
    check: (current) => {
      form.clearErrors('lines');
      const problem = orderLinesProblem(current.lines);
      if (problem === null) return null;
      setOpenStep('items');
      if (problem === 'empty' || problem === 'tooMany') {
        return { fields: ['lines'], message: linesProblemMessage(problem, t) };
      }
      const [indexes, cell] =
        problem === 'packs'
          ? ([linesOverPacks(current.lines), 'qty'] as const)
          : ([linesMissingRate(current.lines), 'rate'] as const);
      for (const index of indexes) {
        form.setError(`lines.${index}.${cell}`, {
          type: 'client',
          message: linesProblemMessage(problem, t),
        });
      }
      const names = indexes.map((index) => {
        const medicineId = current.lines[index]?.medicineId ?? null;
        return (
          medicines.find((row) => row.id === medicineId)?.name ??
          typedMedicineName(medicineId) ??
          undefined
        );
      });
      const say = problem === 'packs' ? packsMessage : rateMessage;
      return { fields: [], message: say(names, t) };
    },
    onField: (field) => setOpenStep(stepOfField(field)),
    write: () => {
      const input = orderInputOf(form.getValues());
      return record ? update.mutateAsync({ record, input }) : create.mutateAsync(input);
    },
    onDone: () => onClose(),
  });
  return { ...drawerSave, record };
}

/** What a session opens with: the saved order, or a new one — reordered when asked. */
function useInitialForm(
  order: PurchaseOrderRow | null,
  prefill: PurchaseOrderPrefill | undefined,
): PurchaseOrderFormValues {
  const medicines = useMedicineCatalogue().data ?? [];
  const suppliers = useSupplierCatalogue().data ?? [];
  if (order) return orderFormOf(order);
  if (prefill?.reorder === 'low') {
    const supplierId = reorderSupplier(medicines) ?? suppliers[0]?.id ?? null;
    const form = newOrderForm(supplierId);
    return { ...form, lines: reorderLines(medicines, supplierId, form.gstInclusive) };
  }
  // Prefilled with the first supplier (`medical.md:258`).
  return newOrderForm(prefill?.supplierId ?? suppliers[0]?.id ?? null);
}

/** Why the lists a new order starts from could not be read; "Try again" reads each that failed. */
function firstLoadFailure(
  reads: readonly Pick<
    UseQueryResult<unknown>,
    | 'data'
    | 'isError'
    | 'isPending'
    | 'errorUpdateCount'
    | 'error'
    | 'isFetching'
    | 'refetch'
  >[],
): LoadFailure | null {
  const failed = reads.filter((read) => read.data === undefined && hasFailed(read));
  const [first] = failed;
  if (!first) return null;
  return loadFailureOf({
    error: first.error,
    onRetry: () => {
      for (const read of failed) void read.refetch();
    },
    isRetrying: failed.some((read) => read.isFetching),
  });
}

/** One opening of the drawer: the form, its steps and its save. */
function OrderSession({
  open,
  onClose,
  order,
  prefill,
  openChild,
  pickers,
  testId,
}: PurchaseOrderDrawerBaseProps & {
  order: PurchaseOrderRow | null;
  prefill?: PurchaseOrderPrefill;
  pickers: MedicalPickers;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const { readOnly, canDelete } = useMedicalDrawerAccess(order !== null);
  const medicines = useMedicineCatalogue().data ?? [];
  const suppliers = useSupplierCatalogue().data ?? [];
  const idPrefix = `purchase-order-${useId().replace(/:/g, '')}`;
  const form = useForm<PurchaseOrderFormValues>({
    defaultValues: useInitialForm(order, prefill),
  });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  const [openStep, setOpenStep] = useState(
    prefill?.reorder === 'low' ? 'items' : 'order',
  );
  const [cancelling, setCancelling] = useState<MedicalFlowTarget | null>(null);
  const { saveState, save, record } = useOrderSave({
    form,
    order,
    setOpenStep,
    onClose,
  });

  const supplierName = suppliers.find((row) => row.id === values.supplierId)?.name;
  const steps = useSteps(
    { form, idPrefix, readOnly, pickers, openChild, testId },
    values,
    supplierName,
  );
  const total = formatPaise(orderMoney(values.lines, values.gstInclusive).amount);

  return (
    <>
      <RecordDrawer
        open={open}
        onClose={onClose}
        title={t(record ? K.title.edit : K.title.create)}
        tag={record ? `#${record.seq}` : undefined}
        sub={t(K.sub)}
        quickFill={[
          {
            id: 'reorder',
            label: t(K.quickFill.reorder),
            tone: 'butter',
            onSelect: () => {
              // Keeps what is typed; adds only the low medicines not on the order yet (bug 117).
              const { lines, allFit } = withReorderLines(
                form.getValues('lines'),
                medicines,
                form.getValues('supplierId'),
                form.getValues('gstInclusive'),
              );
              form.setValue('lines', lines, { shouldDirty: true });
              if (!allFit) notify.info(linesProblemMessage('tooMany', t));
              setOpenStep('items');
            },
          },
        ]}
        content={CONTENT_PROFILE}
        tone={SECTION_TONES.medical}
        steps={steps}
        openStep={openStep}
        onOpenStepChange={setOpenStep}
        onMissing={() => notify.warning(t(K.pickSupplier))}
        summary={total}
        readOnly={readOnly}
        saveLabel={t(record ? MEDICAL_DRAWER_KEYS.saveChanges : K.save)}
        onSave={() => void save()}
        saveState={saveState}
        deleteLabel={t(K.cancelOrder)}
        onDelete={
          record && canDelete
            ? () =>
                setCancelling({
                  kind: 'cancelOrder',
                  id: record.id,
                  seq: record.seq,
                  record: total,
                })
            : undefined
        }
        dirty={isDirty}
        testId={testId}
      />
      <MedicalFlowConfirm
        target={cancelling}
        onClose={() => setCancelling(null)}
        onDone={onClose}
      />
    </>
  );
}

/**
 * New / Edit purchase order (KICKOFF §6.7 Drawers; `medical.md:254–267`;
 * H:5387–5394) on the shared record drawer, 840px: "Order" — Supplier* (the
 * first one unless `?supplier=` names it; "Add supplier “q”" or "New supplier"
 * on top), Invoice no., Order date — then "Items": each medicine, its qty, free
 * units and purchase rate, with the amount and the total. "⚡ Reorder low
 * stock" fills every medicine at or below its reorder level up to its fill-up
 * level at the supplier's rate — with its GST, or without it once GST goes on
 * top (`?reorder=low` opens on it, at the supplier most of them buy from). An Ordered order edits here, with the red "Cancel
 * order" (Admin); received and paid orders open their view instead.
 */
export function PurchaseOrderDrawer(props: PurchaseOrderDrawerProps) {
  const { session } = useDrawerSession(props.open);
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const pickers = useMedicalPickers();
  const catalogue = useMedicineCatalogue();
  const suppliers = useSupplierCatalogue();
  const testId = props.testId ?? MEDICAL_DRAWER_TEST_IDS.purchaseOrder;
  const prefill = props.mode === 'create' ? props.prefill : undefined;
  // A new order's supplier and "Reorder low stock" wait for the lists they read.
  const reads = prefill?.reorder === 'low' ? [suppliers, catalogue] : [suppliers];
  const opened = useOpenedOnce(
    reads.every((read) => read.data !== undefined),
    session,
  );
  const waiting = props.mode === 'create' && !opened;
  if ((props.mode === 'edit' && !props.order) || waiting) {
    return (
      <RecordDrawerPending
        open={props.open}
        onClose={props.onClose}
        title={t(props.mode === 'edit' ? K.title.edit : K.title.create)}
        sub={t(K.sub)}
        recordLabel={t(MEDICAL_DRAWER_KEYS.records.purchaseOrder)}
        content={CONTENT_PROFILE}
        failure={props.mode === 'edit' ? props.failure : firstLoadFailure(reads)}
        testId={testId}
      />
    );
  }
  const order = props.mode === 'edit' ? (props.order ?? null) : null;
  return (
    <OrderSession
      key={`${session}-${order?.id ?? 'new'}`}
      open={props.open}
      onClose={props.onClose}
      openChild={props.openChild}
      order={order}
      prefill={prefill}
      pickers={pickers}
      testId={testId}
    />
  );
}
