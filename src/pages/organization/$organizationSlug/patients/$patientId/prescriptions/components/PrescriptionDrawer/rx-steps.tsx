import { useEffect, useId } from 'react';
import { type UseFormReturn, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import {
  DrawerField,
  drawerFieldErrorId,
  DrawerFieldGrid,
  DrawerStepBody,
  DrawerTextarea,
} from '@/shared/components/DrawerField/index.ts';
import { DatePicker } from '@/shared/components/Picker/DatePicker/index.ts';

import { PatientStaffPicker } from '../../../shared/components/PatientStaffPicker/index.ts';
import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import { RX_NOTES, type RxFormValues } from './rx-form.ts';

const K = RX_KEYS;

/**
 * The follow-up refusals that have taken the focus: step 1 unmounts while closed, so it keeps
 * none of its own, and opening it again must not take the focus for a save held back before.
 * A new held save sets a new error, which takes it once.
 */
const FOCUSED_FAULTS = new WeakSet<object>();

/** What a step's fields render from. */
interface RxStepFieldsProps {
  form: UseFormReturn<RxFormValues>;
  values: RxFormValues;
  readOnly: boolean;
}

/**
 * Step 1 "Prescription" (H:4805; `patient-file.md:109–110`): Date — today
 * prefilled; the next 14 days, then 180 back — and the Follow-up date beside it, the two dates
 * alike (bug 190): a new one's is the next booked visit, else the file's follow-up
 * (`useRxFollowUpPrefill`), changed or cleared here from the prescription's day on, and said
 * under it while it is before that day; then Doctor. The printed sheet names the follow-up, or
 * leaves it out.
 */
export function RxPrescriptionFields({
  form,
  values,
  readOnly,
  today,
}: RxStepFieldsProps & { today: string }) {
  const { t } = useTranslation(RX_NS);
  const ids = useId();
  const { errors } = useFormState({ control: form.control, name: 'followUpDate' });
  const followUpFault = errors.followUpDate;
  const followUpError = followUpFault?.message;
  // A save the follow-up held back (the rule, or the server's refusal) lands on it, once; the
  // live check while the member moves the dates says so without taking the focus.
  useEffect(() => {
    const held = followUpFault?.type === 'client' || followUpFault?.type === 'server';
    if (!followUpFault || !held || FOCUSED_FAULTS.has(followUpFault)) return;
    FOCUSED_FAULTS.add(followUpFault);
    document.getElementById(`${ids}-follow-up`)?.focus();
  }, [followUpFault, ids]);
  return (
    <DrawerStepBody readOnly={readOnly}>
      <DrawerFieldGrid>
        <DrawerField label={t(K.date)} htmlFor={`${ids}-date`} span="third">
          <DatePicker
            id={`${ids}-date`}
            label={t(K.date)}
            value={values.date}
            onChange={(date) =>
              form.setValue('date', date ?? today, { shouldDirty: true })
            }
            today={today}
            future={14}
            past={180}
            disabled={readOnly}
            size="md"
            testId="rx-drawer-date"
          />
        </DrawerField>
        <DrawerField
          label={t(K.followUpDate)}
          htmlFor={`${ids}-follow-up`}
          span="third"
          error={followUpError}
        >
          <DatePicker
            id={`${ids}-follow-up`}
            label={t(K.followUpDate)}
            value={values.followUpDate}
            onChange={(date) =>
              form.setValue('followUpDate', date, {
                shouldDirty: true,
                shouldTouch: true,
              })
            }
            today={today}
            // From the prescription's day to half a year on; a later one can be typed.
            min={values.date}
            future={180}
            clearable
            disabled={readOnly}
            size="md"
            invalid={followUpError !== undefined}
            aria-describedby={
              followUpError ? drawerFieldErrorId(`${ids}-follow-up`) : undefined
            }
            testId="rx-drawer-follow-up-date"
          />
        </DrawerField>
        <DrawerField label={t(K.doctor)} htmlFor={`${ids}-doctor`} span="half">
          <PatientStaffPicker
            id={`${ids}-doctor`}
            label={t(K.doctor)}
            placeholder={t(K.doctorPlaceholder)}
            value={values.doctorId}
            onChange={(doctorId) =>
              form.setValue('doctorId', doctorId, { shouldDirty: true })
            }
            disabled={readOnly}
            testId="rx-drawer-doctor"
          />
        </DrawerField>
      </DrawerFieldGrid>
    </DrawerStepBody>
  );
}

/**
 * Step 3 "Clinical notes" (H:4808; `patient-file.md:115–117`): Notes, Lab
 * report and Today's procedure, a third each, ≤1,000 characters.
 */
export function RxNotesFields({ form, readOnly }: Omit<RxStepFieldsProps, 'values'>) {
  const { t } = useTranslation(RX_NS);
  const ids = useId();
  return (
    <DrawerStepBody readOnly={readOnly}>
      <DrawerFieldGrid>
        {RX_NOTES.map((note) => (
          <DrawerField
            key={note.field}
            label={t(K.notes[note.label])}
            htmlFor={`${ids}-${note.field}`}
            span="third"
          >
            <DrawerTextarea
              id={`${ids}-${note.field}`}
              rows={4}
              maxLength={1000}
              placeholder={t(K.notes[note.placeholder])}
              data-testid={`rx-drawer-${note.testId}`}
              {...form.register(note.field)}
            />
          </DrawerField>
        ))}
      </DrawerFieldGrid>
    </DrawerStepBody>
  );
}
