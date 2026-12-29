import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { appToday } from '@/shared/api/app/app-time.ts';
import { isFinalAppointmentStatus } from '@/shared/api/app/appointment-status.ts';
import {
  appointmentQueryKeys,
  fetchPersonAppointments,
} from '@/shared/api/app/appointments-api.ts';
import {
  closeTaskAfterForm,
  TASK_SIDE_EFFECT_KEYS,
  type TaskFormCloseInput,
  taskQueryKeys,
} from '@/shared/api/app/tasks-api.ts';
import {
  opensTaskForm,
  type TaskOutcomePlan,
  type TaskRecord,
  type TaskRow,
} from '@/shared/api/app/tasks-contracts.ts';
import {
  dropTaskNote,
  keepTaskNote,
  keptTaskNote,
  type TaskFollowOn,
} from '@/shared/app/task-follow-on.ts';
import { TASK_QUEUE_KEYS, TASK_RULES_NS } from '@/shared/app/task-rules.constants.ts';
import { taskFollowOnTarget, type TaskTarget } from '@/shared/app/task-targets.ts';
import { taskOutcomeWords } from '@/shared/app/task-words.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useRefreshTasksAfterRules } from '@/shared/hooks/useTasks/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * Whether an answer opens its form first: the form to open — it closes the task once it is saved
 * ({@link useCloseTaskAfterForm}) — or null when the answer closes the task at once.
 *
 * @remarks
 * - **Algorithm:** an outcome without a form, or a task the form has nothing to open for (no
 *   person, no visit), closes at once. An answer that says the visit is booked ("Booked a visit",
 *   "Rebooked") reads the person's bookings first: with one from today on that is scheduled,
 *   confirmed or checked in — what clinozy-be's rules count as booked — there is nothing left to
 *   book, so it closes at once too — for a member who reads appointments.
 * - **Failure modes:** bookings that cannot be read throw, and the task stays as it is: closing it,
 *   or opening a second booking, would be a guess.
 */
export function useTaskFormStart(): (
  row: TaskRow,
  plan: TaskOutcomePlan,
  note?: string,
) => Promise<TaskTarget | null> {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const access = useAppAccess();

  const isBooked = async (contactId: string) => {
    if (!access.canCode('appointment:read')) return false;
    const visits = await queryClient.fetchQuery({
      queryKey: appointmentQueryKeys.person(organizationId, contactId),
      queryFn: () => fetchPersonAppointments(contactId),
      staleTime: 0,
    });
    const today = appToday();
    return visits.some(
      (visit) => visit.date >= today && !isFinalAppointmentStatus(visit.status),
    );
  };

  return async (row, plan, note) => {
    if (!plan.opens || !opensTaskForm(plan)) return null;
    const target = taskFollowOnTarget(plan.opens, row);
    if (!target) return null;
    if (plan.saysBooked && row.person && (await isBooked(row.person.id))) return null;
    // Today's card has no note of its own: one kept from the drawer stays.
    if (note !== undefined) keepTaskNote(row.id, note);
    return { ...target, closes: { taskId: row.id, outcomeId: plan.id } } as TaskTarget;
  };
}

/** What a saved form says of itself to the task that opened it. */
export interface SavedTaskForm {
  /** Who it was saved for (`con_…`), when the form lets the member change the person. */
  contactId?: string;
}

/**
 * Closes the task whose answer opened a form, once that form is saved: call it from the form's
 * "saved" with the task its address (or its opener) names — null for a form opened on its own.
 * It outlives the form. A task closed meanwhile, or a form saved for somebody else, closes nothing
 * and says nothing; a close that fails says the task is still open, since the form itself is saved.
 */
export function useCloseTaskAfterForm(): (
  followOn: TaskFollowOn | null,
  saved?: SavedTaskForm,
) => void {
  const { t } = useTranslation(TASK_RULES_NS);
  const refreshAfterRules = useRefreshTasksAfterRules();
  const close = useAppMutation<TaskRecord | null, TaskFormCloseInput>({
    mutationFn: (input, action) => closeTaskAfterForm({ ...input, ...action }),
    invalidateKeys: [taskQueryKeys.all, ...TASK_SIDE_EFFECT_KEYS],
    notifyOnError: false,
    onSuccess: (record, { taskId }) => {
      dropTaskNote(taskId);
      refreshAfterRules();
      if (!record) return;
      notify.success(
        t(TASK_QUEUE_KEYS.closed, {
          title: record.title,
          result: record.resultText ?? '',
        }),
      );
    },
  });

  return (followOn, saved = {}) => {
    if (!followOn) return;
    close
      .mutateAsync({
        ...followOn,
        contactId: saved.contactId ?? null,
        wordsOf: (type, outcomeId) => taskOutcomeWords(t, type, outcomeId),
        note: keptTaskNote(followOn.taskId).trim() || null,
      })
      .catch(() => notify.warning(t(TASK_QUEUE_KEYS.stillOpen)));
  };
}
