import type { StateCreator, StoreApi } from 'zustand';
import { persist, type PersistOptions, type StorageValue } from 'zustand/middleware';

/** How a store takes the copy another tab saved; every part is optional. */
interface FollowOptions<S> {
  /** Lay the other tab's copy over this tab's state (default: the persist `merge`). */
  take?: (stored: Partial<S>, current: S) => S;
  /** Runs after a copy was taken, with the state from before it. */
  onTaken?: (previous: S) => void;
  /** The store module's `import.meta.hot`: a hot update stops the replaced store listening. */
  hot?: ImportMeta['hot'];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Zustand's `persist` over localStorage for a store several tabs hold at once.
 *
 * @remarks
 * `persist` reads its entry once and then writes the tab's whole copy, so an old tab
 * wrote over what another tab had saved. Here:
 * - **Before every change** the entry is read again, and taken first when it is not what
 *   this tab last read or wrote. That needs no event, so a background tab is safe too.
 * - **On `storage`** the other tab's copy is taken at once. Taking never writes, and an
 *   unchanged entry is not written again, so tabs cannot answer each other for ever.
 * - Storage that is blocked, full, corrupt or cleared never throws: the choice stays in
 *   memory and goes out with the next write that works.
 * - An entry of a newer build keeps its version and the fields this build does not know.
 */
export function persistAcrossTabs<S extends object, P = S>(
  creator: StateCreator<S, [['zustand/persist', unknown]], []>,
  options: Omit<PersistOptions<S, P>, 'storage'>,
  follow: FollowOptions<S> = {},
): StateCreator<S, [], [['zustand/persist', P]]> {
  const { name, version = 0, migrate } = options;
  const merge =
    options.merge ??
    ((stored: unknown, current: S): S => ({ ...current, ...(stored as Partial<S>) }));
  const take = follow.take ?? merge;

  /** The entry as this tab last read or wrote it. */
  let seen: string | null = null;
  /** The entry while a newer build owns it. */
  let newer: { state: object; version: number } | null = null;

  /** The entry now; what was last seen when storage is blocked. */
  const readRaw = (): string | null => {
    try {
      return localStorage.getItem(name);
    } catch {
      return seen;
    }
  };

  const parse = (raw: string | null): StorageValue<P> | null => {
    seen = raw;
    newer = null;
    if (raw === null) return null;
    try {
      const entry: unknown = JSON.parse(raw);
      if (!(isRecord(entry) && isRecord(entry.state))) return null;
      if (typeof entry.version === 'number' && entry.version > version) {
        newer = { state: entry.state, version: entry.version };
        // Handed on as this version, so `persist` does not write it back downgraded.
        const known = migrate ? migrate(entry.state, entry.version) : entry.state;
        return { state: known as P, version };
      }
      return entry as unknown as StorageValue<P>;
    } catch {
      return null;
    }
  };

  const write = (value: StorageValue<P>) => {
    const next = JSON.stringify(
      newer
        ? { state: { ...newer.state, ...value.state }, version: newer.version }
        : value,
    );
    if (next === seen) return;
    try {
      localStorage.setItem(name, next);
      seen = next;
    } catch {
      // Full or blocked: `seen` stays, so the next change does not take the old entry back.
    }
  };

  return (set, get, api) => {
    const takeNewest = () => {
      const raw = readRaw();
      if (raw === seen) return;
      const stored = parse(raw);
      if (!stored) return;
      const previous = get();
      const state = migrate ? migrate(stored.state, stored.version ?? 0) : stored.state;
      // The store's own `set`, under `persist`: taking a copy never writes one.
      set(take(state as Partial<S>, previous), true);
      follow.onTaken?.(previous);
    };
    const takingNewest = (change: StoreApi<S>['setState']) =>
      ((...args: Parameters<typeof change>) => {
        takeNewest();
        change(...args);
      }) as typeof change;

    const initial = persist<S, [], [], P>(
      (persistSet, persistGet, persistApi) =>
        creator(takingNewest(persistSet), persistGet, persistApi),
      {
        ...options,
        merge,
        storage: {
          getItem: () => parse(readRaw()),
          setItem: (_name, value) => write(value),
          removeItem: () => {
            try {
              localStorage.removeItem(name);
            } catch {
              // Storage blocked: nothing was kept there either.
            }
          },
        },
      },
    )(set, get, api as Parameters<ReturnType<typeof persist<S, [], [], P>>>[2]);
    api.setState = takingNewest(api.setState);

    if (typeof window !== 'undefined') {
      const listener = new AbortController();
      window.addEventListener(
        'storage',
        (event) => {
          if (event.key === name) takeNewest();
        },
        { signal: listener.signal },
      );
      follow.hot?.dispose(() => listener.abort());
    }
    return initial;
  };
}
