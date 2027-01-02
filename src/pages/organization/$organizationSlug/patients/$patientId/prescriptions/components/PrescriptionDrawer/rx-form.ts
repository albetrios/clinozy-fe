import type {
  BodyPart,
  PrescriptionItem,
  RxMeal,
  RxTiming,
} from '@/shared/api/app/app-schema.ts';
import { medicineForm } from '@/shared/api/app/medicines-contracts.ts';
import {
  type PrescriptionFields,
  type PrescriptionRecord,
  type RxCatalogMedicine,
  rxNewQuantity,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { RX_MAX_DAYS } from '@/shared/api/app/rx-days.ts';
import {
  quickLineCount,
  withQuickLineRow,
  withSteppedQuickLineRow,
} from '@/shared/components/QuickLine/index.ts';

import { dosesPerDay, type RxDose, type RxLineValues } from './rx-quick-line.ts';

/*
 * The Prescription drawer's form (KICKOFF §6.6; `patient-file.md:105–121`),
 * shaped like the design's item rows (H:4807): a line's dose, timing and place
 * are one value each — what the row's controls hold — and turn into the
 * contract's fields on save.
 */

/** One medicine line as the row's controls hold it. */
export interface RxFormLine {
  medicineId: string | null;
  medicineName: string;
  /** "1-0-1" (morning-afternoon-night taps), "sos", or '' (none). */
  dose: string;
  /**
   * When it is taken: `before` / `after` a meal, one of the contract's
   * `rx_timing` values, `text:<typed>` (a timing the list lacks), or ''.
   */
  when: string;
  /** Where it is applied: one of the Where list's places, `text:<typed>`, or ''. */
  where: string;
  /**
   * For how many days; null when the line names none. A field of its own on the wire too; an
   * older line's come out of its note when it is read (`rx-days.ts`).
   */
  days: number | null;
  qty: number;
  /** The dashed note line — what the patient is told beyond the days. */
  remarks: string;
}

/** The drawer's form. */
export interface RxFormValues {
  /** Clinic-local `YYYY-MM-DD`. */
  date: string;
  doctorId: string | null;
  items: RxFormLine[];
  advice: string;
  labReport: string;
  procedureToday: string;
  /**
   * The follow-up visit's day, clinic-local `YYYY-MM-DD`; null for none (bug 190). A new one is
   * filled from the patient's next booked visit or file (`useRxFollowUpPrefill`); an edit keeps its own.
   */
  followUpDate: string | null;
}

/** A typed value's prefix (`text:Neck area`). */
const TYPED = 'text:';

/** The text of a typed value, or null for a listed one. */
export function typedText(value: string): string | null {
  return value.startsWith(TYPED) ? value.slice(TYPED.length) : null;
}

/** A typed value. */
export const typedValue = (text: string) => `${TYPED}${text}`;

// ── Places and timings ──

/**
 * The Where list's 14 places (H:4807), with the contract's `body_part` where
 * it has one. The rest store `other` with the place's English name as the
 * text — the printed sheet's language (`body_part` lacks them: a backend request).
 */
export const RX_PLACES = [
  { key: 'face', bodyPart: 'face', text: null },
  { key: 'scalp', bodyPart: 'scalp', text: null },
  { key: 'hair', bodyPart: 'hair', text: null },
  { key: 'body', bodyPart: 'body', text: null },
  { key: 'underarm', bodyPart: 'underarm', text: null },
  { key: 'neck', bodyPart: null, text: 'Neck' },
  { key: 'back', bodyPart: 'back', text: null },
  { key: 'chest', bodyPart: 'chest', text: null },
  { key: 'hands', bodyPart: null, text: 'Hands' },
  { key: 'legs', bodyPart: 'legs', text: null },
  { key: 'feet', bodyPart: null, text: 'Feet' },
  { key: 'lips', bodyPart: null, text: 'Lips' },
  { key: 'underEyes', bodyPart: null, text: 'Under eyes' },
  { key: 'affectedArea', bodyPart: null, text: 'Affected area' },
] as const satisfies readonly {
  key: string;
  bodyPart: BodyPart | null;
  text: string | null;
}[];

/** One of the Where list's places. */
export type RxPlaceKey = (typeof RX_PLACES)[number]['key'];

/** "More timings" (H:4807): the contract's `rx_timing`, in the design's order. */
export const RX_MORE_TIMINGS = [
  'empty_stomach',
  'with_meal',
  'morning',
  'night',
  'morning_night',
  'thrice_week',
  'once_week',
  'alternate_days',
] as const satisfies readonly RxTiming[];

const isMeal = (value: string): value is RxMeal =>
  value === 'before' || value === 'after';
const isTiming = (value: string): value is RxTiming =>
  (RX_MORE_TIMINGS as readonly string[]).includes(value);

/**
 * A dose after a tap on one time (change-prescription-one-click D4): a time
 * that is off turns on — with as many tablets as the lit times take (×2
 * keeps two) — and one that is on turns off. A tap on an SOS dose starts the
 * taps over.
 */
export function rxToggledDose(value: string, index: number): string {
  const dose = rxDoseOf(value);
  const taps = Array.isArray(dose) ? [...dose] : [0, 0, 0];
  const each = Math.max(1, ...taps);
  taps[index] = (taps[index] ?? 0) > 0 ? 0 : each;
  return taps.some((tap) => tap > 0) ? taps.join('-') : '';
}

/** Two tablets at each lit time — or back to one (D4); a dose with no lit time is kept. */
export function rxDoubledDose(value: string): string {
  const dose = rxDoseOf(value);
  const lit = Array.isArray(dose) && dose.some((tap) => tap > 0);
  if (!(lit && Array.isArray(dose))) return value;
  const each = dose.some((tap) => tap > 1) ? 1 : 2;
  return dose.map((tap) => (tap > 0 ? each : 0)).join('-');
}

/** The dose takes two tablets at a lit time — ×2 is lit. */
export const rxIsDoubled = (value: string): boolean => {
  const dose = rxDoseOf(value);
  return Array.isArray(dose) && dose.some((tap) => tap > 1);
};

/** The usual courses (change-prescription-compact-line D5): azithromycin's three days to a month. */
export const RX_DAY_CHIPS = [3, 5, 7, 10, 14, 30] as const;

/** When for a medicine taken by mouth (D5): the meal, an empty stomach, with food. */
export const RX_MOUTH_WHEN = ['before', 'after', 'empty_stomach', 'with_meal'] as const;

/** When for a medicine put on the skin (D5): the time of day and how often. */
export const RX_SKIN_WHEN = [
  'night',
  'morning',
  'morning_night',
  'alternate_days',
  'thrice_week',
  'once_week',
] as const satisfies readonly RxTiming[];

/** A tablet's two usual meal picks, one click each on its line (change-prescription-one-line D3). */
export const RX_MEAL_PICKS = ['before', 'after'] as const;

/** A skin medicine's two usual places, one click each on its line (D3); the rest are in More. */
export const RX_PLACE_PICKS = ['face', 'scalp'] as const satisfies readonly RxPlaceKey[];

/**
 * A line put on the skin (D5): the store's medicine's form, else the name's
 * (`medicineForm` — lotion, cream, gel, shampoo …); a tablet otherwise.
 */
export function rxIsSkinLine(
  line: Pick<RxFormLine, 'medicineId' | 'medicineName'>,
  medicines: readonly Pick<RxCatalogMedicine, 'medicineId' | 'name' | 'form'>[],
): boolean {
  const name = line.medicineName.trim().toLowerCase();
  const known = medicines.find((medicine) =>
    line.medicineId === null
      ? medicine.name.toLowerCase() === name
      : medicine.medicineId === line.medicineId,
  );
  return (known?.form ?? medicineForm(line.medicineName)) === 'topical';
}

/**
 * Every written line on one course (D6), its quantity following days × doses
 * a day — except a line `keepsQty` names (a tube or a bottle is not counted
 * by the day, change-prescription-one-line D11).
 */
export function withRxDaysForAll(
  items: readonly RxFormLine[],
  days: number | null,
  keepsQty: (item: RxFormLine) => boolean = () => false,
): RxFormLine[] {
  return items.map((item) => {
    if (item.medicineName.trim() === '') return item;
    const qty = keepsQty(item) ? null : rxQtyFor(item.dose, days);
    return { ...item, days, qty: qty ?? item.qty };
  });
}

/** The course every written line shares, or null when they differ (or none is written). */
export function rxSharedDays(items: readonly RxFormLine[]): number | null {
  const named = namedRxLines(items);
  const days = named[0]?.days ?? null;
  if (days === null) return null;
  return named.every((item) => item.days === days) ? days : null;
}

/** Days typed into the Days box ("12", "12 days") — 1 to a year — or null. */
export function rxTypedDays(text: string): number | null {
  const days = Number(/^\s*(\d{1,3})/.exec(text)?.[1] ?? 0);
  return days >= 1 && days <= RX_MAX_DAYS ? days : null;
}

/**
 * Where a line's medicine comes from (D4): the store's with stock, out of
 * stock, or no stock read (`store`); `outside` — written as text, bought
 * elsewhere; `none` for a blank row.
 */
export type RxLineSource = 'stocked' | 'empty' | 'store' | 'outside' | 'none';

/** A line's source, with the store's medicine when it is one. */
export function rxLineSource(
  line: Pick<RxFormLine, 'medicineId' | 'medicineName'>,
  medicines: readonly Pick<RxCatalogMedicine, 'medicineId' | 'name' | 'stock'>[],
): { source: RxLineSource; stock: number | null } {
  if (line.medicineName.trim() === '') return { source: 'none', stock: null };
  if (line.medicineId === null) return { source: 'outside', stock: null };
  const stock =
    medicines.find((medicine) => medicine.medicineId === line.medicineId)?.stock ?? null;
  if (stock === null) return { source: 'store', stock };
  return { source: stock > 0 ? 'stocked' : 'empty', stock };
}

/**
 * The store's medicine ids, once the store has been read whole — null while it is read, when it
 * could not be read, for a member who may not read it, or when the read stopped short of the
 * store's end (`isWhole` false, `isListCutShort`): then no line is suspected of a removed
 * medicine (bug 97).
 */
export function rxStoreIdsOf(
  medicines: readonly Pick<RxCatalogMedicine, 'medicineId'>[] | undefined,
  { isRead, isWhole }: { isRead: boolean; isWhole: boolean },
): ReadonlySet<string> | null {
  if (!(medicines && isRead && isWhole)) return null;
  return new Set(medicines.flatMap((medicine) => medicine.medicineId ?? []));
}

/**
 * Lines whose store medicine the server said is gone, made outside (bug 97): the written name,
 * dose and remarks stay, the store's id goes — a line copied or opened from before the store
 * removed it (Repeat last Rx, a kit, Continue, Add from earlier, a draft, Copy prescription). Any
 * other line stays as it is. The same array when nothing changes.
 */
export function withRemovedMedicinesOutside<T extends { medicineId?: string | null }>(
  lines: readonly T[],
  removedIds: ReadonlySet<string>,
): readonly T[] {
  const isRemoved = (line: T) =>
    typeof line.medicineId === 'string' && removedIds.has(line.medicineId);
  if (!lines.some(isRemoved)) return lines;
  return lines.map((line) => (isRemoved(line) ? { ...line, medicineId: null } : line));
}

/** The store's medicine an outside line's name is, when the store carries it (D4). */
export function rxStoreMedicineFor<
  T extends Pick<RxCatalogMedicine, 'medicineId' | 'name'>,
>(
  line: Pick<RxFormLine, 'medicineId' | 'medicineName'>,
  medicines: readonly T[],
): T | undefined {
  if (line.medicineId !== null) return undefined;
  const name = line.medicineName.trim().toLowerCase();
  return name
    ? medicines.find(
        (medicine) =>
          medicine.medicineId !== null && medicine.name.toLowerCase() === name,
      )
    : undefined;
}

/** Step 3's notes, in order (H:4808): each field with its label and placeholder keys. */
export const RX_NOTES = [
  {
    field: 'advice',
    label: 'advice',
    placeholder: 'advicePlaceholder',
    testId: 'advice',
  },
  {
    field: 'labReport',
    label: 'lab',
    placeholder: 'labPlaceholder',
    testId: 'lab-report',
  },
  {
    field: 'procedureToday',
    label: 'procedure',
    placeholder: 'procedurePlaceholder',
    testId: 'procedure-today',
  },
] as const satisfies readonly {
  field: keyof RxFormValues;
  label: string;
  placeholder: string;
  /** `rx-drawer-<testId>`. */
  testId: string;
}[];

// ── Lines ──

/** A blank line — the table keeps one (H:4807). */
export function emptyRxLine(): RxFormLine {
  return {
    medicineId: null,
    medicineName: '',
    dose: '',
    when: '',
    where: '',
    days: null,
    qty: 1,
    remarks: '',
  };
}

/** A dose as its value. */
export function rxDoseValue(dose: RxDose | undefined): string {
  if (dose === undefined) return '';
  if (dose === 'sos') return 'sos';
  return dose.some((count) => count > 0) ? dose.join('-') : '';
}

/** A dose value as the parser's dose; undefined when none. */
export function rxDoseOf(value: string): RxDose | undefined {
  if (value === 'sos') return 'sos';
  if (!/^\d-\d-\d$/.test(value)) return undefined;
  const [morning = 0, afternoon = 0, night = 0] = value.split('-').map(Number);
  return [morning, afternoon, night];
}

/** A saved line's place as its value. */
function whereOf(item: Pick<PrescriptionItem, 'bodyPart' | 'bodyPartText'>): string {
  const listed = RX_PLACES.find((place) =>
    item.bodyPart && item.bodyPart !== 'other'
      ? place.bodyPart === item.bodyPart
      : place.text !== null && place.text === item.bodyPartText,
  );
  if (listed) return listed.key;
  return item.bodyPartText ? typedValue(item.bodyPartText) : '';
}

/** A saved line's timing as its value. */
function whenOf(item: Pick<PrescriptionItem, 'meal' | 'timing' | 'timingText'>): string {
  if (item.timing) return item.timing;
  if (item.meal) return item.meal;
  return item.timingText ? typedValue(item.timingText) : '';
}

/** What a new line reads of a medicine: its name, the store's id, its form, this patient's last line. */
type RxLineMedicine = Pick<RxCatalogMedicine, 'name' | 'medicineId' | 'last'> &
  Partial<Pick<RxCatalogMedicine, 'form'>>;

/** A medicine put on the skin — by its form, else its name's; a tube is not counted by the day. */
export const rxIsSkinMedicine = (
  medicine: Pick<RxLineMedicine, 'name' | 'form'>,
): boolean => (medicine.form ?? medicineForm(medicine.name)) === 'topical';

/** A saved line as the row holds it. */
export function rxFormLineOf(item: PrescriptionItem): RxFormLine {
  const dose: RxDose | undefined = item.sos
    ? 'sos'
    : [item.doseMorning, item.doseAfternoon, item.doseNight];
  return {
    medicineId: item.medicineId,
    medicineName: item.medicineName,
    dose: rxDoseValue(dose),
    when: whenOf(item),
    where: whereOf(item),
    days: item.days,
    qty: item.qty,
    remarks: item.remarks ?? '',
  };
}

const textOrNull = (text: string | null | undefined) => {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/** A row's place as the contract's `bodyPart` and `bodyPartText`. */
function placeFields(where: string) {
  const typed = typedText(where);
  if (typed !== null)
    return { bodyPart: 'other' as const, bodyPartText: textOrNull(typed) };
  const place = RX_PLACES.find((candidate) => candidate.key === where);
  if (!place) return { bodyPart: null, bodyPartText: null };
  return place.bodyPart
    ? { bodyPart: place.bodyPart, bodyPartText: null }
    : { bodyPart: 'other' as const, bodyPartText: place.text };
}

/** A row's timing as the contract's `meal`, `timing` and `timingText`. */
function timingFields(when: string) {
  const typed = typedText(when);
  if (typed !== null) return { meal: null, timing: null, timingText: textOrNull(typed) };
  if (isMeal(when)) return { meal: when, timing: null, timingText: null };
  if (isTiming(when)) return { meal: null, timing: when, timingText: null };
  return { meal: null, timing: null, timingText: null };
}

/** A row as the contract holds it. */
export function rxItemOf(line: RxFormLine): PrescriptionItem {
  const dose = rxDoseOf(line.dose);
  const taps = Array.isArray(dose) ? dose : [0, 0, 0];
  return {
    medicineId: line.medicineId,
    medicineName: line.medicineName.trim(),
    doseMorning: taps[0] ?? 0,
    doseAfternoon: taps[1] ?? 0,
    doseNight: taps[2] ?? 0,
    sos: dose === 'sos',
    ...timingFields(line.when),
    ...placeFields(line.where),
    days: line.days,
    qty: Math.max(1, line.qty),
    remarks: textOrNull(line.remarks),
  };
}

/** The lines that name a medicine — blank rows are left out (H:4808). */
export function namedRxLines(items: readonly RxFormLine[]): RxFormLine[] {
  return items.filter((item) => item.medicineName.trim() !== '');
}

// ── The form ──

/**
 * The step the drawer opens on (feat-prescription-composer D9): Medicines — Date and Doctor are
 * already right — unless no doctor could be chosen, which step 1 asks for.
 */
export function firstRxStep(doctorId: string | null): 'medicines' | 'prescription' {
  return doctorId ? 'medicines' : 'prescription';
}

/** A new prescription's form: today, the doctor, one blank line, no notes, no follow-up yet. */
export function newRxForm(date: string, doctorId: string | null): RxFormValues {
  return {
    date,
    doctorId,
    items: [emptyRxLine()],
    advice: '',
    labReport: '',
    procedureToday: '',
    followUpDate: null,
  };
}

/**
 * A follow-up date before the prescription's own day (bug 190): the visit it names would already
 * be past. The same day is allowed, as the server allows it. None is never too early.
 */
export function rxFollowUpTooEarly(
  values: Pick<RxFormValues, 'date' | 'followUpDate'>,
): boolean {
  return Boolean(values.followUpDate) && (values.followUpDate ?? '') < values.date;
}

/** A saved prescription as the edit drawer opens it. */
export function rxFormOf(prescription: PrescriptionRecord): RxFormValues {
  return {
    date: prescription.date,
    doctorId: prescription.doctorId,
    items: prescription.items.length
      ? prescription.items.map(rxFormLineOf)
      : [emptyRxLine()],
    advice: prescription.advice ?? '',
    labReport: prescription.labReport ?? '',
    procedureToday: prescription.procedureToday ?? '',
    followUpDate: prescription.followUpDate,
  };
}

/** The write a save sends: the named lines, the notes and the follow-up date, blanks as null. */
export function rxFieldsOf(values: RxFormValues): PrescriptionFields {
  return {
    doctorId: values.doctorId ?? '',
    date: values.date,
    items: namedRxLines(values.items).map(rxItemOf),
    advice: textOrNull(values.advice),
    labReport: textOrNull(values.labReport),
    procedureToday: textOrNull(values.procedureToday),
    followUpDate: values.followUpDate === '' ? null : values.followUpDate,
  };
}

// ── Quantities ──

/**
 * The quantity days and a dose call for (H:4807): days × doses a day, when
 * both are known and the dose is taps; else null — keep the quantity.
 */
export function rxQtyFor(dose: string, days: number | null): number | null {
  const perDay = dosesPerDay(rxDoseOf(dose));
  return days && perDay ? Math.min(days * perDay, 999) : null;
}

// ── Adding a medicine ──

/** The most medicines one prescription holds — clinozy-be's `PATIENT_PRESCRIPTION_ITEMS_MAX`. */
export const RX_LINES_MAX = 30;

/** What a line is added with: the parsed shorthand's place and timing as values. */
function shorthandFields(values: RxLineValues): Partial<RxFormLine> {
  const fields: Partial<RxFormLine> = {};
  if (values.dose) fields.dose = rxDoseValue(values.dose);
  if (values.when) {
    fields.when = values.when.kind === 'meal' ? values.when.meal : values.when.timing;
  }
  if (values.where) {
    const place = RX_PLACES.find((candidate) => candidate.bodyPart === values.where);
    if (place) fields.where = place.key;
  }
  return fields;
}

/**
 * A copy of an earlier line for a new prescription. A tube or a bottle an older line counted like
 * tablets (30 days × once a day = 30 tubes) is one again; a count a doctor wrote is kept.
 */
export function rxRepeatedLineOf(
  item: PrescriptionItem,
  medicine: Pick<RxLineMedicine, 'name' | 'form'> = { name: item.medicineName },
): RxFormLine {
  return { ...rxFormLineOf(item), qty: rxNewQuantity(item, medicine.form) };
}

/**
 * The line a picked medicine adds (H:4806 `addM`): what the quick line set,
 * else the patient's last line of it — its days too (D3); the quantity the
 * line set, else days × doses a day (never for a tube or a bottle, D11), else
 * the last one's, else 1.
 */
export function rxLineFor(medicine: RxLineMedicine, values: RxLineValues): RxFormLine {
  const last = medicine.last ? rxRepeatedLineOf(medicine.last, medicine) : emptyRxLine();
  const line: RxFormLine = {
    ...last,
    medicineId: medicine.medicineId,
    medicineName: medicine.name,
    ...shorthandFields(values),
    days: values.days ?? last.days,
    remarks: '',
  };
  const counted = rxIsSkinMedicine(medicine) ? null : rxQtyFor(line.dose, line.days);
  return { ...line, qty: values.qty ?? counted ?? last.qty };
}

/**
 * A line once its medicine is another one. A quantity the days counted follows what the new one is:
 * a tube is one, a tablet is counted; a number the doctor wrote stays.
 */
export function rxLineOfMedicine(
  line: RxFormLine,
  medicine: Pick<RxLineMedicine, 'name' | 'medicineId' | 'form'>,
): RxFormLine {
  const counted = rxQtyFor(line.dose, line.days);
  const wasSkin = rxIsSkinMedicine({ name: line.medicineName });
  const isSkin = rxIsSkinMedicine(medicine);
  let { qty } = line;
  if (isSkin && qty === counted) qty = 1;
  else if (!isSkin && wasSkin && qty === 1) qty = counted ?? 1;
  return { ...line, medicineId: medicine.medicineId, medicineName: medicine.name, qty };
}

/** A line with no medicine yet: the next add fills it. */
const isBlankRxLine = (item: RxFormLine) => item.medicineName.trim() === '';

/** The lines after adding one (H:4806): it fills the first blank row, or comes last. */
export function withRxLine(items: readonly RxFormLine[], line: RxFormLine): RxFormLine[] {
  return withQuickLineRow(items, line, isBlankRxLine);
}

/**
 * The lines after adding several, in order, after the written ones (`withRxLine`); a form of
 * blank rows only holds just them.
 */
export function withRxLines(
  items: readonly RxFormLine[],
  lines: readonly RxFormLine[],
): RxFormLine[] {
  const written = items.every(isBlankRxLine) && lines.length > 0 ? [] : [...items];
  return lines.reduce(withRxLine, written);
}

/** A name without case and spaces. */
const medicineKey = (name: string) => name.replace(/\s+/g, '').toLowerCase();

/**
 * The lines whose medicine no written line holds — by the store's id, or by the name without
 * case and spaces. Read against the form alone: a medicine a kit lists twice stays twice.
 */
export function missingRxLines(
  items: readonly RxFormLine[],
  lines: readonly RxFormLine[],
): RxFormLine[] {
  const written = namedRxLines(items);
  const ids = new Set(written.map((item) => item.medicineId).filter((id) => id !== null));
  const names = new Set(written.map((item) => medicineKey(item.medicineName)));
  return namedRxLines(lines).filter(
    (line) =>
      !(line.medicineId !== null && ids.has(line.medicineId)) &&
      !names.has(medicineKey(line.medicineName)),
  );
}

/**
 * The drawer's starting form: an edit's prescription, else a new one — with a visit's kit's lines
 * (bug 69), or a line for each medicine a smart note named (AMBER A-F5).
 */
export function initialRxForm({
  prescription,
  today,
  doctorId,
  medicines = [],
  kitItems = [],
  catalog,
}: {
  prescription: PrescriptionRecord | null;
  today: string;
  doctorId: string | null;
  medicines?: readonly string[];
  kitItems?: readonly PrescriptionItem[];
  catalog: readonly RxLineMedicine[];
}): RxFormValues {
  if (prescription) return rxFormOf(prescription);
  const form = newRxForm(today, doctorId);
  const kitLines = kitItems.map((item) => rxRepeatedLineOf(item));
  const filled = rxFormWithMedicines(
    kitLines.length > 0 ? { ...form, items: kitLines } : form,
    medicines,
    catalog,
  );
  return { ...filled, items: filled.items.slice(0, RX_LINES_MAX) };
}

/** How many medicines handed to a new prescription did not fit it ({@link RX_LINES_MAX}). */
export const rxLeftOutOf = ({
  medicines = [],
  kitItems = [],
}: {
  medicines?: readonly string[];
  kitItems?: readonly PrescriptionItem[];
}): number => Math.max(0, kitItems.length + medicines.length - RX_LINES_MAX);

/**
 * A new prescription opened from a smart note (AMBER A-F5): a line for each
 * medicine it named — the store's, with its last dosage, when the catalogue
 * carries the name; else the name as typed — free text, as the API keeps it (§5.4).
 */
export function rxFormWithMedicines(
  form: RxFormValues,
  names: readonly string[],
  catalog: readonly RxLineMedicine[],
): RxFormValues {
  const items = names.reduce((lines, name) => {
    const known = catalog.find(
      (medicine) => medicine.name.toLowerCase() === name.toLowerCase(),
    );
    return withRxLine(
      lines,
      rxLineFor(known ?? { name, medicineId: null, last: null }, {}),
    );
  }, form.items);
  return { ...form, items };
}

/** How many of a medicine the lines hold — Browse's tile count. */
export function rxCountOf(items: readonly RxFormLine[], name: string): number {
  return quickLineCount(items, (item) => item.medicineName === name);
}

/**
 * Browse's tap and − / + (H:4806 `step`): + adds the medicine when no line has
 * it, else one more; − takes one away and drops the line at none (the table
 * keeps one blank row).
 */
export function steppedRxLines(
  items: readonly RxFormLine[],
  medicine: RxLineMedicine,
  step: 1 | -1,
): RxFormLine[] {
  return withSteppedQuickLineRow(items, step, {
    isBlank: isBlankRxLine,
    holds: (item) => item.medicineName === medicine.name,
    newRow: () => rxLineFor(medicine, {}),
    blank: emptyRxLine,
  });
}
