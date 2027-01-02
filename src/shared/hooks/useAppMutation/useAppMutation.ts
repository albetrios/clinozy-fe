import {
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { isStepUpRequiredError } from '@/shared/api/step-up-api.ts';
import {
  apiErrorReason,
  mapWriteError,
  notifyError,
  notifyWriteError,
} from '@/shared/errors/errorHandler.ts';
import { isEarlierSaveLanded, isRecordChanged } from '@/shared/errors/HttpError.ts';
import { ORGANIZATION_READ_ONLY_REASON } from '@/shared/errors/map-frontend-error.ts';
import { notify, type NotifyAction, type NotifyOptions } from '@/shared/notify/index.ts';
import { meContextQueryKey } from '@/shared/tenancy/me-context.ts';

/**
 * Opt-in optimistic update: patch a cached list before the request resolves so
 * the UI reacts instantly, snapshot it for rollback on error, and let
 * `invalidateKeys` reconcile with server truth on success.
 */
interface OptimisticConfig<TVars, TCache> {
  /** List query key whose cached value is patched optimistically. */
  queryKey: QueryKey;
  /** Compute the next cached value from the previous snapshot and the vars. */
  update: (previous: TCache | undefined, vars: TVars) => TCache | undefined;
}

/**
 * Optimistic update for a cursor-paginated `useInfiniteQuery` list. Because the
 * data lives under a param-scoped key (per search/sort), `queryKey` is a PREFIX
 * that matches every cached variant; `update` patches one accumulated page's
 * rows and is applied to every page of every match. Snapshots all matches for
 * rollback.
 */
interface OptimisticInfiniteConfig<TVars, TRow> {
  /** Prefix key matching every cached param-variant of the infinite list. */
  queryKey: QueryKey;
  /** Patch one page's rows (applied to every page of every matched query). */
  update: (rows: TRow[], vars: TVars) => TRow[];
}

/**
 * Optimistic update for EVERY cached query under a prefix, whatever each one
 * holds — an infinite list's pages, a plain list, one record. For a record
 * several reads show at once (an appointment in the Agenda pages, a calendar
 * range and its own drawer): `update` maps one cached value and returns it
 * unchanged when it holds nothing to patch. Every match is snapshotted and
 * restored if the write fails.
 */
interface OptimisticQueriesConfig<TVars> {
  /** Prefix key matching every cached query to patch. */
  queryKey: QueryKey;
  /**
   * The next value of one cached query (never called for a query with no data yet). Must be
   * idempotent — applying it twice with the same vars gives what applying it once did ("set the
   * member on", not "toggle"): with `undo` and `serialize`, a refusal re-applies the line's last
   * confirmed press to data that may already show it.
   */
  update: (data: unknown, vars: TVars) => unknown;
  /**
   * Take back only this write's own change from a cached value, instead of putting the whole
   * snapshot back — for writes that run side by side on one record (the "+" on two people of a
   * lead): a snapshot taken before the other write's patch would wipe it. The record is not read
   * again while another write of the hook is still on its way (that one's answer reads it). With
   * `serialize`, a refusal puts back what the server last confirmed for the press's line — the
   * last landed press (`update`), else the line as it was before its first press (`undo`) — not
   * the opposite of the refused press. So `update` and `undo` must both be idempotent: either may
   * be applied to data that already shows its result.
   */
  undo?: (data: unknown, vars: TVars) => unknown;
}

/**
 * How a domain write hook reports itself when a screen reports the write in
 * its own words — one "<name> saved" for a whole drawer save, a failure shown
 * in place (the Users room's drawer, Roles & access).
 */
export interface WriteReportOptions {
  /** No success toast of the hook's own. */
  suppressSuccessToast?: boolean;
  /** Toast a failure (default true); off when the caller shows it in place. */
  notifyOnError?: boolean;
  /** A form that makes one record ({@link AppMutationOptions.oneRecord}). */
  oneRecord?: boolean | string;
}

/**
 * The user action a write belongs to, handed to `mutationFn` as its second argument. Its
 * `idempotencyKey` is the same for every attempt at the same write — the same variables, until
 * one succeeds — so a "Retry save" after a dropped answer replays clinozy-be's first answer
 * instead of acting twice; different variables are a different action with a new key, unless the
 * hook makes one record ({@link AppMutationOptions.oneRecord}).
 */
export interface MutationAction {
  idempotencyKey: string;
}

/** A refusal in the screen's own words, and a way on from it ({@link AppMutationOptions.refusalNotice}). */
export interface RefusalNotice {
  /** The words instead of the mapped error; the mapped error when omitted. */
  message?: string;
  /** The toast's button — "Open #48" for the person's open lead. */
  action?: NotifyAction;
}

/**
 * Refusals that say the record moved on under the screen — someone else claimed the lead
 * (`lead_held`), it closed (`lead_closed`), the person has a newer open lead (`lead_open_exists`):
 * the lists are read again at once, so the row shows where it stands (bug 175), whoever words it.
 */
const MOVED_ON_REASONS: ReadonlySet<string> = new Set([
  'lead_held',
  'lead_closed',
  'lead_open_exists',
]);

export interface AppMutationOptions<TData, TVars, TCache = unknown, TRow = unknown> {
  /** The write. Pass `action.idempotencyKey` to the api call (`api.post(path, { idempotencyKey })`). */
  mutationFn: (vars: TVars, action: MutationAction) => Promise<TData>;
  /**
   * Query keys to invalidate after a successful mutation. Fired, not awaited —
   * the refetch runs in the background and `isPending` ends with the write.
   */
  invalidateKeys?: QueryKey[];
  /** Success toast — a string or a fn of (data, vars). Omit for no toast. */
  successMessage?: string | ((data: TData, vars: TVars) => string);
  /** Toast the mapped error on failure (default: true). */
  notifyOnError?: boolean;
  /**
   * Stable toast id for this mutation's success / error toast. Sonner REPLACES a
   * toast that reuses an id instead of stacking a second one, so any mutation a
   * user can fire repeatedly in a few seconds — a preferences grid, a row of
   * switches, a list of toggles — should set one. Omit it for a one-off write
   * where each confirmation refers to a different thing.
   */
  toastId?: string | number;
  /**
   * Without internet, wait and send once it is back, instead of failing at once
   * (`queryClient.ts`). Only for a write nobody waits on whose screen says it is still on its
   * way — a chat message, a team note ("Sending…").
   */
  waitsForInternet?: boolean;
  /**
   * This hook makes a record (a receipt, a booking): after a failed attempt the next one is the
   * same record corrected, whatever its values, and keeps the key until one succeeds. When the
   * first attempt had landed although its answer was lost, clinozy-be then refuses the corrected
   * one (`isEarlierSaveLanded`) instead of making a second record. The kept key lives as long as
   * the hook: `true` for a hook that mounts with its form, else the opening's own name, so the
   * next opening starts afresh. Not for a hook whose calls act on different records.
   */
  oneRecord?: boolean | string;
  /** Extra success side effect (e.g. close a dialog). Runs once the write lands. */
  onSuccess?: (data: TData, vars: TVars) => void | Promise<void>;
  /**
   * A refusal the hook words itself (the holder and the end of a hold, in the clinic's clock) or
   * gives a way on from ("Open #48"); `undefined` keeps the standard toast. Only with the toast
   * on (`notifyOnError`).
   */
  refusalNotice?: (error: unknown) => RefusalNotice | undefined;
  /** Optimistically patch a cached list; rolled back automatically on error. */
  optimistic?: OptimisticConfig<TVars, TCache>;
  /** Optimistically patch a cursor-paginated infinite list (prefix-matched). */
  optimisticInfinite?: OptimisticInfiniteConfig<TVars, TRow>;
  /** Optimistically patch every cached query under a prefix, any shape. Pass one optimistic option. */
  optimisticQueries?: OptimisticQueriesConfig<TVars>;
  /**
   * Writes that must land in the order they were pressed — a toggle's "+" and "×" on the same
   * thing. Calls whose variables give the same line (say, the lead and the member) run one after
   * another: a press shows at once (`onMutate`), then waits for the answer to the one before it,
   * so the server ends as the LAST press left it. Each press is its own action with its own
   * idempotency key — a later press never replays an earlier one's answer — and a double click
   * joins only the last press still on its way, never an earlier one with a press between them.
   * A write that arrives before the last press of its line reads nothing again (the last one
   * does); one that lands while another line has a press on its way only marks the lists old, so
   * that press's chip stays until the last answer reads them. Calls on different lines run side by
   * side. Object variables only; read on each call, so an inline arrow is fine.
   */
  serialize?: (vars: TVars) => string;
}

/** One press of a {@link AppMutationOptions.serialize} line: what it waits for, and its key. */
interface LinePress {
  line: string;
  /** The variables the press was sent with. */
  vars: unknown;
  /** Settles once the press before it in the line has its answer. */
  previous: Promise<unknown>;
  idempotencyKey: string;
}

/** The last press of a line still on its way — what a duplicate joins, what the next one waits for. */
interface LineTail<TData> {
  press: LinePress;
  /** The press's text identity, for a double click to join it. */
  variablesKey: string | null;
  promise: Promise<TData>;
}

/**
 * The presses of a {@link AppMutationOptions.serialize} hook: each press by the variables object
 * TanStack hands back to every step (a copy per press), and the last press of each line still on
 * its way.
 */
class PressLines<TData> {
  private readonly presses = new WeakMap<object, LinePress>();
  private readonly tails = new Map<string, LineTail<TData>>();
  /**
   * What the server last confirmed of each line with a press on its way: the last press that
   * landed, else the first press of the run — the line as it was before it is that press undone.
   */
  private readonly confirmed = new Map<string, { vars: unknown; landed: boolean }>();

  /** The press these variables belong to, when they belong to a line. */
  pressOf(vars: unknown): LinePress | undefined {
    return typeof vars === 'object' && vars !== null ? this.presses.get(vars) : undefined;
  }

  /** A press with a later one behind it in its line: the later one decides what shows. */
  isOvertaken(vars: unknown): boolean {
    const press = this.pressOf(vars);
    return press !== undefined && this.tails.get(press.line)?.press !== press;
  }

  /** Another line than this press's has a press on its way. */
  othersOnTheirWay(): boolean {
    return this.tails.size > 1;
  }

  /**
   * A press landed while another line had one on its way, so the lists were only marked old: the
   * last press to settle reads them.
   */
  private deferredRead = false;

  /**
   * A write landed: what it does to the lists. A later press of its line is on its way — that
   * one's answer reads them (`none`: a read now would flip the press on screen back for a moment),
   * whether it lands or is refused. A press of another line is on its way — `mark` them old without
   * reading: a read now would drop that press's chip until its own answer. Else `read`. Whenever
   * the read is left to a later press, the last press to settle reads them, refused or not.
   */
  landed(vars: unknown): 'read' | 'mark' | 'none' {
    const press = this.pressOf(vars);
    if (!press) return 'read';
    this.confirmed.set(press.line, { vars: press.vars, landed: true });
    if (this.isOvertaken(vars)) {
      this.deferredRead = true;
      return 'none';
    }
    this.deferredRead = this.othersOnTheirWay();
    return this.deferredRead ? 'mark' : 'read';
  }

  /**
   * A refused press settles last, after a landed one left the lists unread (overtaken in its line)
   * or only marked them old (another line on its way): read them now.
   */
  readsWhenRefused(vars: unknown): boolean {
    if (!this.deferredRead || !this.pressOf(vars)) return false;
    if (this.isOvertaken(vars) || this.othersOnTheirWay()) return false;
    this.deferredRead = false;
    return true;
  }

  /** What the server last confirmed for this press's line; `undefined` outside a line. */
  confirmedOf(vars: unknown): { vars: unknown; landed: boolean } | undefined {
    const press = this.pressOf(vars);
    return press ? this.confirmed.get(press.line) : undefined;
  }

  /**
   * Send one press in its line: a double click joins the last press of the line (never one with
   * another press after it); else a new press, with its own key, that waits for the one before it.
   */
  send({
    line,
    variablesKey,
    vars,
    start,
    join,
  }: {
    line: string;
    variablesKey: string | null;
    vars: object;
    /** Start the write with the press's own copy of the variables. */
    start: (pressVars: object) => Promise<TData>;
    join: (promise: Promise<TData>) => Promise<TData>;
  }): Promise<TData> {
    const tail = this.tails.get(line);
    if (tail && variablesKey !== null && tail.variablesKey === variablesKey) {
      return join(tail.promise);
    }
    const pressVars = { ...vars };
    const press: LinePress = {
      line,
      vars: pressVars,
      previous: tail ? tail.promise.catch(() => undefined) : Promise.resolve(),
      idempotencyKey: crypto.randomUUID(),
    };
    this.presses.set(pressVars, press);
    // A run's first press: the line before it is that press undone, until one lands.
    if (!tail) this.confirmed.set(line, { vars: pressVars, landed: false });
    const promise = start(pressVars).finally(() => {
      if (this.tails.get(line)?.press !== press) return;
      this.tails.delete(line);
      this.confirmed.delete(line);
    });
    this.tails.set(line, { press, variablesKey, promise });
    return promise;
  }
}

/**
 * Take back a refused press on the current data (`optimisticQueries.undo`) — unless a later press
 * of its line decides what shows. In a line, what shows is what the server last confirmed for it:
 * the last press that landed, else the line before its first press — never merely the opposite of
 * the refused press (a refused "+" overtaken by a refused "×" leaves the member off, as the server
 * has them). Read the record again only when nothing else of the hook is on its way: a read now
 * would drop the chip another press still shows; that one's answer reads it.
 */
function undoPress<TVars>({
  queryClient,
  lines,
  queries,
  vars,
  keys,
}: {
  queryClient: QueryClient;
  lines: Pick<PressLines<unknown>, 'isOvertaken' | 'othersOnTheirWay' | 'confirmedOf'>;
  queries: OptimisticQueriesConfig<TVars> | undefined;
  vars: TVars;
  keys: QueryKey[];
}) {
  const undo = queries?.undo;
  if (!queries || !undo || lines.isOvertaken(vars)) return;
  const othersOnTheirWay = lines.othersOnTheirWay();
  const confirmed = lines.confirmedOf(vars);
  const restore = (data: unknown): unknown => {
    if (!confirmed) return undo(data, vars);
    const confirmedVars = confirmed.vars as TVars;
    return confirmed.landed
      ? queries.update(data, confirmedVars)
      : undo(data, confirmedVars);
  };
  for (const key of keys) {
    queryClient.setQueryData(key, (data: unknown) =>
      data === undefined ? data : restore(data),
    );
    void queryClient.invalidateQueries({
      queryKey: key,
      exact: true,
      ...(othersOnTheirWay && { refetchType: 'none' as const }),
    });
  }
}

/**
 * Toast options carrying the stable id, or NOTHING when none was given —
 * spreading an empty tuple keeps the single-argument call shape, so a mutation
 * without a `toastId` behaves exactly as before.
 */
function toastArgs(toastId: string | number | undefined): [NotifyOptions] | [] {
  return toastId === undefined ? [] : [{ id: toastId }];
}

/**
 * A failed write's toast: "Reload" for a record someone else saved first, the hook's own words and
 * button for a refusal it knows ({@link AppMutationOptions.refusalNotice}), else the mapped error.
 */
function notifyRefusal({
  error,
  reload,
  notice,
  toastId,
}: {
  error: unknown;
  reload: (() => void) | null;
  notice: RefusalNotice | undefined;
  toastId: string | number | undefined;
}) {
  if (reload) {
    notifyError(error, {
      ...toastArgs(toastId)[0],
      action: {
        label: i18n.t(ERRORS_KEYS.api.reload, { ns: ERRORS_NS }),
        onClick: reload,
      },
    });
    return;
  }
  if (!notice) {
    notifyWriteError(error, ...toastArgs(toastId));
    return;
  }
  const words = notice.message ?? mapWriteError(error);
  // No options at all when there are none: the call keeps its one-argument shape.
  if (!notice.action && toastId === undefined) {
    notify.error(words);
    return;
  }
  notify.error(words, {
    ...toastArgs(toastId)[0],
    ...(notice.action && { action: notice.action }),
  });
}

/** A failed write's toast, when the hook shows it (`notifyOnError`). */
function reportFailure({
  options,
  error,
  reload,
}: {
  options: Pick<
    AppMutationOptions<never, never>,
    'notifyOnError' | 'refusalNotice' | 'toastId'
  >;
  error: unknown;
  reload: (() => void) | null;
}) {
  // Step-up-required is a flow signal, not a user-facing failure — the
  // caller opens the StepUpDialog and retries, so a toast would be noise.
  if (options.notifyOnError === false || isStepUpRequiredError(error)) return;
  notifyRefusal({
    error,
    reload,
    notice: options.refusalNotice?.(error),
    toastId: options.toastId,
  });
}

/** Minimal structural shape of one accumulated infinite-list page. */
type InfiniteListPage<TRow> = { rows: TRow[] };

/** Rollback snapshot carried from `onMutate` to `onError`. */
type OptimisticContext =
  | { kind: 'single'; previous: unknown }
  | { kind: 'many'; snapshots: [QueryKey, unknown][] }
  /** `optimisticQueries.undo`: the patched queries, each to take this write back from. */
  | { kind: 'undo'; keys: QueryKey[] };

/**
 * Text identity of one call's variables — depth-first, object keys emitted in
 * sorted order so `{ membershipId, role }` and `{ role, membershipId }` are
 * recognised as the same write. Throws for anything JSON cannot round-trip;
 * `variablesKey` turns that into "no identity".
 */
function serializeVars(value: unknown, path: Set<object>): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  // Narrowed on `value` itself rather than a `kind` alias: the alias hides the
  // narrowing from both TS and Sonar, which then reads `String(value)` as a
  // possible '[object Object]' (S6551).
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  // function / symbol / bigint — no faithful text form.
  if (typeof value !== 'object') throw new TypeError(`unkeyable ${typeof value}`);
  // No cast: the throw above narrows `value` to a non-null object already.
  return serializeObjectVars(value, path);
}

