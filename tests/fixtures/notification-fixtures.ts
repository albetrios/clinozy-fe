import type {
  Notification,
  NotificationPreferenceRow,
} from '@/shared/api/notification-contracts.ts';

/** clinozy-be's `NOTIFICATION_TYPES`, in its order. */
const TYPES = [
  'system.welcome',
  'system.maintenance',
  'security.alert',
  'billing.usage_threshold',
  'billing.payment_succeeded',
  'billing.payment_failed',
  'membership.invite_accepted',
  'membership.invite_declined',
  'lead.assigned',
  'subscription.updated',
  'webhook.delivery_failed',
];

/**
 * What clinozy-be answers for a person who never chose anything: email and in-app are sent, SMS and
 * desktop are not, and neither SMS nor the account's own messages can be changed.
 */
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferenceRow[] =
  TYPES.flatMap((type) =>
    (['EMAIL', 'SMS', 'WEB_PUSH', 'IN_APP'] as const).map((channel) => {
      const isSent = channel === 'EMAIL' || channel === 'IN_APP';
      return {
        notification_type: type,
        channel,
        is_enabled: isSent,
        is_saved: false,
        is_locked:
          channel === 'SMS' ||
          (isSent && (type === 'security.alert' || type.startsWith('system.'))),
      };
    }),
  );

/** The defaults with some rows changed: every row the test matches takes the change. */
export function preferencesWith(
  change: Partial<NotificationPreferenceRow>,
  matches: (row: NotificationPreferenceRow) => boolean,
  rows: readonly NotificationPreferenceRow[] = DEFAULT_NOTIFICATION_PREFERENCES,
): NotificationPreferenceRow[] {
  return rows.map((row) => (matches(row) ? { ...row, ...change } : row));
}

/** Optional sample inbox rows for notification UI tests. */
export const SAMPLE_NOTIFICATIONS: Notification[] = [
  {
    id: 'ntf_000000000000000000001',
    category: 'member',
    title: 'New member joined',
    body: 'Ada Byron accepted your invitation.',
    isRead: false,
    href: '#settings/organization/members',
    actionLabel: 'View members',
    createdAt: '2026-06-23T09:00:00.000Z',
  },
];
