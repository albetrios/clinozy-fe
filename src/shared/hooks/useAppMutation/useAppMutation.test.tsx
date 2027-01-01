import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { successMock, errorMock } = vi.hoisted(() => ({
  successMock: vi.fn(),
  errorMock: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: {
    success: successMock,
    error: errorMock,
    info: vi.fn(),
    warning: vi.fn(),
    promise: vi.fn(),
    dismiss: vi.fn(),
  },
}));

import { HttpError } from '@/shared/errors/HttpError.ts';
import { meContextQueryKey } from '@/shared/tenancy/me-context.ts';

import { useAppMutation } from './useAppMutation.ts';

function makeWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('useAppMutation', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('invalidates keys, toasts success, and runs onSuccess', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const onSuccess = vi.fn();
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async (n: number) => n + 1,
          invalidateKeys: [['members']],
          successMessage: 'Saved',
          onSuccess,
        }),
      { wrapper: makeWrapper(client) },
    );

    await result.current.mutateAsync(1);

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['members'] });
    expect(successMock).toHaveBeenCalledWith('Saved');
    expect(onSuccess).toHaveBeenCalledWith(2, 1);
    expect(errorMock).not.toHaveBeenCalled();
  });

  it('toasts the mapped error on failure', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => {
            throw new Error('boom');
          },
        }),
      { wrapper: makeWrapper(client) },
    );

    await expect(result.current.mutateAsync()).rejects.toThrow('boom');
    expect(errorMock).toHaveBeenCalledWith('boom');
  });

  it('says a read-only clinic in its own words and reads me/context again for the plan notice', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const refused = new HttpError('HTTP 403', 403, '/api/v1/app/patients', 'POST', {
      error: {
        code: 'forbidden',
        reason: 'organization_read_only',
        detail: 'Organization is read-only',
      },
    });
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => {
            throw refused;
          },
        }),
      { wrapper: makeWrapper(client) },
    );

    await expect(result.current.mutateAsync()).rejects.toBe(refused);
    expect(errorMock).toHaveBeenCalledWith(
      "Read-only — this clinic's plan isn't active. Choose a plan to make changes.",
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: meContextQueryKey });
  });

  it('leaves me/context alone for any other 403', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const refused = new HttpError('HTTP 403', 403, '/api/v1/app/patients', 'POST', {
      error: { code: 'forbidden', reason: 'missing_permission' },
    });
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => {
            throw refused;
          },
        }),
      { wrapper: makeWrapper(client) },
    );

    await expect(result.current.mutateAsync()).rejects.toBe(refused);
    expect(errorMock).toHaveBeenCalledWith(
      "You don't have permission to do this. Ask the clinic's owner or an admin.",
    );
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('skips the error toast when notifyOnError is false', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => {
            throw new Error('silent');
          },
          notifyOnError: false,
        }),
      { wrapper: makeWrapper(client) },
    );

    await expect(result.current.mutateAsync()).rejects.toThrow('silent');
    expect(errorMock).not.toHaveBeenCalled();
  });

  it('optimistically patches the cache and keeps the patch after success', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ['items'];
    client.setQueryData(key, [{ id: 'a' }, { id: 'b' }]);
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async (id: string) => id,
          invalidateKeys: [key],
          optimistic: {
            queryKey: key,
            update: (previous: { id: string }[] | undefined, id) =>
              previous?.filter((item) => item.id !== id),
          },
        }),
      { wrapper: makeWrapper(client) },
    );

    await result.current.mutateAsync('a');

    expect(client.getQueryData(key)).toEqual([{ id: 'b' }]);
    expect(errorMock).not.toHaveBeenCalled();
  });

  it('rolls back the optimistic patch on error', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ['items'];
    const initial = [{ id: 'a' }, { id: 'b' }];
    client.setQueryData(key, initial);
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => {
            throw new Error('nope');
          },
          optimistic: {
            queryKey: key,
            update: (previous: { id: string }[] | undefined, id: string) =>
              previous?.filter((item) => item.id !== id),
          },
        }),
      { wrapper: makeWrapper(client) },
    );

    await expect(result.current.mutateAsync('a')).rejects.toThrow('nope');

    expect(client.getQueryData(key)).toEqual(initial);
    expect(errorMock).toHaveBeenCalledWith('nope');
  });

  it('optimisticInfinite patches every page of matching infinite queries', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    // Two param-variants under the same prefix — both should be patched.
    const prefix = ['items'];
    const keyA = ['items', 'list', { q: '' }];
    const keyB = ['items', 'list', { q: 'x' }];
    const page = (rows: { id: string }[]) => ({ rows, next: null, hasMore: false });
    client.setQueryData(keyA, {
      pages: [page([{ id: 'a' }, { id: 'b' }])],
      pageParams: [undefined],
    });
    client.setQueryData(keyB, { pages: [page([{ id: 'a' }])], pageParams: [undefined] });

    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async (id: string) => id,
          optimisticInfinite: {
            queryKey: prefix,
            update: (rows: { id: string }[], id: string) =>
              rows.filter((row) => row.id !== id),
          },
        }),
      { wrapper: makeWrapper(client) },
    );

    await result.current.mutateAsync('a');

    expect(
      (client.getQueryData(keyA) as { pages: { rows: { id: string }[] }[] }).pages[0]
        ?.rows,
    ).toEqual([{ id: 'b' }]);
    expect(
      (client.getQueryData(keyB) as { pages: { rows: { id: string }[] }[] }).pages[0]
        ?.rows,
    ).toEqual([]);
    expect(errorMock).not.toHaveBeenCalled();
  });

  it('rolls back the optimisticInfinite patch on error', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ['items', 'list', { q: '' }];
    const initial = {
      pages: [{ rows: [{ id: 'a' }, { id: 'b' }], next: null, hasMore: false }],
      pageParams: [undefined],
    };
    client.setQueryData(key, initial);

    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => {
            throw new Error('nope');
          },
          optimisticInfinite: {
            queryKey: ['items'],
            update: (rows: { id: string }[], id: string) =>
              rows.filter((row) => row.id !== id),
          },
        }),
      { wrapper: makeWrapper(client) },
    );

    await expect(result.current.mutateAsync('a')).rejects.toThrow('nope');

    expect(
      (client.getQueryData(key) as { pages: { rows: { id: string }[] }[] }).pages[0]
        ?.rows,
    ).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(errorMock).toHaveBeenCalledWith('nope');
  });

  describe('optimisticQueries (every cached shape under a prefix)', () => {
    type Row = { id: string; status: string };
    /** The patch: the row with `id` flips to `done`, wherever it sits. */
    const flip = (data: unknown, id: string): unknown => {
      const patchRow = (row: Row) => (row.id === id ? { ...row, status: 'done' } : row);
      if (Array.isArray(data)) return (data as Row[]).map(patchRow);
      if (data && typeof data === 'object' && 'pages' in data) {
        const infinite = data as { pages: { rows: Row[] }[] };
        return {
          ...infinite,
          pages: infinite.pages.map((page) => ({
            ...page,
            rows: page.rows.map(patchRow),
          })),
        };
      }
      return patchRow(data as Row);
    };
    const seeded = () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      client.setQueryData(['things', 'list', { q: '' }], {
        pages: [{ rows: [{ id: 'a', status: 'open' }], next: null, hasMore: false }],
        pageParams: [undefined],
      });
      client.setQueryData(
        ['things', 'range', 'week'],
        [
          { id: 'a', status: 'open' },
          { id: 'b', status: 'open' },
        ],
      );
      client.setQueryData(['things', 'detail', 'a'], { id: 'a', status: 'open' });
      client.setQueryData(['other'], [{ id: 'a', status: 'open' }]);
      return client;
    };

    it('patches the pages, the plain lists and the records alike, and keeps them', async () => {
      const client = seeded();
      const { result } = renderHook(
        () =>
          useAppMutation({
            mutationFn: async (id: string) => id,
            optimisticQueries: { queryKey: ['things'], update: flip },
          }),
        { wrapper: makeWrapper(client) },
      );

      await result.current.mutateAsync('a');

      expect(client.getQueryData(['things', 'list', { q: '' }])).toMatchObject({
        pages: [{ rows: [{ id: 'a', status: 'done' }] }],
      });
      expect(client.getQueryData(['things', 'range', 'week'])).toEqual([
        { id: 'a', status: 'done' },
        { id: 'b', status: 'open' },
      ]);
      expect(client.getQueryData(['things', 'detail', 'a'])).toEqual({
        id: 'a',
        status: 'done',
      });
      // Outside the prefix nothing moves.
      expect(client.getQueryData(['other'])).toEqual([{ id: 'a', status: 'open' }]);
    });

    it('puts every patched query back when the write fails', async () => {
      const client = seeded();
      const { result } = renderHook(
        () =>
          useAppMutation({
            mutationFn: async () => {
              throw new Error('nope');
            },
            optimisticQueries: { queryKey: ['things'], update: flip },
          }),
        { wrapper: makeWrapper(client) },
      );

      await expect(result.current.mutateAsync('a')).rejects.toThrow('nope');

      expect(client.getQueryData(['things', 'range', 'week'])).toEqual([
        { id: 'a', status: 'open' },
        { id: 'b', status: 'open' },
      ]);
      expect(client.getQueryData(['things', 'detail', 'a'])).toEqual({
        id: 'a',
        status: 'open',
      });
      expect(errorMock).toHaveBeenCalledWith('nope');
    });
  });

  // Double-submit protection. `disabled={isPending}` only takes effect after React
  // re-renders, so a second click in the same frame still reaches the handler — on
  // a checkout that is a second charge. The guard is a ref, so it holds synchronously.
  describe('single-flight guard', () => {
    it('does not start a second write when fired twice before the first settles', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      let release: ((value: string) => void) | undefined;
      const mutationFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      );
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      // Both calls happen before any re-render — exactly the double-click window.
      const first = result.current.mutateAsync();
      const second = result.current.mutateAsync();

      // TanStack dispatches mutationFn asynchronously, so let it start before counting.
      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));

      release?.('charged-once');
      // The duplicate joins the in-flight request instead of starting its own.
      await expect(first).resolves.toBe('charged-once');
      await expect(second).resolves.toBe('charged-once');
      expect(mutationFn).toHaveBeenCalledTimes(1);
    });

    it('guards the fire-and-forget mutate() path too', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      let release: ((value: string) => void) | undefined;
      const mutationFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      );
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      act(() => {
        result.current.mutate();
        result.current.mutate();
        result.current.mutate();
      });

      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));
      await act(async () => {
        release?.('ok');
      });
      expect(mutationFn).toHaveBeenCalledTimes(1);
    });

    // ── The latch keys on the VARIABLES, not on the hook instance ───────────
    // One panel-level hook serves every row, and each removal sits behind a ~5s
    // undo timer. Two confirmations a second apart flush while the first DELETE
    // is still open: an instance-wide latch handed row B row A's promise, so B's
    // request was never sent and B's caller saw A's success.

    it('joins a true duplicate — same vars, one request, both callers served', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      let release: ((value: string) => void) | undefined;
      const mutationFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      );
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      // Same write, spelled with the keys in a different order — still one write.
      const first = result.current.mutateAsync({ membershipId: 'm-1', role: 'admin' });
      const second = result.current.mutateAsync({ role: 'admin', membershipId: 'm-1' });

      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));

      release?.('saved-once');
      await expect(first).resolves.toBe('saved-once');
      await expect(second).resolves.toBe('saved-once');
      expect(mutationFn).toHaveBeenCalledTimes(1);
    });

    // Joining is about the REQUEST, not about the caller. The duplicate never
    // reaches TanStack's observer, so the promise it rides is the ONLY place its
    // options can run — returning that promise bare drops them. NotificationCenter
    // does `markRead.mutate(id, { onSettled: () => markingRef.delete(id) })`; the
    // second tap of a double tap then leaves that row unclickable for good.
    it("runs BOTH callers' own callbacks exactly once when a duplicate joins", async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      let release: ((value: string) => void) | undefined;
      const mutationFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            release = resolve;
          }),
      );
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      const onSuccessA = vi.fn();
      const onSettledA = vi.fn();
      const onSuccessB = vi.fn();
      const onSettledB = vi.fn();

      // Identical vars — the second call joins the first instead of sending a
      // second request — and each caller passes its own per-call options.
      const first = result.current.mutateAsync('note-1', {
        onSuccess: onSuccessA,
        onSettled: onSettledA,
      });
      const second = result.current.mutateAsync('note-1', {
        onSuccess: onSuccessB,
        onSettled: onSettledB,
      });

      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));
      release?.('read-once');
      await expect(first).resolves.toBe('read-once');
      await expect(second).resolves.toBe('read-once');

      // Still ONE request: what a duplicate means has not changed.
      expect(mutationFn).toHaveBeenCalledTimes(1);

      // The joining caller is served too, and neither caller is served twice.
      await vi.waitFor(() => {
        expect(onSettledB).toHaveBeenCalledTimes(1);
        expect(onSettledA).toHaveBeenCalledTimes(1);
      });
      expect(onSuccessA).toHaveBeenCalledTimes(1);
      expect(onSuccessB).toHaveBeenCalledTimes(1);
      // Each sees the shared result and its own vars, through either delivery path.
      expect(onSuccessA.mock.calls[0]?.slice(0, 2)).toEqual(['read-once', 'note-1']);
      expect(onSuccessB.mock.calls[0]?.slice(0, 2)).toEqual(['read-once', 'note-1']);
      expect(onSettledB.mock.calls[0]?.slice(0, 3)).toEqual([
        'read-once',
        null,
        'note-1',
      ]);
    });

    // Same join, error branch — and the branch that matters most, because a
    // failure is exactly when nothing else is around to clear the busy flag.
    it('reports a joined failure to both callers, each exactly once', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      let fail: ((reason: Error) => void) | undefined;
      const mutationFn = vi.fn(
        () =>
          new Promise<string>((_resolve, reject) => {
            fail = reject;
          }),
      );
      const { result } = renderHook(
        () => useAppMutation({ mutationFn, notifyOnError: false }),
        { wrapper: makeWrapper(client) },
      );
      const onSettledA = vi.fn();
      const onSettledB = vi.fn();
      const first = result.current.mutateAsync('note-1', { onSettled: onSettledA });
      const second = result.current.mutateAsync('note-1', { onSettled: onSettledB });
      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));
      fail?.(new Error('offline'));
      await expect(first).rejects.toThrow('offline');
      await expect(second).rejects.toThrow('offline');
      await vi.waitFor(() => {
        expect(onSettledA).toHaveBeenCalledTimes(1);
        expect(onSettledB).toHaveBeenCalledTimes(1);
      });
      expect(onSettledB.mock.calls[0]?.[1]).toBeInstanceOf(Error);
      expect(onSettledB.mock.calls[0]?.[2]).toBe('note-1');
      expect(mutationFn).toHaveBeenCalledTimes(1);
    });

    it('sends one request per distinct vars, each with its own call options', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const releases = new Map<string, (value: string) => void>();
      const mutationFn = vi.fn(
        (id: string) =>
          new Promise<string>((resolve) => {
            releases.set(id, resolve);
          }),
      );
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      const onRemovedA = vi.fn();
      const onRemovedB = vi.fn();
      // B's undo timer flushes while A's DELETE is still in flight.
      const first = result.current.mutateAsync('member-a', { onSuccess: onRemovedA });
      const second = result.current.mutateAsync('member-b', { onSuccess: onRemovedB });

      // Both DELETEs actually leave the browser — B is not swallowed by A.
      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
      expect(mutationFn.mock.calls.map(([id]) => id)).toEqual(['member-a', 'member-b']);

      releases.get('member-a')?.('removed-a');
      releases.get('member-b')?.('removed-b');
      // Each caller gets ITS result, not the other row's.
      await expect(first).resolves.toBe('removed-a');
      await expect(second).resolves.toBe('removed-b');
      // And each call's own options run, with its own data and its own vars.
      await vi.waitFor(() => {
        expect(onRemovedA.mock.calls.at(0)?.slice(0, 2)).toEqual([
          'removed-a',
          'member-a',
        ]);
        expect(onRemovedB.mock.calls.at(0)?.slice(0, 2)).toEqual([
          'removed-b',
          'member-b',
        ]);
      });
    });

    it('runs each call option exactly once on the ordinary single-call path', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const onSuccess = vi.fn();
      const onSettled = vi.fn();
      const { result } = renderHook(
        () => useAppMutation({ mutationFn: async (id: string) => `${id}-done` }),
        { wrapper: makeWrapper(client) },
      );

      // Two delivery paths exist (the observer and the call's own promise), and
      // exactly one of them may reach the caller.
      await act(async () => {
        await result.current.mutateAsync('m-1', { onSuccess, onSettled });
      });

      await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
      expect(onSettled).toHaveBeenCalledTimes(1);
      expect(onSuccess.mock.calls[0]?.slice(0, 2)).toEqual(['m-1-done', 'm-1']);
    });

    it('still reports failure to the call that a later call superseded', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const rejects = new Map<string, (reason: Error) => void>();
      const mutationFn = vi.fn(
        (id: string) =>
          new Promise<string>((_resolve, reject) => {
            rejects.set(id, reject);
          }),
      );
      const { result } = renderHook(
        () => useAppMutation({ mutationFn, notifyOnError: false }),
        { wrapper: makeWrapper(client) },
      );

      const onSettledA = vi.fn();
      const first = result.current.mutateAsync('item-a', { onSettled: onSettledA });
      const second = result.current.mutateAsync('item-b', { onSettled: vi.fn() });

      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
      rejects.get('item-a')?.(new Error('offline'));
      rejects.get('item-b')?.(new Error('offline'));
      await expect(first).rejects.toThrow('offline');
      await expect(second).rejects.toThrow('offline');

      // A row that unlocks itself in `onSettled` would stay locked forever
      // otherwise — the failure is the case where nothing else clears it.
      await vi.waitFor(() => expect(onSettledA).toHaveBeenCalledTimes(1));
      expect(onSettledA.mock.calls[0]?.[1]).toBeInstanceOf(Error);
      expect(onSettledA.mock.calls[0]?.[2]).toBe('item-a');
    });

    it('starts its own request when the vars have no stable key', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const releases: ((value: string) => void)[] = [];
      const mutationFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            releases.push(resolve);
          }),
      );
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      // Two different callbacks serialize to the same nothing, so a content key
      // would join them — an unkeyable call always gets its own request instead.
      const first = result.current.mutateAsync({ id: 'x', onDone: () => 'a' });
      const second = result.current.mutateAsync({ id: 'x', onDone: () => 'b' });

      await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
      releases[0]?.('one');
      releases[1]?.('two');
      await expect(first).resolves.toBe('one');
      await expect(second).resolves.toBe('two');
    });

    it('allows a genuine retry once the first attempt has settled', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const mutationFn = vi.fn(async (n: number) => n + 1);
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      await result.current.mutateAsync(1);
      await result.current.mutateAsync(2);

      expect(mutationFn).toHaveBeenCalledTimes(2);
    });

    it('releases the guard after a failure so the user can try again', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const mutationFn = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValueOnce('ok');
      const { result } = renderHook(
        () => useAppMutation({ mutationFn, notifyOnError: false }),
        { wrapper: makeWrapper(client) },
      );

      await expect(result.current.mutateAsync()).rejects.toThrow('network down');
      await expect(result.current.mutateAsync()).resolves.toBe('ok');
      expect(mutationFn).toHaveBeenCalledTimes(2);
    });

    it('keeps the rest of the TanStack mutation surface intact', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const { result } = renderHook(
        () => useAppMutation({ mutationFn: async (n: number) => n + 1 }),
        { wrapper: makeWrapper(client) },
      );

      expect(result.current.isPending).toBe(false);
      expect(typeof result.current.reset).toBe('function');
      await act(async () => {
        await result.current.mutateAsync(1);
      });
      await vi.waitFor(() => {
        expect(result.current.isSuccess).toBe(true);
        expect(result.current.data).toBe(2);
      });
    });
  });

  // ── SET-2: a repeated confirmation replaces itself ─────────────────────────

  it('passes a stable toast id through to the success and error toasts', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async (fail: boolean) => {
            if (fail) throw new Error('boom');
            return 'ok';
          },
          successMessage: 'Saved',
          toastId: 'prefs',
        }),
      { wrapper: makeWrapper(client) },
    );

    await result.current.mutateAsync(false);
    // Sonner replaces a toast that reuses an id, so four saves show one toast.
    expect(successMock).toHaveBeenCalledWith('Saved', { id: 'prefs' });

    await result.current.mutateAsync(true).catch(() => undefined);
    expect(errorMock).toHaveBeenCalledWith(expect.any(String), { id: 'prefs' });
  });

  describe('the idempotency key of a user action', () => {
    const keysOf = (mutationFn: ReturnType<typeof vi.fn>) =>
      mutationFn.mock.calls.map(
        (call) => (call[1] as { idempotencyKey: string }).idempotencyKey,
      );

    it('a retry of the same write sends the same key', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const mutationFn = vi
        .fn<
          (vars: { name: string }, action: { idempotencyKey: string }) => Promise<string>
        >()
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValueOnce('ok');
      const { result } = renderHook(
        () => useAppMutation({ mutationFn, notifyOnError: false }),
        { wrapper: makeWrapper(client) },
      );

      await expect(result.current.mutateAsync({ name: 'Asha' })).rejects.toThrow();
      await expect(result.current.mutateAsync({ name: 'Asha' })).resolves.toBe('ok');

      const [first, retry] = keysOf(mutationFn);
      expect(first).toMatch(/[0-9a-f-]{36}/);
      expect(retry).toBe(first);
    });

    it('changed variables are a new action with a new key', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const mutationFn = vi
        .fn<
          (vars: { name: string }, action: { idempotencyKey: string }) => Promise<string>
        >()
        .mockRejectedValueOnce(new Error('refused'))
        .mockResolvedValueOnce('ok');
      const { result } = renderHook(
        () => useAppMutation({ mutationFn, notifyOnError: false }),
        { wrapper: makeWrapper(client) },
      );

      await expect(result.current.mutateAsync({ name: 'Asha' })).rejects.toThrow();
      await result.current.mutateAsync({ name: 'Asha Patel' });

      const [first, second] = keysOf(mutationFn);
      expect(second).not.toBe(first);
    });

    it('the same write again after a success is a new action', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const mutationFn = vi.fn(
        async (_vars: { name: string }, _action: { idempotencyKey: string }) => 'ok',
      );
      const { result } = renderHook(() => useAppMutation({ mutationFn }), {
        wrapper: makeWrapper(client),
      });

      await result.current.mutateAsync({ name: 'Asha' });
      await result.current.mutateAsync({ name: 'Asha' });

      const [first, second] = keysOf(mutationFn);
      expect(second).not.toBe(first);
    });

    it('variables with no stable form get a key per call', async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const mutationFn = vi
        .fn<
          (
            vars: { run: () => void },
            action: { idempotencyKey: string },
          ) => Promise<string>
        >()
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValueOnce('ok');
      const { result } = renderHook(
        () => useAppMutation({ mutationFn, notifyOnError: false }),
        { wrapper: makeWrapper(client) },
      );
      const vars = { run: () => undefined };

      await expect(result.current.mutateAsync(vars)).rejects.toThrow();
      await result.current.mutateAsync(vars);

      const [first, second] = keysOf(mutationFn);
      expect(second).not.toBe(first);
    });
  });

  describe('a hook that makes one record (bug 4)', () => {
    type Receipt = { amount: number };
    const lostAnswer = () => new HttpError('Failed to fetch', 0, '/app/payments', 'POST');
    /** clinozy-be's keys: a finished key replays its answer, or refuses other values. */
    const server = () => {
      const receipts: Receipt[] = [];
      const done = new Map<string, Receipt>();
      return {
        receipts,
        write: (vars: Receipt, key: string) => {
          const earlier = done.get(key);
          if (earlier && earlier.amount !== vars.amount) {
            throw new HttpError('reused', 422, '/app/payments', 'POST', {
              error: { code: 'idempotency_key_reuse', detail: 'reused' },
            });
          }
          if (!earlier) {
            done.set(key, vars);
            receipts.push(vars);
          }
          return vars;
        },
      };
    };
    const render = (
      client: QueryClient,
      mutationFn: (vars: Receipt, action: { idempotencyKey: string }) => Promise<Receipt>,
    ) =>
      renderHook(
        () =>
          useAppMutation({
            oneRecord: true,
            mutationFn,
            invalidateKeys: [['payments']],
            notifyOnError: false,
          }),
        { wrapper: makeWrapper(client) },
      );

    it('refuses corrected values when the first save had landed: one record, lists read again', async () => {
      const client = new QueryClient();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      const { receipts, write } = server();
      let answers = 0;
      const { result } = render(client, async (vars, action) => {
        const receipt = write(vars, action.idempotencyKey);
        answers += 1;
        if (answers === 1) throw lostAnswer();
        return receipt;
      });

      await expect(result.current.mutateAsync({ amount: 1000 })).rejects.toThrow();
      await expect(result.current.mutateAsync({ amount: 1200 })).rejects.toMatchObject({
        status: 422,
      });
      // Pressed again: still one record.
      await expect(result.current.mutateAsync({ amount: 1200 })).rejects.toThrow();
      expect(receipts).toEqual([{ amount: 1000 }]);
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['payments'] });
    });

    it('saves the corrected values when the first one never arrived', async () => {
      const { receipts, write } = server();
      let sends = 0;
      const { result } = render(new QueryClient(), async (vars, action) => {
        sends += 1;
        if (sends === 1) throw lostAnswer();
        return write(vars, action.idempotencyKey);
      });
      await expect(result.current.mutateAsync({ amount: 1000 })).rejects.toThrow();
      await result.current.mutateAsync({ amount: 1200 });
      // The next record is its own action, the first values included.
      await result.current.mutateAsync({ amount: 1000 });
      expect(receipts).toEqual([{ amount: 1200 }, { amount: 1000 }]);
    });

    it('a named opening keeps its key to itself: the next opening is another record', async () => {
      const keys: string[] = [];
      const { result, rerender } = renderHook(
        ({ opening }) =>
          useAppMutation({
            oneRecord: opening,
            mutationFn: async (vars: Receipt, action): Promise<Receipt> => {
              keys.push(action.idempotencyKey);
              if (keys.length === 1) throw lostAnswer();
              return vars;
            },
            notifyOnError: false,
          }),
        {
          wrapper: makeWrapper(new QueryClient()),
          initialProps: { opening: 'invite-1' },
        },
      );
      await expect(result.current.mutateAsync({ amount: 1 })).rejects.toThrow();
      rerender({ opening: 'invite-2' });
      await result.current.mutateAsync({ amount: 2 });
      expect(keys[1]).not.toBe(keys[0]);
    });

    it('a second record started beside a retry has its own key', async () => {
      const keys: string[] = [];
      let sends = 0;
      const { result } = render(new QueryClient(), async (vars, action) => {
        keys.push(action.idempotencyKey);
        sends += 1;
        if (sends === 1) throw lostAnswer();
        return vars;
      });
      await expect(result.current.mutateAsync({ amount: 1000 })).rejects.toThrow();
      await Promise.all([
        result.current.mutateAsync({ amount: 1200 }),
        result.current.mutateAsync({ amount: 70 }),
      ]);
      expect(keys[1]).toBe(keys[0]);
      expect(keys[2]).not.toBe(keys[0]);
    });
  });

  describe('someone else saved first (bug 72)', () => {
    const stale = () =>
      new HttpError('Conflict', 409, '/app/leads', 'PATCH', {
        error: { reason: 'record_changed' },
      });
    const render = (client: QueryClient) =>
      renderHook(
        () =>
          useAppMutation({
            mutationFn: async (_vars: string) => Promise.reject(stale()),
            invalidateKeys: [['leads']],
          }),
        { wrapper: makeWrapper(client) },
      );

    it('marks the record old without touching the open form, and offers Reload', async () => {
      const client = new QueryClient();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      const { result } = render(client);
      await expect(result.current.mutateAsync('a')).rejects.toThrow();
      expect(invalidate.mock.calls).toEqual([
        [{ queryKey: ['leads'], refetchType: 'none' }],
      ]);
      const [message, options] = errorMock.mock.lastCall ?? [];
      expect(message).toMatch(/^Someone else saved this meanwhile/);
      expect(options.action.label).toBe('Reload');
      options.action.onClick();
      expect(invalidate).toHaveBeenLastCalledWith({ queryKey: ['leads'] });
    });

    it('reads it again when the form closes, so the next opening is not the old copy', async () => {
      const client = new QueryClient();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      const { result, unmount } = render(client);
      await expect(result.current.mutateAsync('a')).rejects.toThrow();
      unmount();
      expect(invalidate).toHaveBeenLastCalledWith({ queryKey: ['leads'] });
    });
  });

  it('omits the options argument entirely when no toast id is set', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => 'ok',
          successMessage: 'Saved',
        }),
      { wrapper: makeWrapper(client) },
    );

    await result.current.mutateAsync(undefined as never);
    // Not `('Saved', undefined)` — a one-off write keeps the old call shape.
    expect(successMock).toHaveBeenCalledWith('Saved');
  });
});

