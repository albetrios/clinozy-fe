import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import { APPOINTMENT_TYPE_VALUES, type Tone } from '@/shared/api/app/app-schema.ts';
import {
  APPOINTMENT_LENGTHS,
  type AppointmentStaff,
  type AppointmentTreatment,
  offeringNamed,
} from '@/shared/api/app/appointments-contracts.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import type { ConsultationPromise } from '@/shared/api/app/visit-consultation.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { APPOINTMENT_TYPE_TONES, serviceTone } from '@/shared/app/appointment-display.ts';
import { PersonAvatar } from '@/shared/components/Cells/index.ts';
import {
  DrawerChips,
  DrawerInput,
  DrawerTextarea,
} from '@/shared/components/DrawerField/index.ts';
import {
  Picker,
  PICKER_NS,
  type PickerOption,
} from '@/shared/components/Picker/index.ts';
import { ChevronDown, Lock } from '@/shared/icons/index.ts';

import {
  APPOINTMENT_FORM_KEYS,
  APPOINTMENT_FORM_NS,
  APPOINTMENT_FORM_TEST_IDS,
} from './appointment-form.constants.ts';
import {
  APPOINTMENT_FORM_LIMITS,
  type AppointmentDraft,
  type AppointmentFormChange,
  type CommonTreatment,
  type SavedTreatment,
  treatmentTypePick,
} from './appointment-form-model.ts';
import { StepField } from './AppointmentStep.tsx';

const K = APPOINTMENT_FORM_KEYS.details;
const IDS = APPOINTMENT_FORM_TEST_IDS;

/** The "Common" treatments' tones (`AP_SVC`, H:3416). */
const COMMON_TONES: Readonly<Record<string, Tone>> = {
  Treatment: 'sage',
  'LHR Treatment': 'lav',
  Peel: 'blush',
  Hydrafacial: 'mint',
};

/** A "Common" option's key — treatments key by their offering's id. */
const commonKey = (label: string) => `common:${label}`;

/** The saved treatment of a visit, no longer on the list — its own option's key. */
const SAVED_KEY = 'saved';

/** Props for {@link AppointmentDetails}. */
export interface AppointmentDetailsProps {
  draft: AppointmentDraft;
  onChange: (change: AppointmentFormChange) => void;
  /**
   * The open branches the booking can go to — a saved one's to move to, a New one's when the member
   * books at two or more (bug 201); none, and there is no Branch field.
   */
  branches?: readonly BranchOption[];
  /** The branch the booking files under — the draft's, else the one it starts at. */
  branchId?: string | null;
  staff: readonly AppointmentStaff[];
  /** The draft's doctor cannot be booked: the field asks for another one. */
  doctorInactive?: boolean;
  /** The draft's doctor does not work at the branch — an old visit's: "(not at this branch)" (bug 202). */
  doctorAway?: boolean;
  /**
   * The draft's treatment is active but not sold at the branch (bug 198): an old visit's reads
   * "(not sold at this branch)", not "(not sold any more)".
   */
  soldElsewhere?: boolean;
  /** The clinic's active treatments ("From offerings"). */
  treatments: readonly AppointmentTreatment[];
  /**
   * The "Common" treatments on offer: the ones the clinic does not sell itself, none while its
   * catalogue loads (`offeredCommonTreatments`, bug 105).
   */
  commonTreatments: readonly CommonTreatment[];
  /**
   * The saved visit's treatment (Edit, Reschedule): shown by its saved name, "not sold any more",
   * while it is off the list and nobody picked another (bug 203).
   */
  savedTreatment?: SavedTreatment;
  /** What checkout does with a consultation's fee — the line under Type says it. */
  consultationPromise?: ConsultationPromise;
  /** View only — every control inert. */
  disabled: boolean;
  /**
   * Checked in or later: the type, treatment, doctor and length are the visit's, and say why;
   * the reason and the notes stay open (bug 156).
   */
  locked?: boolean;
  idPrefix: string;
}

