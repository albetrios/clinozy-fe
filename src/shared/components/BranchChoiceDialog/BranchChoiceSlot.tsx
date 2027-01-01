import { useEffect, useSyncExternalStore } from 'react';

import {
  markBranchChoiceSlot,
  pendingBranchChoice,
  settleBranchChoice,
  subscribeBranchChoice,
} from './branch-choice-store.ts';
import { BranchChoiceDialog } from './BranchChoiceDialog.tsx';

/**
 * Where `askBranchChoice` asks: mount it once, in the layout around every screen that may
 * ask (the patient file, for Start visit). Shows the open question in {@link BranchChoiceDialog}.
 */
export function BranchChoiceSlot() {
  const pending = useSyncExternalStore(
    subscribeBranchChoice,
    pendingBranchChoice,
    pendingBranchChoice,
  );
  useEffect(() => {
    markBranchChoiceSlot(true);
    return () => markBranchChoiceSlot(false);
  }, []);
  return (
    <BranchChoiceDialog
      key={pending?.id ?? 0}
      request={pending}
      onChoose={(branchId) => {
        if (pending) settleBranchChoice(pending.id, branchId);
      }}
      onCancel={() => {
        if (pending) settleBranchChoice(pending.id, null);
      }}
    />
  );
}
