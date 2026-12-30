import { useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { paiseOfRupees } from '@/lib/number-text.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import { invoiceQueryKeys, listOpenInvoices } from '@/shared/api/app/invoices-api.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import { fetchPayment, paymentQueryKeys } from '@/shared/api/app/payments-api.ts';
import type { LedgerRow } from '@/shared/api/app/payments-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { defaultBranchId } from '@/shared/app/app-branch.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import type { PatientPick } from '@/shared/components/PatientPicker/index.ts';
import {
  PAYMENT_RECEIVED_KEYS,
  PAYMENT_RECEIVED_NS,
  PaymentReceived,
  preloadPaymentReceived,
  receivedFromLedgerRow,
} from '@/shared/components/PaymentReceived/index.ts';
import type { QuickFillItem } from '@/shared/components/QuickFillRow/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import { apiErrorReason, notifyError } from '@/shared/errors/errorHandler.ts';
import { type HttpError, isHttpError } from '@/shared/errors/HttpError.ts';
import { hasFailed, loadFailureOf } from '@/shared/errors/load-failure.ts';
import { splitsModes, splitsTotal } from '@/shared/forms/SplitRowsField/index.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import { useEditingRecord } from '@/shared/hooks/useEditingRecord/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { useOpenedOnce } from '@/shared/hooks/useOpenedOnce/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';
import { usePatient } from '@/shared/hooks/usePatients/index.ts';
import { usePaymentAccess } from '@/shared/hooks/usePaymentAccess/index.ts';
import {
  useOpenInvoices,
  useReceivePayment,
  useUpdatePayment,
} from '@/shared/hooks/usePayments/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { PAYMENTS_KEYS, PAYMENTS_NS } from '../../payments.constants.ts';
import type { PaymentReceiveSearch } from '../../payments.dialog-search.ts';
import {
  dueInPaise,
  emptyReceiveForm,
  halfOf,
  modesTone,
  quickFillSplits,
  RECEIVE_QUICK_FILLS,
  receiveFormOf,
  type ReceiveFormValues,
  receiveInputOf,
  receivePatchOf,
  type ReceiveProblem,
  receiveProblem,
  withPatient,
} from './receive-form.ts';
import {
  ReceiveFields,
  type ReceiveInvoiceChoice,
  type ReceiveInvoices,
} from './ReceiveFields.tsx';

const K = PAYMENTS_KEYS.receive;

/** The drawer's root test id — the receive and edit routes' manifests name it. */
export const RECEIVE_DRAWER_TEST_ID = 'receive-drawer';

/** Six fields, chips and compact rows among them: the 560px of `payments.md:203`. */
const CONTENT_PROFILE = { fieldCount: 6 } as const;

/** The failed save's toast, one per drawer. */
const SAVE_FAILED_TOAST_ID = 'receive-payment-save-failed';

/** The API's names the form spells differently (the 400's `errors[].field`, camel-cased). */
const SERVER_FIELDS = { contactId: 'patientId' } as const;

/** What every use of the drawer passes. */
interface ReceiveDrawerBaseProps {
  open: boolean;
  /** Every exit, once the dirty guard has let it through — and a save. */
  onClose: () => void;
}

/** Receive payment over the ledger (`/payments/receive`, `S:85`). */
interface ReceiveCreateDrawerProps extends ReceiveDrawerBaseProps {
  mode: 'create';
  /** `?patient=&invoice=` — the Patients row's and the file's Collect, ⌘K "New receipt". */
  prefill: PaymentReceiveSearch;
}

/** Edit payment in (`/payments/$paymentId/edit` for a receipt, `S:87`). */
interface ReceiveEditDrawerProps extends ReceiveDrawerBaseProps {
  mode: 'edit';
  entry: LedgerRow;
  /** No Edit: the drawer only shows the entry. */
  readOnly?: boolean;
}

/** Props of {@link ReceivePaymentDrawer}. */
export type ReceivePaymentDrawerProps = ReceiveCreateDrawerProps | ReceiveEditDrawerProps;

/** What one opening starts from: its values, and the prefilled patient's open invoices. */
interface SessionStart {
  values: ReceiveFormValues;
  invoices: readonly InvoiceRecord[] | null;
  /** The prefilled patient, when their invoices could not be read. */
  unread: UnreadPick | null;
}

/** An open invoice as the field offers it — its due in paise, as the rows hold money. */
const choiceOf = (invoice: InvoiceRecord): ReceiveInvoiceChoice => ({
  id: invoice.id,
  seq: invoice.seq,
  type: invoice.type,
  due: dueInPaise(invoice),
});

/** A save the form stops: its toast. */
function problemMessage(
  problem: ReceiveProblem,
  t: TFunction,
  formatPaise: (paise: number) => string,
): string {
  if (problem.kind === 'patient') return t(K.pickPatient);
  if (problem.kind === 'amount') return t(K.enterAmount);
  return t(K.aboveDue, { due: formatPaise(problem.due) });
}

/** The Quick fill chips once an invoice is picked: Full, Half, Cash + UPI (its due in paise). */
function quickFillItems(
  form: UseFormReturn<ReceiveFormValues>,
  due: number,
  t: TFunction,
  formatPaise: (paise: number) => string,
): QuickFillItem[] {
  const shown = { full: due, half: halfOf(due), cashUpi: due };
  return RECEIVE_QUICK_FILLS.map((fill) => ({
    id: fill.id,
    label: t(K.quickFill[fill.id], { amount: formatPaise(shown[fill.id]) }),
    tone: fill.tone,
    onSelect: () =>
      form.setValue('splits', quickFillSplits(fill.id, due), { shouldDirty: true }),
  }));
}

/** Who may save here: `payment:create` for a new receipt, `payment:update` for an entry. */
function useReadOnly(props: ReceivePaymentDrawerProps): boolean {
  const access = usePaymentAccess();
  if (props.mode === 'edit' && props.readOnly) return true;
  return access.resolved && !(props.mode === 'edit' ? access.canEdit : access.canCreate);
}

/** The tag beside the title: the entry's `PAY-<seq>`, else the picked patient's `#<seq>`. */
function useTag(entry: LedgerRow | null, patientId: string | null): string | undefined {
  const patient = usePatient(entry ? undefined : (patientId ?? undefined));
  if (entry) return displayId.payment(entry.seq);
  return patient.data ? displayId.patient(patient.data.seq) : undefined;
}

/**
 * The invoice field and the due the rows may reach (paise): an edit's own invoice — its due with
 * the entry's own amount back on it — or the picked patient's open invoices, as read now or as
 * the drawer opened with them; none picked is an advance (no due). `waiting`: the form still
 * needs the list ({@link usePicks}).
 */
function useInvoiceField(
  record: LedgerRow | null,
  values: ReceiveFormValues,
  opened: readonly InvoiceRecord[] | null,
  waiting: boolean,
): { invoices: ReceiveInvoices; due: number | null } {
  const live = useOpenInvoices(record ? null : values.patientId);
  if (record) {
    const choices: ReceiveInvoiceChoice[] =
      record.invoice && record.invoiceId
        ? [
            {
              id: record.invoiceId,
              seq: record.invoice.seq,
              type: record.invoice.type,
              due: paiseOfRupees(record.invoice.due + record.amount),
            },
          ]
        : [];
    return { invoices: { kind: 'choices', choices }, due: choices[0]?.due ?? null };
  }
  if (!values.patientId) return { invoices: { kind: 'waiting' }, due: null };
  const read = live.data ?? opened;
  // While the form waits for the list, an old one behind a failed read is not shown for it.
  const failed = hasFailed(live);
  if (!read || (waiting && failed)) {
    return failed
      ? {
          invoices: {
            kind: 'failed',
            failure: loadFailureOf({
              error: live.error,
              onRetry: () => void live.refetch(),
              isRetrying: live.isFetching,
            }),
          },
          due: null,
        }
      : { invoices: { kind: 'loading' }, due: null };
  }
  const choices = read.map(choiceOf);
  const picked = choices.find((choice) => choice.id === values.invoiceId);
  return { invoices: { kind: 'choices', choices }, due: picked?.due ?? null };
}

/** A patient whose open invoices could not be read yet: what fills the form once they are. */
interface UnreadPick {
  patient: PatientPick;
  /** The rows as they were, so an amount typed meanwhile stands. */
  rows: string;
  /** The invoice a link named. */
  wanted?: string;
}

/** The open invoices as the field's query holds them. */
type OpenInvoicesRead = ReturnType<typeof useOpenInvoices>;

/** Whether a list is the server's own, as far as this browser knows: read, and not being read again. */
const isUpToDate = ({ isSuccess, isStale, fetchStatus }: OpenInvoicesRead) =>
  isSuccess && !(isStale && fetchStatus !== 'idle');

/**
 * Whether the server keeps invoices from this member (403): their receipt is an advance. Any other
 * failure, a rate limit (429) included, says nothing about what the patient owes.
 */
const isKeptFromInvoices = (error: unknown) => isHttpError(error) && error.status === 403;

/**
 * A patient's open invoices for the pick, through the same cache entry `useOpenInvoices` reads;
 * none for a member the server refuses them to, and `null` when the read failed — the field then
 * offers Retry.
 */
async function readOpenInvoices(
  queryClient: ReturnType<typeof useQueryClient>,
  organizationId: string | null,
  patientId: string,
): Promise<InvoiceRecord[] | null> {
  try {
    return await readNow(queryClient, {
      queryKey: invoiceQueryKeys.every(organizationId, {
        patientId,
        status: ['unpaid', 'partial'],
        oldestFirst: true,
      }),
      queryFn: () => listOpenInvoices(patientId),
    });
  } catch (error) {
    return isKeptFromInvoices(error) ? [] : null;
  }
}

/**
 * The picks that fill the form: a patient — their contact, their oldest open invoice and its due
 * — or an invoice chip — its due in the mode already chosen; clearing it is an advance.
 *
 * @remarks
 * The patient goes on the form at once, their invoice and its due when the read answers. Until
 * then `reading` holds Record: sent earlier, the receipt would be an advance beside an open
 * invoice, or for a due the member never saw. A read that failed keeps holding it until the
 * field's Retry, or the connection, brings the answer. Only the last pick's answer counts.
 */
function usePicks(form: UseFormReturn<ReceiveFormValues>, opened: UnreadPick | null) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const dirty = { shouldDirty: true };
  const lastPick = useRef(0);
  const [reading, setReading] = useState(false);
  const [openedWith] = useState(opened);
  const [unread, setUnread] = useState(opened);
  const fill = (
    { patient, rows, wanted }: UnreadPick,
    open: readonly InvoiceRecord[],
    options = dirty,
  ) => {
    const next = withPatient(form.getValues(), patient, open, wanted);
    form.setValue('invoiceId', next.invoiceId, options);
    // The due fills the rows — unless an amount was typed while the invoices were read: a late
    // answer never wipes what the member entered.
    if (JSON.stringify(form.getValues('splits')) === rows) {
      form.setValue('splits', next.splits, options);
    }
  };
  // The read that failed answered after all, through the field's own query: fill it once. What the
  // drawer opened with is no edit of the member's.
  const late = useOpenInvoices(unread?.patient.id ?? null);
  // Never an old list kept behind a failed read, nor one being read again.
  const answered = isUpToDate(late) || isKeptFromInvoices(late.error);
  const filled = useRef<UnreadPick | null>(null);
  const fillLate = useEffectEvent(() => {
    if (!unread || filled.current === unread) return;
    filled.current = unread;
    fill(unread, late.isSuccess ? late.data : [], { shouldDirty: unread !== openedWith });
  });
  useEffect(() => {
    if (answered) fillLate();
  }, [answered, unread]);
  const pickPatient = async (patient: PatientPick | null) => {
    lastPick.current += 1;
    const thisPick = lastPick.current;
    // A failed save's "Retry" was for the patient before this one.
    notify.dismiss(SAVE_FAILED_TOAST_ID);
    form.setValue('patientId', patient?.id ?? null, dirty);
    form.setValue('contactId', patient?.contactId ?? null, dirty);
    form.setValue('invoiceId', null, dirty);
    setReading(patient !== null);
    setUnread(null);
    if (!patient) return;
    form.clearErrors('patientId');
    const pick = { patient, rows: JSON.stringify(form.getValues('splits')) };
    const open = await readOpenInvoices(queryClient, organizationId, patient.id);
    if (thisPick !== lastPick.current) return;
    setReading(false);
    if (open) fill(pick, open);
    else setUnread(pick);
  };
  const pickInvoice = (invoice: ReceiveInvoiceChoice | null) => {
    form.setValue('invoiceId', invoice?.id ?? null, dirty);
    if (!invoice) return;
    form.setValue(
      'splits',
      [{ mode: form.getValues('splits.0.mode') ?? 'upi', amount: invoice.due }],
      dirty,
    );
  };
  const waiting = unread !== null && !answered;
  return { pickPatient, pickInvoice, reading: reading || waiting, waiting };
}

