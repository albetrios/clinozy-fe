import { useNavigate, useParams } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { useEffect, useEffectEvent, useId, useState } from 'react';
import { useForm, type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { displayId } from '@/shared/api/app/app-display-id.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import type { SeenPerson } from '@/shared/api/app/patient-person.ts';
import { fetchPatient, patientQueryKeys } from '@/shared/api/app/patients-api.ts';
import { patientName, type PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import { defaultBranchId } from '@/shared/app/app-branch.ts';
import { appCommandNavigation } from '@/shared/app/app-command-targets.ts';
import type { PickedFile } from '@/shared/components/DrawerField/index.ts';
import type { DrawerStep } from '@/shared/components/DrawerSteps/index.ts';
import { PatientDeleteConfirm } from '@/shared/components/PatientDeleteConfirm/index.ts';
import type { QuickFillItem } from '@/shared/components/QuickFillRow/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useDrawerSession } from '@/shared/hooks/useDrawerSession/index.ts';
import {
  resetFormInPlace,
  useEditingRecord,
} from '@/shared/hooks/useEditingRecord/index.ts';
import { useFormValues } from '@/shared/hooks/useFormValues/index.ts';
import { usePatient } from '@/shared/hooks/usePatients/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  PATIENT_DRAWER_KEYS,
  PATIENT_DRAWER_NS,
  PATIENT_DRAWER_TEST_ID,
  PATIENT_QUICK_ADD_TEST_ID,
} from './patient-drawer.constants.ts';
import { usePatientDrawerView } from './patient-drawer-view.ts';
import {
  emptyPatientForm,
  isPatientFormChanged,
  PATIENT_QUICK_FILLS,
  type PatientDrawerPrefill,
  patientFormName,
  patientFormOf,
  type PatientFormValues,
  patientInputOf,
} from './patient-form.ts';
import { PatientClinicFields, PatientContactFields } from './PatientDrawerFields.tsx';
import {
  PatientDuplicateNotice,
  PatientKnownPersonNotice,
  PatientRemovedFileNotice,
} from './PatientDrawerParts.tsx';
import { PatientPersonQuestions } from './PatientPersonNotice.tsx';
import { type PatientPersonState, usePatientPerson } from './use-patient-person.ts';
import { type PatientSaveOutcome, usePatientSave } from './use-patient-save.ts';
import { useRemovedFile } from './use-removed-file.ts';

/** What every use of the drawer passes. */
interface PatientDrawerBaseProps {
  open: boolean;
  /** Every exit, once the dirty guard has let it through. */
  onClose: () => void;
}

/** New patient over the Patients list (`patients/create/`, D24). */
export interface PatientCreateDrawerProps extends PatientDrawerBaseProps {
  mode: 'create';
  prefill?: PatientDrawerPrefill;
  /** Saved: the room closes the drawer and the list stays (D28, Q-P6). */
  onCreated: (patient: PatientRecord) => void;
}

/** Quick-add: the same form stacked on a picker's drawer (Q-P2) — component state, no URL. */
export interface PatientQuickAddProps extends PatientDrawerBaseProps {
  mode: 'quick';
  /** What was typed in the picker: the first word fills First name, the rest Last name. */
  query?: string;
  /**
   * More to start with — the appointment form's "Create patient record"
   * prefills the mobile, the types and the notes, and links the lead (H:6039).
   */
  prefill?: PatientDrawerPrefill;
  /**
   * The toast a create raises instead of "Patient #<id> registered…" — the
   * appointment form's "<name> is now a patient · you can mark Completed".
   */
  createdMessage?: (patient: PatientRecord) => string;
  /**
   * The parent field takes this patient — the one just created, or the one
   * already on the same mobile ("Use existing", Q-P7).
   */
  onPick: (patient: PatientRecord) => void;
}

/** Edit patient (the file's `edit/`, `S:34`). */
export interface PatientEditDrawerProps extends PatientDrawerBaseProps {
  mode: 'edit';
  patient: PatientRecord;
  /** Saved: the caller closes the drawer. */
  onSaved: (patient: PatientRecord) => void;
  /** Deleted from the drawer (its Delete, with Undo in the toast). */
  onDeleted?: () => void;
}

/** Props of {@link PatientDrawer}. */
export type PatientDrawerProps =
  PatientCreateDrawerProps | PatientQuickAddProps | PatientEditDrawerProps;

type SessionProps = PatientDrawerProps & {
  /** "Create & add another" restarted the drawer: no prefill this time. */
  fresh: boolean;
  onAnother: () => void;
};

/** The section tone of the Patients room (`patients.md:11`). */
const PATIENT_TONE = 'sage';

const K = PATIENT_DRAWER_KEYS;

/** Eighteen fields, chip groups and an upload among them: the everyday 680px. */
const CONTENT_PROFILE = { fieldCount: 18, hasHeavyField: true } as const;

/** What an opening starts from: the URL's or the picker's prefill, never after "add another". */
function sessionPrefill(
  props: PatientDrawerProps,
  fresh: boolean,
): PatientDrawerPrefill | undefined {
  if (fresh) return undefined;
  if (props.mode === 'create') return props.prefill;
  if (props.mode === 'quick') return { name: props.query, ...props.prefill };
  return undefined;
}

/** An edit's patient read again — the stale save's "Reload". */
const readPatient = (patient: PatientRecord, organizationId: string | null) => ({
  queryKey: patientQueryKeys.detail(organizationId, patient.id),
  queryFn: () => fetchPatient(patient.id),
});

/** The Quick fill chips: each presets fields and keeps the rest; none saves. */
function quickFillItems(
  form: UseFormReturn<PatientFormValues>,
  t: TFunction,
): QuickFillItem[] {
  return PATIENT_QUICK_FILLS.map((fill) => ({
    id: fill.id,
    label: t(K.quickFill[fill.id]),
    tone: fill.tone,
    onSelect: () =>
      resetFormInPlace(
        form,
        { ...form.getValues(), ...fill.values },
        { keepDefaultValues: true, keepErrors: true },
      ),
  }));
}

/** The drawer's words, ids and mode-only parts for each use (`patients.md:91–117`). */
function drawerChrome(props: PatientDrawerProps, t: TFunction) {
  const quick = props.mode === 'quick';
  const create = props.mode === 'create';
  return {
    title: props.mode === 'edit' ? t(K.title.edit) : t(K.title.create),
    tag: props.mode === 'edit' ? displayId.patient(props.patient.seq) : undefined,
    sub: quick ? t(K.sub.quick) : t(K.sub.full),
    saveLabel: props.mode === 'edit' ? t(K.save.edit) : t(K.save.create),
    testId: quick ? PATIENT_QUICK_ADD_TEST_ID : PATIENT_DRAWER_TEST_ID,
    /** Quick-add stacks on its parent: "Back", and no footer summary. */
    stacked: quick,
    /** Quick fill and "Create & add another" belong to New patient only. */
    create,
  };
}

/**
 * View-only without the mode's write; Delete with the delete ability on an edit. First photos on a
 * new patient only, for a member who may file one (`POST …/images`: `patient:update` and
 * `patient:clinical_record:read`).
 */
function useDrawerAccess(editing: boolean) {
  const access = useAppAccess();
  const readOnly =
    access.isResolved && !access.can('patients', editing ? 'edit' : 'create');
  return {
    readOnly,
    canDelete: editing && !readOnly && access.can('patients', 'delete'),
    canFilePhotos:
      !editing &&
      access.can('patients', 'edit') &&
      access.canCode('patient:clinical_record:read'),
  };
}

/** What a member needs one of to see a patient's allergies (clinozy-be D83 (3)). */
const ALLERGY_READ_CODES = [
  'patient:clinical_record:read',
  'patient:update',
  'patient_prescription:read',
];

/**
 * The Allergies field, or null for a member who may not see them — an edit's read says so, a new
 * patient goes by the member's codes. "No known allergies" is off where the read did not carry it.
 */
function useAllergiesField(
  record: PatientRecord | null,
): { canMarkNone: boolean } | null {
  const access = useAppAccess();
  if (record) {
    return record.allergies === null
      ? null
      : { canMarkNone: record.hasNoKnownAllergies !== null };
  }
  return ALLERGY_READ_CODES.some((code) => access.canCode(code))
    ? { canMarkNone: true }
    : null;
}

/**
 * Edit patient's Delete (`patients.md:151–165`): the reason confirm titled
 * "Delete this record?", the drawer's summary in its pill.
 */
function DrawerDeleteConfirm({
  props,
  open,
  name,
  record,
  onClose,
}: {
  props: PatientDrawerProps;
  open: boolean;
  name: string;
  record: string;
  onClose: () => void;
}) {
  if (props.mode !== 'edit') return null;
  return (
    <PatientDeleteConfirm
      patient={open ? { id: props.patient.id, name, record } : null}
      fromFile
      onClose={onClose}
      onDeleted={props.onDeleted}
    />
  );
}

/** What follows a save: its toast, then the caller's hand-off (KICKOFF §6.5). */
function useSaveOutcome(props: PatientDrawerProps, onAnother: () => void) {
  const { t } = useTranslation(PATIENT_DRAWER_NS);
  const navigate = useNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });

  const openFile = (patientId: string) => {
    void navigate(
      appCommandNavigation('patient', { organizationSlug, recordId: patientId }),
    );
  };

  const finish = (outcome: PatientSaveOutcome, another: boolean) => {
    const name = patientName(outcome.patient);
    if (outcome.kind === 'saved') {
      notify.success(t(K.saved, { name }));
      if (props.mode === 'edit') props.onSaved(outcome.patient);
      return;
    }
    const id = displayId.patient(outcome.patient.seq);
    if (props.mode === 'quick') {
      let message = t(K.registered, { name, id });
      if (props.createdMessage) message = props.createdMessage(outcome.patient);
      else if (outcome.uploading > 0) {
        message = t(K.registeredPhotos, { name, id, count: outcome.uploading });
      }
      notify.success(message);
      props.onPick(outcome.patient);
      return;
    }
    notify.success(t(K.created, { id }), {
      action: { label: t(K.openFile), onClick: () => openFile(outcome.patient.id) },
    });
    if (another) onAnother();
    else if (props.mode === 'create') props.onCreated(outcome.patient);
  };

  /** The person's deleted file is back: it opens, or the parent field takes it. */
  const reopened = (patient: PatientRecord) => {
    if (props.mode === 'quick') props.onPick(patient);
    else openFile(patient.id);
  };

  /** The notice's action: quick-add hands the existing patient to its parent field. */
  const existingAction =
    props.mode === 'quick'
      ? {
          label: t(K.useExisting),
          run: (patient: PatientRecord) => props.onPick(patient),
        }
      : { label: t(K.openFile), run: (patient: PatientRecord) => openFile(patient.id) };

  return { finish, existingAction, reopened };
}

