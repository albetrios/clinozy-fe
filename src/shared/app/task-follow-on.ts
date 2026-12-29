import { matchOf, PUBLIC_ID, textOf } from '@/lib/routes/search-params.ts';
import { readDraft, writeDraft } from '@/shared/hooks/useKeptDraft/index.ts';

/**
 * The task a form closes once it is saved, and the answer it closes with ("Rebooked"): what an
 * outcome that opens a form hands to that form. The task stays open until then, so a form closed
 * without saving loses nothing.
 */
export interface TaskFollowOn {
  taskId: string;
  /** The outcome's id in the task's type (`findTaskOutcome`). */
  outcomeId: string;
}

/** The two search params a form's route carries for its {@link TaskFollowOn}. */
export interface TaskFollowOnSearch {
  /** The task (`task_…`) the form closes when it is saved. */
  task?: string;
  /** The answer it closes with, by the outcome's id. */
  outcome?: string;
}

/** The search params of a form opened by a task's answer; none for a form opened on its own. */
export function taskFollowOnSearch(
  followOn: TaskFollowOn | undefined,
): TaskFollowOnSearch {
  return followOn ? { task: followOn.taskId, outcome: followOn.outcomeId } : {};
}

/** Parse a form route's {@link TaskFollowOnSearch}: both params, or neither. */
export function validateTaskFollowOnSearch(
  search: Record<string, unknown>,
): TaskFollowOnSearch {
  const task = matchOf(PUBLIC_ID, search.task);
  const outcome = textOf(search.outcome);
  return task && outcome ? { task, outcome } : { task: undefined, outcome: undefined };
}

/** The task a form's route names, or null. */
export function taskFollowOnOf({
  task,
  outcome,
}: TaskFollowOnSearch): TaskFollowOn | null {
  return task && outcome ? { taskId: task, outcomeId: outcome } : null;
}

/**
 * Where the note typed with an answer is kept while its form is open: among the unsent texts, in
 * memory and not in the address — a note may name a patient's trouble — and an app update waits
 * for it. The task drawer shows it again when the form is closed without saving.
 */
const noteKey = (taskId: string) => `task-note:${taskId}`;

/** Keep the note typed with an answer until its form is saved. */
export function keepTaskNote(taskId: string, note: string): void {
  writeDraft(noteKey(taskId), note.trim() === '' ? '' : note);
}

/** The note kept for a task; empty when there is none. */
export function keptTaskNote(taskId: string): string {
  return readDraft(noteKey(taskId));
}

/** Forget a task's note: it was sent, or the task is closed. */
export function dropTaskNote(taskId: string): void {
  writeDraft(noteKey(taskId), '');
}