/**
 * A refusal the screen tells apart (`409`): the closed day turns the drawer view only; more than
 * the invoice's due now (`more_than_due` — paid meanwhile) outlines the rows; any other says the
 * server's reason.
 */
function useConflict(form: UseFormReturn<ReceiveFormValues>, onDayClosed: () => void) {
  const { t } = useTranslation(PAYMENTS_NS);
  return (error: HttpError) => {
    const reason = apiErrorReason(error);
    if (reason === 'day_closed') {
      onDayClosed();
      notify.error(t(PAYMENTS_KEYS.dialog.dayClosed));
      return;
    }
    if (reason === 'more_than_due') {
      form.setError('splits', { type: 'server', message: t(K.moreThanDue) });
      notify.error(t(K.moreThanDue));
      return;
    }
    notifyError(error);
  };
}

/** The save: the checks in the drawer's order, the write, its toast and the close. */
function useReceiveSave({
  form,
  record,
  due,
  onDayClosed,
  onStale,
  onClose,
  onReceived,
}: {
  form: UseFormReturn<ReceiveFormValues>;
  record: LedgerRow | null;
  due: number | null;
  onDayClosed: () => void;
  onStale: () => void;
  onClose: () => void;
  /** A new receipt saved: the drawer turns into Payment received (`feat-payment-celebration`). */
  onReceived: (row: LedgerRow) => void;
}) {
  const { t } = useTranslation(PAYMENTS_NS);
  const formatPaise = usePaiseFormat();
  const { openBranches } = useBranches();
  const { preferences } = usePreferences();
  const receive = useReceivePayment({ oneRecord: true, notifyOnError: false });
  const update = useUpdatePayment({ notifyOnError: false });
  const onConflict = useConflict(form, onDayClosed);
  const fallbackBranch =
    defaultBranchId(openBranches, preferences.branchFilter) ?? openBranches[0]?.id ?? '';
  return useDrawerSave<ReceiveFormValues, LedgerRow>({
    form,
    fieldOrder: ['patientId', 'splits', 'reference', 'note'],
    serverFields: SERVER_FIELDS,
    toastId: SAVE_FAILED_TOAST_ID,
    check: (current) => {
      const problem = receiveProblem(current, due);
      return problem
        ? { fields: [problem.field], message: problemMessage(problem, t, formatPaise) }
        : null;
    },
    onConflict,
    onStale: record ? onStale : undefined,
    onField: () => undefined,
    write: () =>
      record
        ? update.mutateAsync({ record, patch: receivePatchOf(form.getValues()) })
        : receive.mutateAsync(receiveInputOf(form.getValues(), fallbackBranch)),
    onDone: (row) => {
      if (!record) {
        onReceived(row);
        return;
      }
      notify.success(t(K.updated, { ref: displayId.payment(row.seq) }));
      onClose();
    },
  });
}

