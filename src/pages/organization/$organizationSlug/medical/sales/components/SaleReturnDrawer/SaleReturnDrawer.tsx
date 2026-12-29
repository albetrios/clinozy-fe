import { useState } from 'react';
import { Controller, useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { PAYMENT_MODE_TONES, SECTION_TONES } from '@/shared/app/app-tones.ts';
import {
  DrawerChips,
  DrawerField,
  DrawerFieldGrid,
  DrawerInfo,
  DrawerStepBody,
} from '@/shared/components/DrawerField/index.ts';
import type { DrawerStep } from '@/shared/components/DrawerSteps/index.ts';
import {
  RecordDrawer,
  RecordDrawerPending,
} from '@/shared/components/RecordDrawer/index.ts';
import { apiErrorReason, notifyError } from '@/shared/errors/errorHandler.ts';
import type { HttpError } from '@/shared/errors/HttpError.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import {
  type ItemsColumn,
  ItemsField,
  ItemsQtyCell,
  ItemsReadCell,
} from '@/shared/forms/ItemsField/index.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';
import { usePaymentAccess } from '@/shared/hooks/usePaymentAccess/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { useReturnSale } from '../../../shared/hooks/useMedicalFlows/index.ts';
import {
  REFUND_MODES,
  type RefundMode,
  SALE_RETURN_REASONS,
  type SaleReturnReason,
  type SaleRow,
} from '../../../shared/medical-contracts.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';
import {
  everythingBack,
  lineRefunds,
  linesBack,
  nothingToRefund,
  RETURN_REASON_TONES,
  returnAmount,
  saleReturnFormOf,
  type SaleReturnFormValues,
  saleReturnInputOf,
} from './sale-return-form.ts';

const K = MEDICAL_DRAWER_KEYS.saleReturn;

/** Each reason's chip label — "Doctor changed Rx" is the API's `doctor_changed` (MD21). */
const REASON_KEYS: Readonly<Record<SaleReturnReason, string>> = {
  unused: K.reasons.unused,
  reaction: K.reasons.reaction,
  doctor_changed: K.reasons.rx_changed,
  wrong_item: K.reasons.wrong_item,
  damaged: K.reasons.damaged,
};

/** The lines table: 840px, as every drawer holding item rows (H:3850). */
const CONTENT_PROFILE = { fieldCount: 3, hasItems: true } as const;

/** Props of {@link SaleReturnDrawer}. */
export interface SaleReturnDrawerProps {
  open: boolean;
  /** Every exit, and after the return is saved. */
  onClose: () => void;
  /** The sale once read; the drawer shimmers until then. */
  sale: SaleRow | undefined;
  /** Why it could not be read, shown in the skeleton's place. */
  failure?: LoadFailure | null;
  testId?: string;
}

/** What the steps' bodies read. */
interface BodyProps {
  form: UseFormReturn<SaleReturnFormValues>;
  readOnly: boolean;
  testId: string;
}

/** Medicine · Batch · Sold · Return · Refund (H:5411). */
function useLineColumns({
  form,
  readOnly,
}: Pick<BodyProps, 'form' | 'readOnly'>): ItemsColumn<SaleReturnFormValues, 'lines'>[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const refunds = lineRefunds(useFormValues(form));
  return [
    {
      id: 'medicine',
      header: t(K.medicine),
      track: 'minmax(0,2fr)',
      cell: ({ row }) => <ItemsReadCell strong>{row.name}</ItemsReadCell>,
    },
    {
      id: 'batch',
      header: t(K.batch),
      track: '110px',
      cell: ({ row }) => (
        <ItemsReadCell>
          <span dir="ltr">{row.batchNo ?? '—'}</span>
        </ItemsReadCell>
      ),
    },
    {
      id: 'sold',
      header: t(K.sold),
      track: '64px',
      align: 'end',
      cell: ({ row }) => <ItemsReadCell>{String(row.sold)}</ItemsReadCell>,
    },
    {
      id: 'return',
      header: t(K.return),
      track: '96px',
      align: 'end',
      cell: (row) => (
        <ItemsQtyCell
          {...row.bind('qty')}
          min={0}
          max={row.row.sold}
          readOnly={readOnly}
        />
      ),
    },
    {
      id: 'refund',
      header: t(K.refund),
      track: '100px',
      align: 'end',
      cell: ({ index }) => (
        <ItemsReadCell strong>{formatPaise(refunds[index] ?? 0)}</ItemsReadCell>
      ),
    },
  ];
}

/** WHAT IS COMING BACK: the sold lines, each with how many return (`medical.md:288`). */
function LinesStep(props: BodyProps) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  return (
    <ItemsField
      control={props.form.control}
      name="lines"
      label={t(K.steps.back)}
      columns={useLineColumns(props)}
      readOnly={props.readOnly}
      removable={false}
      testId={`${props.testId}-lines`}
    />
  );
}

