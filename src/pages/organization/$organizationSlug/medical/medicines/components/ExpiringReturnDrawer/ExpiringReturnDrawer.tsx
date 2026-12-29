import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { paiseOfRupees, rupeesOfPaise } from '@/lib/number-text.ts';
import { expiryTone, unitRatePaise } from '@/shared/api/app/medicine-stock.ts';
import type { MedicineRow } from '@/shared/api/app/medicines-contracts.ts';
import { SECTION_TONES } from '@/shared/app/app-tones.ts';
import {
  DrawerField,
  DrawerFieldGrid,
  DrawerInfo,
  DrawerStepper,
} from '@/shared/components/DrawerField/index.ts';
import { Picker, type PickerOption } from '@/shared/components/Picker/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import { useRupeeFormat } from '@/shared/hooks/useRupeeFormat/index.ts';

import { useReturnExpiringStock } from '../../../shared/hooks/useMedicalFlows/index.ts';
import { useMedicalDrawerAccess } from '../../../shared/medical-drawer-form.ts';
import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWER_TEST_IDS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';

const K = MEDICAL_DRAWER_KEYS.expiring;

/** Props of {@link ExpiringReturnDrawer}. */
export interface ExpiringReturnDrawerProps {
  /** The medicine whose expiring batch goes back; the drawer is open while one is set. */
  medicine: MedicineRow | null;
  onClose: () => void;
  testId?: string;
}

/** The batch that expires first, with its stock and purchase rate. */
function expiringBatch(medicine: MedicineRow) {
  const nearest = medicine.nearest;
  if (!nearest) return null;
  const batch = medicine.batches.find((row) => row.batchNo === nearest.batchNo);
  return batch ? { ...batch, daysLeft: nearest.daysLeft } : null;
}

/**
 * This medicine's suppliers, cheapest first, each "Bought at ₹123"
 * (`medical.md:301`) — its supplier prices, which name their suppliers.
 */
function useSupplierOptions(medicine: MedicineRow): PickerOption[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  return [...medicine.supplierRates]
    .sort((a, b) => a.rate - b.rate)
    .map((rate) => ({
      key: rate.supplierId,
      label: rate.supplierName,
      sub: t(K.boughtAt, { amount: formatRupees(rate.rate) }),
      leading: { kind: 'none' as const },
    }));
}

/**
 * The credit a return previews, rupees: the units × one unit's purchase rate — the
 * batch's pack rate, else the picked supplier's price for a batch bought without one,
 * over the medicine's units per pack (change-pharmacy-record-fields D5). The server
 * works out the credit it records.
 */
function creditOf(
  medicine: MedicineRow,
  batch: { purchaseRate: number | null },
  supplierId: string | null,
  qty: number,
): number {
  const rate =
    batch.purchaseRate ??
    medicine.supplierRates.find((price) => price.supplierId === supplierId)?.rate ??
    0;
  const unitPaise = unitRatePaise(paiseOfRupees(rate), medicine.unitsPerPack);
  return rupeesOfPaise(qty * unitPaise);
}

/** One opening of the drawer on an expiring batch. */
function ExpiringSession({
  medicine,
  onClose,
  testId,
}: {
  medicine: MedicineRow;
  onClose: () => void;
  testId: string;
}) {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatRupees = useRupeeFormat();
  const { readOnly } = useMedicalDrawerAccess(true);
  const options = useSupplierOptions(medicine);
  const supplierFieldId = useId();
  const qtyFieldId = useId();
  const batch = expiringBatch(medicine);
  // The cheapest supplier until one is picked, and the whole batch (`medical.md:301–302`).
  const [picked, setPicked] = useState<string | null>(null);
  const supplierId = picked ?? options[0]?.key ?? null;
  const [qty, setQty] = useState(batch?.qty ?? 0);
  const returnStock = useReturnExpiringStock({
    oneRecord: true,
    successMessage: (result) =>
      t(K.saved, {
        count: result.qty,
        amount: formatRupees(result.amount),
        supplier: result.supplierName,
      }),
  });
  if (!batch) return null;
  const supplierName = options.find((option) => option.key === supplierId)?.label ?? '';
  const credit = creditOf(medicine, batch, supplierId, qty);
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
          label: t(K.badges.credit, { amount: formatRupees(credit) }),
          tone: 'sage',
        },
        {
          id: 'days',
          label: t(K.badges.daysLeft, { count: batch.daysLeft }),
          tone: expiryTone(batch.daysLeft),
        },
      ]}
      tone={SECTION_TONES.medical}
      summary={supplierName ? t(K.summary, { supplier: supplierName }) : ''}
      readOnly={readOnly}
      saveLabel={t(K.save)}
      onSave={() => {
        if (!supplierId || qty <= 0) return;
        returnStock.mutate(
          { supplierId, batchId: batch.id, qty },
          { onSuccess: onClose },
        );
      }}
      saveState={returnStock.isPending ? 'saving' : 'idle'}
      dirty={qty !== batch.qty || (picked !== null && picked !== options[0]?.key)}
      testId={testId}
    >
      <DrawerFieldGrid>
        <DrawerField span="full" label={t(K.supplier)} htmlFor={supplierFieldId} required>
          <Picker
            id={supplierFieldId}
            label={t(K.supplier)}
            options={options}
            value={supplierId}
            onChange={(id) => {
              if (id) setPicked(id);
            }}
            placeholder={t(MEDICAL_DRAWER_KEYS.pickers.searchSupplier)}
            disabled={readOnly}
            size="md"
            testId={`${testId}-supplier`}
          />
        </DrawerField>
        <DrawerField span="half" label={t(K.quantity)} htmlFor={qtyFieldId}>
          <DrawerStepper
            id={qtyFieldId}
            value={qty}
            onValueChange={setQty}
            min={1}
            max={batch.qty}
            suffix={t(K.of, { count: batch.qty })}
            label={t(K.quantity)}
            disabled={readOnly}
            testId={`${testId}-qty`}
          />
        </DrawerField>
        <DrawerField span="half" label={t(K.creditNote)}>
          <DrawerInfo testId={`${testId}-credit`}>{formatRupees(credit)}</DrawerInfo>
        </DrawerField>
      </DrawerFieldGrid>
    </RecordDrawer>
  );
}

/**
 * Return expiring stock (KICKOFF §6.7 Drawers; `medical.md:297–309`;
 * H:5414–5417) — component state over Medicines, no URL (Appendix F), the
 * everyday 680px,
 * one section "Return to supplier": the medicine's expiring batch goes back to
 * one of its suppliers (the cheapest by default, "Bought at ₹123"), as many
 * packs as the batch holds or fewer, for a credit of qty × the batch's rate.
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
  if (!medicine) return null;
  return (
    <ExpiringSession
      key={`${session}-${medicine.id}`}
      medicine={medicine}
      onClose={onClose}
      testId={testId ?? MEDICAL_DRAWER_TEST_IDS.expiring}
    />
  );
}
