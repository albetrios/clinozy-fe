import type { BranchChoiceOption, BranchChoiceRequest } from './BranchChoiceDialog.tsx';

/** The question open now: what it asks. */
export interface PendingChoice extends BranchChoiceRequest {
  /** One per question: the dialog starts afresh for the next one. */
  id: number;
}

let pending: PendingChoice | null = null;
let answer: ((branchId: string | null) => void) | null = null;
let slots = 0;
let nextId = 1;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

/** The question open now, or null — what the one mounted {@link BranchChoiceSlot} shows. */
export function pendingBranchChoice(): PendingChoice | null {
  return pending;
}

/** Subscribes to the open question (`useSyncExternalStore`). */
export function subscribeBranchChoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Answers question `questionId` — a branch id, or null for a cancel — and closes it. An answer
 * for a question no longer open is dropped: the confirm's own close, which comes after its
 * answer, must not cancel a question asked in between.
 */
export function settleBranchChoice(questionId: number, branchId: string | null): void {
  if (pending?.id !== questionId) return;
  const settle = answer;
  answer = null;
  pending = null;
  emit();
  settle?.(branchId);
}

/**
 * A slot came on screen (true) or left (false). The last one leaving answers an open question
 * "nothing" — the screen that asked is gone.
 */
export function markBranchChoiceSlot(present: boolean): void {
  slots += present ? 1 : -1;
  if (slots === 0 && pending) settleBranchChoice(pending.id, null);
}

/**
 * Asks the person which branch is meant, from code that runs outside render — a write's
 * `mutationFn` (the walk-in of Start visit, bug 162) — in the one mounted `BranchChoiceSlot`.
 * Answers the branch picked, or null on a cancel (Esc, ×, Cancel) or when the slot leaves. A
 * question still open is answered null first: one question at a time. Without a slot on screen
 * it refuses: an unclear branch is never guessed.
 */
export function askBranchChoice(request: {
  branches: readonly BranchChoiceOption[];
  homeBranchId: string | null;
}): Promise<string | null> {
  if (slots === 0) {
    return Promise.reject(new Error('askBranchChoice: no BranchChoiceSlot is mounted'));
  }
  answer?.(null);
  return new Promise<string | null>((resolve) => {
    answer = resolve;
    pending = { id: nextId, ...request };
    nextId += 1;
    emit();
  });
}
