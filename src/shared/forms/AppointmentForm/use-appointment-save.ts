import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { appInstant } from '@/shared/api/app/app-time.ts';
import { appointmentQueryKeys } from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import type { Contact } from '@/shared/api/app/contacts-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { appPhoneProblem } from '@/shared/app/app-phone-field.ts';
import { apiErrorReason, mapApiError } from '@/shared/errors/errorHandler.ts';
import { isHttpError } from '@/shared/errors/HttpError.ts';
import { readValidationEntries } from '@/shared/errors/map-validation-errors.ts';
import {
  contactFieldsOf,
  emptyContactValue,
} from '@/shared/forms/ContactEditor/index.ts';
import {
  useAppointmentSavedText,
  useBookAppointment,
  useMoveAppointment,
  useUpdateAppointment,
} from '@/shared/hooks/useAppointments/index.ts';
import { useCreateContact } from '@/shared/hooks/useContacts/index.ts';
import { useSaveAttempt } from '@/shared/hooks/useSaveAttempt/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import {
  APPOINTMENT_FORM_KEYS,
  APPOINTMENT_FORM_NS,
} from './appointment-form.constants.ts';
import {
  type AppointmentDraft,
  type AppointmentFormMode,
  copiesAsIs,
  createInputOf,
  moveRouteOf,
  newContactPhone,
  patchOf,
  type SavedSlot,
  savedSlotOf,
  slotMoved,
} from './appointment-form-model.ts';

const V = APPOINTMENT_FORM_KEYS.validation;

/** What a save ended with — the form closes on either. */
export type AppointmentSaveOutcome =
  | { kind: 'created'; appointment: AppointmentRow }
  | { kind: 'updated'; appointment: AppointmentRow };

/** What the save checks before it asks (`appointments.md:249`; KICKOFF §6.4 Save). */
export type AppointmentSaveProblem =
  | 'who'
  | 'mobile'
  | 'mobileStart'
  | 'treatment'
  | 'slot'
  | 'doctor'
  | 'doctorInactive'
  | 'passed'
  | 'branch'
  | null;

/** What is missing of the person: who, or a new contact's mobile. */
function whoProblem(draft: AppointmentDraft): AppointmentSaveProblem {
  if (!draft.who) return 'who';
  if (draft.who.kind !== 'new' || newContactPhone(draft)) return null;
  // Ten digits that no Indian mobile starts with say so — not "needs 10 digits".
  return appPhoneProblem(draft.newPhone) === 'start' ? 'mobileStart' : 'mobile';
}

/**
 * The first thing a save would refuse, checked before the request — the
 * prototype checked after "Saving…" (H:4461, §7.3): who, a new contact's
 * mobile (the contract's Lead needs one, `S:1609`), a doctor who is not
 * active, the slot, the doctor and, for a new or moved slot, that it is still
 * ahead.
 */
export function saveProblem(
  mode: AppointmentFormMode,
  draft: AppointmentDraft,
  saved: SavedSlot | null,
  now: Date,
  /**
   * The draft's doctor cannot be booked: the saved length — only a change that keeps the visit's day,
   * start and length still saves (none for a new booking); false for a doctor who can.
   */
  inactiveDoctor: { savedDurationMin: number | null } | false = false,
): AppointmentSaveProblem {
  const who = whoProblem(draft);
  if (who) return who;
  // No treatment picked yet — the clinic's own is not on offer (bugs 105, 203): step 1 asks.
  if (!draft.serviceLabel.trim()) return 'treatment';
  const checksSlot = mode !== 'edit' || slotMoved(draft, saved);
  if (inactiveDoctor) {
    const keepsTime =
      !checksSlot &&
      Boolean(draft.date && draft.time) &&
      draft.durationMin === inactiveDoctor.savedDurationMin;
    if (!keepsTime) return 'doctorInactive';
  }
  if (!(draft.date && draft.time)) return 'slot';
  if (!draft.doctorId) return 'doctor';
  if (checksSlot && Date.parse(appInstant(draft.date, draft.time)) <= now.getTime()) {
    return 'passed';
  }
  return null;
}

/** The slot refusals (`409`): the grid is read again, and each says why in the server's words. */
const SLOT_REFUSALS = new Set([
  'slot_taken',
  'slot_in_past',
  'slot_closed',
  'slot_outside_hours',
]);

/** The doctor was suspended meanwhile (a `400` on the field): the grid read again says so in place. */
const refusesDoctor = (error: unknown) =>
  isHttpError(error) &&
  readValidationEntries(error.data).some(({ field }) =>
    field.endsWith('doctor_membership_id'),
  );

