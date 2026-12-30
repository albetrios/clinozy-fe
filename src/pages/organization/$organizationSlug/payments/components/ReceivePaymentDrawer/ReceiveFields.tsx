import type { TFunction } from 'i18next';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { displayId } from '@/shared/api/app/app-display-id.ts';
import type { Branch, InvoiceType } from '@/shared/api/app/app-schema.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import {
  DrawerChips,
  DrawerField,
  DrawerFieldGrid,
  DrawerInput,
  useDrawerFieldIds,
} from '@/shared/components/DrawerField/index.ts';
import {
  PATIENT_PICKER_KEYS,
  PATIENT_PICKER_NS,
  type PatientPick,
  PatientPicker,
} from '@/shared/components/PatientPicker/index.ts';
import { SkeletonBar } from '@/shared/components/SkeletonRows/index.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { SplitRowsField, splitsTotal } from '@/shared/forms/SplitRowsField/index.ts';
import { useOwnBranchesOnly } from '@/shared/hooks/useOwnBranchesOnly/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';

import { PAYMENTS_KEYS, PAYMENTS_NS } from '../../payments.constants.ts';
import { FieldFailure } from '../../shared/components/FieldFailure/index.ts';
import type { ReceiveFormValues } from './receive-form.ts';

const K = PAYMENTS_KEYS.receive;

/** Reference and Note limits — the API's (`reference` ≤ 60, `note` ≤ 280). */
const LIMITS = { reference: 60, note: 280 } as const;

/** An invoice the receipt can be against: its number, its type and its due (paise). */
export interface ReceiveInvoiceChoice {
  id: string;
  seq: number;
  type: InvoiceType;
  due: number;
}

/** The invoice field's state: the choices, why they could not be read, or a fixed receipt's. */
export type ReceiveInvoices =
  | { kind: 'choices'; choices: readonly ReceiveInvoiceChoice[] }
  /** No patient picked yet. */
  | { kind: 'waiting' }
  /** The picked patient's open invoices are being read. */
  | { kind: 'loading' }
  /** The open invoices could not be read. */
  | { kind: 'failed'; failure: LoadFailure };

/** Props of {@link ReceiveFields}. */
export interface ReceiveFieldsProps {
  form: UseFormReturn<ReceiveFormValues>;
  values: ReceiveFormValues;
  idPrefix: string;
  testId: string;
  /** The branches to choose from — the field shows with two or more. */
  branches: readonly Pick<Branch, 'id' | 'name' | 'tone'>[];
  /** The picked patient's open invoices, oldest first — or the edited receipt's own. */
  invoices: ReceiveInvoices;
  /** The due the rows may reach — the picked invoice's, in paise; null without one (an advance). */
  due: number | null;
  /** An edit: the patient and the invoice are the entry's. */
  editing: boolean;
  readOnly: boolean;
  onPatient: (patient: PatientPick | null) => void;
  /** An invoice picked — or none: an advance. */
  onInvoice: (invoice: ReceiveInvoiceChoice | null) => void;
}

/** "Pick the patient first" / "Nothing due": the inert chip the invoice field shows instead. */
function InertChip({ label, testId }: { label: string; testId: string }) {
  return (
    <span
      data-slot="pill"
      data-testid={testId}
      className="bg-canvas text-muted-foreground inline-flex h-6 w-fit items-center rounded-full px-2.5 text-xs font-medium"
    >
      {label}
    </span>
  );
}

/** The picked patient owes nothing — "at your branch" where the invoices are theirs only (bug 72). */
function NothingDueChip({ patientId, testId }: { patientId: string; testId: string }) {
  const { t } = useTranslation(PAYMENTS_NS);
  const { ownBranchesOnly, isPending } = useOwnBranchesOnly({
    list: 'invoices',
    patientId,
  });
  if (isPending) {
    return (
      <span aria-busy="true" data-testid={`${testId}-loading`}>
        <SkeletonBar shimmer className="h-6 w-28 rounded-full" />
      </span>
    );
  }
  return (
    <InertChip
      label={t(ownBranchesOnly ? K.nothingDueAtYourBranch : K.nothingDue)}
      testId={testId}
    />
  );
}

/**
 * "Against invoice": the open invoices as chips, peach once picked, each typed in its tooltip;
 * the picked one again clears it — an advance.
 */
function InvoiceChips({
  patientId,
  invoices,
  picked,
  onPick,
  disabled,
  editing,
  testId,
}: {
  patientId: string | null;
  invoices: ReceiveInvoices;
  picked: string | null;
  onPick: (invoice: ReceiveInvoiceChoice | null) => void;
  disabled: boolean;
  editing: boolean;
  testId: string;
}) {
  const { t } = useTranslation(PAYMENTS_NS);
  const { t: tApp } = useTranslation(APP_NS);
  const formatPaise = usePaiseFormat();
  if (invoices.kind === 'waiting') {
    return <InertChip label={t(K.pickPatientFirst)} testId={testId} />;
  }
  if (invoices.kind === 'loading') {
    return (
      <span aria-busy="true" data-testid={`${testId}-loading`}>
        <SkeletonBar shimmer className="h-6 w-28 rounded-full" />
      </span>
    );
  }
  if (invoices.kind === 'failed') {
    return (
      <FieldFailure
        failure={invoices.failure}
        message={t(K.invoicesFailed)}
        testId={testId}
      />
    );
  }
  const { choices } = invoices;
  if (choices.length === 0) {
    return editing || !patientId ? (
      <InertChip label={t(K.advance)} testId={testId} />
    ) : (
      <NothingDueChip patientId={patientId} testId={testId} />
    );
  }
  return (
    <DrawerChips
      label={t(K.invoice)}
      options={choices.map((invoice) => ({
        value: invoice.id,
        label: t(K.invoiceChip, {
          id: displayId.invoiceNumber(invoice.seq),
          due: formatPaise(invoice.due),
        }),
        tone: invoice.id === picked ? ('peach' as const) : undefined,
        hint: tApp(APP_KEYS.invoiceTypes[invoice.type]),
      }))}
      value={picked}
      clearable
      onChange={(id) => onPick(choices.find((choice) => choice.id === id) ?? null)}
      disabled={disabled}
      testId={testId}
    />
  );
}

