import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Notification } from '@/shared/api/notification-contracts.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  preferencesWith,
} from '@/tests/fixtures/notification-fixtures.ts';

import { useDesktopNotifications } from './useDesktopNotifications.ts';

const {
  permissionRef,
  prefsMock,
  latestMock,
  showMock,
  lookedAtRef,
  holdMock,
  claimMock,
} = vi.hoisted(() => ({
  permissionRef: { current: 'granted' },
  prefsMock: vi.fn(),
  latestMock: vi.fn(),
  showMock: vi.fn(),
  lookedAtRef: { current: false },
  holdMock: vi.fn(),
  claimMock: vi.fn(),
}));
vi.mock('@/shared/hooks/useDesktopPermission/index.ts', () => ({
  useDesktopPermission: () => permissionRef.current,
}));
vi.mock('@/shared/hooks/useNotifications/index.ts', () => ({
  useNotificationPreferences: prefsMock,
  useLatestNotifications: latestMock,
}));
vi.mock('@/shared/notifications/desktop.ts', () => ({
  showDesktopNotification: showMock,
}));
vi.mock('@/shared/notifications/looked-at-lock.ts', () => ({
  holdWhileLookedAt: holdMock,
  isClinicLookedAt: async () => lookedAtRef.current,
  claimNotice: claimMock,
}));

const MEMBER_ON_DESKTOP = preferencesWith(
  { is_enabled: true, is_saved: true },
  (row) => row.channel === 'WEB_PUSH' && row.notification_type.startsWith('membership.'),
);

const BILLING_ON_DESKTOP = preferencesWith(
  { is_enabled: true, is_saved: true },
  (row) => row.channel === 'WEB_PUSH' && row.notification_type.startsWith('billing.'),
);

/** A notice that came at this minute. */
function notice(
  id: string,
  minute: number,
  change: Partial<Notification> = {},
): Notification {
  return {
    id,
    category: 'member',
    title: `Notice ${id}`,
    body: 'Invitation accepted',
    isRead: false,
    href: null,
    actionLabel: null,
    createdAt: `2026-12-29T10:${String(minute).padStart(2, '0')}:00.000Z`,
    ...change,
  };
}

const OLD = notice('old', 1);

/** What the inbox answers from now on; every answer is a poll of its own, read after the mount. */
let poll = 0;
function inbox(items: Notification[]) {
  poll += 1;
  latestMock.mockReturnValue({ data: items, dataUpdatedAt: Date.now() + 10_000 + poll });
}

/** Mounts the watch and hands back one step: the next poll's answer. */
function watch(onOpen = vi.fn()) {
  const view = renderHook(() => useDesktopNotifications({ onOpen }));
  const next = async (items: Notification[]) => {
    inbox(items);
    await act(async () => view.rerender());
  };
  return { ...view, next, onOpen };
}

const shownIds = () => showMock.mock.calls.map(([message]) => message.tag);

beforeEach(() => {
  vi.resetAllMocks();
  poll = 0;
  permissionRef.current = 'granted';
  lookedAtRef.current = false;
  holdMock.mockReturnValue(() => undefined);
  claimMock.mockResolvedValue(true);
  prefsMock.mockReturnValue({ data: MEMBER_ON_DESKTOP });
  useOrganizationStore.setState({ organizationId: 'org_a' });
  inbox([OLD]);
});

