import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import {
  BATCH_PACKS_MAX,
  type MedicineRow,
} from '@/shared/api/app/medicines-contracts.ts';
import type { PickerOption } from '@/shared/components/Picker/index.ts';
import { useMedicineCatalogue } from '@/shared/hooks/useMedicines/index.ts';
import { useMedicineUnits } from '@/shared/hooks/useMedicineUnits/index.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';

import {
  MEDICAL_DRAWER_KEYS,
  MEDICAL_DRAWERS_NS,
} from '../../../shared/medical-drawers.constants.ts';
import { pricedBy, type SuggestedRate, suggestedRateOf } from './purchase-order-form.ts';

/*
 * A purchase line's medicine (`medical.md:261`) — the purchase order's rows
 * and Receive goods' unexpected lines (H:5388) pick it, and ask for its rate,
 * the same way. The picker itself is `OrderMedicineCell`.
 */

const K = MEDICAL_DRAWER_KEYS.purchaseOrder;

/**
 * The medicine picker's options (`medical.md:261`): with a supplier picked,
 * the medicines it prices first ("From K R Medical Agency") then "Other
 * medicines"; each "8 in stock · ALVI" ("6 packs + 4 in stock" for one sold
 * loose) or "Out of stock · DERM", the rate the line would start at — by the
 * order's GST switch — at the end.
 */
export function useMedicineOptions(
  supplierId: string | null,
  supplierName: string | undefined,
  gstInclusive: boolean,
): PickerOption<MedicineRow>[] {
  const { t } = useTranslation(MEDICAL_DRAWERS_NS);
  const formatPaise = usePaiseFormat();
  const units = useMedicineUnits();
  const medicines = useMedicineCatalogue().data ?? [];
  const fromSupplier = supplierName
    ? t(K.fields.fromSupplier, { supplier: supplierName })
    : undefined;
  const option = (row: MedicineRow, group?: string): PickerOption<MedicineRow> => {
    const maker = row.manufacturer?.name ?? '';
    const { rate } = suggestedRateOf(row, supplierId, gstInclusive);
    const { sellable, expired } = row.stockParts;
    const loose = units.packs(sellable, row.unitsPerPack);
    const inStock =
      loose === null
        ? t(K.fields.inStock, { count: sellable, maker })
        : t(K.fields.inStockLoose, { stock: loose, maker });
    return {
      key: row.id,
      label: row.name,
      sub: [
        sellable > 0 ? inStock : t(K.fields.outOfStock, { maker }),
        units.expired(expired, row.unitsPerPack),
      ]
        .filter(Boolean)
        .join(' · '),
      meta: rate > 0 ? formatPaise(rate) : undefined,
      group,
      keywords: [row.composition ?? '', maker],
      leading: { kind: 'none' },
      data: row,
    };
  };
  if (!fromSupplier) return medicines.map((row) => option(row));
  const priced = (row: MedicineRow) => pricedBy(row, supplierId);
  const others = t(K.fields.otherMedicines);
  return [
    ...medicines.filter(priced).map((row) => option(row, fromSupplier)),
    ...medicines.filter((row) => !priced(row)).map((row) => option(row, others)),
  ];
}

/**
 * The medicine a line takes: its id (or a typed one's key) and name, the rate it starts at and the
 * MRP the packs are taken to carry.
 */
export interface OrderLineMedicine {
  id: string;
  name: string;
  /** The supplier's rate for it by the order's GST switch, else its best, paise; 0 for one just typed or made. */
  rate: number;
  /** The rate as filled in ({@link SuggestedRate}); null for a medicine just typed or made. */
  suggested: SuggestedRate | null;
  /** Its GST rate — a typed or just-made one's is the quick medicine's (12). */
  gstPercent: number;
  /** Its MRP, paise — the packs' printed MRP until the desk changes it (D8); 0 when not known. */
  mrp: number;
}

/**
 * "Enter the rate for Epriva Tab" — or, for several, "Enter the rate for 2
 * medicines": the names of the lines with no rate, in order.
 */
export function rateMessage(
  names: readonly (string | undefined)[],
  t: TFunction,
): string {
  const [name] = names;
  if (names.length === 1 && name) return t(K.rateFor, { name });
  return t(K.rateForCount, { count: names.length });
}

/**
 * "Vitamin D3: up to 9999 packs, free ones included" — or, for several medicines, the same with no
 * name (bug 58).
 */
export function packsMessage(
  names: readonly (string | undefined)[],
  t: TFunction,
): string {
  const [name, ...others] = new Set(names);
  if (name && others.length === 0) {
    return t(K.tooManyPacksFor, { name, max: BATCH_PACKS_MAX });
  }
  return t(K.fields.tooManyPacks, { max: BATCH_PACKS_MAX });
}