/** The total under the rows: "Total ₹8,550", "· due ₹8,550" against an invoice, "· advance" without. */
function totalLabel(
  values: ReceiveFormValues,
  due: number | null,
  t: TFunction,
  formatPaise: (paise: number) => string,
): string {
  const total = formatPaise(splitsTotal(values.splits));
  if (due !== null) return t(K.totalDue, { total, due: formatPaise(due) });
  return values.contactId && values.invoiceId === null
    ? t(K.totalAdvance, { total })
    : t(K.total, { total });
}

/**
 * Receive payment's one section, "Who is paying" (`payments.md:95–104`;
 * H:5069–5071): Branch (with two or more open branches) · Patient (only
 * patients, with their dues) · Against invoice (the open ones, peach once
 * picked; none picked is an advance) · Amount received (Mode · Amount rows, "+ Split · add a
 * mode" until every mode is used, "Total ₹8,550 · due ₹8,550") · Reference · Note.
 */
export function ReceiveFields({
  form,
  values,
  idPrefix,
  testId,
  branches,
  invoices,
  due,
  editing,
  readOnly,
  onPatient,
  onInvoice,
}: ReceiveFieldsProps) {
  const { t } = useTranslation(PAYMENTS_NS);
  const { t: tPicker } = useTranslation(PATIENT_PICKER_NS);
  const formatPaise = usePaiseFormat();
  const field = useDrawerFieldIds(form, idPrefix);
  const patient = field('patientId');
  const splits = field('splits');
  const reference = field('reference');
  const note = field('note');
  const openCount = invoices.kind === 'choices' ? invoices.choices.length : 0;

  return (
    <DrawerFieldGrid title={t(K.section)}>
      {branches.length > 1 ? (
        <DrawerField span="half" stretch={false} label={t(K.branch)}>
          <Controller
            control={form.control}
            name="branchId"
            render={({ field: control }) => (
              <DrawerChips
                label={t(K.branch)}
                options={branches.map((branch) => ({
                  value: branch.id,
                  label: branch.name,
                  tone: branch.tone,
                }))}
                value={control.value}
                onChange={(id) => {
                  if (id) control.onChange(id);
                }}
                disabled={readOnly || editing}
                testId={`${testId}-branch`}
              />
            )}
          />
        </DrawerField>
      ) : null}
      <DrawerField
        span="half"
        label={tPicker(PATIENT_PICKER_KEYS.label)}
        htmlFor={patient.id}
        required
        hint={tPicker(PATIENT_PICKER_KEYS.hint)}
        error={patient.error}
      >
        <PatientPicker
          id={patient.id}
          aria-describedby={patient.control['aria-describedby']}
          invalid={Boolean(patient.error)}
          value={values.patientId}
          onChange={onPatient}
          disabled={readOnly || editing}
          testId={`${testId}-patient`}
        />
      </DrawerField>
      <DrawerField
        label={t(K.invoice)}
        hint={
          openCount > 1 && !editing ? t(K.invoiceOpen, { count: openCount }) : undefined
        }
      >
        <InvoiceChips
          patientId={values.patientId}
          invoices={invoices}
          picked={values.invoiceId}
          onPick={onInvoice}
          disabled={readOnly || editing}
          editing={editing}
          testId={`${testId}-invoice`}
        />
      </DrawerField>
      <DrawerField label={t(K.amount)} required error={splits.error}>
        <SplitRowsField
          control={form.control}
          label={t(K.amount)}
          rows={values.splits}
          limit={due}
          compact
          addLabel={t(K.split)}
          total={totalLabel(values, due, t, formatPaise)}
          readOnly={readOnly}
          testId={`${testId}-splits`}
        />
      </DrawerField>
      <DrawerField
        span="third"
        label={t(K.reference)}
        htmlFor={reference.id}
        hint={t(K.referenceHint)}
        error={reference.error}
      >
        <DrawerInput
          {...reference.control}
          {...form.register('reference')}
          capitalize={false}
          maxLength={LIMITS.reference}
          placeholder={t(K.referencePlaceholder)}
          autoComplete="off"
          readOnly={readOnly}
          data-testid={`${testId}-reference`}
        />
      </DrawerField>
      <DrawerField span="half" label={t(K.note)} htmlFor={note.id} error={note.error}>
        <DrawerInput
          {...note.control}
          {...form.register('note')}
          maxLength={LIMITS.note}
          placeholder={t(K.notePlaceholder)}
          autoComplete="off"
          readOnly={readOnly}
          dictation
          data-testid={`${testId}-note`}
        />
      </DrawerField>
    </DrawerFieldGrid>
  );
}
