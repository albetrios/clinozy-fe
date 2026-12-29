import { useId } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { expiryTone } from '@/shared/api/app/medicine-stock.ts';
import type { MedicineRow } from '@/shared/api/app/medicines-contracts.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import {
  DrawerField,
  DrawerFieldGrid,
  DrawerInfo,
  DrawerNumberInput,
  DrawerStepper,
  useDrawerFieldIds,
} from '@/shared/components/DrawerField/index.ts';
import { Picker, type PickerOption } from '@/shared/components/Picker/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import {
  RECORD_DRAWER_KEYS,
  RECORD_DRAWER_NS,
} from '@/shared/components/RecordDrawer/record-drawer.constants.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { Spinner } from '@/shared/components/ui/spinner.tsx';
import { mapApiError } from '@/shared/errors/errorHandler.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';

import { MEDICAL_KEYS } from '../../../medical.constants.ts';
import { useSupplierCatalogue } from '../../../shared/hooks/useMedicalLists/index.ts';
import { useMedicalDrawerAccess } from '../../../shared/medical-drawer-form.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';
import {
  batchDaysLeft,
  chosenSupplier,
  expiringBatch,
  type ExpiringReturnFormValues,
  type ReturningBatch,
  returnQuote,
  type ReturnSupplier,
  returnSuppliers,
} from './expiring-return.ts';
import { useExpiringReturnSave, useReturningBatch } from './use-expiring-return.ts';

const K = MEDICAL_DRAWER_KEYS.expiring;

/** A pack price's longest figure — the medicine drawer's MRP takes as many. */
const PACK_PRICE_MAX_LENGTH = 8;

/** Props of {@link ExpiringReturnDrawer}. */
export interface ExpiringReturnDrawerProps {
  /** The medicine whose expiring batch goes back; the drawer is open while one is set. */
  medicine: MedicineRow | null;
  onClose: () => void;
  testId?: string;
}

/** The clinic's suppliers as the picker lists them; a priced one reads "Bought at ₹123". */
function useSupplierOptions(suppliers: readonly ReturnSupplier[]): PickerOption[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  return suppliers.map((supplier) => ({
    key: supplier.id,
    label: supplier.name,
    sub:
      supplier.rate === null
        ? undefined
        : t(K.boughtAt, { amount: formatRupees(supplier.rate) }),
    leading: { kind: 'none' as const },
  }));
}

/** The clinic's supplier list as read: what the picker says while it loads or when it fails. */
type SupplierCatalogue = ReturnType<typeof useSupplierCatalogue>;

/** The picker's footer while more suppliers load under the priced ones. */
const moreLoadingFooter = (testId: string) => () => (
  <div className="flex justify-center border-t py-2">
    <Spinner data-testid={`${testId}-more-loading`} />
  </div>
);

/**
 * The supplier picker. The medicine's priced suppliers are there at once; while the clinic's list
 * loads the picker shows its loading rows, or a spinner under the priced ones, and a list that
 * never came says why under the field, with "Retry".
 */
