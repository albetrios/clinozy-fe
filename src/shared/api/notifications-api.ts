import { z } from 'zod';

import { API_BASE_PATH } from '@/core/config/constants.ts';
import { apiClient } from '@/core/http/fetch-client.ts';
import { parseListTolerant } from '@/lib/parse-list-tolerant.ts';

import { fetchAllPages } from './fetch-all-pages.ts';
import {
  type Notification,
  type NotificationChoice,
  type NotificationPreferenceRow,
  notificationPreferenceWireSchema,
  notificationWireSchema,
  toNotification,
  unreadCountWireSchema,
} from './notification-contracts.ts';

const NOTIF_API = `${API_BASE_PATH}/notify/notifications`;
const PREFS_API = `${API_BASE_PATH}/users/me/notification-preferences`;

export async function listNotifications(): Promise<Notification[]> {
  return (await fetchAllPages(NOTIF_API, notificationWireSchema, 'notifications')).map(
    toNotification,
  );
}

/** How many of the newest notices one look at the inbox reads for desktop messages. */
const LATEST_LIMIT = 20;

/**
 * The newest notices only — one page, for a poll that runs while the tab is in the background.
 * `mayRefresh`: whether a 401 may refresh the session, which only a tab in use should do.
 */
export async function listLatestNotifications({
  mayRefresh,
}: {
  mayRefresh: boolean;
}): Promise<Notification[]> {
  const res = await apiClient.get<unknown>(`${NOTIF_API}?limit=${LATEST_LIMIT}`, {
    neverRefresh: !mayRefresh,
  });
  return parseListTolerant(notificationWireSchema, res.data, 'notifications').map(
    toNotification,
  );
}

export async function getUnreadCount(): Promise<number> {
  const res = await apiClient.get<unknown>(`${NOTIF_API}/unread-count`);
  return unreadCountWireSchema.parse(res.data).count;
}

export async function markNotificationRead(id: string): Promise<void> {
  await apiClient.patch<unknown>(`${NOTIF_API}/${id}/read`, {});
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiClient.post<unknown>(`${NOTIF_API}/mark-all-read`, {});
}

export async function getNotificationPreferences(): Promise<NotificationPreferenceRow[]> {
  const res = await apiClient.get<unknown>(PREFS_API);
  return z.array(notificationPreferenceWireSchema).parse(res.data);
}

/** Replaces the saved choices with these and answers every preference as it now stands. */
export async function updateNotificationPreferences(
  choices: readonly NotificationChoice[],
): Promise<NotificationPreferenceRow[]> {
  const res = await apiClient.put<unknown>(PREFS_API, { preferences: choices });
  return z.array(notificationPreferenceWireSchema).parse(res.data);
}
