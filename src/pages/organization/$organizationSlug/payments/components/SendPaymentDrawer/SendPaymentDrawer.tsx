import { useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { type ReactNode, useId, useState } from 'react';
import { useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { displayId } from '@/shared/api/app/app-display-id.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { fetchPayment, paymentQueryKeys } from '@/shared/api/app/payments-api.ts';
import {
  ledgerDayOf,
  type LedgerRow,
  type OpenSupplierBill,
  supplierBillKey,
} from '@/shared/api/app/payments-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { defaultBranchId } from '@/shared/app/app-branch.ts';
import {
  EXPENSE_CATEGORY_TONES,
  PAYMENT_MODE_TONES,
  SECTION_TONES,
} from '@/shared/app/app-tones.ts';
import {
  DrawerStepBody,
  type PickedFile,
} from '@/shared/components/DrawerField/index.ts';
import type { DrawerStep } from '@/shared/components/DrawerSteps/index.ts';
import { PaymentDeleteConfirm } from '@/shared/components/PaymentDeleteConfirm/index.ts';
import type { QuickFillItem } from '@/shared/components/QuickFillRow/index.ts';
import {
  type DrawerBadge,
  RecordDrawer,
  RecordDrawerPending,
} from '@/shared/components/RecordDrawer/index.ts';
import { apiErrorReason, notifyError } from '@/shared/errors/errorHandler.ts';
import type { HttpError } from '@/shared/errors/HttpError.ts';
import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import {
  resetFormInPlace,
  useEditingRecord,
} from '@/shared/hooks/useEditingRecord/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { useOpenedOnce } from '@/shared/hooks/useOpenedOnce/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';
import { usePaymentAccess } from '@/shared/hooks/usePaymentAccess/index.ts';
import {
  useOpenSupplierBills,
  usePayExpense,
  useUpdatePayment,
} from '@/shared/hooks/usePayments/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';
import { useUploadQueue } from '@/shared/hooks/useUploadQueue/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { PAYMENTS_KEYS, PAYMENTS_NS } from '../../payments.constants.ts';
import { useDayLabel } from '../../shared/hooks/useDayLabel/index.ts';
import { attachPaymentFile } from './send-attachments.ts';
import {
  amountText,
  billOf,
  emptySendForm,
  SEND_QUICK_FILLS,
  sendAmount,
  sendFormOf,
  type SendFormValues,
  sendInputOf,
  sendMissing,
  sendPatchOf,
  withBill,
} from './send-form.ts';
import { useBillLabel } from './send-wording.ts';
import { SendBillFields, SendExpenseFields, SendPaymentFields } from './SendFields.tsx';

const K = PAYMENTS_KEYS.send;

/** The drawer's root test id — the pay route's manifest names it. */
export const SEND_DRAWER_TEST_ID = 'pay-drawer';

/** Nine fields, the eight category chips and the upload among them: the everyday 680px. */
const CONTENT_PROFILE = { fieldCount: 9, hasHeavyField: true } as const;

/** The API's names the form spells differently (the 400's `errors[].field`, camel-cased). */
const SERVER_FIELDS = {
  expenseCategory: 'category',
  paidAt: 'paidOn',
  splits: 'amount',
} as const;

/** The drawer's steps, in order; "bill" only for a new payment while bills are open. */
type SendStepId = 'bill' | 'expense' | 'payment';

/** What every use of the drawer passes. */
interface SendDrawerBaseProps {
  open: boolean;
  /** Every exit, once the dirty guard has let it through — and a save. */
  onClose: () => void;
}

/** Send payment over the ledger (`/payments/pay`, `S:86`). */
interface SendCreateDrawerProps extends SendDrawerBaseProps {
  mode: 'create';
  /** `?bill=<mpo_… | spur_…>` — Medical's and Clinic stock's "Pay ₹X". */
  bill?: string;
}

/** Edit payment out (`/payments/$paymentId/edit` for an expense or a bill, `S:87`). */
interface SendEditDrawerProps extends SendDrawerBaseProps {
  mode: 'edit';
  entry: LedgerRow;
  /** No Edit: the drawer only shows the entry. */
  readOnly?: boolean;
}

/** Props of {@link SendPaymentDrawer}. */
export type SendPaymentDrawerProps = SendCreateDrawerProps | SendEditDrawerProps;

/** The open supplier bills step 1 offers — or why they could not be read. */
interface SendBills {
  bills: readonly OpenSupplierBill[] | null;
  failure: LoadFailure | null;
}

/**
 * Who may save here: `payment:create` for a new payment, `payment:update` (and `payment:delete`
 * for its Delete) for an entry. A photo is filed by a change of the saved entry, a new one's
 * too, so the upload needs `payment:update`.
 */
function useDrawerAccess(props: SendPaymentDrawerProps) {
  const access = usePaymentAccess();
  const editing = props.mode === 'edit';
  const readOnly =
    (props.mode === 'edit' && props.readOnly === true) ||
    (access.resolved && !(editing ? access.canEdit : access.canCreate));
  return {
    readOnly,
    canDelete: editing && !readOnly && access.canDelete,
    canAttach: access.canEdit,
  };
}

/** The Quick fill chips of a new payment: each presets category, payee, amount and mode. */
function quickFillItems(
  form: UseFormReturn<SendFormValues>,
  t: TFunction,
  tApp: TFunction,
): QuickFillItem[] {
  return SEND_QUICK_FILLS.map((fill) => {
    const label =
      fill.id === 'consumables'
        ? tApp(APP_KEYS.expenseCategories.consumables)
        : t(K.presets[fill.id]);
    return {
      id: fill.id,
      label,
      tone: fill.tone,
      onSelect: () =>
        resetFormInPlace(
          form,
          {
            ...form.getValues(),
            bill: null,
            category: fill.values.category,
            payeeName: fill.payee ?? label,
            amount: amountText(fill.values.amount),
            mode: fill.values.mode,
          },
          { keepDefaultValues: true },
        ),
    };
  });
}

/** The Expense step's peek: the bill it pays, or the category — then Paid to and the note. */
function useExpensePeek(values: SendFormValues): DrawerStep['peek'] {
  const { t } = useTranslation(PAYMENTS_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const billLabel = useBillLabel();
  const head = values.bill
    ? { kind: 'value' as const, label: t(K.bill), value: billLabel(values.bill) }
    : {
        kind: 'value' as const,
        label: t(K.category),
        value: tApp(APP_KEYS.expenseCategories[values.category]),
        tone: EXPENSE_CATEGORY_TONES[values.category],
      };
  return [
    head,
    { kind: 'value', label: t(K.paidTo), value: values.payeeName.trim() || undefined },
    { kind: 'value', label: t(K.note), value: values.note.trim() || undefined },
  ];
}

/** The step cards: each step's heads (peek, what is missing) and its body. */
function useSteps({
  values,
  bills,
  bodies,
}: {
  values: SendFormValues;
  bills: SendBills;
  bodies: Record<SendStepId, ReactNode>;
}): DrawerStep[] {
  const { t } = useTranslation(PAYMENTS_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const formatPaise = usePaiseFormat();
  const billLabel = useBillLabel();
  const expensePeek = useExpensePeek(values);
  const dayLabel = useDayLabel();
  const missing = sendMissing(values);
  const amount = sendAmount(values);
  const billText = values.bill ? billLabel(values.bill) : t(K.otherSpend);
  const steps: DrawerStep[] = [];
  if (bills.bills || bills.failure) {
    steps.push({
      id: 'bill',
      title: t(K.steps.bill),
      peek: [{ kind: 'value', label: t(K.bill), value: billText }],
      content: bodies.bill,
    });
  }
  steps.push(
    {
      id: 'expense',
      title: t(K.steps.expense),
      missing: missing.includes('payeeName') ? [t(K.paidTo)] : [],
      peek: expensePeek,
      content: bodies.expense,
    },
    {
      id: 'payment',
      title: t(K.steps.payment),
      missing: missing.includes('amount') ? [t(K.amount)] : [],
      peek: [
        {
          kind: 'value',
          label: t(K.amount),
          value: amount > 0 ? formatPaise(amount) : undefined,
        },
        { kind: 'value', label: t(K.date), value: dayLabel(values.paidOn) },
        {
          kind: 'value',
          label: t(K.mode),
          value: tApp(APP_KEYS.paymentModes[values.mode]),
          tone: PAYMENT_MODE_TONES[values.mode],
        },
      ],
      content: bodies.payment,
    },
  );
  return steps;
}

/** The saved toast: an edit's, a bill's payment's, or a new expense's. */
function savedMessage(
  row: LedgerRow,
  editing: boolean,
  t: TFunction,
  formatRupees: (rupees: number) => string,
): string {
  const ref = displayId.payment(row.seq);
  if (editing) return t(K.saved, { ref });
  if (!row.bill) return t(K.added, { ref });
  const bill = t(row.bill.kind === 'medical_po' ? K.billRef.medical : K.billRef.stock, {
    seq: row.bill.seq,
  });
  return t(K.paidBill, { amount: formatRupees(row.amount), bill });
}

/**
 * A refusal the screen tells apart (`409`): the closed day turns the drawer view only; more than
 * the bill's due now (`more_than_due` — paid meanwhile) outlines the amount; any other says the
 * server's reason.
 */
function useConflict(
  form: UseFormReturn<SendFormValues>,
  onDayClosed: () => void,
  onStep: (step: SendStepId) => void,
) {
  const { t } = useTranslation(PAYMENTS_NS);
  return (error: HttpError) => {
    const reason = apiErrorReason(error);
    if (reason === 'day_closed') {
      onDayClosed();
      notify.error(t(PAYMENTS_KEYS.dialog.dayClosed));
      return;
    }
    if (reason === 'more_than_due') {
      form.setError('amount', { type: 'server', message: t(K.moreThanDue) });
      onStep('payment');
      notify.error(t(K.moreThanDue));
      return;
    }
    notifyError(error);
  };
}

/** The photos, filed on the saved entry as the upload tray confirms each (`attachment_keys`). */
function useFileAttachments() {
  const queryClient = useQueryClient();
  const { enqueue } = useUploadQueue();
  return (paymentId: string, files: readonly PickedFile[]) => {
    if (files.length === 0) return;
    enqueue(
      files.map((picked) => picked.file),
      {
        onUploaded: async (key, _file, pickedOrder) => {
          await attachPaymentFile({ paymentId, key, pickedOrder });
          queryClient
            .invalidateQueries({ queryKey: paymentQueryKeys.all })
            .catch(() => undefined);
        },
      },
    );
  };
}

/**
 * The save: Paid to and Amount first, then the write, its toast, the photos
 * filed through the upload tray, and the close — or, for "Add & another", a
 * fresh drawer.
 */
function useSendSave({
  form,
  record,
  files,
  onStep,
  onDayClosed,
  onStale,
  onClose,
  onAnother,
}: {
  form: UseFormReturn<SendFormValues>;
  record: LedgerRow | null;
  files: readonly PickedFile[];
  onStep: (stepId: SendStepId) => void;
  onDayClosed: () => void;
  onStale: () => void;
  onClose: () => void;
  onAnother: () => void;
}) {
  const { t } = useTranslation(PAYMENTS_NS);
  const formatRupees = useRupeeFormat();
  const { openBranches } = useBranches();
  const { preferences } = usePreferences();
  const pay = usePayExpense({ oneRecord: true, notifyOnError: false });
  const update = useUpdatePayment({ notifyOnError: false });
  const fileAttachments = useFileAttachments();
  const onConflict = useConflict(form, onDayClosed, onStep);
  const fallbackBranch =
    defaultBranchId(openBranches, preferences.branchFilter) ?? openBranches[0]?.id ?? '';

  return useDrawerSave<SendFormValues, LedgerRow>({
    form,
    fieldOrder: ['bill', 'category', 'payeeName', 'note', 'amount', 'paidOn', 'mode'],
    serverFields: SERVER_FIELDS,
    toastId: 'send-payment-save-failed',
    check: (current) => {
      const missing = sendMissing(current);
      return missing.length > 0 ? { fields: missing, message: t(K.missing) } : null;
    },
    onConflict,
    onStale: record ? onStale : undefined,
    onField: (name) => {
      if (name === 'bill') onStep('bill');
      else onStep(name === 'payeeName' || name === 'category' ? 'expense' : 'payment');
    },
    write: () =>
      record
        ? update.mutateAsync({ record, patch: sendPatchOf(form.getValues()) })
        : pay.mutateAsync(sendInputOf(form.getValues(), fallbackBranch)),
    onDone: (row, another) => {
      fileAttachments(row.id, files);
      notify.success(savedMessage(row, record !== null, t, formatRupees));
      if (another) onAnother();
      else onClose();
    },
  });
}

/** The header's badges and the footer's summary, as the form stands. */
function useChrome(values: SendFormValues) {
  const { t: tApp } = useTranslation(APP_NS);
  const formatPaise = usePaiseFormat();
  const billLabel = useBillLabel();
  const amount = sendAmount(values);
  const what = values.bill
    ? billLabel(values.bill)
    : tApp(APP_KEYS.expenseCategories[values.category]);
  const badges: DrawerBadge[] = [
    {
      id: 'category',
      label: what,
      tone: values.bill ? 'stone' : EXPENSE_CATEGORY_TONES[values.category],
    },
  ];
  if (amount > 0)
    badges.push({ id: 'amount', label: `− ${formatPaise(amount)}`, tone: 'blush' });
  badges.push({ id: 'mode', label: tApp(APP_KEYS.paymentModes[values.mode]) });
  const payee = values.payeeName.trim();
  // A bill's label already names its supplier, the payee it fills.
  const shownPayee = values.bill?.supplierName === payee ? '' : payee;
  const summary = [what, shownPayee, amount > 0 ? formatPaise(amount) : '']
    .filter(Boolean)
    .join(' · ');
  return { badges, summary };
}

/** The words that change with an edit: the title, the tag and the save label. */
function drawerLabels(entry: LedgerRow | null, t: TFunction) {
  if (!entry) return { title: t(K.title), tag: undefined, save: t(K.save) };
  return {
    title: t(K.titleEdit),
    tag: displayId.payment(entry.seq),
    save: t(K.saveEdit),
  };
}

/** The three steps' bodies, each a fieldset that turns view only with the drawer. */
function stepBodies({
  form,
  values,
  bills,
  idPrefix,
  readOnly,
  today,
  editing,
  canAttach,
  files,
  onFiles,
}: {
  form: UseFormReturn<SendFormValues>;
  values: SendFormValues;
  bills: SendBills;
  idPrefix: string;
  readOnly: boolean;
  today: string;
  editing: boolean;
  canAttach: boolean;
  files: readonly PickedFile[];
  onFiles: (files: PickedFile[]) => void;
}): Record<SendStepId, ReactNode> {
  const fieldsProps = { form, values, idPrefix, testId: SEND_DRAWER_TEST_ID, readOnly };
  return {
    bill: (
      <DrawerStepBody readOnly={readOnly}>
        <SendBillFields
          bills={bills.bills ?? []}
          picked={values.bill ? supplierBillKey(values.bill) : null}
          onPick={(bill) =>
            resetFormInPlace(form, withBill(form.getValues(), bill), {
              keepDefaultValues: true,
            })
          }
          failure={bills.failure}
          readOnly={readOnly}
          testId={SEND_DRAWER_TEST_ID}
          idPrefix={idPrefix}
        />
      </DrawerStepBody>
    ),
    expense: (
      <DrawerStepBody readOnly={readOnly}>
        <SendExpenseFields {...fieldsProps} />
      </DrawerStepBody>
    ),
    payment: (
      <DrawerStepBody readOnly={readOnly}>
        <SendPaymentFields
          {...fieldsProps}
          today={today}
          dateLocked={editing}
          canAttach={canAttach}
          files={files}
          onFiles={onFiles}
        />
      </DrawerStepBody>
    ),
  };
}

/** The entry's form on its own day — what a Reload starts the drawer over on. */
const editFormOf = (entry: LedgerRow) => sendFormOf(entry, ledgerDayOf(entry));

/** One opening of the drawer: the form, its steps, its save and its files. */
function SendSession({
  props,
  start,
  bills,
  onAnother,
}: {
  props: SendPaymentDrawerProps;
  start: SendFormValues;
  /** The open bills — step 1 shows while there are any (or their read failed), for a new payment. */
  bills: SendBills;
  onAnother: () => void;
}) {
  const { t } = useTranslation(PAYMENTS_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const idPrefix = `send-${useId().replace(/:/g, '')}`;
  const [today] = useState(() => appToday());
  const { readOnly: noWrite, canDelete, canAttach } = useDrawerAccess(props);
  const [dayClosed, setDayClosed] = useState(false);
  const readOnly = noWrite || dayClosed;

  const form = useForm<SendFormValues>({ defaultValues: start });
  const { record, reload } = useEditingRecord({
    record: props.mode === 'edit' ? props.entry : null,
    form,
    formOf: editFormOf,
    read: (entry, organizationId) => ({
      queryKey: paymentQueryKeys.detail(organizationId, entry.id),
      queryFn: () => fetchPayment(entry.id),
    }),
  });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  const [files, setFiles] = useState<PickedFile[]>([]);
  const hasBillStep = Boolean(bills.bills ?? bills.failure);
  const [openStep, setOpenStep] = useState<string>(hasBillStep ? 'bill' : 'expense');
  const [deleting, setDeleting] = useState(false);
  const { saveState, save } = useSendSave({
    form,
    record,
    files,
    onStep: setOpenStep,
    onDayClosed: () => setDayClosed(true),
    onStale: () => void reload(),
    onClose: props.onClose,
    onAnother,
  });
  const chrome = useChrome(values);

  const steps = useSteps({
    values,
    bills,
    bodies: stepBodies({
      form,
      values,
      bills,
      idPrefix,
      readOnly,
      today,
      editing: record !== null,
      canAttach,
      files,
      onFiles: setFiles,
    }),
  });
  const labels = drawerLabels(record, t);

  return (
    <>
      <RecordDrawer
        open={props.open}
        onClose={props.onClose}
        title={labels.title}
        tag={labels.tag}
        sub={t(K.sub)}
        badges={chrome.badges}
        quickFill={record ? undefined : quickFillItems(form, t, tApp)}
        content={CONTENT_PROFILE}
        tone={SECTION_TONES.payments}
        steps={steps}
        openStep={openStep}
        onOpenStepChange={setOpenStep}
        onMissing={() => notify.warning(t(K.missing))}
        summary={chrome.summary}
        readOnly={readOnly}
        readOnlyReason={noWrite ? 'role' : 'dayClosed'}
        saveLabel={labels.save}
        onSave={() => void save()}
        saveState={saveState}
        saveAndAddLabel={t(K.another)}
        onSaveAndAdd={record ? undefined : () => void save(true)}
        onDelete={canDelete ? () => setDeleting(true) : undefined}
        dirty={isDirty || files.length > 0}
        testId={SEND_DRAWER_TEST_ID}
      />
      {record ? (
        <PaymentDeleteConfirm
          target={deleting ? { entry: record } : null}
          onClose={() => setDeleting(false)}
          onDeleted={props.onClose}
        />
      ) : null}
    </>
  );
}

/**
 * The open bills a new payment starts from; null until they are read once — an edit reads none.
 * Read and still without them, the reason stays in place while "Retry" reads them again.
 */
function useSendBills(creating: boolean): SendBills | null {
  const read = useOpenSupplierBills(creating);
  if (!creating) return { bills: null, failure: null };
  if (read.data) return { bills: read.data.length > 0 ? read.data : null, failure: null };
  const failure = queryFailure(read);
  return failure ? { bills: null, failure } : null;
}

/** No bill to pay from, and nothing to say about it. */
const NO_BILLS: SendBills = { bills: null, failure: null };

/**
 * Send payment (KICKOFF §6.9; `payments.md:112–130, 212–224`; H:5126–5134) on clinozy-be
 * (`POST /app/payments`) and the shared record drawer, 680px, in steps whose sequence varies by
 * input: "Pay against a bill" — for a new payment while supplier bills are open (Clinic stock's
 * with `stock_item:read`, Medical's with `medicine:read`): the bill picker, oldest first, and
 * "Pending longest" — then "Expense" (Category — or the bill, which takes none — Paid to, Note)
 * and "Payment" (Amount, Date, Mode, the bill photo). A bill pays as `supplier_bill` with its
 * purchase and the supplier as payee; other spend as `expense` with its category. Quick fill
 * presets a new one ("⚡ Consumables", "⚡ Tea & snacks", "⚡ Courier"); `?bill=` arrives with that
 * bill picked — when the bills cannot be read it says why, with "Try again", rather than start as
 * other spend. Save opens the step missing Paid to or Amount ("Add who was paid and the amount").
 * "₹2,980 paid against Medical PO #431" or "Expense PAY-5601 added"; "Add & another" saves and
 * starts again. An edit — an open day's entry — sends only what changed with the read's
 * `updated_at`: "PAY-311 saved · change logged", with Delete; `409 record_changed` offers Reload;
 * a day closed meanwhile turns it view only; more than a bill's due now outlines the amount. The
 * photos file after the save, through the upload tray, onto the entry's `attachment_keys`.
 */
export function SendPaymentDrawer(props: SendPaymentDrawerProps) {
  const { t } = useTranslation(PAYMENTS_NS);
  const { session, restart, fresh } = useDrawerSession(
    props.open,
    props.mode === 'edit' ? props.entry.id : props.bill,
  );
  const { openBranches, isPending } = useBranches();
  const { preferences } = usePreferences();
  const [today] = useState(() => appToday());
  const read = useSendBills(props.mode === 'create');
  const opened = useOpenedOnce(!isPending && read !== null, session);
  if (!opened) return null;
  // Read again behind the open form: no bills until they are back.
  const bills = read ?? NO_BILLS;

  const wanted = props.mode === 'create' ? props.bill : undefined;
  // Opened to pay one bill: without the bills it would start as other spend.
  if (bills.failure && wanted) {
    return (
      <RecordDrawerPending
        open={props.open}
        onClose={props.onClose}
        title={t(K.title)}
        sub={t(K.sub)}
        recordLabel={t(K.bill)}
        content={CONTENT_PROFILE}
        failure={bills.failure}
        testId={SEND_DRAWER_TEST_ID}
      />
    );
  }

  let start = emptySendForm(
    defaultBranchId(openBranches, preferences.branchFilter),
    today,
  );
  if (props.mode === 'edit') start = editFormOf(props.entry);
  else if (!fresh && bills.bills) start = withBill(start, billOf(bills.bills, wanted));
  return (
    <SendSession
      key={session}
      props={props}
      start={start}
      bills={bills}
      onAnother={restart}
    />
  );
}
