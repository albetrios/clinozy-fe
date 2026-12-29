import { useState } from 'react';

import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import type { CursorListResult } from '@/shared/hooks/useCursorList/index.ts';
import { useListLoadError } from '@/shared/hooks/useListLoadError/index.ts';

/** What {@link useRoomList} hands the room: the rows to show and whether to shimmer them. */
export interface RoomListView<T> {
  /** The rows on screen — the last copy while a read fails with nothing loaded. */
  rows: readonly T[];
  /**
   * The table shows its skeleton: the first load, or a new search or filter
   * still loading. A sort or a view change keeps the rows until the new page
   * arrives (KICKOFF §6.0 Table refresh).
   */
  loading: boolean;
  /** The read failed with nothing to show: `RetryError` stands in the table's place. */
  failure: LoadFailure | null;
}

/**
 * A room list's screen state (KICKOFF §6.0 States): the rows stay on a failed
 * read — "Showing the last copy", with the rooms' one list-error toast and
 * "Retry" — and with no rows `failure` says why in their place
 * (`useListLoadError`); the skeleton shows on the first load and
 * while a changed `filterKey` (the search and the applied filters, never the
 * sort) is still loading.
 *
 * @param listId The list's id: one error toast per list.
 * @param filterKey The read's filter part, serialised — a change shimmers the rows.
 */
export function useRoomList<T>(
  list: CursorListResult<T>,
  listId: string,
  filterKey: string,
): RoomListView<T> {
  const { rows, failure } = useListLoadError(list, listId);

  const [settledFilterKey, setSettledFilterKey] = useState(filterKey);
  if (!(list.isPending || list.isRefreshing) && settledFilterKey !== filterKey) {
    setSettledFilterKey(filterKey);
  }
  const loading =
    failure === null &&
    (list.isPending || (list.isRefreshing && settledFilterKey !== filterKey));
  return { rows, loading, failure };
}