/** The failed save's toast — one per form. */
const SAVE_FAILED_TOAST_ID = 'appointment-save-failed';

/** The later of the form's read and its own last write. */
const newerOf = (read: AppointmentRow, own: AppointmentRow | null): AppointmentRow =>
  own && own.id === read.id && own.updatedAt > read.updatedAt ? own : read;

/** The status move of an edit failed; `said` names the fields that landed just before it. */
class StatusMoveError extends Error {
  readonly said: string | null;

  constructor(cause: unknown, said: string | null) {
    super('appointment form: the status move failed', { cause });
    this.said = said;
  }
}

/** Options of {@link useAppointmentSave}. */
export interface UseAppointmentSaveOptions {
  mode: AppointmentFormMode;
  /** The saved booking (Edit, Reschedule). */
  row: AppointmentRow | null;
  /** The booking a Copy or Rebook starts from. */
  source?: AppointmentRow;
  branchId: string | null;
  /** The draft as it is now — what the failure toast's Retry saves. */
  draft: AppointmentDraft;
  /** The draft's doctor is not active: a new time asks for another one first. */
  doctorInactive?: boolean;
  /** A check failed: the form opens the step that holds it. */
  onProblem: (problem: Exclude<AppointmentSaveProblem, null>) => void;
  onDone: (outcome: AppointmentSaveOutcome) => void;
  /**
   * A new person was added as a contact (`POST /app/contacts`) before their booking landed: the
   * form holds them as that contact from now on — as the invoice drawer keeps a new buyer
   * (`buyerContactOf`) — so the next save books them instead of adding them again.
   */
  onContactCreated?: (contact: Contact) => void;
}

/**
 * The appointment form's write (KICKOFF §6.4 Save, §6.0 States): the checks
 * first, with their toasts — "Pick who the appointment is for", "Pick a date
 * and time", "That time has passed · pick a future slot" — then "Saving…".
 * New: a new person becomes a contact first (`POST /app/contacts`); a Copy
 * that changed nothing but the slot books again through `…/copy`. Edit: the
 * changed fields (`PATCH`, with the read's `updated_at`), then the tile's
 * move (`…/confirm`, `/check-in`, `/complete`) — a retry sends only the part
 * that did not land. A slot someone took meanwhile
 * toasts "Just taken · pick another slot"; the other slot refusals and any
 * other 4xx toast the server's reason — the grid is read again and the draft
 * kept; someone else's save offers "Reload"; a failure or a lost answer goes
 * through {@link useSaveAttempt}, as every drawer's does. A new person is
 * added once: every later attempt — a slot refusal, the toast's Retry, another
 * click — books the contact the first one made (`onContactCreated`).
 */
