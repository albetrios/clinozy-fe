import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/** The branch choice's copy lives in `app`: it is asked in the clinic's rooms. */
export const BRANCH_CHOICE_NS = I18N_NAMESPACES.app;

/** Key paths of the branch choice's copy (`app.visits.branchChoice`). */
export const BRANCH_CHOICE_KEYS = {
  title: 'visits.branchChoice.title',
  description: 'visits.branchChoice.description',
  group: 'visits.branchChoice.group',
  homeBranch: 'visits.branchChoice.homeBranch',
  confirm: 'visits.branchChoice.confirm',
} as const;

/** Test ids of the branch choice. */
export const BRANCH_CHOICE_TEST_IDS = {
  dialog: 'branch-choice-dialog',
  cancel: 'branch-choice-cancel',
  confirm: 'branch-choice-confirm',
} as const;

/** One branch's option: `branch-choice-option-<branch id>`. */
export function branchChoiceOptionTestId(branchId: string): string {
  return `branch-choice-option-${branchId}`;
}