/**
 * Type chips and the hint line under them (H:2764, H:3903). A Package session names no
 * package — the package picker went with the backend (A12, route map §4 #20).
 */
function TypeField({
  draft,
  onChange,
  consultationPromise = 'added',
  disabled,
  describedBy,
  treatmentPick,
}: Pick<
  AppointmentDetailsProps,
  'draft' | 'onChange' | 'consultationPromise' | 'disabled'
> & {
  /** The lock's reason, read out with the chips. */
  describedBy?: string;
  /** What the Treatment chip books for a consultation's service (`treatmentTypePick`). */
  treatmentPick: ReturnType<typeof treatmentTypePick>;
}) {
  const { t } = useTranslation(APPOINTMENT_FORM_NS);
  const lineOf = () => {
    if (draft.type === 'treatment' || draft.type === 'package_session') return null;
    if (draft.type !== 'consultation') return t(K.typeLines[draft.type]);
    if (consultationPromise === 'none') return null;
    const picks = consultationPromise === 'pick';
    return t(K.typeLines[picks ? 'consultationPick' : 'consultation']);
  };
  const line = lineOf();
  return (
    <StepField label={t(K.type)}>
      <DrawerChips
        label={t(K.typeGroup)}
        value={draft.type}
        disabled={disabled}
        describedBy={describedBy}
        onChange={(type) => {
          if (type === 'treatment')
            onChange({ kind: 'type', type, treatment: treatmentPick });
          else if (type) onChange({ kind: 'type', type });
        }}
        options={APPOINTMENT_TYPE_VALUES.map((type) => ({
          value: type,
          label: t(K.types[type]),
          tone: APPOINTMENT_TYPE_TONES[type],
          hint: t(K.typeHints[type]),
        }))}
        testId={IDS.type}
      />
      {line ? (
        <span className="text-caption text-muted-foreground mt-1.5 block">{line}</span>
      ) : null}
    </StepField>
  );
}

/**
 * The option a saved visit's treatment keeps while the draft still holds it (bug 203): one of the
 * clinic's that is no longer on the list — switched off, deleted, of another category — reads
 * "<name> (not sold any more)"; an old visit of a built-in name (no offering) reads its own name.
 * Either shows the visit's own length, never the clinic's current one, and is kept on save. A new
 * visit never gets one.
 */
function savedOption(
  draft: AppointmentDraft,
  saved: SavedTreatment | undefined,
  listed: readonly PickerOption[],
  text: { notSold: (name: string) => string; minutes: (count: number) => string },
): PickerOption | null {
  if (
    !saved ||
    draft.serviceLabel !== saved.label ||
    draft.offeringId !== saved.offeringId
  ) {
    return null;
  }
  const { offeringId } = saved;
  if (offeringId !== null && listed.some((option) => option.key === offeringId)) {
    return null;
  }
  const tone = offeringId === null ? COMMON_TONES[saved.label] : undefined;
  return {
    key: SAVED_KEY,
    label: offeringId === null ? saved.label : text.notSold(saved.label),
    meta: text.minutes(saved.minutes),
    // Its tone, without the pill: the trigger then shows the visit's own length beside it.
    ...(tone ? { tone } : {}),
    data: { label: saved.label, offeringId, minutes: saved.minutes },
  };
}

/**
 * "Pick a treatment" (H:2765): the common treatments the clinic does not sell itself (none while its
 * list loads), then its active treatment offerings by specialty — one of a common name is the
 * clinic's own, with its offering and its length — without their price until the clinic's money
 * moves to rupees with the Payments room (api-integration F10). A saved visit's treatment no longer
 * on the list keeps its saved name.
 */
