import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appHttpError } from '@/shared/api/app/app-fixture-store.ts';

import { useDialogRouteRecord } from './useDialogRouteRecord.ts';

const { notifyMock } = vi.hoisted(() => ({ notifyMock: { info: vi.fn() } }));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));

const RECORDS: Record<string, { id: string; name: string }> = {
  l1: { id: 'l1', name: 'Rhea' },
};

const attempts = { down: 0 };

async function fetchRecord(id: string) {
  if (id === 'down') {
    attempts.down += 1;
    if (attempts.down <= 1) throw appHttpError(503, 'unavailable', 'Try again');
    return { id, name: 'Back' };
  }
  const record = RECORDS[id];
  if (!record) throw appHttpError(404, 'not_found', 'Lead not found');
  return record;
}

function renderRecord(
  id: string | undefined,
  onMissing = vi.fn(),
  // The records here have short ids; the default shape has a test of its own.
  isWellFormed: ((id: string) => boolean) | undefined = () => true,
) {
  // As the app's client: an answered read is not asked again (`queryClient.ts`).
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const read = vi.fn(fetchRecord);
  const hook = renderHook(
    (props: { id: string | undefined }) =>
      useDialogRouteRecord({
        id: props.id,
        queryKey: (key) => ['lead', key],
        fetchRecord: read,
        recordLabel: 'Lead',
        onMissing,
        isWellFormed,
      }),
    { wrapper, initialProps: { id } },
  );
  return { ...hook, onMissing, read, client };
}

beforeEach(() => notifyMock.info.mockReset());

