import {
  type NotificationCategory,
  notificationCell,
  type NotificationChannel,
  type NotificationPreferenceRow,
} from '@/shared/api/notification-contracts.ts';
import type { DesktopPermission } from '@/shared/notifications/desktop.ts';

import { SETTINGS_KEYS } from '../settings.constants.ts';

/**
 * Category and channel rows carry translation KEYS, not English. The labels are
 * resolved at render, so switching locale re-renders them like everything else —
 * a module-level string would have stayed English forever (X-9).
 */
export const NOTIFICATION_CATEGORIES: {
  id: NotificationCategory;
  labelKey: string;
  descriptionKey: string;
}[] = [
  {
    id: 'system',
    labelKey: SETTINGS_KEYS.panels.notifications.categories.system,
    descriptionKey: SETTINGS_KEYS.panels.notifications.categories.systemDescription,
  },
  {
    id: 'member',
    labelKey: SETTINGS_KEYS.panels.notifications.categories.member,
    descriptionKey: SETTINGS_KEYS.panels.notifications.categories.memberDescription,
  },
  {
    id: 'billing',
    labelKey: SETTINGS_KEYS.panels.notifications.categories.billing,
    descriptionKey: SETTINGS_KEYS.panels.notifications.categories.billingDescription,
  },
  {
    id: 'security',
    labelKey: SETTINGS_KEYS.panels.notifications.categories.security,
    descriptionKey: SETTINGS_KEYS.panels.notifications.categories.securityDescription,
  },
];

/** The grid's columns; labels are keys, as above. */
export const NOTIFICATION_CHANNELS: { id: NotificationChannel; labelKey: string }[] = [
  { id: 'email', labelKey: SETTINGS_KEYS.panels.notifications.channels.email },
  { id: 'inApp', labelKey: SETTINGS_KEYS.panels.notifications.channels.inApp },
  { id: 'desktop', labelKey: SETTINGS_KEYS.panels.notifications.channels.desktop },
];

/** The key of one switch in the maps the panel keeps. */
export function prefKey(
  category: NotificationCategory,
  channel: NotificationChannel,
): string {
  return `${category}:${channel}`;
}

/** The local edits as the switches they moved, for the full-replace save. */
export function movedSwitches(overrides: Record<string, boolean>) {
  return Object.entries(overrides).map(([key, enabled]) => {
    const [category, channel] = key.split(':') as [
      NotificationCategory,
      NotificationChannel,
    ];
    return { category, channel, enabled };
  });
}

/** Kinds of notice that go out whatever anybody chooses: the account's and the service's own. */
const ALWAYS_SENT: ReadonlySet<NotificationCategory> = new Set(['system', 'security']);

/** Why a switch cannot be moved. */
export type SwitchHold = 'always' | 'clinic' | 'inApp' | 'unsupported';

/** What one switch shows, and why it cannot be moved (`null`: it can). */
export interface SwitchView {
  checked: boolean;
  hold: SwitchHold | null;
}

/**
 * What one switch shows: what really happens, with an edit still being saved on top.
 *
 * Desktop answers to two more things than the saved choice (bug 42): this browser's permission —
 * each browser has its own, so a choice made elsewhere is off here until this one says yes — and
 * In-app, since a desktop message is the bell's notice.
 */
function switchView({
  rows,
  overrides,
  permission,
  category,
  channel,
}: {
  rows: readonly NotificationPreferenceRow[];
  overrides: Record<string, boolean>;
  permission: DesktopPermission;
  category: NotificationCategory;
  channel: NotificationChannel;
}): SwitchView {
  const cell = notificationCell(rows, { category, channel });
  const isOn = overrides[prefKey(category, channel)] ?? cell.isEnabled;
  if (channel === 'desktop') {
    if (permission === 'unsupported') return { checked: false, hold: 'unsupported' };
    const inApp = switchView({
      rows,
      overrides,
      permission,
      category,
      channel: 'inApp',
    });
    if (!inApp.checked) return { checked: false, hold: 'inApp' };
    return {
      checked: isOn && permission === 'granted',
      hold: cell.isLocked ? 'clinic' : null,
    };
  }
  if (!cell.isLocked) return { checked: isOn, hold: null };
  const isAlwaysSent = cell.isEnabled && ALWAYS_SENT.has(category);
  return { checked: cell.isEnabled, hold: isAlwaysSent ? 'always' : 'clinic' };
}

/** Every switch of the grid, by {@link prefKey}. */
export function switchViews(
  state: Pick<Parameters<typeof switchView>[0], 'rows' | 'overrides' | 'permission'>,
): ReadonlyMap<string, SwitchView> {
  return new Map(
    NOTIFICATION_CATEGORIES.flatMap(({ id: category }) =>
      NOTIFICATION_CHANNELS.map(({ id: channel }): [string, SwitchView] => [
        prefKey(category, channel),
        switchView({ ...state, category, channel }),
      ]),
    ),
  );
}
