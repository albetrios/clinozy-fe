import { useTranslation } from 'react-i18next';

import { SETTINGS_NS } from '../settings.constants.ts';
import { SETTINGS_NOTES_KEYS, SETTINGS_NOTES_NS } from '../settings-notes.constants.ts';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  prefKey,
  type SwitchHold,
  type SwitchView,
} from './notification-switches.ts';

/** Each reason's line under the grid; `{{list}}` names the switches it holds. */
const HOLD_NOTES: { hold: SwitchHold; noteKey: string }[] = [
  { hold: 'always', noteKey: SETTINGS_NOTES_KEYS.alwaysSent },
  { hold: 'clinic', noteKey: SETTINGS_NOTES_KEYS.setByClinic },
  { hold: 'inApp', noteKey: SETTINGS_NOTES_KEYS.desktopNeedsInApp },
  { hold: 'unsupported', noteKey: SETTINGS_NOTES_KEYS.desktopUnsupported },
];

/**
 * Why some switches cannot be moved, a line per reason that applies, naming them — on the page, not
 * in a tooltip a phone never shows. Each line is the description of its switches. Then how Desktop
 * works, where it can.
 */
export function NotificationSwitchNotes({
  id,
  views,
}: {
  id: string;
  views: ReadonlyMap<string, SwitchView>;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const { t: tNotes } = useTranslation(SETTINGS_NOTES_NS);

  const heldNames = (hold: SwitchHold): string[] =>
    NOTIFICATION_CATEGORIES.flatMap(({ id: category, labelKey }) => {
      const held = NOTIFICATION_CHANNELS.filter(
        ({ id: channel }) => views.get(prefKey(category, channel))?.hold === hold,
      );
      if (held.length === 0) return [];
      // Only the clinic's rules can hold any one channel, so only they name the channel. What is
      // always sent holds Email and In-app, and the last two reasons say "Desktop" themselves.
      if (hold !== 'clinic') return [t(labelKey)];
      return held.map((channel) => `${t(labelKey)} (${t(channel.labelKey)})`);
    });

  const notes = HOLD_NOTES.flatMap(({ hold, noteKey }) => {
    const names = heldNames(hold);
    return names.length > 0
      ? [{ hold, text: tNotes(noteKey, { list: names.join(' · ') }) }]
      : [];
  });
  const isDesktopOffered = !notes.some(({ hold }) => hold === 'unsupported');

  return (
    <div className="text-muted-foreground flex flex-col gap-1 text-xs leading-[1.45]">
      {notes.map(({ hold, text }) => (
        <p key={hold} id={`${id}-${hold}`} data-testid={`notify-note-${hold}`}>
          {text}
        </p>
      ))}
      {isDesktopOffered ? <p>{tNotes(SETTINGS_NOTES_KEYS.desktopOpenTab)}</p> : null}
    </div>
  );
}
