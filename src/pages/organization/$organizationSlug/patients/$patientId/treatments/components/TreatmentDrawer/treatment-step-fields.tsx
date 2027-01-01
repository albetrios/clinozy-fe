import { type ChangeEvent, useId } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { localDateOf } from '@/shared/api/app/app-time.ts';
import type { AppointmentTreatment } from '@/shared/api/app/appointments-contracts.ts';
import type { PatientPackageRow } from '@/shared/api/app/patient-packages-contracts.ts';
import { sessionNumberOf } from '@/shared/api/app/treatment-sessions.ts';
import {
  TREATMENT_LIMITS,
  type TreatmentCheckIn,
  type TreatmentRecord,
} from '@/shared/api/app/treatments-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import {
  DrawerChips,
  DrawerField,
  DrawerFieldGrid,
  DrawerInfo,
  DrawerInput,
  DrawerQuickChips,
  DrawerStepBody,
  DrawerStepper,
  DrawerTextarea,
} from '@/shared/components/DrawerField/index.ts';
import { Picker } from '@/shared/components/Picker/index.ts';
import {
  APPOINTMENT_FORM_KEYS,
  APPOINTMENT_FORM_NS,
} from '@/shared/forms/AppointmentForm/appointment-form.constants.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';
import { useViewportTier } from '@/shared/hooks/useViewportTier/index.ts';

import { PatientStaffPicker } from '../../../shared/components/PatientStaffPicker/index.ts';
import { TREATMENT_KEYS, TREATMENT_NS } from '../../treatments.constants.ts';
import {
  AFTERCARE_CALLS,
  offeringToKeep,
  onPackageForm,
  purchaseFor,
  type TreatmentFormValues,
  typedTreatment,
} from './treatment-form.ts';

const K = TREATMENT_KEYS;

/** How many treatments the name field offers as chips (H:4811 `slice(0, 4)`). */
const NAME_CHIPS = 4;

/**
 * The clinic's whole price list — every active treatment and laser treatment — in one searchable
 * picker beside the name's chips; its words are the appointment form's own.
 */
