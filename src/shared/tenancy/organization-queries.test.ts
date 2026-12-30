import { QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@/core/http/queryClient.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';

import { meContextQueryKey } from './me-context.ts';
import { myOrganizationsQueryKey } from './my-organization-summaries.ts';
import {
  cancelOrganizationQueries,
  isOrganizationQuery,
  removeOrganizationQueries,
  rereadOrganizationQueries,
} from './organization-queries.ts';

const CLINIC = 'org_clinicaaaaaaaaaaaaaaaa';
const OTHER_CLINIC = 'org_clinicbbbbbbbbbbbbbbbb';

afterEach(() => {
  queryClient.clear();
});

describe('organization-queries', () => {
  it('knows a key by the organization it carries, wherever the key puts it', () => {
    expect(
      isOrganizationQuery({ queryKey: ['app', 'patients', CLINIC, 'list'] }, CLINIC),
    ).toBe(true);
    expect(isOrganizationQuery({ queryKey: orgQueryKeys.members(CLINIC) }, CLINIC)).toBe(
      true,
    );
    expect(
      isOrganizationQuery(
        { queryKey: billingQueryKeys.activeSubscription(CLINIC) },
        CLINIC,
      ),
    ).toBe(true);
    expect(
      isOrganizationQuery({ queryKey: orgQueryKeys.members(OTHER_CLINIC) }, CLINIC),
    ).toBe(false);
    expect(isOrganizationQuery({ queryKey: meContextQueryKey }, CLINIC)).toBe(false);
  });

  it('drops one clinic’s cache and nothing else', () => {
    queryClient.setQueryData(['app', 'patients', CLINIC, 'list'], ['patient']);
    queryClient.setQueryData(['app', 'patients', OTHER_CLINIC, 'list'], ['other']);
    queryClient.setQueryData(myOrganizationsQueryKey, []);

    removeOrganizationQueries(CLINIC);

    expect(queryClient.getQueryData(['app', 'patients', CLINIC, 'list'])).toBeUndefined();
    expect(queryClient.getQueryData(['app', 'patients', OTHER_CLINIC, 'list'])).toEqual([
      'other',
    ]);
    expect(queryClient.getQueryData(myOrganizationsQueryKey)).toEqual([]);
  });

  it('cancels one clinic’s reads in flight, keeping what they already had', async () => {
    const key = ['app', 'patients', CLINIC, 'list'];
    queryClient.setQueryData(key, ['cached']);
    let answer: (rows: string[]) => void = (_rows) => undefined;
    const read = queryClient.fetchQuery({
      queryKey: key,
      staleTime: 0,
      queryFn: () =>
        new Promise<string[]>((resolve) => {
          answer = resolve;
        }),
    });

    cancelOrganizationQueries(CLINIC);
    answer(['late answer']);

    await expect(read).resolves.toEqual(['cached']);
    expect(queryClient.getQueryData(key)).toEqual(['cached']);
  });

  it('cancels nothing without an organization', () => {
    expect(() => cancelOrganizationQueries(null)).not.toThrow();
  });
});

/** Bug 45: a lost permission emptied every open form, for its queries were all dropped. */
describe('rereadOrganizationQueries', () => {
  const PATIENT = ['app', 'patients', CLINIC, 'detail', 'pat_one'];
  const LIST = ['app', 'patients', CLINIC, 'list'];
  const read = vi.fn<() => Promise<string>>();
  let mayRead = true;
  let closers: (() => void)[] = [];

  /** A screen on `queryKey`, holding what it read under the old access. */
  function onScreen({ enabled = true, queryKey = PATIENT } = {}) {
    queryClient.setQueryData(queryKey, 'old');
    const observer = new QueryObserver(queryClient, {
      queryKey,
      queryFn: () => read(),
      staleTime: Infinity,
      enabled,
      retry: false,
    });
    const close = observer.subscribe(() => undefined);
    closers.push(close);
    return { observer, close, shown: () => observer.getCurrentResult() };
  }
  const reread = () => rereadOrganizationQueries(CLINIC, () => mayRead);
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    read.mockReset();
    mayRead = true;
    closers = [];
  });
  afterEach(() => {
    for (const close of closers) close();
    queryClient.clear();
    vi.useRealTimers();
  });

  it('drops what nobody shows at once, and reads what is on screen again in place', async () => {
    const { shown } = onScreen();
    queryClient.setQueryData(LIST, 'unseen');
    const answer = Promise.withResolvers<string>();
    read.mockReturnValue(answer.promise);

    reread();
    expect(queryClient.getQueryData(LIST)).toBeUndefined();
    await pass(1);
    expect(shown()).toMatchObject({ data: 'old', isFetching: true });
    answer.resolve('new');
    await pass(1);
    expect(shown().data).toBe('new');
    // Confirmed: the deadline takes nothing.
    await pass(20_000);
    expect(shown().data).toBe('new');
    expect(read).toHaveBeenCalledOnce();
  });

  it.each([
    ['refuses it', new HttpError('Forbidden', 403, '/x', 'GET')],
    ['fails', new HttpError('Server error', 500, '/x', 'GET')],
  ])(
    'takes the data away at once when the server %s, keeping the reason',
    async (_, error) => {
      const { shown } = onScreen();
      read.mockRejectedValue(error);
      reread();
      await pass(1);
      expect(shown()).toMatchObject({ data: undefined, isLoadingError: true, error });
    },
  );

  it('takes the data away after ten seconds without an answer, and still takes the answer', async () => {
    const { shown } = onScreen();
    read.mockReturnValueOnce(new Promise(() => undefined));
    const late = Promise.withResolvers<string>();
    read.mockReturnValueOnce(late.promise);
    reread();
    await pass(9_900);
    expect(shown().data).toBe('old');
    await pass(200);
    expect(shown()).toMatchObject({ data: undefined, isPending: true, isFetching: true });
    late.resolve('new');
    await pass(1);
    expect(shown().data).toBe('new');
  });

  it('never trusts an answer asked for under the old access', async () => {
    const { observer, shown } = onScreen();
    const before = Promise.withResolvers<string>();
    read.mockReturnValueOnce(before.promise);
    void observer.refetch();
    const after = Promise.withResolvers<string>();
    read.mockReturnValueOnce(after.promise);
    reread();
    await pass(1);
    before.resolve('asked before');
    await pass(1);
    expect(shown().data).toBe('old');
    after.reject(new HttpError('Forbidden', 403, '/x', 'GET'));
    await pass(1);
    expect(shown().data).toBeUndefined();
  });

  it('gives whoever waits for a read of its own the new answer', async () => {
    const before = Promise.withResolvers<string>();
    read.mockReturnValueOnce(before.promise).mockResolvedValueOnce('new');
    const waiting = queryClient.fetchQuery({ queryKey: LIST, queryFn: () => read() });
    reread();
    await pass(1);
    before.resolve('asked before');
    await expect(waiting).resolves.toBe('new');
  });

  it('a gate that closed: no request, and its data goes', async () => {
    const { observer, shown } = onScreen();
    reread();
    // React gives the screen the new permissions before the re-read goes out.
    observer.setOptions({ queryKey: PATIENT, queryFn: () => read(), enabled: false });
    await pass(1);
    expect(read).not.toHaveBeenCalled();
    expect(shown().data).toBeUndefined();
  });

  it('data a mutation writes confirms nothing', async () => {
    const { shown } = onScreen();
    read.mockReturnValue(new Promise(() => undefined));
    reread();
    await pass(1);
    queryClient.setQueryData(PATIENT, 'patched');
    await pass(10_000);
    expect(shown().data).toBeUndefined();
  });

  it('a second change during the re-read asks again, and gives the first no more time', async () => {
    const { shown } = onScreen();
    read.mockReturnValue(new Promise(() => undefined));
    reread();
    await pass(6_000);
    reread();
    await pass(1);
    expect(read).toHaveBeenCalledTimes(2);
    expect(shown().data).toBe('old');
    await pass(4_000);
    expect(shown().data).toBeUndefined();
  });

  it('a clinic switched away from is asked for nothing, and keeps nothing', async () => {
    const { close } = onScreen();
    mayRead = false;
    reread();
    await pass(1);
    expect(read).not.toHaveBeenCalled();
    close();
    await pass(1);
    expect(queryClient.getQueryData(PATIENT)).toBeUndefined();
  });

  it('leaves another clinic alone', async () => {
    const key = ['app', 'patients', OTHER_CLINIC, 'list'];
    const { shown } = onScreen({ queryKey: key });
    reread();
    await pass(10_000);
    expect(read).not.toHaveBeenCalled();
    expect(shown().data).toBe('old');
  });
});