/** Arrays and objects, with cycle detection along the current path. */
function serializeObjectVars(value: object, path: Set<object>): string {
  if (path.has(value)) throw new TypeError('cyclic vars');
  // `toJSON` first, exactly as JSON.stringify does — otherwise every Date
  // serializes to the empty object that every other Date serializes to.
  const toJson = (value as { toJSON?: () => unknown }).toJSON;
  if (typeof toJson === 'function') return serializeVars(toJson.call(value), path);
  path.add(value);
  const body = Array.isArray(value)
    ? value.map((item) => serializeVars(item, path)).join(',')
    : plainEntries(value)
        .map(([key, item]) => `${JSON.stringify(key)}:${serializeVars(item, path)}`)
        .join(',');
  path.delete(value);
  return Array.isArray(value) ? `[${body}]` : `{${body}}`;
}

/**
 * Own entries of a PLAIN object, key-sorted, `undefined` values dropped (they
 * never reach the wire either). A Map, a Set or a class instance keeps none of
 * its state in `Object.entries`, so it is rejected rather than flattened to
 * `{}` — flattened, every one of them would answer to the same key.
 */
function plainEntries(value: object): [string, unknown][] {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('non-plain vars');
  }
  return Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

/**
 * The single-flight latch key: two calls share one request only when their
 * variables are identical. `null` means the variables have no faithful text
 * form (a callback, a `Map`, a cycle) — such a call always starts its own
 * request, because guessing at its key is exactly how one write gets swallowed
 * by an unrelated one.
 */
