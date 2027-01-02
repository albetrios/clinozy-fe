import {
  type QueryClient,
  type QueryKey,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { PUBLIC_ID } from '@/lib/routes/search-params.ts';
import { isNotFound } from '@/shared/errors/HttpError.ts';
import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { isReadRefused, useKeptRecord } from '@/shared/hooks/useKeptRecord/index.ts';
import { notify } from '@/shared/notify/index.ts';

/** What a URL-driven drawer needs to know about its record. */
export interface DialogRouteRecord<T> {
  /** The record, once loaded — kept while it is read again, until the server refuses it. */
  record: T | undefined;
  /** The drawer should be open: the dialog route matched and the record exists (or is loading). */
  isOpen: boolean;
  isPending: boolean;
  /**
   * The read failed for another reason than a missing record (a dropped connection, a 5xx, no
   * access) and there is no copy to show: the drawer draws it in place (`RecordDrawerPending`).
   */
  failure: LoadFailure | null;
}

/** clinozy-be's id shape: a cut or mistyped link's id can name no record. */
const isPublicId = (id: string) => PUBLIC_ID.test(id);

/**
 * The dialog-route deep-link pattern (KICKOFF §4, `S:115`). A URL-driven drawer
 * route renders nothing; its parent page passes the route's id here and opens
 * the drawer from the result. An id that matches no record — a stale link, a
 * deleted record, or one `isWellFormed` turns away unread — leaves the parent
 * page behind with no drawer: one toast, "<Record> not found · it may have been
 * deleted", and `onMissing` (navigate back to the parent, replacing the dead URL).
 */
export function useDialogRouteRecord<T>({
  id,
  queryKey,
  fetchRecord,
  recordLabel,
  onMissing,
  isWellFormed = isPublicId,
  freshOnOpen = false,
}: {
  /** The dialog route's id param; undefined while the route is not matched. */
  id: string | undefined;
  queryKey: (id: string) => QueryKey;
  fetchRecord: (id: string) => Promise<T>;
  /** The record's name in the toast ("Lead", "Appointment"). */
  recordLabel: string;
  onMissing: () => void;
  /**
   * Whether the id can name a record at all — clinozy-be's public-id shape (`PUBLIC_ID`) by
   * default: a cut or mistyped link is then "not found" at once and never sent — the API would
   * refuse it with a 400, not a 404. A room passes its own only to be stricter.
   */
  isWellFormed?: (id: string) => boolean;
  /**
   * Every opening reads the record again and waits for an answer: a copy cached before the
   * drawer opened is never handed out, the drawer shows its pending shell until a read answers
   * after this opening, and a failure since the opening is `failure`. For a record changed elsewhere
   * while the drawer was closed — an invoice whose money a Payments page moved (bug 197).
   * Behind an open drawer the record is kept as without it.
   */
  freshOnOpen?: boolean;
}): DialogRouteRecord<T> {
  const { t } = useTranslation(ERRORS_NS);
  const malformed = id !== undefined && !isWellFormed(id);
  const readId = malformed ? undefined : id;
  const { query, data, withheld, ownFailure } = useOpeningRead({
    readId,
    queryKey,
    fetchRecord,
    freshOnOpen,
  });
  const missing = malformed || (id !== undefined && isNotFound(query.error));
  // Read again behind an open drawer (a changed role), the record stays until the server refuses it.
  const record = useKeptRecord(readId, data, isReadRefused(query.error));
  const failure = openingFailure({
    query,
    data,
    unread: readId === undefined || (withheld && !ownFailure),
    missing,
    record,
  });
  const reportedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!missing || id === undefined || reportedFor.current === id) return;
    reportedFor.current = id;
    notify.info(t(ERRORS_KEYS.route.recordNotFound, { record: recordLabel }));
    onMissing();
  }, [missing, id, recordLabel, onMissing, t]);

  return {
    record: readId === undefined ? undefined : record,
    isOpen: id !== undefined && !missing,
    isPending:
      readId !== undefined &&
      record === undefined &&
      (query.isPending || withheld) &&
      !failure,
    failure,
  };
}

/**
 * Why the drawer has nothing to show, or `null`: no read (closed, or — with `freshOnOpen` — a
 * failure from before this opening, which waits for its own read), a missing record, or a record
 * to show.
 */