describe('useDesktopNotifications', () => {
  it('shows one message for a new notice, and never an old one (bug 42)', async () => {
    const { next } = watch();
    expect(showMock).not.toHaveBeenCalled();
    const fresh = notice('new', 5);
    await next([fresh, OLD]);
    await next([fresh, OLD]);
    expect(showMock).toHaveBeenCalledExactlyOnceWith({
      title: 'Notice new',
      body: 'Invitation accepted',
      tag: 'new',
      onOpen: expect.any(Function),
    });
  });

  it('shows the first notice of an empty inbox, and several oldest first', async () => {
    inbox([]);
    const { next } = watch();
    await next([notice('second', 6), notice('first', 5)]);
    expect(shownIds()).toEqual(['first', 'second']);
  });

  it('keeps quiet about a read notice, and a kind without Desktop', async () => {
    const { next } = watch();
    await next([
      notice('read', 5, { isRead: true }),
      notice('bill', 6, { category: 'billing' }),
      OLD,
    ]);
    expect(showMock).not.toHaveBeenCalled();
  });

  it('keeps quiet while the person looks, then too: they have seen it', async () => {
    const { next } = watch();
    lookedAtRef.current = true;
    const seen = notice('seen', 5);
    await next([seen, OLD]);
    lookedAtRef.current = false;
    await next([seen, OLD]);
    expect(showMock).not.toHaveBeenCalled();
  });

  it('does not take an older notice that moves onto the page for a new one', async () => {
    const { next } = watch();
    await next([OLD, notice('older', 0)]);
    expect(showMock).not.toHaveBeenCalled();
  });

  it('leaves a notice another tab has claimed to that tab', async () => {
    claimMock.mockImplementation(async (id: string) => id !== 'theirs');
    const { next } = watch();
    await next([notice('mine', 6), notice('theirs', 5), OLD]);
    expect(shownIds()).toEqual(['mine']);
  });

  it('starts afresh on another clinic', async () => {
    const { next } = watch();
    useOrganizationStore.setState({ organizationId: 'org_b' });
    await next([notice('theirs', 9)]);
    expect(showMock).not.toHaveBeenCalled();
    await next([notice('fresh', 10), notice('theirs', 9)]);
    expect(shownIds()).toEqual(['fresh']);
  });

  it('measures "new" from its own first answer, not from one kept in the cache', async () => {
    latestMock.mockReturnValue({ data: [OLD], dataUpdatedAt: Date.now() - 60_000 });
    const { next } = watch();
    const between = notice('between', 4);
    await next([between, OLD]);
    expect(showMock).not.toHaveBeenCalled();
    await next([notice('after', 5), between, OLD]);
    expect(shownIds()).toEqual(['after']);
  });

  it('opens the notice through what the shell does now', async () => {
    const { next, onOpen } = watch();
    const fresh = notice('new', 5);
    await next([fresh, OLD]);
    showMock.mock.calls[0]?.[0].onOpen();
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(fresh);
  });

  it.each([
    ['this browser has not said yes', 'default', MEMBER_ON_DESKTOP],
    ['no kind has Desktop on', 'granted', DEFAULT_NOTIFICATION_PREFERENCES],
    [
      'the only kind has In-app off',
      'granted',
      preferencesWith(
        { is_enabled: false },
        (row) => row.channel === 'IN_APP',
        MEMBER_ON_DESKTOP,
      ),
    ],
  ])('polls for nothing when %s', (_why, permission, rows) => {
    permissionRef.current = permission;
    prefsMock.mockReturnValue({ data: rows });
    watch();
    expect(latestMock).toHaveBeenLastCalledWith({ enabled: false });
    expect(prefsMock).toHaveBeenLastCalledWith({ enabled: permission === 'granted' });
    expect(holdMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      'another clinic is opened',
      () => useOrganizationStore.setState({ organizationId: 'org_b' }),
    ],
    [
      'Desktop is turned off',
      () => prefsMock.mockReturnValue({ data: DEFAULT_NOTIFICATION_PREFERENCES }),
    ],
    [
      'its kind is turned off and another kind stays on',
      () => prefsMock.mockReturnValue({ data: BILLING_ON_DESKTOP }),
    ],
  ])('drops a message still being decided when %s', async (_reason, end) => {
    const claim = Promise.withResolvers<boolean>();
    claimMock.mockReturnValue(claim.promise);
    const { next, rerender } = watch();
    await next([notice('new', 5), OLD]);
    expect(claimMock).toHaveBeenCalledWith('new');

    await act(async () => {
      end();
      rerender();
    });
    await act(async () => claim.resolve(true));

    expect(showMock).not.toHaveBeenCalled();
  });
});
