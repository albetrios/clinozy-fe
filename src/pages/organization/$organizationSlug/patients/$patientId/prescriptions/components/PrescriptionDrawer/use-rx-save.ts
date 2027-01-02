import { useState } from 'react';
import type { FieldPath, UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isolateText } from '@/lib/bidi-isolate.ts';
import type { PrescriptionRecord } from '@/shared/api/app/prescriptions-contracts.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import {
  useCreatePrescription,
  useUpdatePrescription,
} from '@/shared/hooks/usePrescriptions/index.ts';

import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import {
  namedRxLines,
  rxFieldsOf,
  rxFollowUpTooEarly,
  type RxFormLine,
  type RxFormValues,
} from './rx-form.ts';

/** The drawer's steps, as the save opens them. */
export type RxStepId = 'prescription' | 'medicines' | 'notes';

/** The form's fields in the drawer's order, each with its step. */
const FIELD_STEPS: readonly [FieldPath<RxFormValues>, RxStepId][] = [
  ['date', 'prescription'],
  ['doctorId', 'prescription'],
  ['followUpDate', 'prescription'],
  ['items', 'medicines'],
  ['advice', 'notes'],
  ['labReport', 'notes'],
  ['procedureToday', 'notes'],
];

/** The step that holds a field (a row's field opens Medicines). */
function rxStepOf(field: string): RxStepId {
  return (
    FIELD_STEPS.find(([name]) => field === name || field.startsWith(`${name}.`))?.[1] ??
    'medicines'
  );
}

/** A row's fields, in its order. */
const ROW_FIELDS = [
  'medicineName',
  'dose',
  'days',
  'when',
  'where',
  'qty',
  'remarks',
] as const;

/** What each row field is called in the drawer. */
const ROW_FIELD_LABELS: Record<(typeof ROW_FIELDS)[number], string> = {
  medicineName: RX_KEYS.items.medicine,
  dose: RX_KEYS.items.dose,
  days: RX_KEYS.items.days,
  when: RX_KEYS.items.when,
  where: RX_KEYS.items.where,
  qty: RX_KEYS.items.qty,
  remarks: RX_KEYS.items.remarks,
};

/** A line field the server names (camelCased), as the row's control that holds it. */
const LINE_FIELD_OF_SERVER: Readonly<Record<string, (typeof ROW_FIELDS)[number]>> = {
  medicineName: 'medicineName',
  medicineId: 'medicineName',
  doseMorning: 'dose',
  doseAfternoon: 'dose',
  doseNight: 'dose',
  isSos: 'dose',
  meal: 'when',
  timing: 'when',
  timingText: 'when',
  bodyPart: 'where',
  bodyPartText: 'where',
  days: 'days',
  quantity: 'qty',
  remarks: 'remarks',
};

/**
 * Where the server's field names land on the form: the doctor and the day under the form's
 * names (the follow-up's `follow_up_date` is the form's `followUpDate` as it comes), and each
 * sent line (`items.<n>.…`, the named rows only — blank rows are not sent) on the row it came
 * from.
 */
function rxServerFields(items: readonly RxFormLine[]) {
  const rows = items.flatMap((item, index) =>
    item.medicineName.trim() === '' ? [] : [index],
  );
  const fields: Record<string, FieldPath<RxFormValues>> = {
    doctorMembershipId: 'doctorId',
    prescriptionDate: 'date',
  };
  rows.forEach((row, sent) => {
    for (const [server, field] of Object.entries(LINE_FIELD_OF_SERVER)) {
      fields[`items.${sent}.${server}`] = `items.${row}.${field}`;
    }
  });
  const order = FIELD_STEPS.flatMap(([field]): FieldPath<RxFormValues>[] =>
    field === 'items'
      ? [
          'items',
          ...rows.flatMap((row) =>
            ROW_FIELDS.map((name): FieldPath<RxFormValues> => `items.${row}.${name}`),
          ),
        ]
      : [field],
  );
  return { fields, order };
}

/**
 * The server's field names as the form's, looked up when a refusal lands, from the lines the last
 * write sent: the server's `items.<n>` counts those, not the rows as the form held them when the
 * drawer last drew — "Add and save" adds rows and saves in one go (bug 158). Before any write,
 * the form's lines as they are.
 */