function variablesKey(vars: unknown): string | null {
  try {
    return serializeVars(vars, new Set());
  } catch {
    return null;
  }
}

/**
 * Put the pre-mutation snapshots back after a failure, and read them again: a snapshot may be
 * older than the refetch `onMutate` cancelled.
 */
function rollBack({
  queryClient,
  context,
  singleKey,
}: {
  queryClient: QueryClient;
  context: OptimisticContext | undefined;
  /** The list a `single` snapshot belongs to. */
  singleKey: QueryKey | undefined;
}) {
  const restored: [QueryKey, unknown][] = [];
  if (context?.kind === 'undo') return;
  if (context?.kind === 'many') restored.push(...context.snapshots);
  else if (context && singleKey) restored.push([singleKey, context.previous]);
  for (const [key, data] of restored) {
    queryClient.setQueryData(key, data);
    void queryClient.invalidateQueries({ queryKey: key, exact: true });
  }
}

/** One-shot wrapper — a second invocation is ignored, so the callback runs once. */
function once<TArgs extends unknown[]>(
  callback: ((...args: TArgs) => void) | undefined,
): (...args: TArgs) => void {
  let spent = false;
  return (...args) => {
    if (spent) return;
    spent = true;
    callback?.(...args);
  };
}

/**
 * Patch the cache before the write answers (the `optimistic*` options) and say how to take it back.
 */