function SupplierPicker({
  suppliers,
  catalogue,
  onPick,
  testId,
  ...props
}: {
  id: string;
  invalid: boolean;
  'aria-describedby': string | undefined;
  suppliers: readonly ReturnSupplier[];
  catalogue: SupplierCatalogue;
  value: string | null;
  onPick: (supplierId: string) => void;
  disabled: boolean;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const options = useSupplierOptions(suppliers);
  const loading = catalogue.isPending;
  const failed = catalogue.isError && catalogue.data === undefined;
  // Joins the read under way; the list itself then comes as `options`.
  const waitForList = async () => {
    await catalogue.refetch({ cancelRefetch: false });
    return { rows: [], next: null, hasMore: false };
  };
  return (
    <div className="flex min-w-0 flex-col">
      <Picker
        {...props}
        label={t(K.supplier)}
        options={options}
        loadOptions={loading && options.length === 0 ? waitForList : undefined}
        onChange={(id) => {
          if (id) onPick(id);
        }}
        placeholder={t(MEDICAL_DRAWER_KEYS.pickers.searchSupplier)}
        emptyText={catalogue.isSuccess ? t(MEDICAL_KEYS.suppliers.empty) : undefined}
        footer={loading && options.length > 0 ? moreLoadingFooter(testId) : undefined}
        size="md"
        testId={testId}
      />
      {failed ? (
        <RetryError
          message={mapApiError(catalogue.error)}
          onRetry={() => void catalogue.refetch()}
          isRetrying={catalogue.isFetching}
        />
      ) : null}
    </div>
  );
}

/** What the fields read. */
interface FieldsProps {
  form: UseFormReturn<ExpiringReturnFormValues>;
  idPrefix: string;
  values: ExpiringReturnFormValues;
  suppliers: readonly ReturnSupplier[];
  catalogue: SupplierCatalogue;
  supplierId: string | null;
  /** The medicine sells loose units, not whole packs. */
  loose: boolean;
  /** Units the batch holds. */
  inBatch: number;
  asksPrice: boolean;
  /** The credit in words. */
  credit: string;
  readOnly: boolean;
  testId: string;
}

/** Supplier* · a pack's price* when nothing else has one · Quantity · Credit note. */
function ExpiringFields({
  form,
  idPrefix,
  values,
  suppliers,
  catalogue,
  supplierId,
  loose,
  inBatch,
  asksPrice,
  credit,
  readOnly,
  testId,
}: FieldsProps) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const { t: tDrawer } = useTranslation(RECORD_DRAWER_NS);
  const quantityLabel = t(loose ? K.quantityUnits : K.quantity);
  const field = useDrawerFieldIds(form, idPrefix);
  const supplier = field('supplierId');
  const packPrice = field('packPrice');
  const qty = field('qty');
  return (
    <DrawerFieldGrid>
      <DrawerField
        span="full"
        label={t(K.supplier)}
        htmlFor={supplier.id}
        required
        error={supplier.error}
      >
        <SupplierPicker
          id={supplier.id}
          invalid={supplier.error !== undefined}
          aria-describedby={supplier.control['aria-describedby']}
          suppliers={suppliers}
          catalogue={catalogue}
          value={supplierId}
          onPick={(id) => {
            form.clearErrors(['supplierId', 'packPrice']);
            form.setValue('supplierId', id);
          }}
          disabled={readOnly}
          testId={`${testId}-supplier`}
        />
      </DrawerField>
      {asksPrice ? (
        <DrawerField
          span="full"
          label={t(K.packPrice)}
          htmlFor={packPrice.id}
          required
          error={packPrice.error}
        >
          <DrawerNumberInput
            {...packPrice.control}
            aria-required="true"
            value={values.packPrice}
            onValueChange={(text) => {
              form.clearErrors('packPrice');
              form.setValue('packPrice', text);
            }}
            prefix={tDrawer(RECORD_DRAWER_KEYS.currency)}
            placeholder="0"
            maxLength={PACK_PRICE_MAX_LENGTH}
            disabled={readOnly}
            data-testid={`${testId}-pack-price`}
          />
        </DrawerField>
      ) : null}
      <DrawerField span="half" label={quantityLabel} htmlFor={qty.id} error={qty.error}>
        <DrawerStepper
          {...qty.control}
          value={values.qty}
          onValueChange={(units) => {
            form.clearErrors('qty');
            form.setValue('qty', units);
          }}
          min={1}
          max={inBatch}
          suffix={t(K.of, { count: inBatch })}
          label={quantityLabel}
          disabled={readOnly}
          testId={`${testId}-qty`}
        />
      </DrawerField>
      <DrawerField span="half" label={t(K.creditNote)}>
        <DrawerInfo testId={`${testId}-credit`}>{credit}</DrawerInfo>
      </DrawerField>
    </DrawerFieldGrid>
  );
}

