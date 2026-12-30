import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  preferencesWith,
} from '@/tests/fixtures/notification-fixtures.ts';

import { switchViews } from './notification-switches.ts';
import { NotificationSwitchNotes } from './NotificationSwitchNotes.tsx';

/** The notes under a grid with these rows, in a browser that allows this. */
function notesFor(
  rows: typeof DEFAULT_NOTIFICATION_PREFERENCES,
  permission: 'granted' | 'unsupported' = 'granted',
) {
  const views = switchViews({ rows, overrides: {}, permission });
  return render(<NotificationSwitchNotes id="notes" views={views} />);
}

describe('NotificationSwitchNotes', () => {
  it('names only the reasons that apply, each on the id its switches point at', async () => {
    const { container } = notesFor(DEFAULT_NOTIFICATION_PREFERENCES);
    const always = screen.getByTestId('notify-note-always');
    expect(always).toHaveAttribute('id', 'notes-always');
    expect(always).toHaveTextContent('Product & system · Security');
    expect(screen.queryByTestId('notify-note-clinic')).not.toBeInTheDocument();
    expect(screen.queryByTestId('notify-note-inApp')).not.toBeInTheDocument();
    expect(screen.getByText(/while the app is open in a tab/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('tells a mute of the clinic, and what it does to Desktop', () => {
    notesFor(
      preferencesWith(
        { is_enabled: false, is_locked: true },
        (row) =>
          row.channel === 'IN_APP' &&
          /^(?:membership|lead)\./.test(row.notification_type),
      ),
    );
    expect(screen.getByTestId('notify-note-clinic')).toHaveTextContent(
      'Set by your clinic: Team activity (In-app).',
    );
    expect(screen.getByTestId('notify-note-inApp')).toHaveTextContent('Team activity');
  });

  it('promises no desktop message where the browser cannot show one', () => {
    notesFor(DEFAULT_NOTIFICATION_PREFERENCES, 'unsupported');
    expect(screen.getByTestId('notify-note-unsupported')).toBeInTheDocument();
    expect(screen.queryByText(/while the app is open in a tab/)).not.toBeInTheDocument();
  });
});
