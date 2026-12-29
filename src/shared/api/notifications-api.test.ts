import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMock, postMock, patchMock, putMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  patchMock: vi.fn(),
  putMock: vi.fn(),
}));
vi.mock('@/core/http/fetch-client.ts', () => ({
  apiClient: { get: getMock, post: postMock, patch: patchMock, put: putMock },
}));

import {
  getNotificationPreferences,
  getUnreadCount,
  listLatestNotifications,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from './notifications-api.ts';

const NTF = `ntf_${'0'.repeat(20)}1`;
// clinozy-be wire since #964: canonical dotted `type`, `message`, `action_url`.
const WIRE = {
  id: NTF,
  type: 'membership.invite_accepted',
  title: 'T',
  message: 'B',
  data: null,
  action_url: null,
  action_label: null,
  is_read: false,
  read_at: null,
  created_at: '2026-06-23T09:00:00.000Z',
};

beforeEach(() => {
  getMock.mockReset();
  postMock.mockReset();
  patchMock.mockReset();
  putMock.mockReset();
});

describe('notifications-api', () => {
  it('lists and maps wire → domain', async () => {
    getMock.mockResolvedValue({ data: [WIRE] });
    const result = await listNotifications();
    expect(getMock).toHaveBeenCalledWith(
      expect.stringContaining('/notify/notifications'),
    );
    expect(result).toEqual([
      {
        id: NTF,
        category: 'member',
        title: 'T',
        body: 'B',
        isRead: false,
        href: null,
        actionLabel: null,
        createdAt: '2026-06-23T09:00:00.000Z',
      },
    ]);
  });

  it('buckets an unknown dotted type by prefix instead of dropping the row', async () => {
    // Forward-compat: a type clinozy-fe doesn't know yet must still reach the bell.
    getMock.mockResolvedValue({
      data: [{ ...WIRE, type: 'billing.refund_issued' }],
    });
    const [row] = await listNotifications();
    expect(row?.category).toBe('billing');
  });

  it('reads the unread-count envelope', async () => {
    getMock.mockResolvedValue({ data: { count: 5 } });
    await expect(getUnreadCount()).resolves.toBe(5);
  });

  it('marks one read via PATCH', async () => {
    patchMock.mockResolvedValue({ data: null });
    await markNotificationRead(NTF);
    expect(patchMock).toHaveBeenCalledWith(
      expect.stringContaining(`/notify/notifications/${NTF}/read`),
      {},
    );
  });

  it('marks all read via POST', async () => {
    postMock.mockResolvedValue({ data: null });
    await markAllNotificationsRead();
    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/notify/notifications/mark-all-read'),
      {},
    );
  });
});

describe('the newest notices', () => {
  it('reads one page, however long the inbox is', async () => {
    getMock.mockResolvedValue({
      data: [],
      meta: { pagination: { has_more: true, next: 'more' } },
    });
    await expect(listLatestNotifications({ mayRefresh: false })).resolves.toEqual([]);
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledWith(
      expect.stringMatching(/notifications\?limit=20$/),
      { neverRefresh: true },
    );
  });
});

describe('notification preferences', () => {
  it('reads a server that says what is saved and locked, and one that does not', async () => {
    const row = {
      notification_type: 'security.alert',
      channel: 'EMAIL',
      is_enabled: true,
    };
    getMock.mockResolvedValue({
      data: [{ ...row, is_saved: false, is_locked: true }, row],
    });
    await expect(getNotificationPreferences()).resolves.toEqual([
      { ...row, is_saved: false, is_locked: true },
      { ...row, is_saved: true, is_locked: false },
    ]);
  });

  it('replaces the saved choices and answers every preference', async () => {
    const choice = {
      notification_type: 'billing.payment_failed',
      channel: 'EMAIL' as const,
      is_enabled: false,
    };
    putMock.mockResolvedValue({
      data: [{ ...choice, is_saved: true, is_locked: false }],
    });
    await expect(updateNotificationPreferences([choice])).resolves.toEqual([
      { ...choice, is_saved: true, is_locked: false },
    ]);
    expect(putMock).toHaveBeenCalledWith(
      expect.stringContaining('/users/me/notification-preferences'),
      { preferences: [choice] },
    );
  });
});