/** One opening of the drawer: the form, its picks, its checks and its save. */
function ReceiveSession({
  props,
  start,
}: {
  props: ReceivePaymentDrawerProps;
  start: SessionStart;
}) {
  const { t } = useTranslation(PAYMENTS_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const { t: tReceived } = useTranslation(PAYMENT_RECEIVED_NS);
  const formatPaise = usePaiseFormat();
  const { openBranches } = useBranches();
  const idPrefix = `receive-${useId().replace(/:/g, '')}`;
  const [dayClosed, setDayClosed] = useState(false);
  const [received, setReceived] = useState<LedgerRow | null>(null);
  const noRight = useReadOnly(props);
  const readOnly = noRight || dayClosed;
  // A new receipt may end in Payment received: its player and animation load while the form is filled.
  const creating = props.mode === 'create';
  useEffect(() => {
    if (creating) preloadPaymentReceived();
  }, [creating]);

  const form = useForm<ReceiveFormValues>({ defaultValues: start.values });
  const { record, reload } = useEditingRecord({
    record: props.mode === 'edit' ? props.entry : null,
    form,
    formOf: receiveFormOf,
    read: (entry, organizationId) => ({
      queryKey: paymentQueryKeys.detail(organizationId, entry.id),
      queryFn: () => fetchPayment(entry.id),
    }),
  });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  // The invoices the drawer opened with are the prefilled patient's, nobody else's.
  const opened = values.patientId === start.values.patientId ? start.invoices : null;
  const { pickPatient, pickInvoice, reading, waiting } = usePicks(form, start.unread);
  const { invoices, due } = useInvoiceField(record, values, opened, waiting);
  const tag = useTag(record, values.patientId);
  const { saveState, save } = useReceiveSave({
    form,
    record,
    due,
    onDayClosed: () => setDayClosed(true),
    onStale: () => void reload(),
    onClose: props.onClose,
    onReceived: setReceived,
  });

  const modes = splitsModes(values.splits);
  const modesLabel = modes.map((mode) => tApp(APP_KEYS.paymentModes[mode])).join(' + ');
  const amount = formatPaise(splitsTotal(values.splits));
  const quickFill =
    due !== null && !record ? quickFillItems(form, due, t, formatPaise) : undefined;

  if (received) {
    return (
      <RecordDrawer
        open={props.open}
        onClose={props.onClose}
        title={tReceived(PAYMENT_RECEIVED_KEYS.title)}
        content={CONTENT_PROFILE}
        tone={SECTION_TONES.payments}
        summary={tReceived(PAYMENT_RECEIVED_KEYS.summary)}
        doneLabel={tReceived(PAYMENT_RECEIVED_KEYS.done)}
        testId={RECEIVE_DRAWER_TEST_ID}
      >
        <PaymentReceived payment={receivedFromLedgerRow(received)} />
      </RecordDrawer>
    );
  }

  return (
    <RecordDrawer
      open={props.open}
      onClose={props.onClose}
      title={t(record ? K.titleEdit : K.title)}
      tag={tag}
      sub={t(record ? K.subEdit : K.sub)}
      badges={[
        { id: 'mode', label: modesLabel, tone: modesTone(modes) },
        { id: 'amount', label: amount },
      ]}
      quickFill={quickFill}
      content={CONTENT_PROFILE}
      tone={SECTION_TONES.payments}
      summary={t(K.summary, { modes: modesLabel, amount })}
      readOnly={readOnly}
      readOnlyReason={noRight ? 'role' : 'dayClosed'}
      saveLabel={t(record ? K.saveEdit : K.save, { amount })}
      onSave={() => void save()}
      saveState={saveState}
      saveDisabled={reading}
      dirty={isDirty}
      testId={RECEIVE_DRAWER_TEST_ID}
    >
      <ReceiveFields
        form={form}
        values={values}
        idPrefix={idPrefix}
        testId={RECEIVE_DRAWER_TEST_ID}
        branches={openBranches}
        invoices={invoices}
        due={due}
        editing={record !== null}
        readOnly={readOnly}
        onPatient={(patient) => void pickPatient(patient)}
        onInvoice={pickInvoice}
      />
    </RecordDrawer>
  );
}

/** Where a new receipt starts: empty, or the `?patient=` patient with their oldest open invoice. */
function createStart(
  branchId: string | null,
  prefill: PaymentReceiveSearch,
  patient: PatientPick | undefined,
  read: OpenInvoicesRead,
): SessionStart {
  const empty = emptyReceiveForm(branchId);
  if (!patient) return { values: empty, invoices: null, unread: null };
  const values = withPatient(empty, patient, read.data ?? [], prefill.invoice);
  const unknown = !(isUpToDate(read) || isKeptFromInvoices(read.error));
  return {
    values,
    invoices: read.data ?? null,
    unread: unknown
      ? { patient, rows: JSON.stringify(values.splits), wanted: prefill.invoice }
      : null,
  };
}

/**
 * Receive payment (KICKOFF §6.9; `payments.md:95–110, 198–210`; H:5069–5073) on clinozy-be
 * (`POST /app/payments`, `kind: receipt`) and the shared record drawer, 560px: one section, "Who
 * is paying" — Branch, Patient (required; patients only, their contact is what the receipt
 * names), Against invoice (their open ones, `GET /app/invoices?patient_id=&payment_status=
 * unpaid,partial`; none picked is an advance), the Mode · Amount rows, Reference and Note — with
 * Quick fill once an invoice is picked ("⚡ Full · ₹8,550", "⚡ Half · ₹4,275", "⚡ Cash + UPI").
 * A patient fills their oldest open invoice and its due; `?patient=&invoice=` arrive filled.
 * Save checks in order: a patient ("Pick a patient"), an amount ("Enter an amount"), at most the
 * invoice's due (AMBER copy). "₹8,550 received from Kiran Desai"; an edit — an open day's receipt,
 * its patient and invoice fixed — sends only what changed with the read's `updated_at`:
 * "PAY-5512 updated · change logged". A save over a newer change (`409 record_changed`) offers
 * Reload, which reads the entry again; a day closed meanwhile (`409 day_closed`) turns the drawer
 * view only; more than is due now (`409 more_than_due`) outlines the rows.
 */
export function ReceivePaymentDrawer(props: ReceivePaymentDrawerProps) {
  const { session } = useDrawerSession(
    props.open,
    props.mode === 'edit'
      ? props.entry.id
      : [props.prefill?.patient, props.prefill?.invoice].join(':'),
  );
  const { openBranches, isPending } = useBranches();
  const { preferences } = usePreferences();
  const prefill = props.mode === 'create' ? props.prefill : null;
  // A prefilled patient opens with their contact and invoices read, so the drawer starts filled.
  const prefilledPatient = usePatient(prefill?.patient);
  const prefilled = useOpenInvoices(prefill?.patient ?? null);
  const waitingForPrefill =
    Boolean(prefill?.patient) && (prefilledPatient.isPending || !prefilled.isFetched);
  const opened = useOpenedOnce(!(isPending || waitingForPrefill), session);
  if (!opened) return null;

  const start: SessionStart =
    props.mode === 'edit'
      ? { values: receiveFormOf(props.entry), invoices: null, unread: null }
      : createStart(
          defaultBranchId(openBranches, preferences.branchFilter),
          props.prefill,
          prefilledPatient.data,
          prefilled,
        );
  return <ReceiveSession key={session} props={props} start={start} />;
}