describe('useDialogRouteRecord', () => {
  it('stays closed while the dialog route is not matched', () => {
    const { result } = renderRecord(undefined);
    expect(result.current).toMatchObject({
      record: undefined,
      isOpen: false,
      isPending: false,
      failure: null,
    });
  });

  it('opens on a known record', async () => {
    const { result } = renderRecord('l1');
    expect(result.current.isOpen).toBe(true);
    await waitFor(() => expect(result.current.record).toEqual(RECORDS.l1));
  });

  it('closes, toasts once and leaves for the parent on an unknown id', async () => {
    const { result, onMissing, rerender } = renderRecord('gone');
    await waitFor(() => expect(onMissing).toHaveBeenCalledTimes(1));
    expect(result.current.isOpen).toBe(false);
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Lead not found · it may have been deleted',
    );
    rerender({ id: 'gone' });
    expect(notifyMock.info).toHaveBeenCalledTimes(1);
  });

  it('turns a cut or mistyped id away by default, without a read (bug 77)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onMissing = vi.fn();
    const read = vi.fn(fetchRecord);
    renderHook(
      () =>
        useDialogRouteRecord({
          id: 'appt_4f9a1c',
          queryKey: (key) => ['lead', key],
          fetchRecord: read,
          recordLabel: 'Appointment',
          onMissing,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(onMissing).toHaveBeenCalledTimes(1));
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Appointment not found · it may have been deleted',
    );
    expect(read).not.toHaveBeenCalled();
  });

  it('turns an id `isWellFormed` refuses away as not found, toasting once, without a read', async () => {
    const isLead = (id: string) => id.startsWith('l');
    const { result, onMissing, read, rerender } = renderRecord(
      '3f2a8c1e-uuid',
      vi.fn(),
      isLead,
    );
    await waitFor(() => expect(onMissing).toHaveBeenCalledTimes(1));
    expect(result.current).toMatchObject({
      isOpen: false,
      isPending: false,
      failure: null,
    });
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Lead not found · it may have been deleted',
    );
    rerender({ id: '3f2a8c1e-uuid' });
    expect(notifyMock.info).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();

    rerender({ id: 'l1' });
    await waitFor(() => expect(result.current.record).toEqual(RECORDS.l1));
    expect(read).toHaveBeenCalledWith('l1');
  });

  it('hands over another failure, stays open and reads again on Try again (bug 83)', async () => {
    attempts.down = 0;
    const { result, onMissing } = renderRecord('down');
    await waitFor(() =>
      expect(result.current.failure?.message).toBe('Could not load data.'),
    );
    expect(result.current.isOpen).toBe(true);
    expect(onMissing).not.toHaveBeenCalled();
    result.current.failure?.onRetry?.();
    await waitFor(() =>
      expect(result.current.record).toEqual({ id: 'down', name: 'Back' }),
    );
    expect(result.current.failure).toBeNull();
  });

  it('keeps an open record while its read starts over, until the server refuses it (bug 45)', async () => {
    const { result, read, client } = renderRecord('l1');
    await waitFor(() => expect(result.current.record).toEqual(RECORDS.l1));
    read.mockRejectedValueOnce(appHttpError(503, 'unavailable', 'Try again'));
    await act(() => client.resetQueries());
    expect(result.current).toMatchObject({ record: RECORDS.l1, failure: null });

    read.mockRejectedValueOnce(appHttpError(403, 'forbidden', 'No'));
    await act(() => client.resetQueries());
    await waitFor(() => expect(result.current.record).toBeUndefined());
    expect(result.current.failure).not.toBeNull();
  });

  describe('freshOnOpen — an opening never stands on a copy cached before it (bug 197)', () => {
    /** The app's client: a read stays fresh five minutes (`queryClient.ts`). */
    const staleClient = () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 5 * 60 * 1000 } },
      });

    function renderOpening(
      client: QueryClient,
      read: (id: string) => Promise<{ id: string; name: string }>,
      freshOnOpen: boolean,
    ) {
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      return renderHook(
        (props: { id: string | undefined }) =>
          useDialogRouteRecord({
            id: props.id,
            queryKey: (key) => ['lead', key],
            fetchRecord: read,
            recordLabel: 'Lead',
            onMissing: vi.fn(),
            isWellFormed: () => true,
            freshOnOpen,
          }),
        { wrapper, initialProps: { id: undefined as string | undefined } },
      );
    }

    /** A copy read a minute before the drawer opens. */
    const cacheEarlier = (client: QueryClient, id: string, name: string) =>
      client.setQueryData(['lead', id], { id, name }, { updatedAt: Date.now() - 60_000 });

    /** A read the test answers when it says. */
    function heldRead() {
      let answer: ((record: { id: string; name: string }) => void) | undefined;
      let fail: ((error: unknown) => void) | undefined;
      const read = vi.fn(
        () =>
          new Promise<{ id: string; name: string }>((resolve, reject) => {
            answer = resolve;
            fail = reject;
          }),
      );
      return {
        read,
        answer: (r: { id: string; name: string }) => answer?.(r),
        fail: (e: unknown) => fail?.(e),
      };
    }

    it('reads again on opening and hands out nothing — pending — until that read answers', async () => {
      const client = staleClient();
      // Read while the drawer was open before, then changed elsewhere: fresh by time, or stale.
      cacheEarlier(client, 'l1', 'Before');
      const { read, answer } = heldRead();
      const { result, rerender } = renderOpening(client, read, true);

      rerender({ id: 'l1' });
      expect(result.current).toMatchObject({
        record: undefined,
        isOpen: true,
        isPending: true,
        failure: null,
      });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      expect(result.current.record).toBeUndefined();

      await act(async () => answer({ id: 'l1', name: 'After' }));
      await waitFor(() =>
        expect(result.current.record).toEqual({ id: 'l1', name: 'After' }),
      );
      expect(result.current.isPending).toBe(false);
    });

    it('reads again on every opening — closed and opened again on the same record', async () => {
      const client = staleClient();
      const { read, answer } = heldRead();
      const { result, rerender } = renderOpening(client, read, true);
      rerender({ id: 'l1' });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      await act(async () => answer({ id: 'l1', name: 'First' }));
      await waitFor(() => expect(result.current.record?.name).toBe('First'));

      rerender({ id: undefined });
      // Changed elsewhere while closed: the Payments pages invalidate it, nothing observes it.
      await act(() => client.invalidateQueries({ queryKey: ['lead'] }));
      rerender({ id: 'l1' });
      expect(result.current).toMatchObject({ record: undefined, isPending: true });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      await act(async () => answer({ id: 'l1', name: 'Second' }));
      await waitFor(() => expect(result.current.record?.name).toBe('Second'));
    });

    it('says an opening’s failed read in place — never the cached copy — and Try again answers', async () => {
      const client = staleClient();
      cacheEarlier(client, 'l1', 'Before');
      const { read, answer, fail } = heldRead();
      const { result, rerender } = renderOpening(client, read, true);
      rerender({ id: 'l1' });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      await act(async () => fail(appHttpError(503, 'unavailable', 'Try again')));
      await waitFor(() =>
        expect(result.current.failure?.message).toBe('Could not load data.'),
      );
      expect(result.current).toMatchObject({ record: undefined, isPending: false });

      act(() => result.current.failure?.onRetry?.());
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      await act(async () => answer({ id: 'l1', name: 'After' }));
      await waitFor(() => expect(result.current.record?.name).toBe('After'));
      expect(result.current.failure).toBeNull();
    });

    it('keeps the record behind the open drawer once its opening’s read answered (bug 45)', async () => {
      const client = staleClient();
      const read = vi.fn(fetchRecord);
      const { result, rerender } = renderOpening(client, read, true);
      rerender({ id: 'l1' });
      await waitFor(() => expect(result.current.record).toEqual(RECORDS.l1));
      read.mockRejectedValueOnce(appHttpError(503, 'unavailable', 'Try again'));
      await act(() => client.resetQueries());
      expect(result.current).toMatchObject({ record: RECORDS.l1, failure: null });
    });

    /** Reads the test answers one by one, in the order they were asked. */
    function heldReads() {
      const asked: {
        answer: (record: { id: string; name: string }) => void;
        fail: (error: unknown) => void;
      }[] = [];
      const read = vi.fn(
        (_id: string) =>
          new Promise<{ id: string; name: string }>((answer, fail) => {
            asked.push({ answer, fail });
          }),
      );
      return { read, asked };
    }

    it('counts the answer of a read started over mid-opening — a changed role’s reset (organization-queries)', async () => {
      const client = staleClient();
      cacheEarlier(client, 'l1', 'Before');
      const { read, asked } = heldReads();
      const { result, rerender } = renderOpening(client, read, true);
      rerender({ id: 'l1' });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      const query = client.getQueryCache().find({ queryKey: ['lead', 'l1'] })!;
      // `rereadOrganizationQueries`' start over: the data goes, a fresh read is asked.
      await act(async () => {
        void query.cancel({ silent: true });
        query.reset();
        void query.fetch().catch(() => undefined);
      });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      await act(async () => asked[1]!.answer({ id: 'l1', name: 'After' }));
      await waitFor(() => expect(result.current.record?.name).toBe('After'));
      expect(result.current.isPending).toBe(false);
    });

    it('reads again when the opening’s read is cancelled mid-way, never waiting forever', async () => {
      const client = staleClient();
      cacheEarlier(client, 'l1', 'Before');
      const { read, asked } = heldReads();
      const { result, rerender } = renderOpening(client, read, true);
      rerender({ id: 'l1' });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      // `cancelOrganizationQueries`: the read goes back to the copy it had, idle.
      await act(() => client.cancelQueries({ queryKey: ['lead'] }));
      expect(result.current.record).toBeUndefined();
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      await act(async () => asked[1]!.answer({ id: 'l1', name: 'After' }));
      await waitFor(() => expect(result.current.record?.name).toBe('After'));
    });

    it('reads again on going back to a record answered before — Back and Forward between two', async () => {
      const client = staleClient();
      cacheEarlier(client, 'a', 'A cached');
      const { read, asked } = heldReads();
      const { result, rerender } = renderOpening(client, read, true);
      rerender({ id: 'a' });
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      await act(async () => asked[0]!.answer({ id: 'a', name: 'A first' }));
      await waitFor(() => expect(result.current.record?.name).toBe('A first'));

      rerender({ id: 'b' });
      rerender({ id: 'a' });
      expect(result.current).toMatchObject({ record: undefined, isPending: true });
      await waitFor(() => expect(read).toHaveBeenLastCalledWith('a'));
      const last = asked.at(-1)!;
      await act(async () => last.answer({ id: 'a', name: 'A again' }));
      await waitFor(() => expect(result.current.record?.name).toBe('A again'));
    });

    it('without it, an opening hands out the cached copy at once, unread', () => {
      const client = staleClient();
      cacheEarlier(client, 'l1', 'Before');
      const read = vi.fn(fetchRecord);
      const { result, rerender } = renderOpening(client, read, false);
      rerender({ id: 'l1' });
      expect(result.current.record).toEqual({ id: 'l1', name: 'Before' });
      expect(read).not.toHaveBeenCalled();
    });
  });
});
