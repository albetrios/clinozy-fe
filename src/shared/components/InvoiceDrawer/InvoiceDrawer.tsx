import { useEffect, useId, useState } from 'react';
import { useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { displayId } from '@/shared/api/app/app-display-id.ts';
import { fetchInvoice, invoiceQueryKeys } from '@/shared/api/app/invoices-api.ts';
import type {
  ClinicInvoiceType,
  InvoiceDetail,
  InvoiceRecord,
} from '@/shared/api/app/invoices-contracts.ts';
import { defaultBranchId } from '@/shared/app/app-branch.ts';
import { shortPersonName } from '@/shared/components/Cells/index.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import type {
  DrawerPeekPill,
  DrawerStep,
} from '@/shared/components/DrawerSteps/index.ts';
import { OfferingQuickCreate } from '@/shared/components/OfferingQuickCreate/index.ts';
import {
  PAYMENT_RECEIVED_KEYS,
  PAYMENT_RECEIVED_NS,
  PaymentReceived,
  preloadPaymentReceived,
  type ReceivedPayment,
} from '@/shared/components/PaymentReceived/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import { apiErrorReason, notifyError } from '@/shared/errors/errorHandler.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useAppToday } from '@/shared/hooks/useClinicTimeZone/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import {
  type EditingRecordRead,
  useEditingRecord,
} from '@/shared/hooks/useEditingRecord/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { useDeleteInvoice, useRestoreInvoice } from '@/shared/hooks/useInvoices/index.ts';
import { usePlan } from '@/shared/hooks/usePlan/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';
import { useTeamDirectory } from '@/shared/hooks/useTeamDirectory/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { type InvoiceDrawerAccess, useInvoiceAccess } from './invoice-access.ts';
import {
  INVOICE_DRAWER_KEYS,
  INVOICE_DRAWER_NS,
  INVOICE_DRAWER_TEST_ID,
  INVOICE_DRAWER_TEST_IDS,
  INVOICE_DRAWER_TONE,
} from './invoice-drawer.constants.ts';
import { type InvoiceDrawerView, useInvoiceDrawerView } from './invoice-drawer-view.ts';
import {
  blankLine,
  copiedInvoiceForm,
  emptyInvoiceForm,
  invoiceFormOf,
  type InvoiceFormValues,
  type InvoicePrefill,
} from './invoice-form.ts';
import { paidNowReceived } from './invoice-paid-now.ts';
import { useInvoiceQuickFill } from './invoice-presets.ts';
import { printInvoice } from './invoice-sheet.tsx';
import { InvoiceItemsField } from './InvoiceItemsField.tsx';
import { InvoicePartyFields } from './InvoicePartyFields.tsx';
import { InvoicePaymentFields } from './InvoicePaymentFields.tsx';
import { InvoiceTotals } from './InvoiceTotals.tsx';
import { InvoiceTypeSwitch } from './InvoiceTypeSwitch.tsx';
import type { InvoiceSaleWrite } from './sale-form.ts';
import { type InvoiceCatalog, useInvoiceCatalog } from './use-invoice-catalog.ts';
import {
  type InvoiceDrawerOutcome,
  useBranchPrefill,
  useInvoiceStacks,
  usePrefillPatientName,
  usePrescriptionPrefill,
  useSaveToast,
  useTeamPrefill,
  useVisitPrefill,
} from './use-invoice-drawer.ts';
import { type DrawerFigures, useDrawerFigures } from './use-invoice-figures.ts';
import { type DrawerPreview, useDrawerPreview } from './use-invoice-preview.ts';
import { useInvoiceSave } from './use-invoice-save.ts';
import { useNearExpiryDiscount } from './use-near-expiry-discount.ts';

const K = INVOICE_DRAWER_KEYS;

