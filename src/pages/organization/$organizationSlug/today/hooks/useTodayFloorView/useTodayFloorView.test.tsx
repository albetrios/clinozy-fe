import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_TIME_ZONE, setAppTimeZone } from '@/shared/api/app/app-time-zone.ts';
import { fetchTodayEnquiries, fetchTodayFloor } from '@/shared/api/app/today-api.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';

import { seededFloor } from '../../__tests__/integration/today-fixtures.ts';
import { useTodayFloorView } from './useTodayFloorView.ts';

vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), undo: vi.fn() },
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));
vi.mock('@/shared/api/app/today-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchTodayFloor: vi.fn(),
  fetchTodayEnquiries: vi.fn(),
}));
/** Whether the member sees Leads — the Enquiries lane's read. */
const access = vi.hoisted(() => ({ leads: true, appointments: true }));
vi.mock('@/shared/hooks/useAppAccess/index.ts', () => ({
  useAppAccess: () => ({
    can: (section: string) =>
      section === 'leads'
        ? access.leads
        : section !== 'appointments' || access.appointments,
    canCode: () => false,
    isResolved: true,
  }),
}));

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  access.leads = true;
  access.appointments = true;
  const { rows, enquiries } = seededFloor();
  vi.mocked(fetchTodayFloor).mockResolvedValue(rows);
  vi.mocked(fetchTodayEnquiries).mockResolvedValue(enquiries);
});
afterEach(() => {
  client.clear();
});

describe('useTodayFloorView (KICKOFF §6.2 Route and data, States)', () => {
  it("reads the clinic's own today, and the new day's floor when the clinic zone changes", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 19:00 UTC: already the 4th in India (00:30), still the 3rd in Dubai (23:00).
    vi.setSystemTime(new Date('2026-10-03T19:00:00.000Z'));
    try {
      const { result } = renderHook(() => useTodayFloorView(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(vi.mocked(fetchTodayFloor).mock.calls.at(-1)?.[0]).toMatchObject({
        date: '2026-10-04',
      });
      act(() => {
        setAppTimeZone('Asia/Dubai');
      });
      await waitFor(() =>
        expect(vi.mocked(fetchTodayFloor).mock.calls.at(-1)?.[0]).toMatchObject({
          date: '2026-10-03',
        }),
      );
    } finally {
      act(() => {
        setAppTimeZone(APP_TIME_ZONE);
      });
      vi.useRealTimers();
    }
  });

  it('reads the floor into lanes and the pulse, loading until both reads land', async () => {
    const { result } = renderHook(() => useTodayFloorView(), { wrapper });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.pulse).toEqual({ inClinic: 7, waiting: 3, arriving: 2 });
    expect(result.current.readsFloor).toBe(true);
    expect(result.current.lanes.enquiries.map((card) => card.name)).toEqual([
      'Ishaan Verma',
      'Anaya Desai',
    ]);
  });

  it('reads no enquiries for a member who does not see Leads', async () => {
    access.leads = false;
    const { result } = renderHook(() => useTodayFloorView(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchTodayEnquiries).not.toHaveBeenCalled();
    expect(result.current.lanes.enquiries).toEqual([]);
    expect(result.current.pulse.waiting).toBe(3);
  });

  it('answers why the floor could not be read — no pulse, the enquiries kept — and reads it again', async () => {
    vi.mocked(fetchTodayFloor).mockRejectedValueOnce(new Error('connection dropped'));
    const { result } = renderHook(() => useTodayFloorView(), { wrapper });
    await waitFor(() =>
      expect(result.current.failures.floor?.message).toBe('Could not load data.'),
    );
    await waitFor(() => expect(result.current.lanes.enquiries).toHaveLength(2));
    expect(result.current.failures.enquiries).toBeNull();
    expect(result.current.pulse).toBeNull();
    expect(notify.error).not.toHaveBeenCalled();

    act(() => result.current.failures.floor?.onRetry?.());
    await waitFor(() => expect(result.current.pulse?.waiting).toBe(3));
    expect(result.current.failures.floor).toBeNull();
  });

  it('never reads the floor, nor counts it, for a member without appointment:read (D163)', async () => {
    access.appointments = false;
    const { result } = renderHook(() => useTodayFloorView(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchTodayFloor).not.toHaveBeenCalled();
    expect(result.current.readsFloor).toBe(false);
    expect(result.current.pulse).toBeNull();
    expect(result.current.failures.floor).toBeNull();
    // Marketing keeps the Enquiries lane.
    expect(result.current.lanes.enquiries.length).toBeGreaterThan(0);
    expect(result.current.lanes.waiting).toHaveLength(0);
  });

  it('answers why the enquiries could not be read, the floor kept', async () => {
    vi.mocked(fetchTodayEnquiries).mockRejectedValue(
      new HttpError('HTTP 403', 403, '/api/v1/app/leads', 'GET', {
        error: { reason: 'missing_permission' },
      }),
    );
    const { result } = renderHook(() => useTodayFloorView(), { wrapper });
    await waitFor(() =>
      expect(result.current.failures.enquiries).toEqual({
        message: 'This page isn’t open to your role',
      }),
    );
    expect(result.current.pulse?.waiting).toBe(3);
  });

  it('keeps the last copy when a later read fails, and toasts it once, with Retry', async () => {
    const { result } = renderHook(() => useTodayFloorView(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(fetchTodayFloor).mockRejectedValue(new Error('connection dropped'));
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(notify.error).toHaveBeenCalledTimes(1));
    expect(notify.error).toHaveBeenCalledWith(
      'Couldn’t load this list · connection dropped. Showing the last copy.',
      expect.objectContaining({ id: 'list-error:today-floor' }),
    );
    expect(result.current.pulse?.waiting).toBe(3);
    expect(result.current.failures.floor).toBeNull();
  });
});
