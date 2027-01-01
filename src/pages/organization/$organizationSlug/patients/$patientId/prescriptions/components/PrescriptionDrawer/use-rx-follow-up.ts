import { useCallback, useLayoutEffect, useRef } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import type { PrescriptionRecord } from '@/shared/api/app/prescriptions-contracts.ts';
import {
  RX_FOLLOW_UP_WAIT_MS,
  type RxFollowUpFile,
  useRxFollowUpSource,
} from '@/shared/hooks/usePrescriptions/index.ts';

import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import { rxFollowUpTooEarly, type RxFormValues } from './rx-form.ts';

/** The error type the follow-up's order check sets, so it clears only its own. */
const BEFORE_DATE = 'followUpBeforeDate';

/** What {@link useRxFollowUpPrefill} hands the save. */
export interface RxFollowUpPrefill {
  /**
   * Settles once a new prescription's follow-up is filled from a fresh read of the bookings, or
   * after {@link RX_FOLLOW_UP_WAIT_MS} without it (bug 190, m3) — at once when nothing is to be
   * filled, the read is in, or the member has set or cleared the date.
   */
  awaitFollowUp: () => Promise<void>;
}

/**
 * The drawer's follow-up date (bug 190; SF3). A new prescription is filled from
 * {@link useRxFollowUpSource}: the first booked visit after the prescription's day, else the
 * file's follow-up date, else none — only once the bookings were read since the drawer opened (a
 * visit a colleague cancelled is not offered), and again whenever newer data or a new
 * prescription day changes the answer, for as long as the member has not set or cleared it.
 * Filled, not typed: the form stays unchanged, so closing it as it opened asks nothing. A saved
 * draft keeps what it holds — a date, or none the doctor chose — and an approved prescription and
 * a drawer that only reads are never filled.
 *
 * A date the member chose is never dropped: while it is before the prescription's day the field
 * says so under it (a draft or a new one the member may change — never an approved one), and the
 * save holds it back (`use-rx-save.ts`). The same day is allowed, as the server allows it.
 */
export function useRxFollowUpPrefill({
  form,
  file,
  prescription,
  writable = true,
}: {
  form: UseFormReturn<RxFormValues>;
  /** The patient's file; `undefined` while it loads. */
  file: RxFollowUpFile | undefined;
  /** The prescription the drawer edits; null for a new one. */
  prescription: Pick<PrescriptionRecord, 'status'> | null;
  /** The member may change this prescription. */
  writable?: boolean;
}): RxFollowUpPrefill {
  const { t } = useTranslation(RX_NS);
  const source = useRxFollowUpSource({ file });
  const [date, followUpDate] = useWatch({
    control: form.control,
    name: ['date', 'followUpDate'],
  });
  // Only a new one (Copy and a kit's one tap create new ones too, filled as they write).
  const fills = writable && prescription === null;
  const checks = writable && (prescription === null || prescription.status === 'draft');
  const picked = fills && source.ready ? source.pick(date) : undefined;

  useLayoutEffect(() => {
    if (picked === undefined) return;
    const { isDirty, isTouched } = form.getFieldState('followUpDate');
    if (isDirty || isTouched || form.getValues('followUpDate') === picked) return;
    // The picker sets the field by value; `resetField` moves only a registered field's start.
    form.register('followUpDate');
    form.resetField('followUpDate', { defaultValue: picked });
  }, [form, picked]);

  // After the fill above: a save waiting on the read goes on with the date in the form.
  const reading = fills && !source.ready;
  const readingRef = useRef(reading);
  const waiters = useRef<(() => void)[]>([]);
  useLayoutEffect(() => {
    readingRef.current = reading;
    if (reading) return;
    const waiting = waiters.current;
    waiters.current = [];
    for (const settle of waiting) settle();
  }, [reading]);
  const awaitFollowUp = useCallback(() => {
    const { isDirty, isTouched } = form.getFieldState('followUpDate');
    if (!readingRef.current || isDirty || isTouched) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const settle = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(settle, RX_FOLLOW_UP_WAIT_MS);
      waiters.current.push(settle);
    });
  }, [form]);

  useLayoutEffect(() => {
    const { error } = form.getFieldState('followUpDate');
    if (checks && rxFollowUpTooEarly({ date, followUpDate })) {
      if (error?.type !== BEFORE_DATE) {
        form.setError('followUpDate', {
          type: BEFORE_DATE,
          message: t(RX_KEYS.save.followUpBeforeDate),
        });
      }
    } else if (error) {
      form.clearErrors('followUpDate');
    }
  }, [form, checks, date, followUpDate, t]);

  return { awaitFollowUp };
}
