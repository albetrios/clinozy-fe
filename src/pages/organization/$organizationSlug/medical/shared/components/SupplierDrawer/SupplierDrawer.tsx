import type { TFunction } from 'i18next';
import { useId, useState } from 'react';
import { Controller, useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { formatAppPhone } from '@/shared/app/app-phone.ts';
import {
  phoneDigitsOf,
  phoneIsInvalid,
  storedPhoneOf,
} from '@/shared/app/app-phone-field.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import {
  DrawerField,
  DrawerFieldGrid,
  DrawerInfo,
  DrawerInput,
  DrawerPhoneInput,
  DrawerStepBody,
  DrawerTextarea,
  useDrawerFieldIds,
} from '@/shared/components/DrawerField/index.ts';
import type { DrawerStep } from '@/shared/components/DrawerSteps/index.ts';
import {
  PATIENT_DRAWER_KEYS,
  PATIENT_DRAWER_NS,
} from '@/shared/components/PatientDrawer/patient-drawer.constants.ts';
import type { QuickFillItem } from '@/shared/components/QuickFillRow/index.ts';
import {
  RecordDrawer,
  RecordDrawerPending,
} from '@/shared/components/RecordDrawer/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { SkeletonRows } from '@/shared/components/SkeletonRows/index.ts';
import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import {
  type EditingRecordRead,
  useEditingRecord,
} from '@/shared/hooks/useEditingRecord/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  useCreateSupplier,
  useSupplierAccount,
  useUpdateSupplier,
} from '../../hooks/useMedicalPartners/index.ts';
import {
  type MedicalPickers,
  useMedicalPickers,
} from '../../hooks/useMedicalPickers/index.ts';
import type { OpenMedicalChild } from '../../hooks/useMedicalStack/index.ts';
import { fetchSupplier, medicalQueryKeys } from '../../medical-api.ts';
import type { SupplierRow } from '../../medical-contracts.ts';
import {
  emailIsInvalid,
  textOrNull,
  useMedicalDrawerAccess,
} from '../../medical-drawer-form.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../medical-drawers.constants.ts';
import type { SupplierInput } from '../../medical-records-contracts.ts';
import { MedicalDeleteConfirm } from '../MedicalDeleteConfirm/index.ts';
import { MedicalPartnerPicker } from '../MedicalPartnerPicker/index.ts';
import { SupplierAccountRows } from './SupplierAccountRows.tsx';

const K = MEDICAL_DRAWER_KEYS.supplier;

/** A new supplier: six light fields, 560px (`medical.md:336`). */
const CREATE_PROFILE = { fieldCount: 6 } as const;
/** Editing adds the Account rows: an items table, 840px. */
const EDIT_PROFILE = { fieldCount: 8, hasItems: true } as const;

const NAME_MAX = 120;
const GST_MAX = 20;
/** clinozy-be's limits on a supplier's email and address (change-pharmacy-record-fields D9). */
const EMAIL_MAX = 120;
const ADDRESS_MAX = 240;

/**
 * The form: the agency's name, its mobile's digits, its GSTIN, its email and address, the makers
 * it distributes.
 */
interface SupplierFormValues {
  name: string;
  phone: string;
  gstNumber: string;
  email: string;
  address: string;
  manufacturerIds: string[];
}

/** What a New supplier opens with: the picker's text, and the makers it came from. */
export interface SupplierPrefill {
  name?: string;
  manufacturerIds?: readonly string[];
}

/** What every use of the drawer passes. */
interface SupplierDrawerBaseProps {
  open: boolean;
  /** Every exit once the dirty guard lets it through — and after a save or a delete. */
  onClose: () => void;
  /** Stacked on another drawer: "Back", "Add supplier", no "full details" of its own. */
  stacked?: boolean;
  /** The saved record — a stacked child hands it to the field that asked. */
  onSaved?: (supplier: SupplierRow) => void;
  /** Opens a manufacturer on top for "full details"; a stacked drawer passes none. */
  openChild?: OpenMedicalChild;
  /** Quick fill's "New purchase order" (edit): a new order for this supplier. */
  onNewOrder?: (supplierId: string) => void;
  /**
   * Quick fill's "Pay ₹827" (edit, while something is due; Q-M1): Send payment
   * on the supplier's oldest open order. Passed only to members who may pay.
   */
  onPay?: (supplier: SupplierRow) => void;
  testId?: string;
}