describe('a refusal that says the lead moved on (bug 175)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const moved = (reason: string) =>
    new HttpError('HTTP 409', 409, '/api/v1/app/leads/lead_a/claim', 'POST', {
      error: { code: 'conflict', reason, detail: 'refused' },
    });

  it.each(['lead_held', 'lead_closed', 'lead_open_exists'])(
    '%s reads the write’s lists again at once — even where the screen words the refusal',
    async (reason) => {
      const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
      const { result } = renderHook(
        () =>
          useAppMutation({
            mutationFn: async () => {
              throw moved(reason);
            },
            invalidateKeys: [
              ['app', 'leads'],
              ['app', 'tasks'],
            ],
            notifyOnError: false,
          }),
        { wrapper: makeWrapper(client) },
      );
      await expect(result.current.mutateAsync()).rejects.toBeInstanceOf(HttpError);
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['app', 'leads'] });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['app', 'tasks'] });
    },
  );

  it('another refusal reads nothing again', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const { result } = renderHook(
      () =>
        useAppMutation({
          mutationFn: async () => {
            throw moved('lead_not_yours');
          },
          invalidateKeys: [['app', 'leads']],
        }),
      { wrapper: makeWrapper(client) },
    );
    await expect(result.current.mutateAsync()).rejects.toBeInstanceOf(HttpError);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('a refusal notice replaces the words and adds its button; none keeps the standard toast', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const onClick = vi.fn();
    const { result } = renderHook(
      () =>
        useAppMutation<unknown, string>({
          mutationFn: async (reason) => {
            throw moved(reason);
          },
          refusalNotice: (error) =>
            error instanceof HttpError &&
            (error.data as { error: { reason: string } }).error.reason === 'lead_held'
              ? { message: 'Nidhi holds this lead', action: { label: 'Open', onClick } }
              : undefined,
        }),
      { wrapper: makeWrapper(client) },
    );
    await expect(result.current.mutateAsync('lead_held')).rejects.toBeInstanceOf(
      HttpError,
    );
    expect(errorMock).toHaveBeenLastCalledWith('Nidhi holds this lead', {
      action: { label: 'Open', onClick },
    });
    await expect(result.current.mutateAsync('lead_not_yours')).rejects.toBeInstanceOf(
      HttpError,
    );
    expect(errorMock).toHaveBeenLastCalledWith('refused');
  });
});

