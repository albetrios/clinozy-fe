import { z } from 'zod';

import { isoDateString, publicId } from '@/core/types/wire.ts';

/**
 * Notification domain contracts (clinozy-be `/notify/notifications` +
 * `/users/me/notification-preferences`).
 *
 * clinozy-be keys everything by a **canonical dotted `type`** (e.g.
 * `billing.payment_failed` — enum-validated at the edge since #964). The UI
 * models a coarser 4-**category** view (bell glyph + the preferences grid), so
 * this module owns the two-way mapping: wire `type` → UI `category` on read,
 * category → its member types on preference writes.
 */
/** @public Shared with tests/fixtures/notification-fixtures.ts outside Knip's source project. */
export const notificationCategorySchema = z.enum([
  'system',
  'member',
  'billing',
  'security',
]);
/** UI category a notification is grouped and styled under. */
export type NotificationCategory = z.infer<typeof notificationCategorySchema>;

/**
 * Canonical clinozy-be notification types per UI category — mirror of clinozy-be's
 * `NOTIFICATION_TYPES` (`shared/constants/notification.constants.ts`), grouped.
 * A preference toggle for a category fans out to ALL its types; keep in sync
 * when clinozy-be grows the vocabulary.
 */
const NOTIFICATION_TYPES_BY_CATEGORY: Record<NotificationCategory, readonly string[]> = {
  system: ['system.welcome', 'system.maintenance', 'webhook.delivery_failed'],
  member: ['membership.invite_accepted', 'membership.invite_declined', 'lead.assigned'],
  billing: [
    'billing.usage_threshold',
    'billing.payment_succeeded',
    'billing.payment_failed',
    'subscription.updated',
  ],
  security: ['security.alert'],
};

/**
 * UI category for a canonical dotted type. Exact table match first, then a
 * prefix fallback so a NEW backend type (e.g. `billing.refund_issued`) lands in
 * a sensible bucket instead of vanishing from the bell.
 */
function categoryForNotificationType(type: string): NotificationCategory {
  for (const [category, types] of Object.entries(NOTIFICATION_TYPES_BY_CATEGORY)) {
    if (types.includes(type)) return category as NotificationCategory;
  }
  const prefix = type.split('.')[0];
  if (prefix === 'security') return 'security';
  if (prefix === 'billing' || prefix === 'subscription') return 'billing';
  if (prefix === 'membership' || prefix === 'member' || prefix === 'lead')
    return 'member';
  return 'system';
}

/** Domain shape consumed by the UI. */
export type Notification = {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  isRead: boolean;
  href: string | null;
  actionLabel: string | null;
  createdAt: string;
};

/**
 * clinozy-be wire shape (snake_case). `type` is the canonical dotted vocabulary;
 * `message`/`action_url`/`action_label` are the body/link fields.
 */
export const notificationWireSchema = z.object({
  id: publicId('ntf'),
  type: z.string(),
  title: z.string(),
  message: z.string(),
  data: z.unknown().optional(),
  action_url: z.string().nullable().optional(),
  action_label: z.string().nullable().optional(),
  is_read: z.boolean(),
  read_at: isoDateString.nullable().optional(),
  created_at: isoDateString,
});
/** One notification as clinozy-be sends it, before mapping to the UI shape. */
export type NotificationWire = z.infer<typeof notificationWireSchema>;

/** Map a wire notification to the UI domain shape. */
export function toNotification(wire: NotificationWire): Notification {
  return {
    id: wire.id,
    category: categoryForNotificationType(wire.type),
    title: wire.title,
    body: wire.message,
    isRead: wire.is_read,
    href: wire.action_url ?? null,
    actionLabel: wire.action_label ?? null,
    createdAt: wire.created_at,
  };
}

/** Unread-count envelope (`GET /notify/notifications/unread-count` → `{ count }`). */
export const unreadCountWireSchema = z.object({
  count: z.number().int().nonnegative(),
});

/** Delivery channels the UI models. "desktop" is `WEB_PUSH` on clinozy-be. */
export type NotificationChannel = 'email' | 'inApp' | 'desktop';

/**
 * Wire form of `GET` / `PUT /users/me/notification-preferences`: every type on every channel.
 *
 * `is_enabled` is what happens in the open clinic, not only what the person saved: their choice,
 * else the clinic's rule, else the default. `is_saved` says the row is their own choice;
 * `is_locked` that a choice cannot change it (always sent, or forced or muted by the clinic). A
 * server that does not send the last two answers only saved choices, so that is what they default
 * to.
 */