/** Props of {@link SupplierDrawer}: New supplier, or Edit supplier once loaded. */
export type SupplierDrawerProps = SupplierDrawerBaseProps &
  (
    | { mode: 'create'; prefill?: SupplierPrefill }
    | {
        mode: 'edit';
        supplier: SupplierRow | undefined;
        /** Why the record could not be read, shown in the skeleton's place. */
        failure?: LoadFailure | null;
      }
  );

/** A new supplier's form. */
function emptyForm(prefill: SupplierPrefill = {}): SupplierFormValues {
  return {
    name: (prefill.name ?? '').trim().slice(0, NAME_MAX),
    phone: '',
    gstNumber: '',
    email: '',
    address: '',
    manufacturerIds: [...(prefill.manufacturerIds ?? [])],
  };
}

/** A saved supplier's form. */
function formOf(supplier: SupplierRow): SupplierFormValues {
  return {
    name: supplier.name,
    phone: phoneDigitsOf(supplier.phone),
    gstNumber: supplier.gstNumber ?? '',
    email: supplier.email ?? '',
    address: supplier.address ?? '',
    manufacturerIds: [...supplier.manufacturerIds],
  };
}

/** The contract's fields for a form. */
function inputOf(values: SupplierFormValues): SupplierInput {
  return {
    name: values.name.trim(),
    phone: storedPhoneOf(values.phone),
    gstNumber: textOrNull(values.gstNumber),
    email: textOrNull(values.email),
    address: textOrNull(values.address),
    manufacturerIds: values.manufacturerIds,
  };
}

/** What the steps' bodies read. */
interface BodyProps {
  form: UseFormReturn<SupplierFormValues>;
  idPrefix: string;
  testId: string;
  pickers: MedicalPickers;
  openChild?: OpenMedicalChild;
}

/**
 * SUPPLIER: Agency name* · Phone · GST number (`medical.md:194–196`) · Email · Address
 * (change-pharmacy-record-fields D9).
 */
function SupplierFields({ form, idPrefix, testId }: BodyProps) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const field = useDrawerFieldIds(form, idPrefix);
  const name = field('name');
  const phone = field('phone');
  const gst = field('gstNumber');
  const email = field('email');
  const address = field('address');
  return (
    <DrawerFieldGrid>
      <DrawerField
        span="half"
        stretch={false}
        label={t(K.fields.name)}
        htmlFor={name.id}
        required
        error={name.error}
      >
        <DrawerInput
          {...name.control}
          {...form.register('name')}
          aria-required="true"
          maxLength={NAME_MAX}
          autoComplete="off"
          data-testid={`${testId}-name`}
        />
      </DrawerField>
      <DrawerField
        span="half"
        label={t(K.fields.phone)}
        hint={t(K.fields.phoneHint)}
        htmlFor={phone.id}
        error={phone.error}
      >
        <Controller
          control={form.control}
          name="phone"
          render={({ field: control }) => (
            <DrawerPhoneInput
              {...phone.control}
              value={control.value}
              onChange={control.onChange}
              onBlur={control.onBlur}
              data-testid={`${testId}-phone`}
            />
          )}
        />
      </DrawerField>
      <DrawerField span="third" label={t(K.fields.gst)} htmlFor={gst.id}>
        <DrawerInput
          {...gst.control}
          {...form.register('gstNumber')}
          capitalize={false}
          maxLength={GST_MAX}
          autoComplete="off"
          data-testid={`${testId}-gst`}
        />
      </DrawerField>
      <DrawerField
        span="half"
        label={t(K.fields.email)}
        htmlFor={email.id}
        error={email.error}
      >
        <DrawerInput
          {...email.control}
          {...form.register('email')}
          type="email"
          capitalize={false}
          maxLength={EMAIL_MAX}
          placeholder={t(K.fields.emailPlaceholder)}
          autoComplete="off"
          data-testid={`${testId}-email`}
        />
      </DrawerField>
      <DrawerField span="full" label={t(K.fields.address)} htmlFor={address.id}>
        <DrawerTextarea
          {...address.control}
          {...form.register('address')}
          rows={2}
          maxLength={ADDRESS_MAX}
          autoComplete="off"
          data-testid={`${testId}-address`}
        />
      </DrawerField>
    </DrawerFieldGrid>
  );
}