async function applyOptimistic<TVars, TCache, TRow>({
  queryClient,
  optimistic,
  optimisticInfinite,
  optimisticQueries,
  vars,
}: {
  queryClient: QueryClient;
  optimistic: OptimisticConfig<TVars, TCache> | undefined;
  optimisticInfinite: OptimisticInfiniteConfig<TVars, TRow> | undefined;
  optimisticQueries: OptimisticQueriesConfig<TVars> | undefined;
  vars: TVars;
}): Promise<OptimisticContext | undefined> {
  if (optimisticInfinite) {
    // Cancel in-flight refetches so they can't clobber the optimistic patch.
    await queryClient.cancelQueries({ queryKey: optimisticInfinite.queryKey });
    const snapshots = queryClient.getQueriesData({
      queryKey: optimisticInfinite.queryKey,
    });
    queryClient.setQueriesData<InfiniteData<InfiniteListPage<TRow>>>(
      { queryKey: optimisticInfinite.queryKey },
      (old) =>
        old && Array.isArray(old.pages)
          ? {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                rows: optimisticInfinite.update(page.rows, vars),
              })),
            }
          : old,
    );
    return { kind: 'many', snapshots };
  }
  if (optimisticQueries) {
    await queryClient.cancelQueries({ queryKey: optimisticQueries.queryKey });
    const snapshots = queryClient.getQueriesData({
      queryKey: optimisticQueries.queryKey,
    });
    for (const [key, data] of snapshots) {
      if (data !== undefined) {
        queryClient.setQueryData(key, optimisticQueries.update(data, vars));
      }
    }
    if (optimisticQueries.undo) {
      return { kind: 'undo', keys: snapshots.map(([key]) => key) };
    }
    return { kind: 'many', snapshots };
  }
  if (optimistic) {
    await queryClient.cancelQueries({ queryKey: optimistic.queryKey });
    const previous = queryClient.getQueryData(optimistic.queryKey);
    queryClient.setQueryData<TCache>(optimistic.queryKey, (old) =>
      optimistic.update(old, vars),
    );
    return { kind: 'single', previous };
  }
  return undefined;
}