/**
 * "Reopen file" for the opening of the drawer: the deleted file comes back and `onReopened` runs —
 * never once the drawer is gone. While it runs the drawer holds its exits and its save, as a save
 * does; what follows waits for that hold to end, so the discard question can still be asked. A
 * refused reopen (a colleague was first) reads the person again.
 */
function useReopenFile(
  onReopened: (patient: PatientRecord) => void,
  onRefused: () => void,
) {
  const { restore, announce, ...removed } = useRemovedFile();
  const [reopened, setReopened] = useState<PatientRecord | null>(null);
  const follow = useEffectEvent((patient: PatientRecord) => {
    announce(patient);
    onReopened(patient);
  });
  useEffect(() => {
    if (reopened) follow(reopened);
  }, [reopened]);
  return {
    ...removed,
    isReopening: restore.isPending,
    /** Its button is spent: it runs, or is done and the person is not read again yet. */
    isSpent: (patientId: string) =>
      restore.variables === patientId && (restore.isPending || restore.isSuccess),
    reopen: (patientId: string) =>
      restore.mutate(patientId, { onSuccess: setReopened, onError: onRefused }),
  };
}

/** Someone the clinic knows without a live file: their deleted one, else "already in your contacts". */
function KnownPersonNotice({
  known,
  file,
  testId,
}: {
  known: SeenPerson;
  file: ReturnType<typeof useReopenFile>;
  testId: string;
}) {
  const { removedPatientId } = known;
  if (!removedPatientId) {
    return <PatientKnownPersonNotice name={known.name} testId={testId} />;
  }
  return (
    <PatientRemovedFileNotice
      text={file.sentence(known)}
      onReopen={file.canReopen ? () => file.reopen(removedPatientId) : undefined}
      busy={file.isReopening || file.isSpent(removedPatientId)}
      testId={testId}
    />
  );
}