/** What every use of the drawer passes. */
interface InvoiceDrawerBaseProps {
  open: boolean;
  /** Every exit, once the dirty guard has let it through. */
  onClose: () => void;
  /**
   * Medical's New sale (`medical/sales/create`, `S:50`): the type locked to
   * Medical — "New sale", "Medical invoice · stock updates by earliest expiry"
   * — and the Medical room's write (`POST /app/medical-sales`), handed in.
   */
  sale?: InvoiceSaleWrite;
}

/** What a new invoice opens on — the URL's `?type=` and `?patient=`, a prescription to sell, an invoice to copy. */
export interface InvoiceCreatePrefill {
  /** A clinic or consultation invoice — never Medical: a sale is the room's `sale` (MD28). */
  type?: ClinicInvoiceType;
  /** The patient's file (`pat_…`) — the invoice bills their contact once it is read. */
  patientId?: string | null;
  /** A sale's buyer by their contact (`con_…`) — named, and their file found, once it is read. */
  contactId?: string | null;
  /** `?prescription=` (Medical, `S:50`): its patient, medicines and "From Rx #500". */
  prescriptionId?: string | null;
  /**
   * `?appointment=` — the visit flow's "Create invoice from visit" (D156): the visit's sessions
   * still to bill as lines, one per offering, each carrying the sessions it bills, and its
   * consultation while no bill has it.
   */
  appointmentId?: string | null;
  /**
   * `?copyOf=` — the patient file's "Copy invoice" (`patient-file.md:43`): the saved invoice a
   * new one starts as — its party, team, lines, discount and remark, dated today with nothing
   * paid (`copiedInvoiceForm`); its save says "Copied as #788" (H:5017).
   */
  copyOf?: InvoiceDetail;
}

/** New invoice — `invoices/create/` (`S:92`), or Medical's New sale. */
export interface InvoiceCreateDrawerProps extends InvoiceDrawerBaseProps {
  mode: 'create';
  prefill?: InvoiceCreatePrefill;
  /** Saved: the host closes the drawer; the page behind stays (D28). */
  onCreated: (outcome: InvoiceDrawerOutcome) => void;
}

/** Edit invoice — `invoices/$invoiceId/edit/` (`S:94`). */
export interface InvoiceEditDrawerProps extends InvoiceDrawerBaseProps {
  mode: 'edit';
  /** The invoice as read (`fetchInvoice`). */
  detail: InvoiceDetail;
  onSaved: (outcome: InvoiceDrawerOutcome) => void;
  /** Deleted from the drawer (its Delete, with Undo in the toast). */
  onDeleted?: () => void;
}

/** Props of {@link InvoiceDrawer}. */
export type InvoiceDrawerProps = InvoiceCreateDrawerProps | InvoiceEditDrawerProps;

/** The item rows a non-compact items field needs: the drawer is 840px (H:3850). */
const CONTENT_PROFILE = { fieldCount: 9, hasItems: true } as const;

/**
 * A new invoice's starting form: the URL's type (Medical for a sale), its patient or buyer once
 * read.
 */
function startingForm(
  props: InvoiceDrawerProps,
  today: string,
  branchId: string | null,
): InvoiceFormValues {
  if (props.mode === 'edit') return invoiceFormOf(props.detail);
  if (props.prefill?.copyOf) {
    return copiedInvoiceForm(props.prefill.copyOf, today, branchId);
  }
  const patientId = props.prefill?.patientId;
  const contactId = props.prefill?.contactId;
  let party: InvoicePrefill['party'] = null;
  if (patientId) {
    party = { kind: 'patient', id: patientId, contactId: null, name: '', phone: null };
  } else if (contactId) {
    party = { kind: 'contact', id: contactId, contactId, name: '', phone: null };
  }
  const prefill: InvoicePrefill = {
    type: props.sale ? 'medical' : (props.prefill?.type ?? 'clinic'),
    branchId,
    prescriptionId: props.prefill?.prescriptionId ?? null,
    party,
  };
  return emptyInvoiceForm(today, prefill);
}

/**
 * The props as an opening reads them: the saved invoice, the invoice to copy, the prescription
 * to sell, the hand-offs.
 */