/**
 * REASON & REFUND: Reason (default Unused) · Refund by (default Cash) — Cash ·
 * UPI · Card, or Store credit: the money stays as the customer's credit (MD33)
 * (`medical.md:289–290`). With only free packs coming back there is no money to
 * give, so no way to give it either.
 */
function ReasonStep({ form, readOnly, testId }: BodyProps) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const free = nothingToRefund(useFormValues(form));
  return (
    <DrawerStepBody readOnly={readOnly}>
      <DrawerFieldGrid>
        <DrawerField span="full" label={t(K.reason)}>
          <Controller
            control={form.control}
            name="reason"
            render={({ field }) => (
              <DrawerChips
                label={t(K.reason)}
                options={SALE_RETURN_REASONS.map((reason) => ({
                  value: reason,
                  label: t(REASON_KEYS[reason]),
                  tone: RETURN_REASON_TONES[reason],
                }))}
                value={field.value}
                onChange={(value) => {
                  if (value) field.onChange(value);
                }}
                disabled={readOnly}
                testId={`${testId}-reason`}
              />
            )}
          />
        </DrawerField>
        <DrawerField span="full" label={t(K.refundBy)}>
          {free ? (
            <DrawerInfo testId={`${testId}-nothing-to-refund`}>
              {t(K.nothingToRefund)}
            </DrawerInfo>
          ) : (
            <Controller
              control={form.control}
              name="mode"
              render={({ field }) => (
                <DrawerChips
                  label={t(K.refundBy)}
                  options={REFUND_MODES.map((mode) => ({
                    value: mode,
                    label:
                      mode === 'credit'
                        ? t(K.storeCredit)
                        : tApp(APP_KEYS.paymentModes[mode]),
                    tone: PAYMENT_MODE_TONES[mode],
                  }))}
                  value={field.value}
                  onChange={(value) => {
                    if (value) field.onChange(value);
                  }}
                  disabled={readOnly}
                  testId={`${testId}-mode`}
                />
              )}
            />
          )}
        </DrawerField>
      </DrawerFieldGrid>
    </DrawerStepBody>
  );
}

/** The two step cards, and what each collapsed one summarises. */
function useSteps(body: BodyProps, values: SaleReturnFormValues): DrawerStep[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const formatPaise = usePaiseFormat();
  const back = linesBack(values.lines);
  const free = nothingToRefund(values);
  let refund: string | undefined;
  if (free) refund = t(K.nothingToRefund);
  else if (back.length > 0) refund = formatPaise(returnAmount(values));
  const modeLabel =
    values.mode === 'credit'
      ? t(K.storeCredit)
      : tApp(APP_KEYS.paymentModes[values.mode]);
  return [
    {
      id: 'back',
      title: t(K.steps.back),
      peek: [
        {
          kind: 'items',
          label: t(K.medicine),
          names: back.map((line) => `${line.name} × ${line.qty}`),
        },
        {
          kind: 'value',
          label: t(K.refund),
          value: refund,
        },
      ],
      content: <LinesStep {...body} />,
    },
    {
      id: 'reason',
      title: t(K.steps.reason),
      peek: [
        {
          kind: 'value',
          label: t(K.reason),
          value: t(REASON_KEYS[values.reason]),
          tone: RETURN_REASON_TONES[values.reason],
        },
        {
          kind: 'value',
          label: t(K.refundBy),
          value: free ? t(K.nothingToRefund) : modeLabel,
          tone: free ? undefined : PAYMENT_MODE_TONES[values.mode],
        },
      ],
      content: <ReasonStep {...body} />,
    },
  ];
}

/** The newest return on the sale the server answered — the one just written. */
function newestReturn(sale: SaleRow) {
  return sale.returns.reduce<SaleRow['returns'][number] | undefined>(
    (newest, entry) => (!newest || entry.at > newest.at ? entry : newest),
    undefined,
  );
}

/**
 * The toast a saved return raises, from the return as the server wrote it: refunded, or kept
 * as store credit (MD33), or — only free packs back — with no word of money; its packs back
 * in their batch, or written off.
 */
function savedMessage(
  sale: SaleRow,
  t: ReturnType<typeof useTranslation>['t'],
  formatRupees: (rupees: number) => string,
): string {
  const written = newestReturn(sale);
  if (!written) return t(K.refunded, { amount: formatRupees(sale.returned) });
  const restocked = written.items.some((item) => item.restocked);
  if (written.amount === 0) {
    return t(restocked ? K.returnedFree : K.returnedFreeWrittenOff);
  }
  const amount = formatRupees(written.amount);
  if (written.refundMode === 'credit') {
    return t(restocked ? K.credited : K.creditedWrittenOff, { amount });
  }
  return t(restocked ? K.refunded : K.refundedWrittenOff, { amount });
}

