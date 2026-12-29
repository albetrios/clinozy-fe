import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePatientFileRecord } from './usePatientFileRecord.ts';

vi.mock('@/shared/notify/index.ts', () => ({ notify: { info: vi.fn() } }));

const CHECK_IN = 'chk_first0000000000000000';
const OTHER = 'chk_other0000000000000000';

const fetchRecord = vi.fn<(id: string) => Promise<{ id: string }>>();

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

const open = (id: string) =>
  renderHook(
    (props: { id: string }) =>
      usePatientFileRecord({
        id: props.id,
        queryKey: (key) => ['probe', key],
        fetchRecord,
        recordLabel: 'Check-in',
        onMissing: vi.fn(),
      }),
    { wrapper, initialProps: { id } },
  );

beforeEach(() => {
  fetchRecord.mockReset().mockImplementation(async (id) => ({ id }));
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
});
afterEach(() => client.clear());

describe('usePatientFileRecord', () => {
  it('is not unread while a record is on its way for the first time, nor once it is here', async () => {
    const { result } = open(CHECK_IN);
    expect(result.current).toMatchObject({ isPending: true, isUnread: false });
    await waitFor(() => expect(result.current.record).toEqual({ id: CHECK_IN }));
    expect(result.current.isUnread).toBe(false);
  });

  it('is unread from the failure until the record is here, the read again included', async () => {
    fetchRecord.mockRejectedValue(new Error('connection dropped'));
    const { result } = open(CHECK_IN);
    await waitFor(() => expect(result.current.failure).not.toBeNull());
    expect(result.current.isUnread).toBe(true);

    let answer: (record: { id: string }) => void = () => {};
    fetchRecord.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    act(() => result.current.failure?.onRetry?.());
    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(result.current).toMatchObject({ failure: null, isUnread: true });
    act(() => answer({ id: CHECK_IN }));
    await waitFor(() => expect(result.current.record).toEqual({ id: CHECK_IN }));
    expect(result.current.isUnread).toBe(false);
  });

  it('forgets the failure for another record', async () => {
    fetchRecord.mockRejectedValue(new Error('connection dropped'));
    const { result, rerender } = open(CHECK_IN);
    await waitFor(() => expect(result.current.isUnread).toBe(true));
    fetchRecord.mockImplementation(() => new Promise(() => undefined));
    rerender({ id: OTHER });
    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(result.current.isUnread).toBe(false);
  });
});
