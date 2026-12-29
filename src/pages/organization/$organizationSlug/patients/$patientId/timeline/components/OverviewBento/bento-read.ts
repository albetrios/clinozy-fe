import type { LoadFailure } from '@/shared/errors/load-failure.ts';

/** Where a card's read stands: its flags, and — with nothing to list — why it failed. */
export interface BentoRead {
  isPending: boolean;
  isSuccess: boolean;
  failure: LoadFailure | null;
}