describe('serialize — presses on one thing land in the order pressed (bug 123 review)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  /** A toggle write whose answers the test lets through one at a time. */
  function renderToggle(client: QueryClient) {
    const sent: { on: boolean; key: string }[] = [];
    const gates: (() => void)[] = [];
    const { result } = renderHook(
      () =>
        useAppMutation<boolean, { item: string; on: boolean }>({
          mutationFn: async ({ on }, { idempotencyKey }) => {
            sent.push({ on, key: idempotencyKey });
            await new Promise<void>((resolve) => gates.push(resolve));
            return on;
          },
          serialize: ({ item }) => item,
        }),
      { wrapper: makeWrapper(client) },
    );
    return { result, sent, gates };
  }

  it('sends a press only after the one before it answered, each with its own key', async () => {
    const client = new QueryClient();
    const { result, sent, gates } = renderToggle(client);
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [true, false, true].map((on) =>
        result.current.mutateAsync({ item: 'a', on }),
      );
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    gates.shift()?.();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    gates.shift()?.();
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    gates.shift()?.();
    await act(() => Promise.all(writes));
    expect(sent.map(({ on }) => on)).toEqual([true, false, true]);
    expect(new Set(sent.map(({ key }) => key)).size).toBe(3);
  });

  it('a double click joins the last press of its line; another line runs beside it', async () => {
    const client = new QueryClient();
    const { result, sent, gates } = renderToggle(client);
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [
        result.current.mutateAsync({ item: 'a', on: true }),
        result.current.mutateAsync({ item: 'a', on: true }),
        result.current.mutateAsync({ item: 'b', on: true }),
      ];
    });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    for (const open of gates) open();
    await act(() => Promise.all(writes));
    expect(sent).toHaveLength(2);
  });

  it('a refused press takes back only its own change with `undo`, not a snapshot', async () => {
    const client = new QueryClient();
    const key = ['lead'];
    client.setQueryData(key, ['x']);
    let letB: () => void = () => undefined;
    let refuseA: () => void = () => undefined;
    const { result } = renderHook(
      () =>
        useAppMutation<null, { member: string }>({
          mutationFn: async ({ member }) => {
            await new Promise<void>((resolve) => {
              if (member === 'a') refuseA = resolve;
              else letB = resolve;
            });
            if (member === 'a') throw new Error('refused');
            return null;
          },
          serialize: ({ member }) => member,
          optimisticQueries: {
            queryKey: key,
            update: (data, { member }) => [...(data as string[]), member],
            undo: (data, { member }) => (data as string[]).filter((id) => id !== member),
          },
        }),
      { wrapper: makeWrapper(client) },
    );
    let writes: Promise<unknown>[] = [];
    act(() => {
      // "a" first: its snapshot is from before "b" showed.
      writes = ['a', 'b'].map((member) =>
        result.current.mutateAsync({ member }).catch(() => undefined),
      );
    });
    await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['x', 'a', 'b']));
    refuseA();
    await act(() => writes[0] ?? Promise.resolve());
    expect(client.getQueryData(key)).toEqual(['x', 'b']);
    letB();
    await act(() => Promise.all(writes));
  });

  /** One member on or off a team, as the "+" and "×" of a lead's people popover. */
  type TeamPress = { member: string; on: boolean };
  const withMember = (data: unknown, { member, on }: TeamPress): unknown => {
    const others = (data as string[]).filter((id) => id !== member);
    return on ? [...others, member] : others;
  };

  it('a success on one line reads nothing while another line is on its way: no chip flickers away', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ['lead-team'];
    const server: string[] = ['x'];
    const gates = new Map<string, () => void>();
    const { result } = renderHook(
      () => {
        useQuery({ queryKey: key, queryFn: async () => [...server] });
        return useAppMutation<null, TeamPress>({
          mutationFn: async (press) => {
            await new Promise<void>((resolve) => gates.set(press.member, resolve));
            server.push(press.member);
            return null;
          },
          invalidateKeys: [key],
          serialize: ({ member }) => member,
          optimisticQueries: {
            queryKey: key,
            update: (data, press) => withMember(data, press),
            undo: (data, press) => withMember(data, { ...press, on: !press.on }),
          },
        });
      },
      { wrapper: makeWrapper(client) },
    );
    await vi.waitFor(() => expect(client.getQueryData(key)).toEqual(['x']));
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = ['a', 'b', 'c'].map((member) =>
        result.current.mutateAsync({ member, on: true }),
      );
    });
    await vi.waitFor(() => expect(gates.size).toBe(3));
    const seen: unknown[] = [];
    const stop = client.getQueryCache().subscribe(() => {
      seen.push(client.getQueryData(key));
    });
    for (const member of ['a', 'b', 'c']) {
      gates.get(member)?.();
      await act(() => writes[['a', 'b', 'c'].indexOf(member)] ?? Promise.resolve());
      // Let any read the answer started come back.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    }
    await vi.waitFor(() =>
      expect(client.getQueryData(key)).toEqual(['x', 'a', 'b', 'c']),
    );
    stop();
    for (const data of seen) {
      expect([...(data as string[])].sort()).toEqual(['a', 'b', 'c', 'x']);
    }
  });

  it('a refused "×" after a refused, overtaken "+" leaves the member as the server has them', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ['lead-team'];
    client.setQueryData(key, ['x']);
    const answers: (() => void)[] = [];
    const { result } = renderHook(
      () =>
        useAppMutation<null, TeamPress>({
          mutationFn: async () => {
            await new Promise<void>((resolve) => answers.push(resolve));
            throw new Error('refused');
          },
          serialize: ({ member }) => member,
          optimisticQueries: {
            queryKey: key,
            update: (data, press) => withMember(data, press),
            undo: (data, press) => withMember(data, { ...press, on: !press.on }),
          },
        }),
      { wrapper: makeWrapper(client) },
    );
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [true, false].map((on) =>
        result.current.mutateAsync({ member: 'a', on }).catch(() => undefined),
      );
    });
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers.shift()?.();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers.shift()?.();
    await act(() => Promise.all(writes));
    // The server never had "a": neither press landed.
    expect(client.getQueryData(key)).toEqual(['x']);
  });

  it('a refused "×" after a landed "+" leaves the member on, as the server has them', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ['lead-team'];
    client.setQueryData(key, ['x']);
    const answers: (() => void)[] = [];
    const { result } = renderHook(
      () =>
        useAppMutation<null, TeamPress>({
          mutationFn: async ({ on }) => {
            await new Promise<void>((resolve) => answers.push(resolve));
            if (!on) throw new Error('refused');
            return null;
          },
          serialize: ({ member }) => member,
          optimisticQueries: {
            queryKey: key,
            update: (data, press) => withMember(data, press),
            undo: (data, press) => withMember(data, { ...press, on: !press.on }),
          },
        }),
      { wrapper: makeWrapper(client) },
    );
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [true, false].map((on) =>
        result.current.mutateAsync({ member: 'a', on }).catch(() => undefined),
      );
    });
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers.shift()?.();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers.shift()?.();
    await act(() => Promise.all(writes));
    expect(client.getQueryData(key)).toEqual(['x', 'a']);
  });

  it('a landed "+" overtaken by a refused "×" still reads the lists: the last press to settle reads them', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ['lead-team'];
    const list = ['leads-list'];
    const server: string[] = ['x'];
    client.setQueryData(key, ['x']);
    let listReads = 0;
    const answers: (() => void)[] = [];
    const { result } = renderHook(
      () => {
        useQuery({
          queryKey: list,
          queryFn: async () => {
            listReads += 1;
            return [...server];
          },
        });
        return useAppMutation<null, TeamPress>({
          mutationFn: async ({ member, on }) => {
            await new Promise<void>((resolve) => answers.push(resolve));
            if (!on) throw new Error('refused');
            server.push(member);
            return null;
          },
          invalidateKeys: [list],
          serialize: ({ member }) => member,
          optimisticQueries: {
            queryKey: key,
            update: (data, press) => withMember(data, press),
            undo: (data, press) => withMember(data, { ...press, on: !press.on }),
          },
        });
      },
      { wrapper: makeWrapper(client) },
    );
    await vi.waitFor(() => expect(listReads).toBe(1));
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [true, false].map((on) =>
        result.current.mutateAsync({ member: 'a', on }).catch(() => undefined),
      );
    });
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers.shift()?.();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers.shift()?.();
    await act(() => Promise.all(writes));
    // The server has "a" on (the "+" landed): the list reads that, once the "×" is refused.
    await vi.waitFor(() => expect(listReads).toBe(2));
    expect(client.getQueryData(list)).toEqual(['x', 'a']);
    expect(client.getQueryData(key)).toEqual(['x', 'a']);
  });

  it('a `serialize` that throws shows the generic failure toast and logs it', async () => {
    const client = new QueryClient();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(
      () =>
        useAppMutation<null, { item: string }>({
          mutationFn: async () => null,
          serialize: () => {
            throw new Error('no line');
          },
        }),
      { wrapper: makeWrapper(client) },
    );
    act(() => result.current.mutate({ item: 'a' }));
    await vi.waitFor(() => expect(errorMock).toHaveBeenCalledTimes(1));
    expect(logged).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
    logged.mockRestore();
  });

  it('a `serialize` that throws shows no toast with `notifyOnError: false`', async () => {
    const client = new QueryClient();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(
      () =>
        useAppMutation<null, { item: string }>({
          mutationFn: async () => null,
          notifyOnError: false,
          serialize: () => {
            throw new Error('no line');
          },
        }),
      { wrapper: makeWrapper(client) },
    );
    await expect(result.current.mutateAsync({ item: 'a' })).rejects.toThrow('no line');
    expect(errorMock).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it('keeps `mutate` and `mutateAsync` the same across renders with an inline `serialize`', () => {
    const client = new QueryClient();
    const { result, rerender } = renderHook(
      () =>
        useAppMutation<null, { item: string }>({
          mutationFn: async () => null,
          serialize: ({ item }) => item,
        }),
      { wrapper: makeWrapper(client) },
    );
    const first = result.current;
    rerender();
    expect(result.current.mutate).toBe(first.mutate);
    expect(result.current.mutateAsync).toBe(first.mutateAsync);
  });

  it('a `serialize` that throws never escapes `mutate`; `mutateAsync` rejects with it', async () => {
    const client = new QueryClient();
    const onSettled = vi.fn();
    const mutationFn = vi.fn(async () => null);
    const { result } = renderHook(
      () =>
        useAppMutation<null, { item: string }>({
          mutationFn,
          serialize: () => {
            throw new Error('no line');
          },
        }),
      { wrapper: makeWrapper(client) },
    );
    expect(() => result.current.mutate({ item: 'a' }, { onSettled })).not.toThrow();
    await expect(result.current.mutateAsync({ item: 'a' })).rejects.toThrow('no line');
    await vi.waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(mutationFn).not.toHaveBeenCalled();
  });
});
