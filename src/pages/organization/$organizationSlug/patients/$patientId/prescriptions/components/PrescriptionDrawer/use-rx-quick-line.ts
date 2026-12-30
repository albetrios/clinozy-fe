import { useMemo } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { medicineForm } from '@/shared/api/app/medicines-contracts.ts';
import type {
  RxCatalog,
  RxCatalogMedicine,
} from '@/shared/api/app/prescriptions-contracts.ts';
import type {
  QuickLineItem,
  QuickLineProps,
} from '@/shared/components/QuickLine/index.ts';
import { useMedicineUnits } from '@/shared/hooks/useMedicineUnits/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import {
  RX_PLACES,
  rxCountOf,
  rxDoseValue,
  type RxFormValues,
  rxIsSkinMedicine,
  rxLineFor,
  rxQtyFor,
  rxRepeatedLineOf,
  steppedRxLines,
} from './rx-form.ts';
import {
  browseRxMedicines,
  matchRxMedicines,
  parseRxLine,
  type RxBrowseGroup,
  type RxLineValues,
  typedRxName,
} from './rx-quick-line.ts';
import { useRxAddLines } from './use-rx-add-lines.ts';
import { useRxLabels } from './use-rx-labels.ts';

const K = RX_KEYS;

/**
 * Browse's groups (H:3797): All · Oral · Topical — the clinic's "Often prescribed" has no read
 * (G4).
 */
const GROUPS: readonly RxBrowseGroup[] = ['all', 'oral', 'topical'];

/** A name typed without the store's medicine behind it. */
const typedMedicine = (name: string): RxCatalogMedicine => ({
  name,
  medicineId: null,
  composition: null,
  stock: null,
  form: medicineForm(name),
  last: null,
});

/** A store medicine's stock — "8 in stock", "Out of stock · 10 expired"; none for a typed name. */
export function useRxStockWords() {
  const { t } = useTranslation(RX_NS);
  const units = useMedicineUnits();
  return ({ stock, expired = 0 }: RxCatalogMedicine): string | undefined => {
    if (stock === null) return undefined;
    const line = stock > 0 ? t(K.quick.inStock, { count: stock }) : t(K.quick.outOfStock);
    // The prescription counts units: the pack size is the store's to know
    return [line, units.expired(expired, 1)].filter(Boolean).join(' · ');
  };
}

/** The pills a typed line shows, in the drawer's words — the quick line's and the Pad's. */
export function useRxLineTags() {
  const { t } = useTranslation(RX_NS);
  const labels = useRxLabels();
  /** `skin`: the line's medicine is a tube or a bottle, which days never count (D11). */
  return (values: RxLineValues, skin: boolean) => {
    const counted = skin ? null : rxQtyFor(rxDoseValue(values.dose), values.days ?? null);
    const qty = values.qty ?? counted;
    const place = RX_PLACES.find((candidate) => candidate.bodyPart === values.where);
    let when: string | undefined;
    if (values.when) {
      when = labels.when(
        values.when.kind === 'meal' ? values.when.meal : values.when.timing,
      );
    }
    return [
      values.dose ? labels.dose(rxDoseValue(values.dose)) : undefined,
      when,
      place ? labels.where(place.key) : undefined,
      values.days ? t(K.daysNote, { count: values.days }) : undefined,
      qty ? t(K.quick.qty, { qty }) : undefined,
    ].filter((tag): tag is string => Boolean(tag));
  };
}

/**
 * The Rx quick line's grammar and catalogue (KICKOFF §6.6 step 2; H:4806):
 * the `__czRxMods` parser, the medicines matched and browsed with the
 * patient's last dosage and the store's stock, the parsed pills, and every
 * add writing the form's lines — a pick fills the first blank row ("Flubolt
 * 400 added"). No MRP until the rupee formatter (F10); no "Often prescribed"
 * (G4).
 */
export function useRxQuickLine(
  form: UseFormReturn<RxFormValues>,
  catalog: RxCatalog | undefined,
  items: RxFormValues['items'],
): QuickLineProps<RxCatalogMedicine, RxLineValues> {
  const { t } = useTranslation(RX_NS);
  const labels = useRxLabels();
  const tags = useRxLineTags();
  const stockOf = useRxStockWords();
  const medicines = useMemo(() => catalog?.medicines ?? [], [catalog]);
  const toItem = (medicine: RxCatalogMedicine): QuickLineItem<RxCatalogMedicine> => {
    const dosage = medicine.last
      ? labels.directions(rxRepeatedLineOf(medicine.last, medicine)) ||
        t(K.quick.lastSaved)
      : t(K.quick.noDosage);
    return {
      key: medicine.name,
      label: medicine.name,
      sub: [dosage, stockOf(medicine)].filter(Boolean).join(' · '),
      data: medicine,
    };
  };

  const { addLines } = useRxAddLines(form);
  const add = (medicine: RxCatalogMedicine, values: RxLineValues) => {
    // Not added: the prescription is full, and the line keeps what was typed.
    if (addLines([rxLineFor(medicine, values)]).length === 0) return false;
    notify.success(t(K.quick.added, { name: medicine.name }));
    return true;
  };

  return {
    placeholder: t(K.quick.placeholder),
    hint: t(K.quick.hint),
    parse: (text) => {
      const { words, values } = parseRxLine(text, medicines);
      // The best match says whether it is a tube, as the line it would add does.
      const [best] = matchRxMedicines(medicines, words);
      const skin = rxIsSkinMedicine(best ?? { name: words.join(' ') });
      return { words, values, tags: tags(values, skin) };
    },
    matches: (words) => matchRxMedicines(medicines, words).map(toItem),
    status: catalog === undefined ? 'loading' : 'ready',
    typedName: (words) => typedRxName(medicines, words),
    onPick: add,
    onCreate: (name, values) => add(typedMedicine(name), values),
    browse: {
      groups: GROUPS.map((id) => ({ id, label: t(K.quick.groups[id]) })),
      tiles: (group, words) =>
        browseRxMedicines(medicines, group as RxBrowseGroup, words).map(toItem),
      count: (item) => rxCountOf(items, item.data.name),
      added: medicines.filter((medicine) => rxCountOf(items, medicine.name) > 0).length,
      onStep: (item, step) => {
        const current = form.getValues('items');
        if (step === 1 && rxCountOf(current, item.data.name) === 0) {
          addLines([rxLineFor(item.data, {})]);
          return;
        }
        form.setValue('items', steppedRxLines(current, item.data, step), {
          shouldDirty: true,
        });
      },
      newItem: {
        placeholder: t(K.quick.newMedicine),
        onAdd: (name) => add(typedMedicine(name), {}),
      },
    },
    testId: 'rx-quick-line',
  };
}
