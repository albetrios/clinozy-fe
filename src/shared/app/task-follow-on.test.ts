import { describe, expect, it } from 'vitest';

import { hasUnfinishedWork } from '@/lib/unfinished-work.ts';

import {
  dropTaskNote,
  keepTaskNote,
  keptTaskNote,
  taskFollowOnOf,
  taskFollowOnSearch,
  validateTaskFollowOnSearch,
} from './task-follow-on.ts';
import { taskTargetNavigation } from './task-targets.ts';

const TASK = 'task_h7etxlhnxwzy1e2dxrins';
const closes = { taskId: TASK, outcomeId: 'rebooked' };

describe('the task a form closes', () => {
  it('goes through the form’s address and back', () => {
    const search = taskFollowOnSearch(closes);
    expect(taskFollowOnOf(validateTaskFollowOnSearch({ ...search }))).toEqual(closes);
    expect(taskFollowOnSearch(undefined)).toEqual({});
  });

  it.each([
    ['no task', { outcome: 'rebooked' }],
    ['no answer', { task: TASK }],
    ['another kind of id', { task: '../tasks', outcome: 'rebooked' }],
  ])('is nothing with %s', (_name, search) => {
    expect(taskFollowOnOf(validateTaskFollowOnSearch(search))).toBeNull();
  });

  it('is named by every form an answer opens', () => {
    const patientId = 'pat_9e6j52vjb8uhvz44ebe94';
    for (const target of [
      { kind: 'newAppointment', whoId: 'con_a', closes },
      { kind: 'appointment', appointmentId: 'appt_a', reschedule: true, closes },
      { kind: 'checkIn', patientId, closes },
      { kind: 'review', patientId, closes },
    ] as const) {
      expect(
        taskTargetNavigation(target, 'acme', 'tasks').search,
        target.kind,
      ).toMatchObject({ task: TASK, outcome: 'rebooked' });
    }
  });

  it('keeps the typed note until it is dropped; a blank one is none', () => {
    keepTaskNote(TASK, 'Prefers mornings');
    expect(keptTaskNote(TASK)).toBe('Prefers mornings');
    keepTaskNote(TASK, '  ');
    expect(keptTaskNote(TASK)).toBe('');
    keepTaskNote(TASK, 'Again');
    // An app update waits for it: the form may be closed without saving, and the note shown again.
    expect(hasUnfinishedWork()).toBe(true);
    dropTaskNote(TASK);
    expect(keptTaskNote(TASK)).toBe('');
    expect(hasUnfinishedWork()).toBe(false);
  });
});