/** The Save's words: "Refund ₹550", "Keep ₹550 as store credit" or "Take back · nothing to refund". */
const saveKey = (mode: RefundMode, free: boolean) => {
  if (free) return K.saveFree;
  return mode === 'credit' ? K.saveCredit : K.save;
};

/** One opening of the drawer on a read sale. */
function ReturnSession({
  open,
  onClose,
  sale,
  testId,
}: Omit<SaleReturnDrawerProps, 'sale' | 'testId'> & { sale: SaleRow; testId: string }) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const formatRupees = useRupeeFormat();
  const payments = usePaymentAccess();
  // Money given back is `payment:delete`'s (MD23): without it the drawer reads only.
  const readOnly = payments.resolved && !payments.canDelete;
  const form = useForm<SaleReturnFormValues>({ defaultValues: saleReturnFormOf(sale) });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  const [openStep, setOpenStep] = useState('back');
  const returnSale = useReturnSale({
    oneRecord: true,
    notifyOnError: false,
    successMessage: (result) => savedMessage(result, t, formatRupees),
  });

  const onConflict = (error: HttpError) => {
    // A sale owing anything takes no return (MD24): collect first.
    if (apiErrorReason(error) === 'sale_not_paid') notify.error(t(K.notPaid));
    else notifyError(error);
  };

  const { saveState, save } = useDrawerSave<SaleReturnFormValues, SaleRow>({
    form,
    fieldOrder: ['lines', 'reason', 'mode'],
    toastId: 'sale-return-save-failed',
    onConflict,
    check: (current) => {
      if (linesBack(current.lines).length > 0) return null;
      setOpenStep('back');
      return { fields: [], message: t(K.nothing) };
    },
    onField: (field) => setOpenStep(field.startsWith('lines') ? 'back' : 'reason'),
    write: () =>
      returnSale.mutateAsync({
        saleId: sale.id,
        input: saleReturnInputOf(form.getValues()),
      }),
    onDone: () => onClose(),
  });

  const free = nothingToRefund(values);
  const amount = free ? t(K.nothingToRefund) : formatPaise(returnAmount(values));
  const customer = sale.customer?.name ?? t(MEDICAL_DRAWER_KEYS.sale.walkIn);
  return (
    <RecordDrawer
      open={open}
      onClose={onClose}
      title={t(K.title)}
      tag={`#${sale.seq}`}
      sub={t(K.sub, { customer: isolateText(customer) })}
      quickFill={[
        {
          id: 'everything',
          label: t(K.quickFill),
          tone: 'lav',
          onSelect: () => {
            form.setValue('lines', everythingBack(form.getValues('lines')), {
              shouldDirty: true,
            });
            setOpenStep('back');
          },
        },
      ]}
      content={CONTENT_PROFILE}
      tone={SECTION_TONES.medical}
      steps={useSteps({ form, readOnly, testId }, values)}
      openStep={openStep}
      onOpenStepChange={setOpenStep}
      summary={t(K.summary, { reason: t(REASON_KEYS[values.reason]), amount })}
      readOnly={readOnly}
      saveLabel={t(saveKey(values.mode, free), { amount })}
      onSave={() => void save()}
      saveState={saveState}
      dirty={isDirty}
      testId={testId}
    />
  );
}

/**
 * Return from patient (KICKOFF §6.7 Drawers; `medical.md:283–295`; H:5409–5413),
 * 840px in two steps: "What is coming back" — each sold line with what is
 * still out and how many return, its refund beside it — then "Reason &
 * refund": Unused · Reaction · Doctor changed Rx · Wrong item · Damaged, paid
 * back by Cash · UPI · Card or kept as Store credit (MD33). "⚡ Return
 * everything" fills every line. "Refund ₹550" writes the return
 * (`POST /app/medical-sales/:id/returns`): stock back into its batch —
 * written off for a reaction or damage — a credit note and the refund on the
 * ledger, or the customer's credit. Only a sale paid in full takes a return
 * (MD24 — `409 sale_not_paid`: collect first), and only a member who gives
 * money back (`payment:delete`, MD23); anyone else reads it only. Nothing
 * coming back: "Enter what is being returned".
 */
export function SaleReturnDrawer({ testId: id, ...props }: SaleReturnDrawerProps) {
  const { session } = useDrawerSession(props.open);
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const testId = id ?? MEDICAL_DRAWER_TEST_IDS.saleReturn;
  if (!props.sale) {
    return (
      <RecordDrawerPending
        open={props.open}
        onClose={props.onClose}
        title={t(K.title)}
        recordLabel={t(MEDICAL_DRAWER_KEYS.records.sale)}
        content={CONTENT_PROFILE}
        failure={props.failure}
        testId={testId}
      />
    );
  }
  return (
    <ReturnSession
      key={`${session}-${props.sale.id}`}
      {...props}
      sale={props.sale}
      testId={testId}
    />
  );
}
