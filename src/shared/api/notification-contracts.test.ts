import { describe, expect, it } from 'vitest';

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  preferencesWith,
} from '@/tests/fixtures/notification-fixtures.ts';

import {
  choicesAfter,
  desktopCategories,
  notificationCell,
  type NotificationPreferenceRow,
} from './notification-contracts.ts';

const BILLING = { category: 'billing', channel: 'email' } as const;

/** The defaults with one row changed. */
const withRow = (
  type: string,
  channel: NotificationPreferenceRow['channel'],
  change: Partial<NotificationPreferenceRow>,
  rows?: readonly NotificationPreferenceRow[],
) =>
  preferencesWith(
    change,
    (row) => row.notification_type === type && row.channel === channel,
    rows,
  );

describe('notificationCell', () => {
  it('is on while any of the kind goes out', () => {
    const one = withRow('billing.payment_failed', 'EMAIL', { is_enabled: false });
    expect(notificationCell(one, BILLING)).toEqual({ isEnabled: true, isLocked: false });
  });

  it('counts a newer type the server put in the kind', () => {
    const refund: NotificationPreferenceRow = {
      notification_type: 'billing.refund_issued',
      channel: 'EMAIL',
      is_enabled: true,
      is_saved: false,
      is_locked: true,
    };
    const off = preferencesWith({ is_enabled: false }, () => true);
    expect(notificationCell([...off, refund], BILLING)).toEqual({
      isEnabled: true,
      isLocked: true,
    });
  });

  it('is at its default where the server says nothing', () => {
    expect(notificationCell([], BILLING).isEnabled).toBe(true);
    expect(notificationCell([], { ...BILLING, channel: 'desktop' }).isEnabled).toBe(
      false,
    );
  });
});

describe('desktopCategories', () => {
  it('needs Desktop on and the notice in the bell', () => {
    const chosen = withRow(
      'security.alert',
      'WEB_PUSH',
      { is_enabled: true },
      preferencesWith(
        { is_enabled: true },
        (row) =>
          row.channel === 'WEB_PUSH' &&
          /^(?:membership|lead)\./.test(row.notification_type),
      ),
    );
    expect(desktopCategories(chosen)).toEqual(['member', 'security']);
    const noBell = preferencesWith(
      { is_enabled: false },
      (row) =>
        row.channel === 'IN_APP' && /^(?:membership|lead)\./.test(row.notification_type),
      chosen,
    );
    expect(desktopCategories(noBell)).toEqual(['security']);
    expect(desktopCategories(DEFAULT_NOTIFICATION_PREFERENCES)).toEqual([]);
  });
});

describe('choicesAfter', () => {
  it('sends every type of the moved kind, and no default', () => {
    const choices = choicesAfter(DEFAULT_NOTIFICATION_PREFERENCES, [
      { ...BILLING, enabled: false },
    ]);
    expect(choices.map((choice) => choice.notification_type).sort()).toEqual([
      'billing.payment_failed',
      'billing.payment_succeeded',
      'billing.usage_threshold',
      'subscription.updated',
    ]);
    // Only what the strict body takes.
    expect(Object.keys(choices[0] ?? {})).toEqual([
      'notification_type',
      'channel',
      'is_enabled',
    ]);
  });

  it('never sends the state of a locked row as the person’s choice', () => {
    // Muted by the clinic: it reads off, whatever the person saved.
    const muted = withRow('billing.payment_failed', 'EMAIL', {
      is_enabled: false,
      is_saved: true,
      is_locked: true,
    });
    expect(
      choicesAfter(muted, [{ category: 'security', channel: 'desktop', enabled: true }]),
    ).toEqual([
      { notification_type: 'security.alert', channel: 'WEB_PUSH', is_enabled: true },
    ]);
  });

  it('replaces the saved choice of the switch that moved', () => {
    const saved = withRow('security.alert', 'WEB_PUSH', {
      is_enabled: true,
      is_saved: true,
    });
    expect(
      choicesAfter(saved, [{ category: 'security', channel: 'desktop', enabled: false }]),
    ).toEqual([
      { notification_type: 'security.alert', channel: 'WEB_PUSH', is_enabled: false },
    ]);
  });
});