function TreatmentField({
  draft,
  onChange,
  treatments,
  commonTreatments,
  savedTreatment,
  disabled,
  describedBy,
  soldElsewhere,
}: Pick<
  AppointmentDetailsProps,
  | 'draft'
  | 'onChange'
  | 'treatments'
  | 'commonTreatments'
  | 'savedTreatment'
  | 'disabled'
  | 'soldElsewhere'
> & { describedBy?: string }) {
  const { t } = useTranslation([APPOINTMENT_FORM_NS, APP_NS]);
  const minutes = (count: number) => t(K.minutes, { minutes: count });
  const common: PickerOption[] = commonTreatments
    .filter((treatment) => !offeringNamed(treatments, treatment.label))
    .map((treatment) => ({
      key: commonKey(treatment.label),
      label: treatment.label,
      meta: minutes(treatment.minutes),
      group: t(K.common),
      tone: COMMON_TONES[treatment.label],
      // A tone pill, in the list and on the trigger (`AP_SVC`'s bg / ink, H:6008).
      leading: { kind: 'pill' },
      data: { label: treatment.label, offeringId: null, minutes: treatment.minutes },
    }));
  const fromOfferings: PickerOption[] = treatments.map((treatment) => ({
    key: treatment.id,
    label: treatment.name,
    sub: t(APP_KEYS.offerings.specialties[treatment.specialty], { ns: APP_NS }),
    meta: minutes(treatment.durationMin || 30),
    group: t(K.fromOfferings),
    tone: treatment.tone,
    data: {
      label: treatment.name,
      offeringId: treatment.id,
      minutes: treatment.durationMin || 30,
    },
  }));
  const listed = [...common, ...fromOfferings];
  const kept = savedOption(draft, savedTreatment, listed, {
    notSold: (name) => t(soldElsewhere ? K.notSoldHere : K.notSold, { name }),
    minutes,
  });
  // An old visit's built-in name is listed once: its own, with its own length.
  const options = kept
    ? [kept, ...listed.filter((option) => option.key !== commonKey(draft.serviceLabel))]
    : listed;
  const value = kept
    ? SAVED_KEY
    : (draft.offeringId ??
      offeringNamed(treatments, draft.serviceLabel) ??
      commonKey(draft.serviceLabel));
  return (
    <StepField label={t(K.treatment)} align="picker">
      <Picker
        label={t(K.treatment)}
        placeholder={t(K.pickTreatment)}
        searchPlaceholder={t(K.searchTreatments)}
        searchable
        size="lg"
        minWidth={320}
        options={options}
        value={options.some((option) => option.key === value) ? value : null}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(_key, option) => {
          const picked = option?.data as
            { label: string; offeringId: string | null; minutes: number } | undefined;
          if (picked) onChange({ kind: 'treatment', ...picked });
        }}
        testId={IDS.treatment}
        className="max-w-80"
      />
    </StepField>
  );
}

/**
 * Branch — on a saved booking with another branch to go to (Round 1 bug 30: a branch closes once
 * its visits are moved or cancelled), and on a New one wherever the member books at two or more
 * (bug 201). A booking at a branch off the open list says it can't be booked there. A pick clears the time: the slots are the new
 * branch's. Checked in, it is the visit's, and says why.
 */
function BranchField({
  branchId,
  onChange,
  branches,
  disabled,
  describedBy,
}: Pick<AppointmentDetailsProps, 'onChange' | 'disabled'> & {
  branchId: string | null;
  branches: readonly BranchOption[];
  describedBy?: string;
}) {
  const { t } = useTranslation(APPOINTMENT_FORM_NS);
  // Off the open list: closed, or a branch the member does not work at — the website cannot tell
  // which, so it says neither.
  const closed = !branches.some((branch) => branch.id === branchId);
  const hintId = useId();
  return (
    <StepField label={t(K.branch)} align="picker">
      <Picker
        label={t(K.branch)}
        placeholder={t(closed ? K.branchNotBookable : K.pickBranch)}
        minWidth={260}
        options={branches.map((branch) => ({
          key: branch.id,
          label: branch.name,
          tone: branch.tone,
        }))}
        value={closed ? null : branchId}
        disabled={disabled}
        onChange={(key) => {
          if (key) onChange({ kind: 'branch', branchId: key });
        }}
        testId={IDS.branch}
        aria-describedby={
          [closed ? hintId : null, describedBy].filter(Boolean).join(' ') || undefined
        }
        className="max-w-95"
      />
      {closed ? (
        <span
          id={hintId}
          className="text-caption text-tone-butter-foreground mt-1.5 block"
        >
          {t(K.branchNotBookableHint)}
        </span>
      ) : null}
    </StepField>
  );
}