/** One opening of the drawer on an expiring batch. */
function ExpiringSession({
  opened,
  onClose,
  testId,
}: {
  opened: ReturningBatch;
  onClose: () => void;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const { readOnly } = useMedicalDrawerAccess(true);
  const idPrefix = `expiring-return-${useId().replace(/:/g, '')}`;
  const catalogue = useSupplierCatalogue();
  // The whole batch until fewer are asked for (`medical.md:302`).
  const form = useForm<ExpiringReturnFormValues>({
    defaultValues: { supplierId: null, qty: opened.batch.qty, packPrice: '' },
  });
  const values = useFormValues(form);
  const source = useReturningBatch({ opened, form, onClose });
  const { medicine, batch } = source.returning;
  const suppliers = returnSuppliers(medicine, catalogue.data ?? []);
  const supplier = chosenSupplier(suppliers, batch, values.supplierId);
  const quote = returnQuote(source.returning, supplier, values);
  const { start } = source;
  const startSupplierId =
    start.supplierId ?? chosenSupplier(suppliers, batch, null)?.id ?? null;
  const dirty =
    values.qty !== start.qty ||
    (quote.asksPrice && values.packPrice !== '') ||
    (values.supplierId !== null && values.supplierId !== startSupplierId);
  const { saveState, save } = useExpiringReturnSave({
    form,
    source,
    supplier,
    quote,
    onField: (field) => document.getElementById(`${idPrefix}-${field}`)?.focus(),
    onClose,
  });
  const credit = formatPaise(quote.creditPaise);
  const daysLeft = batchDaysLeft(source.returning);
  return (
    <RecordDrawer
      open
      onClose={onClose}
      title={t(K.title)}
      sub={t(
        K.sub,
        isolateValues({
          medicine: medicine.name,
          batch: batch.batchNo,
          expiry: batch.expiry,
        }),
      )}
      badges={[
        {
          id: 'credit',
          label: t(K.badges.credit, { amount: credit }),
          tone: 'sage',
        },
        {
          id: 'days',
          label: t(K.badges.daysLeft, { count: daysLeft }),
          tone: expiryTone(daysLeft),
        },
      ]}
      tone={SECTION_TONES.medical}
      summary={supplier ? t(K.summary, { supplier: supplier.name }) : ''}
      readOnly={readOnly}
      saveLabel={t(K.save)}
      onSave={() => void save()}
      saveState={saveState}
      dirty={dirty}
      testId={testId}
    >
      <ExpiringFields
        form={form}
        idPrefix={idPrefix}
        values={values}
        suppliers={suppliers}
        catalogue={catalogue}
        supplierId={supplier?.id ?? null}
        loose={medicine.unitsPerPack > 1}
        inBatch={batch.qty}
        asksPrice={quote.asksPrice}
        credit={credit}
        readOnly={readOnly}
        testId={testId}
      />
    </RecordDrawer>
  );
}

/**
 * Return expiring stock (KICKOFF §6.7 Drawers; `medical.md:297–309`;
 * H:5414–5417) — component state over Medicines, no URL (Appendix F), the
 * everyday 680px,
 * one section "Return to supplier": the medicine's expiring batch goes back to
 * a supplier (the medicine's cheapest by default, "Bought at ₹123"; every other
 * supplier of the clinic below), as many packs as the batch holds or fewer, for a
 * credit of qty × the batch's rate, else the supplier's price, else the pack's
 * price asked here.
 * "Return & take credit" records a supplier credit (`POST
 * /app/suppliers/:supplier_id/credits`, MD34): the server lowers the batch and
 * sets the credit against what the room owes that supplier, and its Account
 * lists it — "3 returned · ₹369 credit from Akshar Medicines".
 */
export function ExpiringReturnDrawer({
  medicine,
  onClose,
  testId,
}: ExpiringReturnDrawerProps) {
  const { session } = useDrawerSession(medicine !== null);
  const batch = medicine && expiringBatch(medicine);
  if (!(medicine && batch)) return null;
  return (
    <ExpiringSession
      key={`${session}-${medicine.id}`}
      opened={{ medicine, batch }}
      onClose={onClose}
      testId={testId ?? MEDICAL_DRAWER_TEST_IDS.expiring}
    />
  );
}