function sessionInput(props: InvoiceDrawerProps) {
  if (props.mode === 'edit') {
    return {
      editing: props.detail,
      copyOf: null,
      prescriptionId: null,
      appointmentId: null,
      onSaved: props.onSaved,
      onDeleted: props.onDeleted,
    };
  }
  return {
    editing: null,
    copyOf: props.prefill?.copyOf ?? null,
    prescriptionId: props.prefill?.prescriptionId ?? null,
    appointmentId: props.prefill?.appointmentId ?? null,
    onSaved: props.onCreated,
    onDeleted: undefined,
  };
}

/** What the drawer is about — the saved invoice, or who and what a new one starts from. */
function subjectOf(props: InvoiceDrawerProps): string {
  if (props.mode === 'edit') return props.detail.invoice.id;
  const { copyOf, patientId, contactId, prescriptionId, appointmentId } =
    props.prefill ?? {};
  return [copyOf?.invoice.id, patientId, contactId, prescriptionId, appointmentId].join(
    ':',
  );
}

/** The save's toast: an edit's, a copy's ("Copied as #788") or a new invoice's. */
function saveToastKind(input: ReturnType<typeof sessionInput>) {
  if (input.editing) return 'edit';
  return input.copyOf ? 'copy' : 'create';
}

/**
 * How Edit invoice reads its invoice again after a stale save (`409 record_changed`, the
 * toast's "Reload") — past the cache, with what reads beside it.
 */
const readInvoiceDetail = (
  detail: InvoiceDetail,
  organizationId: string | null,
): EditingRecordRead<InvoiceDetail> => ({
  queryKey: invoiceQueryKeys.detail(organizationId, detail.invoice.id),
  queryFn: () => fetchInvoice(detail.invoice.id),
});

/**
 * The team by id as the Team peek's pills, in their own tones: clinozy-be's members ("Dr.
 * Drashti") — an invoice's team, a sale's "Prescribed by".
 */
function useStaffPills(): ReadonlyMap<string, DrawerPeekPill> {
  const team = useTeamDirectory();
  return new Map(
    team.members.map((member) => [
      member.id,
      { label: shortPersonName(member.name), tone: member.tone },
    ]),
  );
}

/** What the three steps render from. */
interface StepsInput {
  form: UseFormReturn<InvoiceFormValues>;
  values: InvoiceFormValues;
  view: InvoiceDrawerView;
  money: DrawerFigures;
  catalog: InvoiceCatalog;
  access: InvoiceDrawerAccess;
  /** The Payment step's form: a sale's, a new invoice's or a saved one's. */
  paymentMode: 'sale' | 'create' | 'edit';
  editing: boolean;
  idPrefix: string;
  branches: Parameters<typeof InvoicePartyFields>[0]['branches'];
  stacks: ReturnType<typeof useInvoiceStacks>;
  onTeamChange: () => void;
}

/** The steps (`payments.md:328`): "Patient & team" · "Items" ("Medicines") · "Payment". */
function invoiceSteps(input: StepsInput): DrawerStep[] {
  const { form, values, view, access, money } = input;
  return [
    {
      id: 'party',
      ...view.steps.party,
      content: (
        <InvoicePartyFields
          form={form}
          values={values}
          idPrefix={input.idPrefix}
          branches={input.branches}
          readOnly={access.readOnly}
          lockedParty={input.editing}
          onParty={input.stacks.setParty}
          onTeamChange={input.onTeamChange}
        />
      ),
    },
    {
      id: 'items',
      ...view.steps.items,
      content: (
        <InvoiceItemsField
          form={form}
          values={values}
          catalog={input.catalog}
          rowFigures={money.rowFigures}
          onFinal={money.onFinal}
          total={money.figures.bill}
          readOnly={access.readOnly}
          locked={access.locked === 'sale'}
          canAddMedicine={access.addMedicine}
          onNewOffering={access.addOffering ? input.stacks.openNewOffering : undefined}
        />
      ),
    },
    {
      id: 'payment',
      ...view.steps.payment,
      content: (
        <InvoicePaymentFields
          form={form}
          values={values}
          figures={money.figures}
          mode={input.paymentMode}
          paidSummary={view.paidSummary}
          idPrefix={input.idPrefix}
          readOnly={access.readOnly}
        />
      ),
    },
  ];
}