/** DISTRIBUTES: the makers it supplies, pick any (`medical.md:197`). */
function DistributesFields({ form, idPrefix, testId, pickers, openChild }: BodyProps) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const field = useDrawerFieldIds(form, idPrefix);
  const makers = field('manufacturerIds');
  return (
    <DrawerFieldGrid>
      <DrawerField
        label={t(K.fields.manufacturers)}
        hint={t(K.fields.manufacturersHint)}
        htmlFor={makers.id}
      >
        <Controller
          control={form.control}
          name="manufacturerIds"
          render={({ field: control }) => (
            <MedicalPartnerPicker
              kind="manufacturer"
              multiple
              id={makers.id}
              label={t(K.fields.manufacturers)}
              value={control.value}
              onChange={control.onChange}
              pickers={pickers}
              openChild={openChild}
              testId={`${testId}-manufacturers`}
            />
          )}
        />
      </DrawerField>
    </DrawerFieldGrid>
  );
}

/** "₹827 · 5 days" / "Nothing due", "1 order · ₹4,236" / "No orders yet". */
function useAccountWords(supplier: SupplierRow | null) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  if (!supplier) return null;
  return {
    payable:
      supplier.payable > 0
        ? t(K.fields.payableValue, {
            amount: formatRupees(supplier.payable),
            count: supplier.ageingDays ?? 0,
          })
        : t(K.fields.nothingDue),
    orders:
      supplier.orderCount > 0
        ? t(K.fields.ordersValue, {
            count: supplier.orderCount,
            amount: formatRupees(supplier.orderTotal),
          })
        : t(K.fields.noOrders),
  };
}

/** ACCOUNT (edit): what is owed and ordered, then every order and credit (`medical.md:198–200`). */
function AccountFields({ supplier, testId }: { supplier: SupplierRow; testId: string }) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const words = useAccountWords(supplier);
  const account = useSupplierAccount(supplier.id);
  const failure = queryFailure(account);
  if (!words) return null;
  return (
    <DrawerFieldGrid>
      <DrawerField span="half" label={t(K.fields.payable)}>
        <DrawerInfo testId={`${testId}-payable`}>{words.payable}</DrawerInfo>
      </DrawerField>
      <DrawerField span="half" label={t(K.fields.orders)}>
        <DrawerInfo testId={`${testId}-orders`}>{words.orders}</DrawerInfo>
      </DrawerField>
      <DrawerField>
        {failure ? <RetryError {...failure} /> : null}
        {account.isPending && !failure ? (
          <SkeletonRows rows={2} label={t(K.fields.orders)} />
        ) : null}
        {account.data ? (
          <SupplierAccountRows rows={account.data} testId={`${testId}-account`} />
        ) : null}
      </DrawerField>
    </DrawerFieldGrid>
  );
}

/** The labels of the picked makers, with their tones. */
function makerPills(pickers: MedicalPickers, ids: readonly string[]) {
  const byId = new Map(pickers.manufacturers.map((option) => [option.key, option]));
  return ids.flatMap((id) => {
    const option = byId.get(id);
    return option ? [{ label: option.label, tone: option.tone }] : [];
  });
}

/** The step cards — Supplier → Distributes, and Account when editing. */
function useSteps(
  body: BodyProps,
  values: SupplierFormValues,
  supplier: SupplierRow | null,
  readOnly: boolean,
): DrawerStep[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const name = values.name.trim();
  const phone = storedPhoneOf(values.phone);
  const phoneText = phone ? formatAppPhone(phone) : '';
  const gst = values.gstNumber.trim();
  const email = values.email.trim();
  const address = values.address.trim();
  const { t: tPatient } = useTranslation(PATIENT_DRAWER_NS);
  // The save's own checks, so the step never reads done while Save would stop on one.
  const problems = [
    ...(phoneIsInvalid(values.phone)
      ? [tPatient(PATIENT_DRAWER_KEYS.mobileInvalid)]
      : []),
    ...(emailIsInvalid(values.email) ? [t(K.fields.emailInvalid)] : []),
  ];
  const makers = makerPills(body.pickers, values.manufacturerIds);
  const account = useAccountWords(supplier);
  const steps: DrawerStep[] = [
    {
      id: 'supplier',
      title: t(K.steps.supplier),
      peek: [
        { kind: 'value', label: t(K.fields.name), value: name },
        { kind: 'value', label: t(K.fields.phone), value: phoneText },
        { kind: 'value', label: t(K.fields.gst), value: gst },
        { kind: 'value', label: t(K.fields.email), value: email },
        { kind: 'value', label: t(K.fields.address), value: address },
      ],
      missing: name ? [] : [t(K.fields.name)],
      problems,
      content: (
        <DrawerStepBody readOnly={readOnly}>
          <SupplierFields {...body} />
        </DrawerStepBody>
      ),
    },
    {
      id: 'distributes',
      title: t(K.steps.distributes),
      peek: [{ kind: 'multi', label: t(K.fields.manufacturers), values: makers }],
      content: (
        <DrawerStepBody readOnly={readOnly}>
          <DistributesFields {...body} />
        </DrawerStepBody>
      ),
    },
  ];
  if (supplier && account) {
    steps.push({
      id: 'account',
      title: t(K.steps.account),
      peek: [
        { kind: 'value', label: t(K.fields.payable), value: account.payable },
        { kind: 'value', label: t(K.fields.orders), value: account.orders },
      ],
      content: <AccountFields supplier={supplier} testId={body.testId} />,
    });
  }
  return steps;
}

