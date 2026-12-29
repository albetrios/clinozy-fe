import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { notificationQueryKeys } from '@/shared/api/notification-query-keys.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import {
  NOTIFICATION_PREFERENCES_TOAST_ID,
  useLatestNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationPreferences,
  useNotifications,
  useUnreadCount,
  useUpdateNotificationPreferences,
} from './useNotifications.ts';

const { listMock, countMock, markReadMock, markAllMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  countMock: vi.fn(),
  markReadMock: vi.fn(),
  markAllMock: vi.fn(),
}));
vi.mock('@/shared/api/notifications-api.ts', () => ({
  listNotifications: listMock,
  listLatestNotifications: latestMock,
  getNotificationPreferences: prefsMock,
  getUnreadCount: countMock,
  markNotificationRead: markReadMock,
  markAllNotificationsRead: markAllMock,
  updateNotificationPreferences: updatePrefsMock,
}));
const { updatePrefsMock, successMock, latestMock, prefsMock } = vi.hoisted(() => ({
  latestMock: vi.fn(),
  prefsMock: vi.fn(),
  updatePrefsMock: vi.fn(),
  successMock: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { error: vi.fn(), success: successMock },
}));

const { lookedAt } = vi.hoisted(() => ({ lookedAt: { value: true } }));
vi.mock('@/shared/notifications/desktop.ts', () => ({
  isTabLookedAt: () => lookedAt.value,
}));