/**
 * The reads the form's type and party need: the catalogue and the plan. The design's "Often
 * billed" has no clinozy-be read (G-P6) and is not drawn.
 */
function useInvoiceReads(values: InvoiceFormValues, sale: boolean) {
  const patientId = values.party?.kind === 'patient' ? values.party.id : null;
  const catalog = useInvoiceCatalog(values.type, values.branchId);
  const plan = usePlan(sale ? null : patientId);
  return {
    patientId,
    catalog,
    plan: plan.data?.suggestions ?? [],
  };
}

/** Why a saved invoice opens read-only for everyone, said above its steps. */
function LockedNotice({ locked }: { locked: InvoiceDrawerAccess['locked'] }) {
  const { t } = useTranslation(INVOICE_DRAWER_NS);
  if (!locked) return null;
  return (
    <p
      role="note"
      data-testid={INVOICE_DRAWER_TEST_IDS.notice}
      className="bg-canvas text-detail text-muted-foreground-strong rounded-lg border px-3 py-2"
    >
      {t(locked === 'sale' ? K.notices.sale : K.notices.settled)}
    </p>
  );
}

/** The figures the totals strip reads of the preview. */
function totalsPreview(preview: DrawerPreview) {
  return { failure: preview.failure, retry: preview.retry };
}

/** An edit keeps its team, and so does a copy of an invoice that has one (`payments.md:139`). */
function keepsOwnTeam(input: ReturnType<typeof sessionInput>): boolean {
  return input.editing !== null || (input.copyOf?.invoice.teamIds.length ?? 0) > 0;
}

/** "⚡ Print invoice" for a saved invoice: its sheet as read, the browser's dialog after. */
function printPreset(detail: InvoiceDetail | null): (() => void) | null {
  if (!detail) return null;
  return () => {
    Promise.resolve()
      .then(() => printInvoice(detail))
      .catch(notifyError);
  };
}

/** One opening's form: what it starts on, the invoice it edits (kept in step with a Reload). */
function useSessionForm(props: InvoiceDrawerProps) {
  const { openBranches, isPending: branchesPending } = useBranches();
  const { preferences } = usePreferences();
  const today = useAppToday();
  const input = sessionInput(props);
  const branchId = defaultBranchId(openBranches, preferences.branchFilter);
  const form = useForm<InvoiceFormValues>({
    defaultValues: startingForm(props, today, branchId),
  });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  const editing = useEditingRecord({
    record: input.editing,
    form,
    formOf: invoiceFormOf,
    read: readInvoiceDetail,
  });
  return {
    input,
    branches: openBranches,
    branchesPending,
    branchId,
    form,
    values,
    isDirty,
    detail: editing.record,
    invoice: editing.record?.invoice ?? null,
    reload: editing.reload,
  };
}

/** The session's form, as {@link useSessionForm} reads it. */
type SessionForm = ReturnType<typeof useSessionForm>;

/**
 * Everything one opening derives from its form: the access, the reads and prefills, the
 * server's preview and the figures, the header's words, Quick fill and the save.
 */
/** A save that took money from a patient: the payment, and the save's hand-off for Done. */
interface InvoiceReceived {
  payment: ReceivedPayment;
  outcome: InvoiceDrawerOutcome;
}