function TreatmentListPicker({
  names,
  value,
  onPick,
  disabled,
}: {
  names: readonly AppointmentTreatment[];
  /** The linked offering; one that is not on the list (a package) shows as none. */
  value: string | null;
  onPick: (offeringId: string) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation([APPOINTMENT_FORM_NS, APP_NS]);
  const phone = useViewportTier() === 'phone';
  return (
    <Picker
      label={t(APPOINTMENT_FORM_KEYS.details.pickTreatment)}
      placeholder={t(APPOINTMENT_FORM_KEYS.details.pickTreatment)}
      searchPlaceholder={t(APPOINTMENT_FORM_KEYS.details.searchTreatments)}
      searchable
      size={phone ? 'lg' : 'md'}
      options={names.map((treatment) => ({
        key: treatment.id,
        label: treatment.name,
        sub: t(APP_KEYS.offerings.specialties[treatment.specialty], { ns: APP_NS }),
        tone: treatment.tone,
      }))}
      value={names.some((treatment) => treatment.id === value) ? value : null}
      onChange={(offeringId) => {
        if (offeringId) onPick(offeringId);
      }}
      disabled={disabled}
      testId="treatment-drawer-name-list"
    />
  );
}

/** The session number: the stepper, or the package's words when the server numbers it. */
function SessionNumberField({
  form,
  values,
  fixed,
  fieldId,
}: {
  form: UseFormReturn<TreatmentFormValues>;
  values: TreatmentFormValues;
  /** An edit of a session spent from a package: its number stays (the server refuses a change). */
  fixed: boolean;
  fieldId: string;
}) {
  const { t } = useTranslation(TREATMENT_NS);
  const fromPackage = !fixed && values.packageId !== null;
  return (
    <DrawerField
      label={t(K.sessionNo)}
      htmlFor={fromPackage ? undefined : fieldId}
      hint={fixed ? t(K.package.numbered) : undefined}
      span="third"
    >
      {fromPackage ? (
        <DrawerInfo testId="treatment-drawer-session-numbered">
          {t(K.package.numbered)}
        </DrawerInfo>
      ) : (
        <DrawerStepper
          id={fieldId}
          label={t(K.sessionNo)}
          value={values.sessionNumber}
          onValueChange={(sessionNumber) => {
            form.setValue('sessionNumber', sessionNumber, { shouldDirty: true });
            form.setValue('sessionByHand', true);
          }}
          min={TREATMENT_LIMITS.session.min}
          max={TREATMENT_LIMITS.session.max}
          disabled={fixed}
          testId="treatment-drawer-session"
        />
      )}
    </DrawerField>
  );
}

/**
 * "From package" (§6 #20): a new session picks one of the patient's purchases
 * with a session left — a package, or a treatment paid ahead — and saving
 * spends it and the server numbers the session; an edit names the one the
 * session spent.
 */
function PackageField({
  form,
  values,
  packages,
  sessions,
  linkedPackage,
  sold,
}: {
  form: UseFormReturn<TreatmentFormValues>;
  values: TreatmentFormValues;
  packages: readonly PatientPackageRow[];
  sessions: readonly TreatmentRecord[];
  linkedPackage: PatientPackageRow | null;
  sold: ReadonlySet<string> | null;
}) {
  const { t } = useTranslation(TREATMENT_NS);
  if (linkedPackage) {
    return (
      <DrawerField label={t(K.package.label)} span="full">
        <DrawerInfo testId="treatment-drawer-package">
          {t(K.package.uses, { name: linkedPackage.name })}
        </DrawerInfo>
      </DrawerField>
    );
  }
  if (packages.length === 0) return null;
  return (
    <DrawerField label={t(K.package.label)} hint={t(K.package.hint)} span="full">
      <DrawerChips
        label={t(K.package.label)}
        options={packages.map((row) => ({
          value: row.id,
          label: row.name,
          detail: t(K.package.usedCount, {
            used: row.sessionsUsed,
            total: row.sessionsTotal,
          }),
          tone: 'mint' as const,
        }))}
        value={values.packageId}
        onChange={(packageId) => {
          const row = packages.find((entry) => entry.id === packageId);
          const next = row
            ? onPackageForm(form.getValues(), row, sessions)
            : {
                ...form.getValues(),
                packageId: null,
                offeringId: offeringToKeep(form.getValues('offeringId'), {
                  sold,
                  purchase: null,
                }),
              };
          form.setValue('name', next.name, { shouldDirty: true });
          form.setValue('offeringId', next.offeringId, { shouldDirty: true });
          form.setValue('packageId', next.packageId, { shouldDirty: true });
          // Cleared, words added later do not bring it back.
          form.setValue('filled', {
            name: next.filled?.name ?? next.name,
            offeringId: next.offeringId,
            packageId: next.packageId,
          });
          form.setValue('sessionNumber', next.sessionNumber, { shouldDirty: true });
        }}
        clearable
        testId="treatment-drawer-package"
      />
    </DrawerField>
  );
}

/**
 * Step 1 "Session" (H:4811–4812; `patient-file.md:131–134`): Treatment ("Pick
 * or type" with four offerings as chips, and the whole list to search when
 * there are more) · Session number · Doctor · Therapist (a second tap clears) ·
 * From package. A typed name equal to one on the list is that offering; a new
 * session takes the purchase that pays its offering, until the person clears it,
 * and the next number of that treatment, unless they set one. Words added to the
 * name the form was filled with keep its purchase; any other name lets it go.
 */
export function TreatmentSessionFields({
  form,
  values,
  names,
  sold,
  packages,
  sessions,
  linkedPackage,
  editing,
  sessionFixed,
  readOnly,
}: {
  form: UseFormReturn<TreatmentFormValues>;
  values: TreatmentFormValues;
  /** The clinic's bookable treatments, A to Z. */
  names: readonly AppointmentTreatment[];
  /** The ids of every offering the clinic sells now; null when the read failed. */
  sold: ReadonlySet<string> | null;
  /** The purchases a new session may spend; none on an edit. */
  packages: readonly PatientPackageRow[];
  /** The patient's done sessions, newest first — a new one counts on from them. */
  sessions: readonly TreatmentRecord[];
  /** The package an edited session spent, when the file still lists it. */
  linkedPackage: PatientPackageRow | null;
  /** A saved session is open: it keeps its number and what it spent. */
  editing: boolean;
  /** The session was spent from a package: its number stays. */
  sessionFixed: boolean;
  readOnly: boolean;
}) {
  const { t } = useTranslation(TREATMENT_NS);
  const ids = useId();
  const setStaff = (field: 'doctorId' | 'therapistId', id: string | null) =>
    form.setValue(field, id, { shouldDirty: true });
  // Only another treatment moves the purchase: one the person cleared stays cleared.
  const linkTreatment = (treatment: ReturnType<typeof typedTreatment>) => {
    const current = form.getValues();
    const { offeringId } = treatment;
    if (offeringId && offeringId === current.offeringId) return;
    form.setValue('offeringId', offeringId, { shouldDirty: true });
    if (editing) return;
    const purchase =
      packages.find((row) => row.id === treatment.packageId) ??
      purchaseFor(treatment, { sessions, purchases: packages });
    form.setValue('packageId', purchase?.id ?? null, { shouldDirty: true });
    if (current.sessionByHand) return;
    form.setValue('sessionNumber', sessionNumberOf(sessions, treatment), {
      shouldDirty: true,
    });
  };
  const typeTreatment = (typed: string) => {
    const { filled } = form.getValues();
    linkTreatment(typedTreatment(typed, { names, purchases: packages, filled }));
  };
  const pickTreatment = (offeringId: string) => {
    const picked = names.find((treatment) => treatment.id === offeringId);
    if (!picked) return;
    form.setValue('name', picked.name, { shouldDirty: true });
    linkTreatment({ offeringId: picked.id, name: picked.name });
    const { name, offeringId: linked, packageId } = form.getValues();
    form.setValue('filled', { name, offeringId: linked, packageId });
  };
  return (
    <DrawerStepBody readOnly={readOnly}>
      <DrawerFieldGrid>
        <DrawerField label={t(K.name)} htmlFor={`${ids}-name`} span="half">
          <div className="flex min-w-0 flex-col gap-1.5">
            <DrawerInput
              id={`${ids}-name`}
              maxLength={TREATMENT_LIMITS.name}
              placeholder={t(K.namePlaceholder)}
              data-testid="treatment-drawer-name"
              {...form.register('name', {
                onChange: (event: ChangeEvent<HTMLInputElement>) =>
                  typeTreatment(event.target.value),
              })}
            />
            {names.length ? (
              <DrawerQuickChips
                label={t(K.name)}
                options={names.slice(0, NAME_CHIPS).map((treatment) => ({
                  label: treatment.name,
                  value: treatment.id,
                }))}
                value={values.offeringId}
                onChange={pickTreatment}
                testId="treatment-drawer-name-quick"
              />
            ) : null}
            {names.length > NAME_CHIPS ? (
              <TreatmentListPicker
                names={names}
                value={values.offeringId}
                onPick={pickTreatment}
                disabled={readOnly}
              />
            ) : null}
          </div>
        </DrawerField>
        <SessionNumberField
          form={form}
          values={values}
          fixed={sessionFixed}
          fieldId={`${ids}-session`}
        />
        <DrawerField
          label={t(K.doctor)}
          htmlFor={`${ids}-doctor`}
          span="half"
          stretch={false}
        >
          <PatientStaffPicker
            id={`${ids}-doctor`}
            label={t(K.doctor)}
            placeholder={t(K.doctorPlaceholder)}
            value={values.doctorId}
            onChange={(doctorId) => setStaff('doctorId', doctorId)}
            disabled={readOnly}
            testId="treatment-drawer-doctor"
          />
        </DrawerField>
        <DrawerField
          label={t(K.therapist)}
          htmlFor={`${ids}-therapist`}
          span="half"
          stretch={false}
        >
          <PatientStaffPicker
            id={`${ids}-therapist`}
            label={t(K.therapist)}
            placeholder={t(K.therapistPlaceholder)}
            value={values.therapistId}
            onChange={(therapistId) => setStaff('therapistId', therapistId)}
            clearable
            disabled={readOnly}
            testId="treatment-drawer-therapist"
          />
        </DrawerField>
        <PackageField
          form={form}
          values={values}
          packages={packages}
          sessions={sessions}
          linkedPackage={linkedPackage}
          sold={sold}
        />
      </DrawerFieldGrid>
    </DrawerStepBody>
  );
}

/**
 * Step 3 "Aftercare" (H:4826–4827; `patient-file.md:136–138`): Remark · the
 * Aftercare call ("creates a task to ask how it feels and what they
 * followed"; Next day by default) · and on an edit, "Feedback on this
 * treatment" — each check-in's day, feel and score.
 */
export function TreatmentAftercareFields({
  form,
  values,
  checkIns,
  readOnly,
}: {
  form: UseFormReturn<TreatmentFormValues>;
  values: TreatmentFormValues;
  /** The treatment's check-ins, newest first; undefined on a new treatment. */
  checkIns: readonly TreatmentCheckIn[] | undefined;
  readOnly: boolean;
}) {
  const { t } = useTranslation([TREATMENT_NS, APP_NS]);
  const { formatDate } = useLocaleFormat();
  const ids = useId();
  const feedback = checkIns?.length
    ? checkIns
        .map((checkIn) =>
          t(K.aftercare.feedbackItem, {
            date: formatDate(
              localDateOf(checkIn.date),
              { day: 'numeric', month: 'short' },
              { civilDay: true },
            ),
            feel: t(APP_KEYS.checkInFeels[checkIn.feel], { ns: APP_NS }),
            score: checkIn.score,
          }),
        )
        .join('  ·  ')
    : t(K.aftercare.noCheckIn);
  return (
    <DrawerStepBody readOnly={readOnly}>
      <DrawerFieldGrid>
        <DrawerField label={t(K.aftercare.remark)} htmlFor={`${ids}-remark`} span="full">
          <DrawerTextarea
            id={`${ids}-remark`}
            rows={3}
            maxLength={TREATMENT_LIMITS.remark}
            placeholder={t(K.aftercare.remarkPlaceholder)}
            data-testid="treatment-drawer-remark"
            {...form.register('remark')}
          />
        </DrawerField>
        <DrawerField
          label={t(K.aftercare.call)}
          hint={t(K.aftercare.callHint)}
          span="full"
        >
          <DrawerChips
            label={t(K.aftercare.call)}
            options={AFTERCARE_CALLS.map(({ call, tone }) => ({
              value: call,
              label: t(K.aftercare.calls[call]),
              tone,
            }))}
            value={values.aftercareCall}
            onChange={(call) => {
              if (call) form.setValue('aftercareCall', call, { shouldDirty: true });
            }}
            testId="treatment-drawer-call"
          />
        </DrawerField>
        {checkIns ? (
          <DrawerField label={t(K.aftercare.feedback)} span="full">
            <DrawerInfo testId="treatment-drawer-feedback">{feedback}</DrawerInfo>
          </DrawerField>
        ) : null}
      </DrawerFieldGrid>
    </DrawerStepBody>
  );
}