/**
 * The standard write mutation. Runs `mutationFn` with the user action's idempotency key
 * ({@link MutationAction} — one key per write, kept across its retries), invalidates the given query keys, and
 * surfaces a success / error toast through the single `notify` surface — so
 * every Phase 6–7 mutation behaves identically. Returns the TanStack mutation,
 * so callers still get `mutate` / `mutateAsync` / `isPending`.
 *
 * **Single-flight per set of variables, by construction.** A second `mutate` /
 * `mutateAsync` fired with the SAME variables while the first is still running does
 * NOT start a second write — it joins the in-flight promise. `disabled={isPending}`
 * alone cannot guarantee this: `isPending` only becomes true after React re-renders,
 * so the button stays live for the frame after the first click, and a double-click
 * (or a bouncing/again-tapped touch target) can fire the handler twice before the
 * disable lands. On a checkout that is a second charge. The guard here is a ref, so
 * it flips synchronously inside the first call. Keep using `disabled={isPending}` for
 * the visible affordance — this is the correctness net underneath it.
 *
 * Joining is about the REQUEST, not about the caller: the duplicate still runs its
 * own `onSuccess` / `onError` / `onSettled`, exactly once each, off the joined
 * promise. Swallowing them is the same freeze in a different place — a row that
 * unlocks itself in `onSettled` never unlocks after a double tap.
 *
 * Calls with DIFFERENT variables are different writes and never join each other —
 * one hook instance serves every row of a list, and joining row B's delete to row
 * A's in-flight delete means B's request is never sent at all.
 */