/** The step that holds a field the save stopped on. */
const stepOfField = (field: string) =>
  field === 'manufacturerIds' ? 'distributes' : 'supplier';

/**
 * The header's Quick fill (edit; `medical.md:203`): "⚡ New purchase order"
 * (sky) and, while the supplier is owed money, "⚡ Pay ₹827" (sage) — Send
 * payment on its oldest open order (Q-M1).
 */
function quickFillOf(
  supplier: SupplierRow | null,
  actions: Pick<SupplierDrawerBaseProps, 'onNewOrder' | 'onPay'>,
  t: TFunction,
  formatRupees: (rupees: number) => string,
): QuickFillItem[] | undefined {
  if (!supplier) return undefined;
  const { onNewOrder, onPay } = actions;
  const items: QuickFillItem[] = [];
  if (onNewOrder) {
    items.push({
      id: 'new-order',
      label: t(K.quickFill.newOrder),
      tone: 'sky',
      onSelect: () => onNewOrder(supplier.id),
    });
  }
  if (onPay && supplier.payable > 0) {
    items.push({
      id: 'pay',
      label: t(K.quickFill.pay, { amount: formatRupees(supplier.payable) }),
      tone: 'sage',
      onSelect: () => onPay(supplier),
    });
  }
  return items.length > 0 ? items : undefined;
}

/**
 * The supplier read again past the cache — a save refused as stale (`409 record_changed`, the
 * toast's "Reload") starts the form over on what was saved. The key is the one the page reads
 * the drawer's record under, so the page has the fresh copy too.
 */
const readSupplier = (
  supplier: SupplierRow,
  organizationId: string | null,
): EditingRecordRead<SupplierRow> => ({
  queryKey: medicalQueryKeys.supplier(organizationId, supplier.id),
  queryFn: () => fetchSupplier(supplier.id),
});