function useSessionParts(
  session: SessionForm,
  props: InvoiceDrawerProps,
  onStep: (step: string) => void,
  onReceived: (received: InvoiceReceived) => void,
) {
  const { input, form, values, invoice, detail, branchId } = session;
  const newRecord = invoice === null;
  const sale = newRecord && values.type === 'medical';
  const access = useInvoiceAccess(invoice, newRecord && Boolean(props.sale));
  const reads = useInvoiceReads(values, sale);
  useNearExpiryDiscount(form, values.items, reads.catalog);
  usePrefillPatientName(form);
  usePrescriptionPrefill(form, {
    prescriptionId: input.prescriptionId,
    patientId: reads.patientId,
    catalog: reads.catalog.items,
  });
  const visit = useVisitPrefill(form, {
    patientId: reads.patientId,
    appointmentId: input.appointmentId,
    type: values.type,
    catalog: reads.catalog,
    branchId: values.branchId,
    branches: session.branchesPending ? null : session.branches,
  });
  useBranchPrefill(form, branchId);
  const team = useTeamPrefill({
    form,
    ownTeam: keepsOwnTeam(input),
    patientId: reads.patientId,
    sale,
  });
  const stacks = useInvoiceStacks(form);
  const fallbackBranchId = branchId ?? '';
  const live = access.resolved && !(sale || access.readOnly);
  const preview = useDrawerPreview({ values, invoice, enabled: live, fallbackBranchId });
  const money = useDrawerFigures({
    form,
    values,
    sale,
    invoice,
    readOnly: access.readOnly,
    preview,
    catalog: reads.catalog,
    floorVisible: access.floorVisible,
    openedWithLines: input.editing !== null || input.copyOf !== null,
  });
  const view = useInvoiceDrawerView({
    values,
    figures: money.figures,
    seq: invoice?.seq ?? null,
    invoice,
    sale: Boolean(props.sale),
    sessionLines: money.sessionLines,
    staff: useStaffPills(),
    branch: session.branches.find((branch) => branch.id === values.branchId) ?? null,
  });
  const quickFill = useInvoiceQuickFill({
    form,
    values,
    catalog: reads.catalog,
    presets: team.presets,
    latestRx: team.latestRx,
    plan: reads.plan,
    invoiceId: invoice?.id ?? null,
    onPrint: printPreset(detail),
  });
  const toast = useSaveToast(saveToastKind(input), input.onSaved);
  const saving = useInvoiceSave({
    form,
    invoice,
    sale,
    saleWrite: props.sale ?? null,
    fallbackBranchId,
    catalog: reads.catalog,
    figures: money.figures,
    refusedRows: preview.refusedRows,
    floorVisible: access.floorVisible,
    billedMeanwhile: visit.billedMeanwhile,
    onStep,
    onStale: newRecord ? undefined : () => void session.reload(),
    onDone: (outcome) => {
      // What is still due is the saved bill's, never the preview's (bug 193).
      const payment = paidNowReceived({
        kind: saveToastKind(input),
        sale,
        values: form.getValues(),
        fallbackBranchId,
        outcome,
      });
      if (payment) onReceived({ payment, outcome });
      else toast(outcome);
    },
  });
  return {
    sale,
    live,
    access,
    reads,
    team,
    stacks,
    preview,
    money,
    view,
    quickFill,
    saving,
  };
}