function rxSentFields(form: UseFormReturn<RxFormValues>) {
  let sentItems: readonly RxFormLine[] | null = null;
  return {
    sent: (items: readonly RxFormLine[]) => {
      sentItems = items;
    },
    fields: new Proxy<Record<string, FieldPath<RxFormValues>>>(
      {},
      {
        get: (_fields, name) =>
          typeof name === 'string'
            ? rxServerFields(sentItems ?? form.getValues('items')).fields[name]
            : undefined,
      },
    ),
  };
}

/** Options of {@link useRxSave}. */
export interface UseRxSaveOptions {
  form: UseFormReturn<RxFormValues>;
  /** The draft an edit saves; a new one has none. */
  prescription: PrescriptionRecord | null;
  patientId: string;
  /** The booking a new Rx is written at — the open visit's, in the visit flow. */
  appointmentId?: string | null;
  /** The member approves (Q19): the save approves what it wrote. */
  approves: boolean;
  onStep: (step: RxStepId) => void;
  /** The write went through; `sell` when it was "Save & sell". */
  onDone: (prescription: PrescriptionRecord, sell: boolean) => void;
  /** The allergy guard: every save asks it first, the failure toast's Retry too (bug 69). */
  holdBack?: () => boolean | Promise<boolean>;
  /** Someone saved the draft meanwhile (`409 record_changed`): load it again. */
  onStale?: () => void;
  /**
   * The Rx Pad's question (bug 158), once the allergy check and the rules hold: true when it asks
   * — `go` saves once it is answered, the allergy check first again.
   */
  ask?: (go: () => void) => boolean;
  /** The question would offer lines the form does not hold yet: no medicine named asks it first. */
  offersLines?: () => boolean;
  /**
   * A new prescription's follow-up read (bug 190, m3): the write waits for it — "Saving…"
   * meanwhile — before it builds the body from what the form then holds.
   */
  awaitFollowUp?: () => Promise<void>;
}

/**
 * The Prescription drawer's write on the shared drawer save (KICKOFF §6.0, §6.6): no medicine
 * named → "Add a medicine" and step 2 opens; else `POST …/prescriptions` or the draft's `PATCH`
 * with its `updated_at`, then `POST …/approve` for an approver (Q19). The server's field errors
 * land on the form — a line's on its row — and open their step.
 */
export function useRxSave({
  form,
  prescription,
  patientId,
  appointmentId = null,
  approves,
  onStep,
  onDone,
  holdBack,
  onStale,
  ask,
  offersLines,
  awaitFollowUp,
}: UseRxSaveOptions) {
  const { t } = useTranslation(RX_NS);
  const create = useCreatePrescription({ oneRecord: true, notifyOnError: false });
  const update = useUpdatePrescription({ notifyOnError: false });
  const [server] = useState(() => rxSentFields(form));
  return useDrawerSave<RxFormValues, PrescriptionRecord>({
    form,
    // A row's fields come after `items` itself, so a refused line always opens Medicines.
    fieldOrder: rxServerFields(form.getValues('items')).order,
    serverFields: server.fields,
    // A line's field is named by its medicine, never by the server's own check ("Too big: …").
    refusedWords: (field) => {
      const [list, row, name] = field.split('.');
      const label = ROW_FIELDS.find((candidate) => candidate === name);
      if (list !== 'items' || !label) return undefined;
      return t(RX_KEYS.save.lineRefused, {
        medicine: isolateText(form.getValues('items')[Number(row)]?.medicineName ?? ''),
        field: t(ROW_FIELD_LABELS[label]),
      });
    },
    toastId: 'rx-save-failed',
    holdBack,
    // Step 1's rule first: a follow-up before the prescription's day (bug 190).
    check: (values) => {
      if (rxFollowUpTooEarly(values)) {
        return { fields: ['followUpDate'], message: t(RX_KEYS.save.followUpBeforeDate) };
      }
      return namedRxLines(values.items).length === 0 && !offersLines?.()
        ? { fields: ['items'], message: t(RX_KEYS.save.noMedicine) }
        : null;
    },
    ask: ask ? (_values, go) => ask(go) : undefined,
    onField: (field) => onStep(rxStepOf(field)),
    onStale,
    write: async () => {
      await awaitFollowUp?.();
      const values = form.getValues();
      server.sent(values.items);
      const fields = rxFieldsOf(values);
      return prescription
        ? update.mutateAsync({ prescription, fields, approve: approves })
        : create.mutateAsync({ patientId, fields, appointmentId, approve: approves });
    },
    onDone,
  });
}