function openingFailure<T>({
  query,
  data,
  unread,
  missing,
  record,
}: {
  query: UseQueryResult<T>;
  data: T | undefined;
  /** No read to speak of: closed, or waiting on this opening's own. */
  unread: boolean;
  missing: boolean;
  record: T | undefined;
}): LoadFailure | null {
  if (unread || missing || record !== undefined) return null;
  return queryFailure({ ...query, data });
}

/** An opening of the drawer on one record: what its read held then, and whether it answered since. */
interface Opening {
  id: string;
  /** The cached copy's `dataUpdatedAt` when it opened (0: none) — an answer lands after it. */
  dataAt: number;
  /** The cached failure's `errorUpdatedAt` when it opened (0: none). */
  errorAt: number;
  answered: boolean;
}

/** The opening on `id`, marked with what the cache held of its read at that moment. */
function openingOf(client: QueryClient, key: QueryKey, id: string): Opening {
  const state = client.getQueryState(key);
  return {
    id,
    dataAt: state?.dataUpdatedAt ?? 0,
    errorAt: state?.errorUpdatedAt ?? 0,
    answered: false,
  };
}

/** What the read says to this opening: an answer since it opened, or a failure since. */
function sinceOpening(
  query: Pick<
    UseQueryResult<unknown>,
    'isSuccess' | 'isError' | 'dataUpdatedAt' | 'errorUpdatedAt'
  >,
  opening: Opening | null,
) {
  if (opening === null) return { answered: false, failed: false };
  return {
    answered: query.isSuccess && query.dataUpdatedAt > opening.dataAt,
    failed: query.isError && query.errorUpdatedAt > opening.errorAt,
  };
}

/**
 * This opening — another id, even one opened before, is another — and how to mark it answered.
 * Without `freshOnOpen` there is nothing to count: no state, no extra render.
 */
function useOpening({
  readId,
  queryKey,
  freshOnOpen,
}: {
  readId: string | undefined;
  queryKey: (id: string) => QueryKey;
  freshOnOpen: boolean;
}) {
  const client = useQueryClient();
  const [opening, setOpening] = useState<Opening | null>(null);
  const current = opening?.id === readId ? opening : null;
  if (freshOnOpen && current === null && (readId !== undefined || opening !== null)) {
    setOpening(readId === undefined ? null : openingOf(client, queryKey(readId), readId));
  }
  return [current, setOpening] as const;
}

/**
 * The dialog route's read, and — with `freshOnOpen` — the data withheld until a read answers
 * after this opening: while it waits the read is stale (`staleTime: 0`), so opening reads it
 * again. An answer counts when it landed after the copy the cache held at the opening
 * (`dataUpdatedAt`) — a read started before the opening and still on its way may be the one
 * (TanStack shares one read); a read started over (a changed role's reset) or cancelled (idle
 * again on its old copy, so asked again here) never leaves it waiting. A failure since the
 * opening is its own. From the answer on the record is kept as any other; another id — even one
 * answered before (Back, Forward) — is another opening.
 */
function useOpeningRead<T>({
  readId,
  queryKey,
  fetchRecord,
  freshOnOpen,
}: {
  readId: string | undefined;
  queryKey: (id: string) => QueryKey;
  fetchRecord: (id: string) => Promise<T>;
  freshOnOpen: boolean;
}) {
  const [current, setOpening] = useOpening({ readId, queryKey, freshOnOpen });
  const awaitingFresh = freshOnOpen && readId !== undefined && !current?.answered;
  const query = useAppQuery({
    queryKey: readId === undefined ? ['dialog-route', 'none'] : queryKey(readId),
    queryFn: () => fetchRecord(readId as string),
    enabled: readId !== undefined,
    ...(awaitingFresh ? { staleTime: 0 } : {}),
    // The drawer says it in place: a missing record closes with its own notice, another failure
    // is the hook's `failure`.
    notifyOnError: false,
  });
  const since = sinceOpening(query, awaitingFresh ? current : null);
  if (since.answered && current !== null) setOpening({ ...current, answered: true });
  const withheld = awaitingFresh && !since.answered;
  // Nothing on its way and nothing since the opening (a read cancelled mid-way): ask again.
  const stalled = withheld && query.fetchStatus === 'idle' && !since.failed;
  const { refetch } = query;
  useEffect(() => {
    if (stalled) void refetch({ cancelRefetch: false });
  }, [stalled, refetch]);
  return {
    query,
    data: withheld ? undefined : query.data,
    withheld,
    ownFailure: since.failed,
  };
}