/**
 * "Pick a doctor" (H:2770): the team — the API names no doctor role and no roles on the picker
 * (M41); a pick clears the time. A booking whose doctor is not active says so under the field.
 */
function DoctorField({
  draft,
  onChange,
  staff,
  doctorInactive = false,
  doctorAway = false,
  disabled,
  describedBy,
}: Pick<
  AppointmentDetailsProps,
  'draft' | 'onChange' | 'staff' | 'doctorInactive' | 'doctorAway' | 'disabled'
> & { describedBy?: string }) {
  const { t } = useTranslation([APPOINTMENT_FORM_NS, APP_NS, PICKER_NS]);
  // An old visit's doctor who no longer works at its branch is kept, and says so (bug 202).
  const nameOf = (person: AppointmentStaff) =>
    doctorAway && person.id === draft.doctorId
      ? t(K.notAtBranch, { name: person.name })
      : person.name;
  const options: PickerOption<AppointmentStaff>[] = staff.map((person) => ({
    key: person.id,
    label: nameOf(person),
    tone: person.tone,
    leading: { kind: 'avatar', initials: person.initials, avatarUrl: person.avatarUrl },
    keywords: [person.initials],
    data: person,
  }));
  const picked = staff.find((person) => person.id === draft.doctorId);
  const name = picked ? nameOf(picked) : t(K.pickDoctor);
  const errorId = useId();
  return (
    <StepField label={t(K.doctor)} align="picker">
      <Picker
        label={t(K.doctor)}
        placeholder={t(K.pickDoctor)}
        searchPlaceholder={t(K.searchDoctors)}
        searchable
        minWidth={260}
        options={options}
        value={draft.doctorId}
        disabled={disabled}
        onChange={(key) => {
          if (key) onChange({ kind: 'doctor', doctorId: key });
        }}
        testId={IDS.doctor}
        className="max-w-95"
        renderTrigger={({ open }) => (
          // Named by its text — the screen-reader label, then the doctor as shown — not an
          // aria-label, which would have to hold the avatar's initials too (WCAG 2.5.3 Label in
          // Name).
          <button
            type="button"
            disabled={disabled}
            data-testid={IDS.doctor}
            aria-describedby={
              [doctorInactive ? errorId : null, describedBy].filter(Boolean).join(' ') ||
              undefined
            }
            className={cn(
              'border-border bg-card hover:bg-canvas flex h-9 w-full min-w-0 items-center gap-2 overflow-hidden rounded-lg border ps-1.75 pe-3 text-start shadow-xs transition-colors disabled:opacity-50',
              open && 'border-disabled',
            )}
          >
            <span className="sr-only">{`${t(K.doctor)} ·`}</span>{' '}
            {picked ? (
              <span
                data-slot="pill"
                className="bg-card inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full border ps-0.75 pe-2.5 whitespace-nowrap"
              >
                <PersonAvatar
                  size="chip"
                  initials={picked.initials}
                  tone={picked.tone}
                  src={picked.avatarUrl}
                />
                <span className="text-detail min-w-0 truncate font-medium">{name}</span>
              </span>
            ) : (
              <span className="text-body text-muted-foreground ps-1.25">{name}</span>
            )}
            <ChevronDown
              aria-hidden="true"
              className="text-muted-foreground ms-auto size-3.5 flex-none"
            />
          </button>
        )}
      />
      {doctorInactive ? (
        <p
          id={errorId}
          role="alert"
          data-testid={IDS.doctorInactive}
          className="text-caption text-destructive mt-1.5"
        >
          {t(K.doctorInactive)}
        </p>
      ) : null}
    </StepField>
  );
}

