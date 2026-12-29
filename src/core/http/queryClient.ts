import {
  type DefaultError,
  MutationCache,
  QueryCache,
  QueryClient,
  type QueryExecuteOptions,
  type QueryKey,
} from '@tanstack/react-query';

import { HTTP } from '@/core/config/constants.ts';
import { platformConfig } from '@/core/config/env.ts';
import { isUnauthorized } from '@/core/http/fetch-client.ts';
import {
  apiErrorReason,
  notifyError,
  notifyQueryError,
  reportError,
} from '@/shared/errors/errorHandler.ts';
import {
  beforeAnythingSaved,
  type HttpError,
  isHttpError,
} from '@/shared/errors/HttpError.ts';

/**
 * The `error.reason`s of a clinozy-be 403 that question the caller's access to the active
 * organization itself: a permission the member's role does not hold (any more), or no
 * membership at all. A step-up, an MFA policy or a read-only plan is not one.
 */
const ORGANIZATION_ACCESS_REFUSALS = new Set(['missing_permission', 'not_a_member']);

/** Whether clinozy-be refused this read or write for the caller's access to the organization. */
export function isOrganizationAccessRefusal(error: unknown): error is HttpError {
  return (
    isHttpError(error) &&
    error.status === 403 &&
    ORGANIZATION_ACCESS_REFUSALS.has(apiErrorReason(error) ?? '')
  );
}

type OrganizationAccessRefusedListener = (error: HttpError) => void;

let accessRefusedListener: OrganizationAccessRefusedListener | null = null;

/**
 * Hear every query or mutation clinozy-be refuses with an organization-access 403
 * ({@link isOrganizationAccessRefusal}) — the one listener, set by the tenancy layer, which
 * the kernel may not import (`shared/tenancy/organization-access.ts`).
 *
 * @returns A function that stops listening.
 */
export function onOrganizationAccessRefused(
  listener: OrganizationAccessRefusedListener,
): () => void {
  accessRefusedListener = listener;
  return () => {
    if (accessRefusedListener === listener) accessRefusedListener = null;
  };
}

/** Tell the listener, if the error is an organization-access refusal. Never throws. */
function noticeAccessRefusal(error: unknown): void {
  if (!isOrganizationAccessRefusal(error)) return;
  try {
    accessRefusedListener?.(error);
  } catch {
    /* the cache's own error handling must run regardless */
  }
}

/**
 * What Sentry hears of a query or mutation key: its leading words (`app,contacts`), never
 * what follows them — an organization, an id, a filter, or a typed search
 * (`contactQueryKeys.search` ends with what the person typed).
 */
export function keyHead(key: readonly unknown[] | undefined): string {
  const words: string[] = [];
  for (const part of key ?? []) {
    if (typeof part !== 'string' || !/^[a-z][a-z-]*$/.test(part)) break;
    words.push(part);
  }
  return words.join(',') || 'unknown';
}

/**
 * TanStack Query client.
 *
 * IMPORTANT: 401 refresh logic lives ONLY in the fetch client (fetch-client.ts).
 * The QueryCache/MutationCache onError callbacks handle non-auth errors
 * (logging, toasts, Sentry reporting) to avoid a race condition with the client.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: HTTP.STALE_TIME,
      retry: (failureCount, error) => {
        // The fetch client has the one retry budget (`nextRetryDelay`): an error it answers —
        // a 5xx or a dropped connection it asked again for, a 401 whose refresh was refused or
        // got no answer, a refusal that would only repeat — is final. A read sent as a POST,
        // which it never repeats, sets a `retry` of its own (`useInvoicePreview`). Asking again here multiplied the two (twelve
        // requests, ~27 s) while the screen still looked like it was loading (bug 75).
        if (isHttpError(error)) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
    mutations: {
      // Offline, a write fails at once and the screen says so. TanStack's default would pause it
      // with no answer: "Saving…" without end, every exit of the drawer held.
      networkMode: 'always',
      retry: false,
    },
  },
  queryCache: new QueryCache({
    onError: (error, query) => {
      // A role downgraded or a membership ended since this screen loaded (E-3).
      noticeAccessRefusal(error);
      // Only handle non-auth errors here — fetch client owns 401s
      if (!isUnauthorized(error)) {
        if (platformConfig.debugLogging) {
          // The key's head only, as below: Sentry keeps console errors as breadcrumbs and
          // logs, and a search key ends with what the person typed (a name, a mobile).
          console.error('[Query Error]', `${keyHead(query.queryKey)}:`, error.message);
        }
        reportError(error, { queryKey: keyHead(query.queryKey) });
        // Queries that set meta.notifyOnError surface ONE toast (de-duped by
        // query hash) carrying a Retry that refetches this exact query. This is
        // the failure surface for anything that must not move the layout it
        // lives in — app chrome above all: the header keeps its switcher, the
        // banner keeps its shape, and the news arrives beside them (X-1).
        if (query.meta?.notifyOnError === true) {
          notifyQueryError(error, {
            id: `q:${query.queryHash}`,
            onRetry: () => {
              void queryClient.refetchQueries({ queryKey: query.queryKey });
            },
          });
        }
      }
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      noticeAccessRefusal(error);
      if (!isUnauthorized(error)) {
        if (platformConfig.debugLogging) {
          const key = keyHead(mutation.options.mutationKey);
          console.error('[Mutation Error]', `${key}:`, error.message);
        }
        reportError(error, { mutationKey: keyHead(mutation.options.mutationKey) });
        // Opt-in: mutations that set meta.notifyOnError surface a toast (hooks
        // that already toast inline simply omit the flag — no double toast).
        if (mutation.options.meta?.notifyOnError === true) {
          notifyError(error);
        }
      }
    },
  }),
});

/**
 * Read a query for something a person is waiting on — a save's first step, "Reload", a print:
 * the cached copy when it is fresh enough, else the server's answer or its failure, at once.
 *
 * @remarks
 * `client.query` alone pauses while the browser is offline and settles only when it is back, which
 * would leave a form on "Saving…". The fetch client has its own retries, so none are added here.
 */
export async function readNow<
  TQueryFnData,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  client: QueryClient,
  options: QueryExecuteOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
): Promise<TData> {
  const ask = () => client.query({ ...options, networkMode: 'always', retry: false });
  // A screen's own read of the key would be joined, and waited for once it pauses: take over then.
  const query = client.getQueryCache().find({ queryKey: options.queryKey, exact: true });
  if (!query || query.state.fetchStatus === 'idle') return ask();
  if (query.state.fetchStatus === 'paused') {
    await query.cancel({ revert: true });
    return ask();
  }
  let paused = false;
  const stop = client.getQueryCache().subscribe((event) => {
    if (paused || event.query !== query || query.state.fetchStatus !== 'paused') return;
    paused = true;
    void query.cancel({ revert: true });
  });
  try {
    const joined = await ask();
    if (!paused) return joined;
  } catch (error) {
    if (!paused) throw error;
  } finally {
    stop();
  }
  return ask();
}

/** {@link readNow} for a save's first step: a failure says that nothing was saved. */
export const readBeforeSaving: typeof readNow = async (client, options) => {
  try {
    return await readNow(client, options);
  } catch (error) {
    throw beforeAnythingSaved(error);
  }
};
