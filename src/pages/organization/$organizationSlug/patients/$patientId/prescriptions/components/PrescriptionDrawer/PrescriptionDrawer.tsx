import './prescription-drawer.css';

import type { TFunction } from 'i18next';
import { type Ref, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { isolateValues } from '@/lib/bidi-isolate.ts';
import { displayId } from '@/shared/api/app/app-display-id.ts';
import type { PrescriptionItem, Tone } from '@/shared/api/app/app-schema.ts';
import { localDateOf } from '@/shared/api/app/app-time.ts';
import { patientName, type PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import {
  fetchPrescription,
  prescriptionQueryKeys,
} from '@/shared/api/app/prescriptions-api.ts';
import type {
  PrescriptionKit,
  PrescriptionRecord,
  PrescriptionStatus,
  RxCatalog,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { visitFlowReferrer } from '@/shared/app/app-referrer.ts';
import type { DrawerStep } from '@/shared/components/DrawerSteps/index.ts';
import type { QuickFillItem } from '@/shared/components/QuickFillRow/index.ts';
import {
  type DrawerBadge,
  RecordDrawer,
} from '@/shared/components/RecordDrawer/index.ts';
import { useEditingRecord } from '@/shared/hooks/useEditingRecord/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import {
  askRemovedRxMedicines,
  useFindRemovedRxMedicines,
  usePrescriptionAccess,
  useRxStoreIsWhole,
} from '@/shared/hooks/usePrescriptions/index.ts';

import { useStaffMember } from '../../../shared/components/PatientStaffPicker/index.ts';
import { usePatientFileContext } from '../../../shared/patient-file-context.ts';
import {
  RX_KEYS,
  RX_KIT_TONES,
  RX_NS,
  RX_STATUS_TONES,
  RX_TEST_IDS,
} from '../../prescriptions.constants.ts';
import { useRxPrint } from '../RxPrintPreview/index.ts';
import { RxDeleteConfirm } from './rx-delete-confirm.tsx';
import {
  firstRxStep,
  initialRxForm,
  namedRxLines,
  RX_NOTES,
  rxFieldsOf,
  type RxFormLine,
  rxFormOf,
  type RxFormValues,
  rxRepeatedLineOf,
  rxStoreIdsOf,
  withRemovedMedicinesOutside,
} from './rx-form.ts';
import {
  RxMedicinesField,
  type RxPadRefs,
  type RxPadState,
} from './rx-medicines-field.tsx';
import { RxNotesFields, RxPrescriptionFields } from './rx-steps.tsx';
import {
  type RxPadSaveHold,
  RxPadTextContext,
  useRxPadSaveHold,
} from './RxPadHold/index.ts';
import { type RxAllergyGuard, useRxAllergyGuard } from './use-rx-allergy-guard.tsx';
import { type RxComposer, useRxComposer } from './use-rx-composer.tsx';
import { rxSaveLabelKey, rxVisitMode, useRxDone } from './use-rx-done.tsx';
import { useRxFollowUpPrefill } from './use-rx-follow-up.ts';
import { useRxSave } from './use-rx-save.ts';
import { useRxStartNotices } from './use-rx-start-notices.ts';

const K = RX_KEYS;

/**
 * The three steps (H:4805–4808): 1 "Prescription" (Date, Doctor), 2
 * "Medicines" (the quick line and the rows), 3 "Clinical notes"; each
 * collapsed step peeks its values.
 */
function useRxSteps({
  form,
  values,
  catalog,
  doctorName,
  doctorTone,
  today,
  readOnly,
  composer,
}: {
  form: UseFormReturn<RxFormValues>;
  values: RxFormValues;
  catalog: RxCatalog | undefined;
  doctorName: string;
  /** The doctor's tone — the peek shows them as a pill (H:3832). */
  doctorTone: Tone | undefined;
  today: string;
  readOnly: boolean;
  /** The composer's parts in the Medicines step: the Pad, the allergies, the line's focus. */
  composer: {
    pad: RxPadState;
    padRefs: RxPadRefs;
    allergies: readonly string[] | null;
    quickLineRef: Ref<HTMLInputElement>;
    /** The allergy warning under a matching row (change-prescription-writing D7). */
    rowFooter: RxComposer['rowFooter'];
    focusesLine: boolean;
  };
}): DrawerStep[] {
  const { t } = useTranslation(RX_NS);
  const { formatDate } = useLocaleFormat();
  const dayOf = (day: string) =>
    formatDate(
      localDateOf(day),
      { day: 'numeric', month: 'short', year: 'numeric' },
      { civilDay: true },
    );
  const date = dayOf(values.date);
  return [
    {
      id: 'prescription',
      title: t(K.steps.prescription),
      peek: [
        { kind: 'value', label: t(K.date), value: date },
        {
          kind: 'value',
          label: t(K.doctor),
          value: doctorName || undefined,
          tone: doctorTone,
        },
        {
          kind: 'value',
          label: t(K.followUpDate),
          value: values.followUpDate ? dayOf(values.followUpDate) : undefined,
        },
      ],
      content: (
        <RxPrescriptionFields
          form={form}
          values={values}
          readOnly={readOnly}
          today={today}
        />
      ),
    },
    {
      id: 'medicines',
      title: t(K.steps.medicines),
      peek: [
        {
          kind: 'items',
          label: t(K.items.label),
          names: namedRxLines(values.items).map((line) => line.medicineName),
        },
      ],
      content: (
        <RxMedicinesField
          form={form}
          items={values.items}
          catalog={catalog}
          readOnly={readOnly}
          pad={composer.pad}
          padPanelRef={composer.padRefs.panelRef}
          padToggleRef={composer.padRefs.toggleRef}
          allergies={composer.allergies}
          quickLineRef={composer.quickLineRef}
          focusOnOpen={composer.focusesLine}
          rowFooter={composer.rowFooter}
        />
      ),
    },
    {
      id: 'notes',
      title: t(K.steps.notes),
      peek: RX_NOTES.map((note) => ({
        kind: 'value' as const,
        label: t(K.notes[note.label]),
        value: values[note.field].trim() || undefined,
      })),
      content: <RxNotesFields form={form} readOnly={readOnly} />,
    },
  ];
}

/** What the member may do in the drawer, read once by the section. */
export interface PrescriptionDrawerAccess {
  /** Write a new prescription (`patient_prescription:create`). */
  writes: boolean;
  /** Change a draft and approve it (`patient_prescription:update`; Q19). */
  approves: boolean;
  /** Delete a draft (`patient_prescription:delete`). */
  deletes: boolean;
  /** Change the patient (`patient:update`) — their allergies, in the Rx check panel (bug 69). */
  editsPatient: boolean;
  /** Start a medical sale (Medical's create) — of an approved prescription only. */
  sells: boolean;
}

/** Props of {@link PrescriptionDrawer}. */
export interface PrescriptionDrawerProps {
  /** The prescription an edit opens; null for a new one. */
  prescription: PrescriptionRecord | null;
  /**
   * The patient as the file reads them: their name and number head the drawer, their allergies are
   * the composer's guard (feat-prescription-composer D8) — none when the member may not see them.
   */
  patient: PatientRecord;
  /** The patient's prescriptions, newest first — "Repeat last Rx #500". */
  history: readonly PrescriptionRecord[];
  catalog: RxCatalog | undefined;
  /** The member's own kits (`GET /app/prescription-kits`) — Quick fill copies their lines. */
  kits: readonly PrescriptionKit[];
  /** The doctor a new prescription starts with (the last prescribing doctor, else the member). */
  defaultDoctorId: string | null;
  access: PrescriptionDrawerAccess;
  today: string;
  /** A smart note's medicines (AMBER A-F5): a new prescription starts with a line each. */
  medicines?: readonly string[];
  /** A kit the visit could not save in one tap (bug 69): a new prescription starts with its lines. */
  kitItems?: readonly PrescriptionItem[];
  /** The kit handed over is gone, or not the member's: the drawer says so and starts without it. */
  isKitMissing?: boolean;
  /** The store's medicines could not be read: no composition to check against the allergies. */
  isStoreUnread?: boolean;
  /**
   * Written in the visit flow (`?visit=open`, the flow's "Write prescription"; L-64):
   * a new Rx is tied to the open visit's booking — Today's pharmacy lane — an
   * approver's save reads "Approve · print · send to pharmacy", and the approved
   * Rx prints on A4 before the drawer closes. "Save & sell" keeps the flow behind
   * the sale (`fromToday`: Today opened the flow); `onWritten` moves the visit on once a new
   * one lands (Q8).
   */
  visit?: { appointmentId: string | null; fromToday: boolean; onWritten?: () => void };
  onClose: () => void;
}

/**
 * The Quick fill chips (H:4810): Print (an approved one, bug 70), Repeat last Rx
 * (new), and the member's own kits — each adds what the form does not hold yet (`RxComposer.fill`).
 */
function quickFillItems({
  fill,
  prescription,
  last,
  kits,
  print,
  t,
}: {
  fill: RxComposer['fill'];
  prescription: PrescriptionRecord | null;
  last: PrescriptionRecord | undefined;
  kits: readonly PrescriptionKit[];
  print: () => void;
  t: TFunction;
}): QuickFillItem[] {
  const linesOf = (lines: readonly PrescriptionItem[]) =>
    lines.map((item) => rxRepeatedLineOf(item));
  const items: QuickFillItem[] = [];
  if (prescription?.status === 'approved') {
    items.push({
      id: 'print',
      label: t(K.quickFill.print),
      tone: 'sage',
      keepWhenReadOnly: true,
      onSelect: print,
    });
  } else if (!prescription && last) {
    items.push({
      id: 'repeat',
      label: t(K.quickFill.repeat, { number: displayId.prescription(last.seq) }),
      tone: 'sky',
      onSelect: () => fill({ lines: linesOf(last.items), advice: last.advice }),
    });
  }
  kits.forEach((kit, index) => {
    items.push({
      id: `kit-${kit.id}`,
      label: kit.name,
      tone: RX_KIT_TONES[index % RX_KIT_TONES.length],
      onSelect: () => fill({ lines: linesOf(kit.items) }),
    });
  });
  return items;
}

/** An edit's draft read again — the stale save's "Reload". */
const readPrescription = (
  prescription: PrescriptionRecord,
  organizationId: string | null,
) => ({
  queryKey: prescriptionQueryKeys.detail(
    organizationId,
    prescription.patientId,
    prescription.id,
  ),
  queryFn: () =>
    fetchPrescription({
      patientId: prescription.patientId,
      prescriptionId: prescription.id,
    }),
});

/** What the drawer allows for the record it holds (Q19): a draft is changed by an approver only. */
function rxDrawerMode(
  record: PrescriptionRecord | null,
  access: PrescriptionDrawerAccess,
) {
  const status = record?.status ?? 'draft';
  const draft = status === 'draft';
  // A new one is a write; a draft's change is an approver's (PATCH needs `…:update`).
  const writable = record ? draft && access.approves : access.writes;
  return {
    status,
    draft,
    writable,
    // An approved one is final for everyone; a draft an approver may not touch is their role's
    readOnlyReason:
      record && !draft && access.approves ? ('locked' as const) : ('role' as const),
    deletable: record !== null && draft && access.deletes,
    // A sale fills an approved prescription only: "Save & sell" is an approver's.
    sellable: writable && access.approves && access.sells,
  };
}

/**
 * A line whose store medicine the store has removed turns outside (bug 97) — however it came:
 * Repeat last Rx, a kit, Continue, Add from earlier, a draft opened, the store read again with the
 * drawer open. Its name, dose and remarks stay. A medicine the store's read lacks is only
 * suspected: the read may be older than the line (a medicine added since), so the server is asked
 * about that one medicine ({@link askRemovedRxMedicines}), and only its "not found" turns outside
 * the lines that hold it when it answers — never a line linked afterwards: a medicine the store
 * restores while the drawer is open links again from the store, the Pad or "switch to store". A
 * medicine answered live is not asked again until a whole store read has listed it; one answered
 * gone is asked again when a later line names it (a copy made after the answer), so a restore in
 * between is seen. Nothing is suspected while the store is being read, could not be read, may not
 * be read by the member or was read only in part; nothing changes on a prescription the drawer
 * only shows (an approved one stays as it was). A line the drawer opened with changes with its
 * starting value, so the form is not marked changed by it: closing a draft as it opened asks
 * nothing, and an edit undone leaves it unchanged.
 */
function useRemovedMedicinesOutside({
  form,
  items,
  catalog,
  isStoreUnread,
  writable,
}: {
  form: UseFormReturn<RxFormValues>;
  items: readonly RxFormLine[];
  catalog: RxCatalog | undefined;
  isStoreUnread: boolean | undefined;
  writable: boolean;
}) {
  const { readsMedicines } = usePrescriptionAccess();
  const isWhole = useRxStoreIsWhole();
  const findRemoved = useFindRemovedRxMedicines();
  const storeIds = useMemo(
    () =>
      rxStoreIdsOf(catalog?.medicines, {
        isRead: readsMedicines && !isStoreUnread,
        isWhole,
      }),
    [catalog, readsMedicines, isStoreUnread, isWhole],
  );
  // The medicines asked about and not answered gone: each once, until the store lists it again.
  const asked = useRef(new Set<string>());
  // The store and the right to write as they are when an answer comes.
  const current = useRef({ storeIds, writable });
  useLayoutEffect(() => {
    current.current = { storeIds, writable };
    if (storeIds)
      for (const id of asked.current) if (storeIds.has(id)) asked.current.delete(id);
  }, [storeIds, writable]);
  useEffect(() => {
    if (!writable) return;
    const question = askRemovedRxMedicines({
      lines: items,
      storeIds,
      skip: asked.current,
      findRemoved,
    });
    if (question.asked.length === 0) return;
    for (const id of question.asked) asked.current.add(id);
    void question.removed.then((answered) => {
      // Restored meanwhile: the store's read lists it again, so it stays linked.
      const now = current.current;
      const gone = new Set([...answered].filter((id) => !now.storeIds?.has(id)));
      if (gone.size === 0 || !now.writable) return;
      const lines = form.getValues('items');
      const next = withRemovedMedicinesOutside(lines, gone);
      // A line that names it later is a new copy: it is asked about again.
      for (const id of gone) asked.current.delete(id);
      if (next === lines) return;
      if (form.getFieldState('items').isDirty) {
        // Lines written since the drawer opened: compared with the start, as any change is.
        form.setValue('items', [...next], { shouldDirty: true });
      } else {
        // The lines as the drawer opened them: the start moves with them, nothing is changed.
        form.resetField('items', { defaultValue: [...next] });
      }
    });
  }, [form, items, storeIds, writable, findRemoved]);
}

/** The header's badges and the footer's summary: the medicines, the status, the doctor. */
function useRxHeader(values: RxFormValues, status: PrescriptionStatus) {
  const { t } = useTranslation(RX_NS);
  const { person: doctor, shortName: doctorName } = useStaffMember(values.doctorId);
  const medicines = t(K.medicines, { count: namedRxLines(values.items).length });
  const badges: DrawerBadge[] = [
    { id: 'medicines', label: medicines, tone: 'sage' },
    { id: 'status', label: t(K.status[status]), tone: RX_STATUS_TONES[status] },
  ];
  if (doctor) badges.push({ id: 'doctor', label: doctorName, tone: doctor.tone });
  return {
    badges,
    doctorName,
    doctorTone: doctor?.tone,
    summary: doctorName
      ? t(K.save.summary, { medicines, doctor: doctorName })
      : medicines,
  };
}

/**
 * The drawer's save (Q19): an approver's writes and approves; at the visit an approved Rx
 * prints; "Save & sell" opens the sale, back to the visit flow or the patient's prescriptions.
 */
function useRxDrawerSave({
  form,
  record,
  reload,
  patientId,
  visit,
  approves,
  holdBack,
  padHold,
  awaitFollowUp,
  onStep,
  onClose,
}: {
  form: UseFormReturn<RxFormValues>;
  /** The Rx Pad's question, asked after the allergy check (bug 158). */
  padHold: RxPadSaveHold;
  /** A new one's follow-up read, which the write waits for (bug 190). */
  awaitFollowUp: () => Promise<void>;
  record: PrescriptionRecord | null;
  reload: () => Promise<void>;
  patientId: string;
  visit: PrescriptionDrawerProps['visit'];
  approves: boolean;
  holdBack: RxAllergyGuard['holdBack'];
  onStep: (step: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(RX_NS);
  const { atVisit, appointmentId } = rxVisitMode(visit, record);
  const printRx = useRxPrint();
  const { saveState, save } = useRxSave({
    form,
    prescription: record,
    patientId,
    appointmentId,
    approves,
    holdBack,
    ask: padHold.ask,
    offersLines: padHold.asks,
    awaitFollowUp,
    onStep,
    onStale: record ? () => void reload() : undefined,
    onDone: useRxDone({
      editing: record !== null,
      atVisit,
      onWritten: atVisit ? visit?.onWritten : undefined,
      sellFrom: visit
        ? visitFlowReferrer(patientId, visit.fromToday, visit.appointmentId ?? undefined)
        : `patients/${patientId}/prescriptions`,
      print: printRx,
      onClose,
    }),
  });
  // The sheet as the form stands: an approved one's is its read.
  const print = () => {
    if (record) void printRx({ ...record, ...rxFieldsOf(form.getValues()) });
  };
  const saveLabel = t(rxSaveLabelKey({ editing: record !== null, approves, atVisit }));
  return { saveState, save, saveLabel, print };
}

/**
 * The Prescription drawer — `prescriptions/create/` and
 * `prescriptions/$prescriptionId/edit/` (KICKOFF §6.6 Drawers; H:4804–4810;
 * `patient-file.md:105–121, 349–358`): 1040px, "New prescription" / "Edit
 * prescription" + "#500", "Dharti Galani · #3508", the medicine count (sage),
 * the status (Draft · Approved) and the doctor; Quick fill "Print prescription"
 * (approved) · "Repeat last Rx #500" (new) · the member's kits; three steps. An
 * approver's save is "Save & approve" (Q19), anyone else's writes a draft — no
 * medicine: "Add a medicine" — and "Save & sell" approves and hands the
 * prescription to a new medical sale (`?prescription=`, PRD Flow 2: a sale fills
 * an approved Rx). An approved prescription is final: it reads only, and prints.
 */
export function PrescriptionDrawer({
  prescription,
  patient,
  history,
  catalog,
  kits,
  defaultDoctorId,
  access,
  today,
  medicines,
  kitItems,
  isKitMissing,
  isStoreUnread,
  visit,
  onClose,
}: PrescriptionDrawerProps) {
  const { t } = useTranslation(RX_NS);
  const form = useForm<RxFormValues>({
    defaultValues: initialRxForm({
      prescription,
      today,
      doctorId: defaultDoctorId,
      medicines,
      kitItems,
      catalog: catalog?.medicines ?? [],
    }),
  });
  useRxStartNotices({ prescription, medicines, kitItems, isKitMissing });
  const { file } = usePatientFileContext();
  const { record, reload } = useEditingRecord({
    record: prescription,
    form,
    formOf: rxFormOf,
    read: readPrescription,
  });
  const values = useFormValues(form);
  const { isDirty } = useFormState({ control: form.control });
  const [step, setStep] = useState<string>(() => firstRxStep(form.getValues('doctorId')));
  const [deleting, setDeleting] = useState(false);
  const mode = rxDrawerMode(record, access);
  // A new one's follow-up (bug 190); its save waits for the bookings' read (m3).
  const { awaitFollowUp } = useRxFollowUpPrefill({
    form,
    file,
    prescription: record,
    writable: mode.writable,
  });
  const header = useRxHeader(values, mode.status);
  const guard = useRxAllergyGuard({
    form,
    items: values.items,
    patient,
    catalog,
    isStoreUnread,
    writable: mode.writable,
    editsAllergies: access.editsPatient,
    openMedicines: () => setStep('medicines'),
  });
  const padHold = useRxPadSaveHold({ form, catalog });
  const { saveState, save, saveLabel, print } = useRxDrawerSave({
    form,
    record,
    reload,
    patientId: patient.id,
    visit,
    approves: access.approves,
    holdBack: guard.holdBack,
    padHold,
    awaitFollowUp,
    onStep: setStep,
    onClose,
  });
  useRemovedMedicinesOutside({
    form,
    items: values.items,
    catalog,
    isStoreUnread,
    writable: mode.writable,
  });
  const composer = useRxComposer({
    form,
    padHold,
    items: values.items,
    record,
    history,
    guard,
    isWriting: saveState === 'saving',
    writable: mode.writable,
    editsAllergies: access.editsPatient,
    focusLine: record === null && step === 'medicines',
  });
  const steps = useRxSteps({
    form,
    values,
    catalog,
    doctorName: header.doctorName,
    doctorTone: header.doctorTone,
    today,
    readOnly: !mode.writable,
    composer: {
      pad: composer.pad,
      padRefs: composer.padRefs,
      allergies: composer.allergies,
      quickLineRef: composer.quickLineRef,
      focusesLine: composer.focusesLine,
      rowFooter: composer.rowFooter,
    },
  });

  return (
    <RxPadTextContext.Provider value={padHold.padText}>
      <RecordDrawer
        open
        onClose={onClose}
        title={t(record ? K.title.edit : K.title.create)}
        tag={record ? displayId.prescription(record.seq) : undefined}
        sub={t(
          K.sub,
          isolateValues({
            name: patientName(patient),
            id: displayId.patient(patient.seq),
          }),
        )}
        badges={header.badges}
        band={composer.band}
        quickFill={quickFillItems({
          fill: composer.fill,
          prescription: record,
          last: history[0],
          kits,
          print,
          t,
        })}
        width={1040}
        panelWidth={composer.panelWidth}
        aside={composer.aside}
        // A new prescription's first keystroke is its first medicine (D9).
        initialFocusRef={composer.initialFocusRef}
        onEscapeKeyDown={composer.onEscapeKeyDown}
        tone="sage"
        steps={steps}
        openStep={step}
        onOpenStepChange={setStep}
        summary={header.summary}
        readOnly={!mode.writable}
        readOnlyReason={mode.readOnlyReason}
        saveLabel={saveLabel}
        onSave={() => void save(false)}
        saveState={guard.isChecking ? 'saving' : saveState}
        saveAndAddLabel={mode.sellable ? t(K.save.sell) : undefined}
        onSaveAndAdd={mode.sellable ? () => void save(true) : undefined}
        onDelete={mode.deletable ? () => setDeleting(true) : undefined}
        dirty={isDirty || composer.hasUnsavedText}
        testId={RX_TEST_IDS.drawer}
      >
        {mode.draft ? null : (
          <p
            data-testid={`${RX_TEST_IDS.drawer}-approved`}
            className="text-detail text-muted-foreground"
          >
            {t(K.approvedNote)}
          </p>
        )}
        {composer.card}
      </RecordDrawer>
      {record && mode.deletable ? (
        <RxDeleteConfirm
          prescription={record}
          open={deleting}
          onOpenChange={setDeleting}
          onDeleted={onClose}
        />
      ) : null}
      {composer.padHold}
    </RxPadTextContext.Provider>
  );
}