/** The save: a new record or an edit against the version read, and "Reload" when it is stale. */
function useSupplierSave({
  form,
  record,
  reload,
  onStep,
  onDone,
}: {
  form: UseFormReturn<SupplierFormValues>;
  record: SupplierRow | null;
  reload: () => Promise<void>;
  /** Open the step that holds a field a check or the server named. */
  onStep: (stepId: string) => void;
  onDone: (saved: SupplierRow) => void;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const { t: tPatient } = useTranslation(PATIENT_DRAWER_NS);
  const create = useCreateSupplier({
    oneRecord: true,
    notifyOnError: false,
    successMessage: t(K.saved),
  });
  const update = useUpdateSupplier({ notifyOnError: false, successMessage: t(K.saved) });
  return useDrawerSave<SupplierFormValues, SupplierRow>({
    form,
    fieldOrder: ['name', 'phone', 'gstNumber', 'email', 'address', 'manufacturerIds'],
    toastId: 'supplier-save-failed',
    onStale: record ? () => void reload() : undefined,
    check: (current) => {
      if (phoneIsInvalid(current.phone)) {
        return {
          fields: ['phone'],
          message: tPatient(PATIENT_DRAWER_KEYS.mobileInvalid),
        };
      }
      return emailIsInvalid(current.email)
        ? { fields: ['email'], message: t(K.fields.emailInvalid) }
        : null;
    },
    onField: (field) => onStep(stepOfField(field)),
    write: () => {
      const input = inputOf(form.getValues());
      return record ? update.mutateAsync({ record, input }) : create.mutateAsync(input);
    },
    onDone,
  });
}

/** One opening of the drawer: the form, its steps and its save. */
function SupplierSession({
  open,
  onClose,
  supplier,
  prefill,
  stacked = false,
  onSaved,
  openChild,
  onNewOrder,
  onPay,
  testId,
}: SupplierDrawerBaseProps & {
  supplier: SupplierRow | null;
  prefill?: SupplierPrefill;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  const idPrefix = `supplier-${useId().replace(/:/g, '')}`;
  const { readOnly, canDelete } = useMedicalDrawerAccess(supplier !== null);
  const pickers = useMedicalPickers();
  const form = useForm<SupplierFormValues>({
    defaultValues: supplier ? formOf(supplier) : emptyForm(prefill),
  });
  // The supplier the save guards with its `updated_at`. What it is owed and has ordered stays the
  // page's latest read (`supplier`): a payment moves it with no change to the supplier, and
  // "Reload" refreshes that read as well.
  const { record, reload } = useEditingRecord({
    record: supplier,
    form,
    formOf,
    read: readSupplier,
  });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  const [openStep, setOpenStep] = useState<string>('supplier');
  const [deleting, setDeleting] = useState(false);

  const { saveState, save } = useSupplierSave({
    form,
    record,
    reload,
    onStep: setOpenStep,
    onDone: (saved) => (onSaved ? onSaved(saved) : onClose()),
  });

  const steps = useSteps(
    { form, idPrefix, testId, pickers, openChild },
    values,
    supplier,
    readOnly,
  );
  const summary = values.name.trim();
  // Nothing payable; an open credit or an order still to receive is the server's refusal.
  const deletable = canDelete && !stacked && supplier !== null && supplier.payable === 0;

  return (
    <>
      <RecordDrawer
        open={open}
        onClose={onClose}
        title={t(record ? K.title.edit : K.title.create)}
        sub={t(K.sub)}
        quickFill={
          stacked
            ? undefined
            : quickFillOf(supplier, { onNewOrder, onPay }, t, formatRupees)
        }
        content={record ? EDIT_PROFILE : CREATE_PROFILE}
        tone={SECTION_TONES.medical}
        steps={steps}
        openStep={openStep}
        onOpenStepChange={setOpenStep}
        onMissing={() => notify.warning(t(MEDICAL_DRAWER_KEYS.addName))}
        summary={summary}
        readOnly={readOnly}
        stacked={stacked}
        saveLabel={t(record ? MEDICAL_DRAWER_KEYS.saveChanges : K.save)}
        onSave={() => void save()}
        saveState={saveState}
        onDelete={deletable ? () => setDeleting(true) : undefined}
        dirty={isDirty}
        testId={testId}
      />
      {record ? (
        <MedicalDeleteConfirm
          target={
            deleting
              ? {
                  kind: 'supplier',
                  id: record.id,
                  name: record.name,
                  record: summary,
                }
              : null
          }
          onClose={() => setDeleting(false)}
          onDeleted={onClose}
        />
      ) : null}
    </>
  );
}

/**
 * New / Edit supplier (KICKOFF §6.7 Drawers; `medical.md:190–206`) on the
 * shared record drawer: "Supplier" — Agency name*, a "+91" mobile, the GSTIN,
 * the email and the address — then "Distributes", the makers it supplies (pickable, quick-added or created
 * in full on top). Editing widens to 840px for "Account": what it is owed and
 * for how long, its orders, and every order and credit as rows; Quick fill
 * offers "New purchase order". An Account that could not be read says why in its rows' place,
 * with "Try again". Delete only with nothing due and no order left
 * to settle; "Supplier saved"; a save over someone else's offers "Reload".
 * Stacked on another drawer it reads "Back" · "Add supplier" and hands the new
 * supplier back.
 */
export function SupplierDrawer(props: SupplierDrawerProps) {
  const { session } = useDrawerSession(props.open);
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const testId = props.testId ?? MEDICAL_DRAWER_TEST_IDS.supplier;
  if (props.mode === 'edit' && !props.supplier) {
    return (
      <RecordDrawerPending
        open={props.open}
        onClose={props.onClose}
        title={t(K.title.edit)}
        sub={t(K.sub)}
        recordLabel={t(MEDICAL_DRAWER_KEYS.records.supplier)}
        content={EDIT_PROFILE}
        failure={props.failure}
        testId={testId}
      />
    );
  }
  const supplier = props.mode === 'edit' ? (props.supplier ?? null) : null;
  return (
    <SupplierSession
      key={`${session}-${supplier?.id ?? 'new'}`}
      {...props}
      supplier={supplier}
      prefill={props.mode === 'create' ? props.prefill : undefined}
      testId={testId}
    />
  );
}
