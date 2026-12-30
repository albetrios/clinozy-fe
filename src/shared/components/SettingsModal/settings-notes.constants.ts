import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';

/**
 * Settings copy that lives in `app` › `settingsNotes`, not in `settings`: the English settings
 * bundle ships in the first-paint chunk, and these lines only matter inside the Settings modal,
 * which loads `app` before it opens — the reasoning of `BILLING_PLAN_NS`.
 */
export const SETTINGS_NOTES_NS = I18N_NAMESPACES.app;

/** The reasons a form refuses, and why a notification switch is as it is. */
export const SETTINGS_NOTES_KEYS = {
  apiKeyNameTooLong: 'settingsNotes.apiKeyNameTooLong',
  webhookUrlInvalid: 'settingsNotes.webhookUrlInvalid',
  webhookUrlTooLong: 'settingsNotes.webhookUrlTooLong',
  webhookEventsRequired: 'settingsNotes.webhookEventsRequired',
  alwaysSent: 'settingsNotes.alwaysSent',
  setByClinic: 'settingsNotes.setByClinic',
  desktopNeedsInApp: 'settingsNotes.desktopNeedsInApp',
  desktopUnsupported: 'settingsNotes.desktopUnsupported',
  desktopOpenTab: 'settingsNotes.desktopOpenTab',
} as const;