const ITEM = {
  id: 'ntf_a',
  category: 'system',
  title: 'T',
  body: 'B',
  isRead: false,
  href: null,
  createdAt: '2026-06-23T00:00:00.000Z',
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** A resolved org scope — what every real caller of these hooks has. */
const ORG_ID = 'org_acme0000000000000000';

beforeEach(() => {
  vi.resetAllMocks();
  lookedAt.value = true;
  useOrganizationStore.getState().clearOrganization();
  // The polls are gated on a resolved org scope (SHELL-10), so a test that
  // wants them to run has to say which org it is running against.
  useOrganizationStore.setState({ organizationId: ORG_ID });
  listMock.mockResolvedValue([ITEM]);
  countMock.mockResolvedValue(3);
  markReadMock.mockResolvedValue(undefined);
  markAllMock.mockResolvedValue(undefined);
});

describe('useNotifications', () => {
  it('loads the inbox list', async () => {
    const { result } = renderHook(() => useNotifications({ isInboxOpen: true }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([ITEM]);
  });

  it('loads the unread count', async () => {
    const { result } = renderHook(() => useUnreadCount(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(3);
  });

  it('marks one notification read', async () => {
    const { result } = renderHook(() => useMarkNotificationRead(), { wrapper });
    result.current.mutate('ntf_a');
    await waitFor(() => expect(markReadMock).toHaveBeenCalledWith('ntf_a'));
  });

  it('marks all notifications read', async () => {
    const { result } = renderHook(() => useMarkAllNotificationsRead(), { wrapper });
    result.current.mutate();
    await waitFor(() => expect(markAllMock).toHaveBeenCalledTimes(1));
  });

  it('keys the inbox by active org so a switch never reuses the prior org cache', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const shared = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    // Org A was visited earlier — its inbox sits in the cache.
    client.setQueryData(notificationQueryKeys.list('org_a'), [
      { ...ITEM, id: 'ntf_org_a' },
    ]);

    // Active org is now B. The hook must read org B's key, fetch B's own rows,
    // and never surface org A's cached notifications.
    useOrganizationStore.setState({ organizationId: 'org_b' });
    listMock.mockResolvedValue([{ ...ITEM, id: 'ntf_org_b' }]);
    const { result } = renderHook(() => useNotifications({ isInboxOpen: true }), {
      wrapper: shared,
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([{ ...ITEM, id: 'ntf_org_b' }]);
    // Org A's entry stays its own distinct cache key — untouched, never shown in B.
    expect(client.getQueryData(notificationQueryKeys.list('org_a'))).toEqual([
      { ...ITEM, id: 'ntf_org_a' },
    ]);
  });

  // SET-2: the grid saves on every flick, so four flicks fired four toasts and
  // stacked them. A stable id makes sonner replace the previous one instead.
  it('saves preferences under one stable toast id', async () => {
    updatePrefsMock.mockResolvedValue([]);
    const client = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUpdateNotificationPreferences(), { wrapper });

    await result.current.mutateAsync([]);
    await result.current.mutateAsync([]);
    await result.current.mutateAsync([]);
    await result.current.mutateAsync([]);

    expect(successMock).toHaveBeenCalledTimes(4);
    for (const call of successMock.mock.calls) {
      expect(call[1]).toEqual({ id: NOTIFICATION_PREFERENCES_TOAST_ID });
    }
  });
});

describe('what a desktop message is made from (bug 42)', () => {
  it('keeps reading the newest notices while the tab is in the background', async () => {
    vi.useFakeTimers();
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    try {
      latestMock.mockResolvedValue([]);
      renderHook(() => useLatestNotifications({ enabled: true }), { wrapper });
      await vi.advanceTimersByTimeAsync(0);
      expect(latestMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(latestMock).toHaveBeenCalledTimes(3);
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('stops on a 401 until the person looks, and only then may refresh (two clinics, two tabs)', async () => {
    vi.useFakeTimers();
    try {
      lookedAt.value = false;
      latestMock.mockRejectedValue(new HttpError('No', 401, '/x', 'GET', null));
      renderHook(() => useLatestNotifications({ enabled: true }), { wrapper });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(latestMock).toHaveBeenCalledExactlyOnceWith({ mayRefresh: false });

      // Focus of some other kind: not looked at yet.
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
      expect(latestMock).toHaveBeenCalledTimes(1);

      latestMock.mockResolvedValue([]);
      lookedAt.value = true;
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
      expect(latestMock).toHaveBeenLastCalledWith({ mayRefresh: true });
      lookedAt.value = false;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(latestMock).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps asking after any other failure', async () => {
    vi.useFakeTimers();
    try {
      latestMock.mockRejectedValue(new HttpError('No', 503, '/x', 'GET', null));
      renderHook(() => useLatestNotifications({ enabled: true }), { wrapper });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(latestMock.mock.calls.length).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks for nothing until it is wanted', async () => {
    renderHook(() => useLatestNotifications({ enabled: false }), { wrapper });
    renderHook(() => useNotificationPreferences({ enabled: false }), { wrapper });
    await Promise.resolve();
    expect(latestMock).not.toHaveBeenCalled();
    expect(prefsMock).not.toHaveBeenCalled();
  });
});

describe('saved preferences', () => {
  it('are at once what this clinic shows, and asked again for another', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const saved = [{ notification_type: 'security.alert' }];
    updatePrefsMock.mockResolvedValue(saved);
    const other = notificationQueryKeys.preferences('org_other');
    client.setQueryData(other, []);
    const { result } = renderHook(() => useUpdateNotificationPreferences(), { wrapper });
    await result.current.mutateAsync([]);
    expect(client.getQueryData(notificationQueryKeys.preferences(ORG_ID))).toEqual(saved);
    await waitFor(() => expect(client.getQueryState(other)?.isInvalidated).toBe(true));
  });
});

describe('a preferences read that is out while a choice is saved', () => {
  const OLD = [{ notification_type: 'security.alert', is_enabled: false }];
  const SAVED = [{ notification_type: 'security.alert', is_enabled: true }];
  const key = notificationQueryKeys.preferences(ORG_ID);

  /** The panel's two hooks over a cache that holds the rows from before. */
  function openPanel() {
    const client = new QueryClient({
      // Fresh as in the app: only the reads a test starts are out.
      defaultOptions: {
        queries: { retry: false, staleTime: 60_000 },
        mutations: { retry: false },
      },
    });
    client.setQueryData(key, OLD);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => ({
        read: useNotificationPreferences(),
        save: useUpdateNotificationPreferences(),
      }),
      { wrapper },
    );
    return { client, result };
  }

  /** A read whose answer — the rows from before the save — comes when the test says. */
  function slowRead() {
    let answer: () => void = () => undefined;
    prefsMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(OLD);
        }),
    );
    return () => answer();
  }

  it('started before the save, never lands on what was saved', async () => {
    const answer = slowRead();
    const { client, result } = openPanel();
    void result.current.read.refetch();
    await waitFor(() => expect(prefsMock).toHaveBeenCalledTimes(1));
    updatePrefsMock.mockResolvedValue(SAVED);
    await act(() => result.current.save.mutateAsync([]));
    await act(async () => answer());
    expect(client.getQueryData(key)).toEqual(SAVED);
  });

  it('started while the save was out, does not either', async () => {
    const answer = slowRead();
    const { client, result } = openPanel();
    updatePrefsMock.mockImplementation(async () => {
      void result.current.read.refetch();
      return SAVED;
    });
    await act(() => result.current.save.mutateAsync([]));
    await act(async () => answer());
    expect(client.getQueryData(key)).toEqual(SAVED);
  });

  it('is asked again when the save fails', async () => {
    slowRead();
    const { client, result } = openPanel();
    void result.current.read.refetch();
    await waitFor(() => expect(prefsMock).toHaveBeenCalledTimes(1));
    const NOW = [{ notification_type: 'security.alert', is_enabled: true }];
    prefsMock.mockResolvedValue(NOW);
    updatePrefsMock.mockRejectedValue(new Error('boom'));
    await act(() => result.current.save.mutateAsync([]).catch(() => undefined));
    await waitFor(() => expect(client.getQueryData(key)).toEqual(NOW));
  });

  it('keeps the answer with the clinic it was asked in', async () => {
    const { client, result } = openPanel();
    updatePrefsMock.mockImplementation(async () => {
      act(() => useOrganizationStore.setState({ organizationId: 'org_other' }));
      return SAVED;
    });
    prefsMock.mockResolvedValue(OLD);
    await act(() => result.current.save.mutateAsync([]));
    expect(client.getQueryData(key)).toEqual(SAVED);
    await waitFor(() =>
      expect(client.getQueryData(notificationQueryKeys.preferences('org_other'))).toEqual(
        OLD,
      ),
    );
  });
});

describe('SHELL-10 — the polls wait for an org scope', () => {
  /**
   * Both hooks poll every 30 s. Before the session context resolves, and while
   * an org switch is in flight, `organizationId` is null — and a request in
   * that window can only come back `Forbidden`, once per interval, forever.
   * `useMembers` already carried this gate; these two did not.
   */
  beforeEach(() => {
    useOrganizationStore.setState({ organizationId: null });
  });

  it('does not fetch the inbox without a resolved org', async () => {
    const { result } = renderHook(() => useNotifications({ isInboxOpen: true }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(listMock).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe('idle');
  });

  it('does not fetch the unread count without a resolved org', async () => {
    const { result } = renderHook(() => useUnreadCount(), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(countMock).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe('idle');
  });

  it('starts fetching as soon as the org scope resolves', async () => {
    const { result, rerender } = renderHook(
      () => useNotifications({ isInboxOpen: true }),
      { wrapper },
    );
    expect(listMock).not.toHaveBeenCalled();

    useOrganizationStore.setState({ organizationId: ORG_ID });
    rerender();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listMock).toHaveBeenCalled();
  });
});

/**
 * The inbox renders only inside the bell popover, but the hook sits at the top
 * of a component the app shell mounts on every authenticated page. Before this
 * gate, a closed bell fetched a full inbox every 30s that nothing displayed.
 */
describe('inbox poll is gated on the popover being open', () => {
  beforeEach(() => {
    useOrganizationStore.setState({ organizationId: ORG_ID });
  });

  it('does not fetch the inbox while the popover is closed', async () => {
    const { result } = renderHook(() => useNotifications({ isInboxOpen: false }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(listMock).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe('idle');
  });

  it('fetches the inbox as soon as the popover opens', async () => {
    let open = false;
    const { result, rerender } = renderHook(
      () => useNotifications({ isInboxOpen: open }),
      { wrapper },
    );
    expect(listMock).not.toHaveBeenCalled();

    open = true;
    rerender();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  // The badge is the whole point of a notification bell — it has to stay live
  // whether or not anyone has opened the popover, so it keeps the org gate only.
  it('keeps polling the unread count while the popover is closed', async () => {
    const { result } = renderHook(
      () => ({
        inbox: useNotifications({ isInboxOpen: false }),
        badge: useUnreadCount(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.badge.isSuccess).toBe(true));
    expect(countMock).toHaveBeenCalled();
    expect(listMock).not.toHaveBeenCalled();
  });
});