export function useAppMutation<
  TData = unknown,
  TVars = void,
  TCache = unknown,
  TRow = unknown,
>(options: AppMutationOptions<TData, TVars, TCache, TRow>) {
  const queryClient = useQueryClient();
  const { optimistic, optimisticInfinite, optimisticQueries } = options;
  /** In-flight requests on this hook instance, keyed by their variables. */
  const inFlightRef = useRef(new Map<string, Promise<TData>>());
  /**
   * The idempotency key of each write not yet done, keyed by its variables: every attempt at the
   * same write sends the same key until one succeeds (clinozy-be releases a key on an error answer,
   * so a retry after a refusal runs again). Variables with no stable text form get a key per call.
   */
  const actionKeysRef = useRef(new Map<string, string>());
  /** `oneRecord`: the key of the attempt that failed last, for the next one to take over. */
  const failedRef = useRef<{ key: string; opening: boolean | string } | null>(null);
  /** `serialize`: the presses of each line, in order. */
  const linesRef = useRef(new PressLines<TData>());
  /**
   * The latest options (`serialize`, the toast's), so inline arrows keep `mutate` the same across
   * renders.
   */
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });
  /** Reads again what a stale refusal found behind the server — run when the form closes. */
  const behindRef = useRef<(() => void) | null>(null);
  useEffect(() => () => behindRef.current?.(), []);
  const actionFor = (vars: TVars): MutationAction => {
    const failed = failedRef.current;
    // Taken, not shared: a second record started beside this retry gets its own key.
    failedRef.current = null;
    if (failed && failed.opening === options.oneRecord) {
      return { idempotencyKey: failed.key };
    }
    const key = variablesKey(vars);
    if (key === null) return { idempotencyKey: crypto.randomUUID() };
    let idempotencyKey = actionKeysRef.current.get(key);
    if (idempotencyKey === undefined) {
      idempotencyKey = crypto.randomUUID();
      actionKeysRef.current.set(key, idempotencyKey);
    }
    return { idempotencyKey };
  };
  const refetchKeys = () => {
    behindRef.current = null;
    for (const queryKey of options.invalidateKeys ?? []) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };
  /**
   * What a refusal says about the cache. Someone else saved first (`record_changed`): the cached
   * record is marked old, not read again yet — a form still open must not take the newer version
   * under the person's text, or the next save would overwrite the other change unseen. The
   * returned "Reload" reads it, or the form's close does. The record moved on, or this form's
   * earlier attempt had landed after all: the lists are read again at once.
   */
  const catchUpAfter = (error: unknown): (() => void) | null => {
    if (isRecordChanged(error)) {
      for (const queryKey of options.invalidateKeys ?? []) {
        void queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
      }
      behindRef.current = refetchKeys;
      return options.invalidateKeys?.length ? refetchKeys : null;
    }
    // A screen that words the refusal itself refreshes what it shows too.
    const reason = apiErrorReason(error);
    const movedOn =
      (options.notifyOnError !== false && reason === 'transition_not_allowed') ||
      (reason !== undefined && MOVED_ON_REASONS.has(reason));
    if (movedOn || isEarlierSaveLanded(error)) refetchKeys();
    return null;
  };
  const mutation = useMutation<TData, Error, TVars, OptimisticContext | undefined>({
    ...(options.waitsForInternet && { networkMode: 'online' }),
    mutationFn: async (vars) => {
      const press = linesRef.current.pressOf(vars);
      // A press of a line waits for the answer to the one before it; its key is its own.
      if (press) await press.previous;
      const action = press ? { idempotencyKey: press.idempotencyKey } : actionFor(vars);
      try {
        return await options.mutationFn(vars, action);
      } catch (error) {
        if (options.oneRecord) {
          failedRef.current = {
            key: action.idempotencyKey,
            opening: options.oneRecord,
          };
        }
        throw error;
      }
    },
    onMutate: (vars) =>
      applyOptimistic({
        queryClient,
        optimistic,
        optimisticInfinite,
        optimisticQueries,
        vars,
      }),
    onSuccess: async (data, vars) => {
      behindRef.current = null;
      // The action is done: the same variables again are a new action with a new key.
      const doneKey = variablesKey(vars);
      // One record: the values tried before it landed belong to the same finished action.
      if (options.oneRecord) actionKeysRef.current.clear();
      else if (doneKey !== null) actionKeysRef.current.delete(doneKey);
      // A press of a line: a later one, or one of another line, still on its way reads the lists.
      const read = linesRef.current.landed(vars);
      // Marked stale synchronously, refetched in the background. Awaiting
      // `invalidateQueries` waits for every active observer to finish refetching
      // — and `isPending` stays true for all of it, so a button bound to it
      // spins through the write AND every list that depends on it. The lists
      // have their own `isFetching`; the button's job ended with the write (X-4).
      for (const queryKey of read === 'none' ? [] : (options.invalidateKeys ?? [])) {
        void queryClient.invalidateQueries({
          queryKey,
          ...(read === 'mark' && { refetchType: 'none' as const }),
        });
      }
      if (options.successMessage !== undefined) {
        notify.success(
          typeof options.successMessage === 'function'
            ? options.successMessage(data, vars)
            : options.successMessage,
          ...toastArgs(options.toastId),
        );
      }
      await options.onSuccess?.(data, vars);
    },
    onError: (error, vars, context) => {
      rollBack({ queryClient, context, singleKey: optimistic?.queryKey });
      if (context?.kind === 'undo') {
        undoPress({
          queryClient,
          lines: linesRef.current,
          queries: optimisticQueries,
          vars,
          keys: context.keys,
        });
      }
      // The last press to settle, refused, reads what an earlier landed one only marked old.
      if (linesRef.current.readsWhenRefused(vars)) refetchKeys();
      // Refused because the clinic's plan went read-only: me/context says so
      // too by now, so read it again and the shell's plan notice shows beside
      // the toast instead of a minute later.
      if (apiErrorReason(error) === ORGANIZATION_READ_ONLY_REASON) {
        void queryClient.invalidateQueries({ queryKey: meContextQueryKey });
      }
      reportFailure({ options, error, reload: catchUpAfter(error) });
    },
  });

  const { mutateAsync } = mutation;

  const guardedMutateAsync = useCallback<typeof mutateAsync>(
    /*
     * Rest args, not `(vars, mutateOptions)`. TanStack 5.102 types `mutateAsync`
     * as `(...args: MutateFunctionRest<…>)`, a tuple that is empty when the
     * mutation takes no variables — so a two-parameter callback no longer
     * matches the signature, and `vars` is `TVars | undefined` here.
     */
    (...mutateArgs) => {
      const [vars, mutateOptions] = mutateArgs;
      // Keyed on the VARIABLES, never on the hook instance. A settings panel
      // funnels every row's write through ONE instance, so an instance-wide
      // latch joined the removal of member B to the still-running removal of
      // member A: B's DELETE was never sent, B's per-call `mutateOptions` never
      // ran, and B's caller resolved with A's result — a success toast for a
      // member who is still in the organization. Same vars = the same write, so
      // join; different vars = a different write, so it gets its own request
      // and its own options. Vars with no stable key start their own request.
      const pending = inFlightRef.current;
      const key = variablesKey(vars);

      // Bind this call's `mutateOptions` to THIS call. TanStack's mutation
      // observer keeps a single options slot and detaches from its previous
      // mutation as soon as a second one starts, so the moment two rows really
      // are in flight together it delivers only the LAST call's callbacks — the
      // first row's confirm dialog never closes, its busy flag never clears.
      // The observer still runs them (with its richer arguments) whenever it
      // can; these one-shot wrappers make the delivery below a fallback for the
      // calls it abandons, never a second delivery. A call that JOINS a
      // duplicate never reaches the observer at all, so for that call the
      // wrappers are the only delivery there is — hence built before the join
      // check, not after it.
      const calls = {
        onSuccess: once(mutateOptions?.onSuccess),
        onError: once(mutateOptions?.onError),
        onSettled: once(mutateOptions?.onSettled),
      };
      // What TanStack passes as the callbacks' last argument — this hook sets
      // neither `meta` nor a `mutationKey`.
      const callContext = { client: queryClient, meta: undefined };
      // `vars` is `TVars | undefined` only because the tuple allows omission;
      // TanStack hands the callbacks whatever was actually passed.
      const callVars = vars as TVars;

      /** Run THIS call's one-shot options off whichever promise it rides. */
      const deliverTo = (settled: Promise<TData>) =>
        settled
          .then((data) => {
            calls.onSuccess(data, callVars, undefined, callContext);
            calls.onSettled(data, null, callVars, undefined, callContext);
            return data;
          })
          .catch((error: unknown) => {
            calls.onError(error as Error, callVars, undefined, callContext);
            calls.onSettled(undefined, error as Error, callVars, undefined, callContext);
            throw error;
          });

      // A duplicate submit joins the request already in flight rather than
      // starting a second one, so callers awaiting it still get a result. What
      // it joins is the REQUEST — the duplicate rides the same promise and the
      // same result, but its own options still run off it. Returning the joined
      // promise bare dropped them on the floor, which is the original freeze
      // wearing a different hat: a caller that clears a busy flag in
      // `onSettled` (a notification row, a confirm dialog) never hears back,
      // and the row it locked stays locked for the rest of the session.
      const lineOf = optionsRef.current.serialize;
      let line: string | undefined;
      try {
        line =
          lineOf && typeof vars === 'object' && vars !== null
            ? lineOf(vars as TVars)
            : undefined;
      } catch (error) {
        // `mutate` never throws: a failing `serialize` settles this call as a failure, reported
        // as any failed write is — the toast (unless the screen shows it) and the console.
        console.error(
          '[useAppMutation] `serialize` threw; the write was not sent',
          error,
        );
        reportFailure({ options: optionsRef.current, error, reload: null });
        return deliverTo(Promise.reject(error as Error));
      }
      if (line !== undefined) {
        return linesRef.current.send({
          line,
          variablesKey: key,
          vars: vars as object,
          start: (pressVars) =>
            deliverTo(
              mutateAsync(...([pressVars, calls] as unknown as typeof mutateArgs)),
            ),
          join: deliverTo,
        });
      }

      const inFlight = key === null ? undefined : pending.get(key);
      if (inFlight) return deliverTo(inFlight);

      /*
       * The same call, with only the options slot swapped for the wrappers.
       * Rebuilding the tuple keeps `vars` exactly as the caller passed it —
       * including "absent" for a no-variables mutation, which is why the cast
       * is on the tuple rather than on `vars` itself.
       */
      const forwarded = [vars, calls] as unknown as typeof mutateArgs;

      const promise = deliverTo(mutateAsync(...forwarded)).finally(() => {
        // Identity-checked: only ever retire the entry this call put there.
        if (key !== null && pending.get(key) === promise) pending.delete(key);
      });
      if (key !== null) pending.set(key, promise);
      return promise;
    },
    [mutateAsync, queryClient],
  );

  const guardedMutate = useCallback<typeof mutation.mutate>(
    // Rest args for the same reason as `guardedMutateAsync` above — the tuple
    // is empty for a mutation that takes no variables, so it is forwarded whole
    // rather than destructured and rebuilt.
    (...mutateArgs) => {
      // `mutate` never throws — failures surface through onError / the toast.
      void guardedMutateAsync(...mutateArgs).catch(() => undefined);
    },
    [guardedMutateAsync],
  );

  return useMemo(
    () => ({ ...mutation, mutate: guardedMutate, mutateAsync: guardedMutateAsync }),
    [mutation, guardedMutate, guardedMutateAsync],
  );
}
