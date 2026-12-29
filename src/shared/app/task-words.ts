import type { TFunction } from 'i18next';

import type { TaskType } from '@/shared/api/app/tasks-contracts.ts';

import { TASK_RULE_KEYS } from './task-rules.constants.ts';

/**
 * An outcome's words in the member's language — its button's label, which is the result, the call
 * note and the snooze label it sends. `t` reads the `tasks` namespace.
 */
export function taskOutcomeWords(
  t: TFunction,
  type: TaskType,
  outcomeId: string,
): string {
  const copy = TASK_RULE_KEYS.rules[type].outcomes as Readonly<
    Record<string, { label: string } | undefined>
  >;
  const label = copy[outcomeId]?.label;
  return label ? t(label) : outcomeId;
}