export const notificationPreferenceWireSchema = z.object({
  notification_type: z.string(),
  channel: z.enum(['EMAIL', 'SMS', 'WEB_PUSH', 'IN_APP']),
  is_enabled: z.boolean(),
  is_saved: z.boolean().default(true),
  is_locked: z.boolean().default(false),
});
/** One preference as clinozy-be answers it: a type, a channel and what happens there. */
export type NotificationPreferenceRow = z.output<typeof notificationPreferenceWireSchema>;

/** One saved choice, as the full-replace `PUT` takes it. */
export type NotificationChoice = Pick<
  NotificationPreferenceRow,
  'notification_type' | 'channel' | 'is_enabled'
>;

/** UI channel → clinozy-be channel. SMS has no UI equivalent: nothing sends it. */
const CHANNEL_TO_WIRE: Record<NotificationChannel, NotificationPreferenceRow['channel']> =
  { email: 'EMAIL', inApp: 'IN_APP', desktop: 'WEB_PUSH' };

/** One switch of the grid: what happens, and whether the person can change it. */
export interface NotificationCell {
  isEnabled: boolean;
  isLocked: boolean;
}

/** One category on one channel. */
export interface NotificationCellKey {
  category: NotificationCategory;
  channel: NotificationChannel;
}

/**
 * The rows behind one switch: the category's own types, and any newer type the server put in it.
 * A type the server said nothing about is at its default — email and in-app are sent.
 */
function rowsOfCell(
  rows: readonly NotificationPreferenceRow[],
  { category, channel }: NotificationCellKey,
): NotificationPreferenceRow[] {
  const wireChannel = CHANNEL_TO_WIRE[channel];
  const byType = new Map<string, NotificationPreferenceRow>(
    NOTIFICATION_TYPES_BY_CATEGORY[category].map((type) => [
      type,
      {
        notification_type: type,
        channel: wireChannel,
        is_enabled: channel !== 'desktop',
        is_saved: false,
        is_locked: false,
      },
    ]),
  );
  for (const row of rows) {
    if (row.channel !== wireChannel) continue;
    if (categoryForNotificationType(row.notification_type) !== category) continue;
    byType.set(row.notification_type, row);
  }
  return [...byType.values()];
}

/**
 * What one switch of the category × channel grid shows. On when any of the category's types goes
 * out. Locked when one of them goes out whatever the person chooses — "off" would then be untrue —
 * or when no type is left to choose.
 */
export function notificationCell(
  rows: readonly NotificationPreferenceRow[],
  key: NotificationCellKey,
): NotificationCell {
  const own = rowsOfCell(rows, key);
  return {
    isEnabled: own.some((row) => row.is_enabled),
    isLocked:
      own.some((row) => row.is_locked && row.is_enabled) ||
      own.every((row) => row.is_locked),
  };
}

/** The categories whose new notices show a desktop message: Desktop on, and the bell gets them. */
export function desktopCategories(
  rows: readonly NotificationPreferenceRow[],
): NotificationCategory[] {
  return notificationCategorySchema.options.filter(
    (category) =>
      notificationCell(rows, { category, channel: 'desktop' }).isEnabled &&
      notificationCell(rows, { category, channel: 'inApp' }).isEnabled,
  );
}

/**
 * The whole set of choices to save after some switches moved: what was saved before, and every free
 * type of the moved switches. A default nobody touched is left out, so it stays a default and a
 * later rule of the clinic still counts. A locked row is left out too: its `is_enabled` is what the
 * clinic or the service decides, not what the person chose, and must not be saved as their choice —
 * clinozy-be keeps the choice it holds.
 */
export function choicesAfter(
  rows: readonly NotificationPreferenceRow[],
  moved: readonly (NotificationCellKey & { enabled: boolean })[],
): NotificationChoice[] {
  const choices = new Map<string, NotificationChoice>();
  const put = ({ notification_type, channel, is_enabled }: NotificationChoice) =>
    choices.set(`${notification_type} ${channel}`, {
      notification_type,
      channel,
      is_enabled,
    });
  for (const row of rows) if (row.is_saved && !row.is_locked) put(row);
  for (const { enabled, ...key } of moved) {
    for (const row of rowsOfCell(rows, key)) {
      if (!row.is_locked) put({ ...row, is_enabled: enabled });
    }
  }
  return [...choices.values()];
}