/**
 * What the mobile check found, under the number: the patient already on it ("Same mobile as …",
 * with Open file / Use existing once their record is read — "Use existing" hands over the whole
 * record), someone the clinic knows without a file, or nothing.
 */
function MobileCheckNotice({
  person,
  action,
  file,
  testId,
}: {
  person: PatientPersonState;
  action: ReturnType<typeof useSaveOutcome>['existingAction'];
  file: ReturnType<typeof useReopenFile>;
  testId: string;
}) {
  const existingRecord = usePatient(person.patient?.id).data ?? null;
  if (person.patient) {
    return (
      <PatientDuplicateNotice
        person={person.patient}
        actionLabel={action.label}
        onAction={existingRecord ? () => action.run(existingRecord) : undefined}
        testId={testId}
      />
    );
  }
  if (person.known) {
    return <KnownPersonNotice known={person.known} file={file} testId={testId} />;
  }
  return null;
}

/** One opening of the drawer: the form, its checks and its save. */
function PatientDrawerSession(props: SessionProps) {
  const { fresh, onAnother } = props;
  const { t } = useTranslation(PATIENT_DRAWER_NS);
  const { openBranches } = useBranches();
  const { preferences } = usePreferences();
  const idPrefix = `patient-${useId().replace(/:/g, '')}`;
  const [today] = useState(() => appToday());
  const editing = props.mode === 'edit' ? props.patient : null;
  const prefill = sessionPrefill(props, fresh);
  const chrome = drawerChrome(props, t);
  const { readOnly, canDelete, canFilePhotos } = useDrawerAccess(editing !== null);

  const form = useForm<PatientFormValues>({
    defaultValues: editing ? patientFormOf(editing) : emptyPatientForm(prefill),
  });
  const { record, reload } = useEditingRecord({
    record: editing,
    form,
    formOf: patientFormOf,
    read: readPatient,
  });
  const values = useFormValues(form);
  const { defaultValues } = useFormState({ control: form.control });
  const [openStep, setOpenStep] = useState<string>('contact');
  const [photos, setPhotos] = useState<PickedFile[]>([]);
  const [deleting, setDeleting] = useState(false);

  const allergiesField = useAllergiesField(record);
  const startingBranchId = defaultBranchId(openBranches, preferences.branchFilter);
  const homeBranchId = values.homeBranchId ?? startingBranchId;
  const view = usePatientDrawerView({
    values,
    today,
    branches: openBranches,
    homeBranchId,
    showsAllergies: allergiesField !== null,
  });
  const input = (from: PatientFormValues) =>
    patientInputOf(from, { defaultBranchId: startingBranchId });
  const fields = input(values);
  const typedName = patientFormName(values);
  const person = usePatientPerson({
    leadId: prefill?.leadId,
    editingId: editing?.id ?? null,
    name: typedName,
    phone: values.phone,
    fields,
  });
  const { finish, existingAction, reopened } = useSaveOutcome(props, onAnother);
  const file = useReopenFile(reopened, person.reload);
  const { saveState, save } = usePatientSave({
    form,
    patient: record,
    input: () => input(form.getValues()),
    person: person.input,
    personProblem: person.problem,
    photos: photos.map((photo) => photo.file),
    onStep: setOpenStep,
    onConflict: () => person.check(form.getValues('phone')),
    onStale: record ? () => void reload() : person.reload,
    onDone: finish,
  });

  const steps: DrawerStep[] = [
    {
      id: 'contact',
      title: t(K.steps.contact),
      ...view.contact,
      content: (
        <PatientContactFields
          form={form}
          values={values}
          idPrefix={idPrefix}
          testId={chrome.testId}
          readOnly={readOnly}
          quick={chrome.stacked}
          branches={openBranches}
          homeBranchId={homeBranchId}
          today={today}
          onMobileBlur={() => person.check(form.getValues('phone'))}
          duplicate={
            <>
              <MobileCheckNotice
                person={person}
                action={existingAction}
                file={file}
                testId={chrome.testId}
              />
              <PatientPersonQuestions
                state={person}
                typedName={typedName}
                fields={fields}
                onAnswer={() => form.clearErrors('phone')}
                testId={chrome.testId}
              />
            </>
          }
        />
      ),
    },
    {
      id: 'clinic',
      title: t(K.steps.clinic),
      ...view.clinic,
      content: (
        <PatientClinicFields
          form={form}
          values={values}
          idPrefix={idPrefix}
          testId={chrome.testId}
          readOnly={readOnly}
          today={today}
          photos={photos}
          onPhotosChange={setPhotos}
          canFilePhotos={canFilePhotos}
          allergiesField={allergiesField}
        />
      ),
    },
  ];

  return (
    <>
      <RecordDrawer
        open={props.open}
        onClose={props.onClose}
        title={chrome.title}
        tag={chrome.tag}
        sub={chrome.sub}
        badges={view.badges}
        quickFill={chrome.create ? quickFillItems(form, t) : undefined}
        content={CONTENT_PROFILE}
        tone={PATIENT_TONE}
        steps={steps}
        openStep={openStep}
        onOpenStepChange={setOpenStep}
        onMissing={() => notify.warning(t(K.missing))}
        summary={chrome.stacked ? undefined : view.summary}
        readOnly={readOnly}
        stacked={chrome.stacked}
        saveLabel={chrome.saveLabel}
        onSave={() => void save(false)}
        saveState={file.isReopening ? 'saving' : saveState}
        saveAndAddLabel={t(K.save.createAnother)}
        onSaveAndAdd={chrome.create ? () => void save(true) : undefined}
        onDelete={canDelete ? () => setDeleting(true) : undefined}
        dirty={isPatientFormChanged(values, defaultValues) || photos.length > 0}
        testId={chrome.testId}
      />
      <DrawerDeleteConfirm
        props={props}
        open={deleting}
        name={patientFormName(values)}
        record={view.summary}
        onClose={() => setDeleting(false)}
      />
    </>
  );
}

