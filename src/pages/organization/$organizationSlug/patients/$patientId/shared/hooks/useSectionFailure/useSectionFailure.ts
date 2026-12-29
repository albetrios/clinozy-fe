import {
  hasFailed,
  type LoadFailure,
  loadFailureOf,
  type ReadProgress,
} from '@/shared/errors/load-failure.ts';
import { useListLoadError } from '@/shared/hooks/useListLoadError/index.ts';

/** What the hook reads of a section's or a card's read — a query's or a list's own names. */
interface SectionRead extends ReadProgress {
  /** Why it failed. */
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

/** Something of the read is on screen — one array, as the shared hook compares it by identity. */
const ON_SCREEN: readonly true[] = [true];

/**
 * A patient-file section's (or an Overview card's) failed read, as the rooms' lists say it
 * (`useListLoadError`): with nothing of its own on screen, the `failure` to draw in the empty
 * state's place; over what it has already read, the list-error toast. A file's reads are cached
 * under their patient, album and filter, so what one of them read never stands in for another.
 *
 * @param hasRows The read has something on screen.
 * @param listId The list's id with its patient: one error toast per list.
 */
export function useSectionFailure(
  read: SectionRead,
  { hasRows, listId }: { hasRows: boolean; listId: string },
): LoadFailure | null {
  const { isError, error, isPending, isFetching, errorUpdateCount } = read;
  const onRetry = () => {
    read.refetch();
  };
  useListLoadError(
    {
      isError: isError && hasRows,
      error,
      refetch: onRetry,
      rows: hasRows ? ON_SCREEN : undefined,
      isPending,
      errorUpdateCount: hasRows ? errorUpdateCount : 0,
      isFetching,
    },
    listId,
  );
  return hasFailed(read) && !hasRows
    ? loadFailureOf({ error, onRetry, isRetrying: isFetching })
    : null;
}