/**
 * Step 1 · Appointment (H:2764–2773; `appointments.md:71–77`): Type — and its
 * Treatment — Branch (a saved booking that can move to another), Doctor, Length (in the
 * service's tone), Reason and Notes. Each row's 88px label stacks above its control in a narrow
 * form.
 */
export function AppointmentDetails({
  draft,
  onChange,
  branches = [],
  branchId = draft.branchId,
  staff,
  doctorInactive,
  doctorAway,
  soldElsewhere,
  treatments,
  commonTreatments,
  savedTreatment,
  consultationPromise,
  disabled,
  locked = false,
  idPrefix,
}: AppointmentDetailsProps) {
  const { t } = useTranslation(APPOINTMENT_FORM_NS);
  const tone = serviceTone({ serviceLabel: draft.serviceLabel, type: draft.type });
  // Checked in, the visit's type, treatment, doctor and length are fixed: the server takes no move.
  const fixed = disabled || locked;
  const lockId = useId();
  const lockedBy = locked ? lockId : undefined;
  return (
    <div className="flex flex-col gap-4">
      {locked ? (
        <p
          id={lockId}
          data-testid={IDS.detailsLocked}
          className="text-caption text-muted-foreground flex items-center gap-1.5"
        >
          <Lock aria-hidden="true" className="size-3.5 flex-none" />
          {t(K.lockedHint)}
        </p>
      ) : null}
      <TypeField
        draft={draft}
        onChange={onChange}
        consultationPromise={consultationPromise}
        disabled={fixed}
        describedBy={lockedBy}
        treatmentPick={treatmentTypePick(treatments, commonTreatments)}
      />
      {draft.type === 'treatment' ? (
        <TreatmentField
          draft={draft}
          onChange={onChange}
          treatments={treatments}
          commonTreatments={commonTreatments}
          savedTreatment={savedTreatment}
          soldElsewhere={soldElsewhere}
          disabled={fixed}
          describedBy={lockedBy}
        />
      ) : null}
      {branches.length > 0 ? (
        <BranchField
          branchId={branchId}
          onChange={onChange}
          branches={branches}
          disabled={fixed}
          describedBy={lockedBy}
        />
      ) : null}
      <DoctorField
        draft={draft}
        onChange={onChange}
        staff={staff}
        doctorInactive={doctorInactive}
        doctorAway={doctorAway}
        disabled={fixed}
        describedBy={lockedBy}
      />
      <StepField label={t(K.length)}>
        <DrawerChips
          label={t(K.length)}
          value={String(draft.durationMin)}
          disabled={fixed}
          describedBy={lockedBy}
          onChange={(minutes) => {
            if (minutes) onChange({ kind: 'length', minutes: Number(minutes) });
          }}
          options={APPOINTMENT_LENGTHS.map((minutes) => ({
            value: String(minutes),
            label: t(K.minutes, { minutes }),
            tone,
            hint: t(K.minutesHint, { minutes }),
          }))}
          testId={IDS.length}
        />
      </StepField>
      <StepField label={t(K.reason)} htmlFor={`${idPrefix}-reason`} align="input">
        <DrawerInput
          id={`${idPrefix}-reason`}
          value={draft.reason}
          maxLength={APPOINTMENT_FORM_LIMITS.reason}
          placeholder={t(K.reasonPlaceholder)}
          disabled={disabled}
          onChange={(event) =>
            onChange({ kind: 'reason', text: event.currentTarget.value })
          }
          dictation
          data-testid={IDS.reason}
          className="text-body md:text-body"
        />
      </StepField>
      <StepField label={t(K.notes)} htmlFor={`${idPrefix}-notes`} align="input">
        <DrawerTextarea
          id={`${idPrefix}-notes`}
          rows={2}
          value={draft.notes}
          maxLength={APPOINTMENT_FORM_LIMITS.notes}
          placeholder={t(K.notesPlaceholder)}
          disabled={disabled}
          onChange={(event) =>
            onChange({ kind: 'notes', text: event.currentTarget.value })
          }
          data-testid={IDS.notes}
          className="text-body md:text-body min-h-0 resize-none"
        />
      </StepField>
    </div>
  );
}