/**
 * The patient drawer (KICKOFF §6.5; `patients.md:40–103`) on the shared
 * record drawer: New patient over the list, Edit patient from the file, and
 * quick-add stacked on a picker — one form in two steps, "Contact & personal"
 * and "Clinic, referral & follow-up". New starts at Status New with the Quick
 * fill presets; a mobile that loses focus with ten digits is looked up, and a
 * patient already on it shows "Same mobile as …" (Q-P7) — a warning, never a
 * block; someone whose file was deleted is offered it back ("Reopen file"); someone the
 * clinic knows without a file says the new file opens on them, and what was typed about them is saved on them — a detail that differs
 * from theirs, or another name on the number, is asked about first
 * (`use-patient-person.ts`). Save never disables: an empty First name or Mobile opens step 1 with
 * "Add name and mobile". A create files the first photos in General and
 * toasts "Patient #3509 created" with "Open file" (D28, Q-P6); "Create & add
 * another" restarts the drawer empty. An edit writes the person and the file.
 * Every opening starts a fresh form.
 */
export function PatientDrawer(props: PatientDrawerProps) {
  const { session, fresh, restart } = useDrawerSession(props.open);
  return (
    <PatientDrawerSession key={session} {...props} fresh={fresh} onAnother={restart} />
  );
}