/** One opening of the drawer: the form, its catalogue, its checks and its save. */
function InvoiceDrawerSession(props: InvoiceDrawerProps) {
  const { t } = useTranslation(INVOICE_DRAWER_NS);
  const { t: tReceived } = useTranslation(PAYMENT_RECEIVED_NS);
  const idPrefix = `invoice-${useId().replace(/:/g, '')}`;
  // Every drawer opens on its first step, a prefilled patient's too (H:3840 `step`).
  const [openStep, setOpenStep] = useState<string>('party');
  const [deleting, setDeleting] = useState(false);
  const session = useSessionForm(props);
  const { form, values, invoice } = session;
  const [received, setReceived] = useState<InvoiceReceived | null>(null);
  const parts = useSessionParts(session, props, setOpenStep, setReceived);
  const { access, view, money } = parts;
  // A new clinic invoice may end in Payment received: its player and animation load meanwhile.
  const celebrates = invoice === null && !props.sale;
  useEffect(() => {
    if (celebrates) preloadPaymentReceived();
  }, [celebrates]);

  const switchType = (type: ClinicInvoiceType) => {
    form.setValue('type', type, { shouldDirty: true });
    // Switching clears the items (`payments.md:134`); only a patient bills a clinic invoice.
    form.setValue('items', [blankLine()], { shouldDirty: true });
    if (form.getValues('party')?.kind !== 'patient') parts.stacks.setParty(null);
  };

  const steps = invoiceSteps({
    form,
    values,
    view,
    money,
    catalog: parts.reads.catalog,
    access,
    paymentMode: paymentModeOf(parts.sale, invoice),
    editing: invoice !== null,
    idPrefix,
    branches: session.branches,
    stacks: parts.stacks,
    onTeamChange: parts.team.touch,
  });
  const missingParty = t(
    values.type === 'medical' ? K.errors.pickCustomer : K.errors.pickPatient,
  );
  // The type is chosen once: a sale's is Medical, a saved invoice keeps its own; a new invoice
  // switches between Clinic and Consultation only (MD28).
  const switchValue =
    props.sale || invoice || values.type === 'medical' ? null : values.type;

  if (received) {
    // Done — or any other way out — hands the saved invoice to the host, as the save did.
    const finish = () => session.input.onSaved(received.outcome);
    return (
      <RecordDrawer
        open={props.open}
        onClose={finish}
        title={tReceived(PAYMENT_RECEIVED_KEYS.title)}
        tag={displayId.invoiceNumber(received.outcome.seq)}
        content={CONTENT_PROFILE}
        tone={INVOICE_DRAWER_TONE}
        summary={t(K.toasts.created[received.outcome.type], {
          seq: received.outcome.seq,
        })}
        doneLabel={tReceived(PAYMENT_RECEIVED_KEYS.done)}
        testId={INVOICE_DRAWER_TEST_ID}
      >
        <PaymentReceived payment={received.payment} />
      </RecordDrawer>
    );
  }

  return (
    <>
      <RecordDrawer
        open={props.open}
        onClose={props.onClose}
        title={view.title}
        tag={view.tag}
        sub={view.sub}
        badges={view.badges}
        quickFill={parts.quickFill}
        headerStrip={
          switchValue && (
            <InvoiceTypeSwitch
              value={switchValue}
              onChange={switchType}
              disabled={access.readOnly}
            />
          )
        }
        footerStrip={
          <InvoiceTotals
            figures={money.figures}
            // None on a sale or a read-only invoice.
            preview={parts.live ? totalsPreview(parts.preview) : null}
          />
        }
        content={CONTENT_PROFILE}
        tone={INVOICE_DRAWER_TONE}
        steps={steps}
        openStep={openStep}
        onOpenStepChange={setOpenStep}
        onMissing={() => notify.warning(missingParty)}
        summary={view.summary}
        readOnly={access.readOnly}
        readOnlyReason={access.readOnlyReason}
        saveLabel={view.saveLabel}
        onSave={() => void parts.saving.save(false)}
        // A save waiting for the preview is a save already: "Saving…", every exit held (bug 193).
        saveState={parts.saving.isHolding ? 'saving' : parts.saving.saveState}
        onDelete={access.canDelete ? () => setDeleting(true) : undefined}
        dirty={session.isDirty}
        testId={INVOICE_DRAWER_TEST_ID}
      >
        <LockedNotice locked={access.locked} />
      </RecordDrawer>
      <OfferingQuickCreate
        open={parts.stacks.offering.isOpen}
        query={parts.stacks.offering.query}
        onClose={parts.stacks.offering.close}
        onCreated={parts.stacks.offering.complete}
      />
      {invoice && (
        <InvoiceDeleteConfirm
          invoice={invoice}
          open={deleting}
          record={view.summary}
          onClose={() => setDeleting(false)}
          onDeleted={session.input.onDeleted}
        />
      )}
    </>
  );
}

