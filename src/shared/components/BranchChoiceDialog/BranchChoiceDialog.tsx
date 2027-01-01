import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import { RadioGroup } from '@/shared/components/ui/radio-group.tsx';

import {
  BRANCH_CHOICE_KEYS,
  BRANCH_CHOICE_NS,
  BRANCH_CHOICE_TEST_IDS,
  branchChoiceOptionTestId,
} from './branch-choice.constants.ts';

/** A branch the person can pick. */
export interface BranchChoiceOption {
  /** `brn_…`. */
  id: string;
  name: string;
}

/** What the choice asks between. */
export interface BranchChoiceRequest {
  /** The branches that may be meant — two or more, in the order shown. */
  branches: readonly BranchChoiceOption[];
  /** The patient's home branch: picked at the start when it is one of them, and marked. */
  homeBranchId: string | null;
}

export interface BranchChoiceDialogProps {
  /** The open question; null when none is asked. */
  request: BranchChoiceRequest | null;
  /** The branch picked and confirmed. */
  onChoose: (branchId: string) => void;
  /** Cancel, ×, the backdrop or Esc: nothing is picked. */
  onCancel: () => void;
}

/** One branch: a tile with its radio, the name, and "Patient's home branch" on that one. */
function BranchChoiceRow({
  branch,
  hint,
}: {
  branch: BranchChoiceOption;
  hint: string | null;
}) {
  return (
    <RadioGroupPrimitive.Item
      value={branch.id}
      data-testid={branchChoiceOptionTestId(branch.id)}
      data-slot="radio-row"
      className="border-border hover:bg-muted/60 data-[state=checked]:border-primary data-[state=checked]:bg-muted flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-start transition-colors"
    >
      <span
        aria-hidden
        data-slot="pill"
        className="border-input mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border"
      >
        <RadioGroupPrimitive.Indicator className="bg-primary size-2 rounded-full" />
      </span>
      <span className="min-w-0 flex-1">
        <span dir="auto" className="text-body block font-medium break-words">
          {branch.name}
        </span>
        {hint ? (
          <span dir="auto" className="text-muted-foreground text-caption block">
            {hint}
          </span>
        ) : null}
      </span>
    </RadioGroupPrimitive.Item>
  );
}

/**
 * "Which branch is this visit at?" — asked when the branch of a walk-in is not clear (bug 162):
 * the member works at two or more of the branches the header shows. A radio per branch (arrow
 * keys move, Space picks) in the confirm frame; the patient's home branch is picked at the start
 * when it is one of them, else nothing is, and the action waits for a pick. Cancel, × and Esc
 * pick nothing.
 */
export function BranchChoiceDialog({
  request,
  onChoose,
  onCancel,
}: BranchChoiceDialogProps) {
  const { t } = useTranslation(BRANCH_CHOICE_NS);
  const homeShown =
    request?.branches.some((branch) => branch.id === request.homeBranchId) ?? false;
  const [picked, setPicked] = useState(homeShown ? (request?.homeBranchId ?? '') : '');
  return (
    <ConfirmDialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title={t(BRANCH_CHOICE_KEYS.title)}
      description={t(BRANCH_CHOICE_KEYS.description)}
      confirmLabel={t(BRANCH_CHOICE_KEYS.confirm)}
      confirmDisabled={picked === ''}
      testIds={{
        dialog: BRANCH_CHOICE_TEST_IDS.dialog,
        cancel: BRANCH_CHOICE_TEST_IDS.cancel,
        accept: BRANCH_CHOICE_TEST_IDS.confirm,
      }}
      onConfirm={() => {
        if (picked !== '') onChoose(picked);
      }}
    >
      <RadioGroup
        value={picked}
        onValueChange={setPicked}
        aria-label={t(BRANCH_CHOICE_KEYS.group)}
        className="gap-2"
      >
        {request?.branches.map((branch) => (
          <BranchChoiceRow
            key={branch.id}
            branch={branch}
            hint={
              branch.id === request.homeBranchId ? t(BRANCH_CHOICE_KEYS.homeBranch) : null
            }
          />
        ))}
      </RadioGroup>
    </ConfirmDialog>
  );
}