export function useAppointmentSave({
  mode,
  row,
  source,
  branchId,
  draft: current,
  doctorInactive = false,
  onProblem,
  onDone,
  onContactCreated,
}: UseAppointmentSaveOptions) {
  const { t } = useTranslation([APPOINTMENT_FORM_NS, APP_NS]);
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const attempt = useSaveAttempt(SAVE_FAILED_TOAST_ID);
  /**
   * The contact this opening already made for a new person, by the name and mobile it was made
   * with, for a retry of the draft it started from.
   */
  const created = useRef<{ person: string; contactId: string } | null>(null);
  /** The booking as this opening's own last write left it: a retry goes on from there. */
  const landed = useRef<AppointmentRow | null>(null);
  // Not `oneRecord`: a contact that had landed is not the booking. The same number again is
  // refused as that contact's (`contact_phone_exists`), never taken for a saved booking.
  const createContact = useCreateContact({ notifyOnError: false });
  const booking = useBookAppointment({ notifyOnError: false });
  const update = useUpdateAppointment({ notifyOnError: false });
  // An edit whose status moves too is said once both are saved.
  const updateFirst = useUpdateAppointment({
    notifyOnError: false,
    successMessage: undefined,
  });
  const savedText = useAppointmentSavedText();
  const move = useMoveAppointment({ notifyOnError: false });

  /** A refusal (4xx): why, in the form's words or the server's; the draft stays. */
  const refused = (error: unknown) => {
    const reason = apiErrorReason(error);
    if ((reason && SLOT_REFUSALS.has(reason)) || refusesDoctor(error)) {
      void queryClient.invalidateQueries({
        queryKey: appointmentQueryKeys.slotDays(organizationId),
      });
    }
    notify.error(reason === 'slot_taken' ? t(V.taken) : mapApiError(error));
  };

  /**
   * The contact a new booking points at — a new person's is created first, once: a retry books
   * the contact already made (`409 contact_phone_exists` otherwise — the number is theirs now).
   */
  const contactIdOf = async (draft: AppointmentDraft): Promise<string> => {
    const who = draft.who;
    if (who?.contactId) return who.contactId;
    const phone = newContactPhone(draft);
    const person = `${who?.name ?? ''}|${phone ?? ''}`;
    if (created.current?.person === person) return created.current.contactId;
    const contact = await createContact.mutateAsync(
      contactFieldsOf(emptyContactValue(who?.name ?? '', phone)),
    );
    created.current = { person, contactId: contact.id };
    onContactCreated?.(contact);
    return contact.id;
  };

  /** Book: a Copy as is through `…/copy`, else a new booking for the contact. */
  const book = async (draft: AppointmentDraft, branch: string) => {
    if (source && copiesAsIs(draft, source, branch)) {
      return booking.mutateAsync({
        kind: 'copy',
        appointmentId: source.id,
        date: draft.date ?? '',
        startTime: draft.time ?? '',
      });
    }
    const contactId = await contactIdOf(draft);
    return booking.mutateAsync({
      kind: 'new',
      input: createInputOf(draft, { branchId: branch, contactId }),
    });
  };

  /**
   * Edit: the changed fields, then the tile's move. Each part that lands is kept, so when the
   * second fails a retry sends only what is missing — starting over from the first read would be
   * refused as someone else's change (`409 record_changed`), made by this very form.
   */
  const edit = async (draft: AppointmentDraft, read: AppointmentRow) => {
    const saved = newerOf(read, landed.current);
    const fields = patchOf(draft, saved);
    const moves = moveRouteOf(draft, saved) !== null;
    let appointment = saved;
    let said: string | null = null;
    if (Object.keys(fields).length > 0) {
      const vars = { appointment: saved, fields };
      appointment = await (moves ? updateFirst : update).mutateAsync(vars);
      landed.current = appointment;
      if (moves) said = savedText(appointment, vars);
    }
    // From the booking as it is now: a slot that moved set a Confirmed one back to Scheduled.
    const route = moveRouteOf(draft, appointment);
    if (route) {
      try {
        appointment = await move.mutateAsync({ appointment, route });
      } catch (error) {
        throw new StatusMoveError(error, said);
      }
    }
    if (said) notify.success(said);
    return appointment;
  };

  /** What to say of a failure; a move that failed after the fields landed says so. */
  const failed = (thrown: unknown, draft: AppointmentDraft) => {
    const partly = thrown instanceof StatusMoveError ? thrown : null;
    const error = partly ? partly.cause : thrown;
    const fieldsSaved = partly !== null && landed.current !== null;
    const handled = attempt.fail(error, {
      retry: () => void latestSave.current(),
      onStale: () =>
        void queryClient.invalidateQueries({ queryKey: appointmentQueryKeys.all }),
      ...(fieldsSaved && {
        message: t(V.statusNotSaved, {
          status: t(APP_KEYS.appointments.statuses[draft.status], { ns: APP_NS }),
        }),
      }),
    });
    if (handled) return;
    if (partly?.said) notify.success(partly.said);
    refused(error);
  };

  const save = async (draft: AppointmentDraft): Promise<void> => {
    const saved = row ? savedSlotOf(row) : null;
    const creating = mode === 'create' || !row;
    const problem =
      saveProblem(
        mode,
        draft,
        saved,
        new Date(),
        doctorInactive && { savedDurationMin: row?.durationMin ?? null },
      ) ?? (creating && !branchId ? 'branch' : null);
    if (problem) {
      onProblem(problem);
      const message = {
        who: V.who,
        mobile: APPOINTMENT_FORM_KEYS.who.mobileDigits,
        mobileStart: APPOINTMENT_FORM_KEYS.who.mobileStart,
        treatment: APPOINTMENT_FORM_KEYS.details.pickTreatment,
        slot: V.slot,
        doctor: V.doctor,
        doctorInactive: APPOINTMENT_FORM_KEYS.details.doctorInactive,
        passed: V.passed,
        branch: V.branch,
      }[problem];
      notify.warning(t(message));
      return;
    }
    if (!attempt.begin()) return;
    try {
      const outcome: AppointmentSaveOutcome = creating
        ? { kind: 'created', appointment: await book(draft, branchId ?? '') }
        : { kind: 'updated', appointment: await edit(draft, row) };
      attempt.done({ run: () => onDone(outcome) });
    } catch (error) {
      failed(error, draft);
    }
  };
  // The toast's Retry saves the draft as it is now, over the booking as it is now.
  const latestSave = useRef(() => save(current));
  useLayoutEffect(() => {
    latestSave.current = () => save(current);
  });

  return { saveState: attempt.saveState, save };
}