/** The Payment step's form: a sale's, a new invoice's, or a saved invoice's. */
function paymentModeOf(sale: boolean, invoice: InvoiceRecord | null) {
  if (sale) return 'sale';
  return invoice ? 'edit' : 'create';
}

/** Props of {@link InvoiceDeleteConfirm}. */
export interface InvoiceDeleteConfirmProps {
  invoice: Pick<InvoiceRecord, 'id' | 'seq'>;
  open: boolean;
  /** The confirm's record pill — the drawer's summary, a row's "Invoice #787". */
  record: string;
  onClose: () => void;
  onDeleted?: () => void;
}

/** Why clinozy-be refuses a delete, in the screen's words: money paid, a used session. */
const DELETE_REFUSALS: ReadonlyMap<string, string> = new Map([
  ['invoice_paid', K.refusals.paid],
  ['offering_in_use', K.refusals.inUseDelete],
]);

/**
 * An invoice's Delete — `payment:delete`, from Edit invoice or the patient file's Invoices row:
 * the shared reason confirm, "Delete this invoice?", the invoice in its pill (`DELETE
 * /app/invoices/:id?reason=&note=`); "Invoice #787 deleted" offers Undo for 10s (`POST
 * …/restore`, D32, `S:1546`). An invoice with money paid or a credit note (`409 invoice_paid`),
 * or a package whose session is used (`offering_in_use`), stays — said in the screen's words,
 * the confirm closed.
 */
export function InvoiceDeleteConfirm({
  invoice,
  open,
  record,
  onClose,
  onDeleted,
}: InvoiceDeleteConfirmProps) {
  const { t } = useTranslation(INVOICE_DRAWER_NS);
  const remove = useDeleteInvoice({ notifyOnError: false });
  const restore = useRestoreInvoice();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t(K.deleteTitle)}
      reason={{
        record,
        undo: {
          message: t(K.toasts.deleted, { seq: invoice.seq }),
          onUndo: () => restore.mutateAsync(invoice.id),
        },
      }}
      onConfirm={async ({ reason, note }) => {
        try {
          await remove.mutateAsync({ id: invoice.id, reason, note });
        } catch (error) {
          const refusal = DELETE_REFUSALS.get(apiErrorReason(error) ?? '');
          if (refusal) {
            // A refusal is final: the confirm closes on it — no Undo, nothing to retry.
            notify.error(t(refusal));
            onClose();
          } else notifyError(error);
          throw error;
        }
        onDeleted?.();
      }}
    />
  );
}

/**
 * The shared Invoice drawer (KICKOFF §6.9; `payments.md:132–150`; H:5051–5068) on the record
 * drawer, 840px for its item rows: New invoice / Edit invoice — or Medical's New sale, the type
 * locked — in three steps, "Patient & team" · "Items" ("Medicines") · "Payment", the type switch
 * (Clinic · Consultation; switching clears the items — a medical bill is only ever a sale, MD28,
 * so a clinic or consultation invoice never lists medicines), Quick fill, the badges (type ·
 * "Bill ₹324" · "Covers 6 sessions" · "Cash + UPI" · "Draft" / "₹324 due" / "Fully paid") and
 * the totals above the footer. A clinic or consultation invoice is clinozy-be's: the server
 * prices every line — the best live offer at the branch and date, never under the lowest price
 * — and the drawer shows its preview as the member types, never its own sums; the save creates
 * the invoice with "Paid now" as one receipt, or changes what differs with the read's
 * `updated_at`. A Medical sale is the Medical room's write, handed in (`sale`): the server draws
 * its batches and prices it, and the drawer adds up the same packs. Every opening starts a fresh
 * form.
 */
export function InvoiceDrawer(props: InvoiceDrawerProps) {
  const { session } = useDrawerSession(props.open, subjectOf(props));
  return <InvoiceDrawerSession key={session} {...props} />;
}
