import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  preferencesWith,
} from '@/tests/fixtures/notification-fixtures.ts';

const { usePrefsMock, updateMutate, updateStateRef, requestPermissionMock } = vi.hoisted(
  () => ({
    usePrefsMock: vi.fn(),
    updateMutate: vi.fn(),
    /** Drives `isPending` the way the real mutation would. */
    updateStateRef: { isPending: false },
    requestPermissionMock: vi.fn(),
  }),
);
vi.mock('@/shared/hooks/useNotifications/index.ts', () => ({
  useNotificationPreferences: usePrefsMock,
  useUpdateNotificationPreferences: () => ({
    mutate: updateMutate,
    isPending: updateStateRef.isPending,
  }),
}));

/** Per-call callbacks the panel hands to `mutate` (TanStack `mutateOptions`). */
type MutateCallbacks = { onSuccess?: () => void; onError?: () => void };

/** The callbacks from the Nth `mutate` call. */
function callbacksOf(call = 0): MutateCallbacks {
  // `call` is a literal test index into this suite's own mock, never user input.
  return (updateMutate.mock.calls[call]?.[1] ?? {}) as MutateCallbacks;
}
vi.mock('@/shared/notifications/desktop.ts', () => ({
  requestDesktopPermission: requestPermissionMock,
}));
const { permissionRef } = vi.hoisted(() => ({
  /** What this browser allows; the real one follows the prompt's answer. */
  permissionRef: { current: 'granted' },
}));
vi.mock('@/shared/hooks/useDesktopPermission/index.ts', () => ({
  useDesktopPermission: () => permissionRef.current,
}));

/** The two messages of "Team activity" on one channel, as one switch saves them. */
function memberChoices(channel: string, is_enabled: boolean) {
  return ['membership.invite_accepted', 'membership.invite_declined'].map(
    (notification_type) => ({ notification_type, channel, is_enabled }),
  );
}

/** Whether a row is one of "Team activity" on this channel. */
const isMember =
  (channel: string) => (row: { notification_type: string; channel: string }) =>
    row.notification_type.startsWith('membership.') && row.channel === channel;

/** The choices the Nth save sent. */
const savedChoices = (call = 0) => updateMutate.mock.calls[call]?.[0] as unknown[];

/** Shows the panel with these rows in place of the defaults. */
function answerWith(rows: unknown[]) {
  usePrefsMock.mockReturnValue({ data: rows, isLoading: false, isError: false });
}

/**
 * Leave the OS permission prompt open and hand back its answer button. The
 * panel is parked on this await for as long as the test likes — which is the
 * window the race lives in.
 */
function openPermissionPrompt(): (permission: string) => void {
  let answer: (permission: string) => void = (_permission) => undefined;
  requestPermissionMock.mockReturnValue(
    new Promise<string>((resolve) => {
      answer = resolve;
    }),
  );
  return (permission) => answer(permission);
}

import { AccountNotificationsPanel } from './AccountNotificationsPanel.tsx';

beforeEach(() => {
  vi.resetAllMocks();
  usePrefsMock.mockReturnValue({
    data: DEFAULT_NOTIFICATION_PREFERENCES,
    isLoading: false,
    isError: false,
  });
  requestPermissionMock.mockResolvedValue('granted');
  updateStateRef.isPending = false;
  permissionRef.current = 'granted';
});

describe('AccountNotificationsPanel', () => {
  it('renders the category × channel matrix', () => {
    render(<AccountNotificationsPanel />);
    expect(screen.getByTestId('settings-section-notifications')).toBeInTheDocument();
    expect(screen.getByTestId('notify-member-email')).toBeInTheDocument();
    expect(screen.getByTestId('notify-billing-desktop')).toBeInTheDocument();
  });

  it('lays the matrix out as Roles & access does: a column per channel, a row per kind', () => {
    render(<AccountNotificationsPanel />);
    const table = screen.getByRole('table', { name: 'Delivery' });
    // The kind of update, then Email · In-app · Desktop.
    expect(
      screen.getAllByRole('columnheader').map((header) => header.textContent),
    ).toEqual(['Notification', 'Email', 'In-app', 'Desktop']);
    const rowHeaders = screen.getAllByRole('rowheader');
    expect(rowHeaders).toHaveLength(4);
    expect(rowHeaders[0]).toHaveTextContent('Product & system');
    // Each kind carries its tone tile (the inbox draws the same one).
    expect(rowHeaders[2]?.querySelector('.bg-tone-peach')).not.toBeNull();
    expect(table).toContainElement(screen.getByTestId('notify-billing-desktop'));
  });

  it('says why a denied desktop switch stays off, in the locale bundle’s words', async () => {
    const user = userEvent.setup();
    permissionRef.current = 'denied';
    requestPermissionMock.mockResolvedValue('denied');
    render(<AccountNotificationsPanel />);
    await user.click(screen.getByTestId('notify-billing-desktop'));
    expect(
      await screen.findByText(/Desktop notifications need browser permission/),
    ).toBeInTheDocument();
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it('shows a loading state', () => {
    usePrefsMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    render(<AccountNotificationsPanel />);
    expect(screen.getByTestId('notifications-prefs-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('notify-member-email')).not.toBeInTheDocument();
  });

  // ── Bug 41: a switch shows what really happens ───────────────────────────

  it('shows a person who never chose what is sent: email and in-app on, desktop off', () => {
    render(<AccountNotificationsPanel />);
    for (const kind of ['system', 'member', 'billing', 'security']) {
      expect(screen.getByTestId(`notify-${kind}-email`)).toBeChecked();
      expect(screen.getByTestId(`notify-${kind}-inApp`)).toBeChecked();
      expect(screen.getByTestId(`notify-${kind}-desktop`)).not.toBeChecked();
    }
  });

  it('reads the same from a server that answers saved choices only (none)', async () => {
    answerWith([]);
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    expect(screen.getByTestId('notify-member-email')).toBeChecked();
    await user.click(screen.getByTestId('notify-member-email'));
    expect(savedChoices()).toEqual(memberChoices('EMAIL', false));
  });

  it('turns one kind off with one press, and saves nothing nobody chose', async () => {
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    await user.click(screen.getByTestId('notify-member-inApp'));
    await waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1));
    expect(savedChoices()).toEqual(memberChoices('IN_APP', false));
  });

  it('keeps what was saved before, SMS and a browser without permission included', async () => {
    permissionRef.current = 'default';
    const saved = preferencesWith(
      { is_enabled: true, is_saved: true },
      (row) =>
        row.notification_type === 'billing.payment_failed' && row.channel === 'SMS',
      preferencesWith({ is_enabled: true, is_saved: true }, isMember('WEB_PUSH')),
    );
    answerWith(saved);
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    // Desktop was chosen in another browser; this one has not said yes.
    expect(screen.getByTestId('notify-member-desktop')).not.toBeChecked();
    await user.click(screen.getByTestId('notify-member-email'));
    expect(savedChoices()).toEqual(
      expect.arrayContaining([
        ...memberChoices('WEB_PUSH', true),
        ...memberChoices('EMAIL', false),
        { notification_type: 'billing.payment_failed', channel: 'SMS', is_enabled: true },
      ]),
    );
    expect(savedChoices()).toHaveLength(5);
  });

  it('holds what is always sent on, and says why', async () => {
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    const security = screen.getByTestId('notify-security-email');
    expect(security).toBeChecked();
    expect(security).toBeDisabled();
    expect(security).toHaveAccessibleDescription(
      'Always sent, so it can’t be turned off: Product & system · Security.',
    );
    await user.click(security);
    expect(updateMutate).not.toHaveBeenCalled();
    // A desktop message of the same kind is the person's to choose.
    expect(screen.getByTestId('notify-security-desktop')).toBeEnabled();
  });

  it('shows what the clinic muted or forced as it is, and who decided', () => {
    answerWith(
      preferencesWith(
        { is_enabled: false, is_locked: true },
        isMember('EMAIL'),
        preferencesWith(
          { is_locked: true },
          (row) =>
            row.notification_type === 'billing.payment_failed' &&
            row.channel === 'IN_APP',
        ),
      ),
    );
    render(<AccountNotificationsPanel />);
    const muted = screen.getByTestId('notify-member-email');
    expect(muted).not.toBeChecked();
    expect(muted).toBeDisabled();
    const forced = screen.getByTestId('notify-billing-inApp');
    expect(forced).toBeChecked();
    expect(forced).toBeDisabled();
    expect(forced).toHaveAccessibleDescription(
      'Set by your clinic: Team activity (Email) · Billing (In-app).',
    );
  });

  it('leaves a kind to the person while one of its messages is only muted', async () => {
    answerWith(
      preferencesWith(
        { is_enabled: false, is_locked: true },
        (row) =>
          row.notification_type === 'membership.invite_declined' &&
          row.channel === 'EMAIL',
      ),
    );
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    await user.click(screen.getByTestId('notify-member-email'));
    // The muted one is the clinic's: no choice is saved for it.
    expect(savedChoices()).toEqual([
      {
        notification_type: 'membership.invite_accepted',
        channel: 'EMAIL',
        is_enabled: false,
      },
    ]);
  });

  // ── Bug 42: Desktop in this browser ──────────────────────────────────────

  it('shows Desktop on only where this browser may show it', () => {
    answerWith(
      preferencesWith({ is_enabled: true, is_saved: true }, isMember('WEB_PUSH')),
    );
    const { rerender } = render(<AccountNotificationsPanel />);
    expect(screen.getByTestId('notify-member-desktop')).toBeChecked();
    permissionRef.current = 'default';
    rerender(<AccountNotificationsPanel />);
    expect(screen.getByTestId('notify-member-desktop')).not.toBeChecked();
    expect(screen.getByTestId('notify-member-desktop')).toBeEnabled();
  });

  it('cannot have Desktop on while In-app is off, and says so', async () => {
    answerWith(
      preferencesWith(
        { is_enabled: false, is_saved: true },
        isMember('IN_APP'),
        preferencesWith({ is_enabled: true, is_saved: true }, isMember('WEB_PUSH')),
      ),
    );
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    const desktop = screen.getByTestId('notify-member-desktop');
    expect(desktop).not.toBeChecked();
    expect(desktop).toBeDisabled();
    expect(desktop).toHaveAccessibleDescription(
      'Desktop works only while In-app is on: Team activity.',
    );
    // In-app on again: the desktop choice made before counts again, at once.
    await user.click(screen.getByTestId('notify-member-inApp'));
    expect(desktop).toBeChecked();
  });

  it('says where Desktop can work when this browser never can', () => {
    permissionRef.current = 'unsupported';
    render(<AccountNotificationsPanel />);
    const desktop = screen.getByTestId('notify-member-desktop');
    expect(desktop).toBeDisabled();
    expect(desktop).toHaveAccessibleDescription(/can’t show desktop notifications/);
    expect(screen.queryByText(/while the app is open in a tab/)).not.toBeInTheDocument();
  });

  it('has no accessibility violations with every kind of note on screen', async () => {
    answerWith(
      preferencesWith({ is_enabled: false, is_locked: true }, isMember('IN_APP')),
    );
    const { container } = render(<AccountNotificationsPanel />);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('asks for OS permission before enabling desktop, then saves when granted', async () => {
    permissionRef.current = 'default';
    requestPermissionMock.mockResolvedValue('granted');
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    await user.click(screen.getByTestId('notify-member-desktop'));
    expect(requestPermissionMock).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      // Second arg = the per-call onSuccess/onError the panel now attaches.
      expect(updateMutate).toHaveBeenCalledWith(
        memberChoices('WEB_PUSH', true),
        expect.any(Object),
      ),
    );
  });

  it('does not enable desktop (or save) when permission is denied', async () => {
    permissionRef.current = 'denied';
    requestPermissionMock.mockResolvedValue('denied');
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    await user.click(screen.getByTestId('notify-member-desktop'));
    expect(requestPermissionMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
    expect(updateMutate).not.toHaveBeenCalled();
  });

  // ── SET-1: the local override must never outlive the request ──────────────

  it('reverts the switch when the save fails', async () => {
    // Regression: the override was written on click and never reverted, so a
    // failed save left the toggle switched on forever — the user believed the
    // preference was stored, and the local map shadowed server truth for the
    // rest of the session.
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    const toggle = screen.getByTestId('notify-member-email');
    expect(toggle).toBeChecked(); // server says on

    await user.click(toggle);
    await waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1));
    expect(toggle).not.toBeChecked(); // optimistic: shows the user's edit

    act(() => callbacksOf().onError?.());

    // Back to what the server actually holds — not the edit that never landed.
    await waitFor(() => expect(toggle).toBeChecked());
  });

  it('stops shadowing server truth once the save succeeds', async () => {
    // After a successful save the query cache holds the saved matrix, so the
    // override has to go. Left behind it paints over every later refetch for the
    // rest of the session — the switch stops following the server entirely.
    const offMatrix = preferencesWith(
      { is_enabled: false, is_saved: true },
      isMember('EMAIL'),
    );
    const user = userEvent.setup();
    const { rerender } = render(<AccountNotificationsPanel />);
    const toggle = screen.getByTestId('notify-member-email');

    await user.click(toggle);
    await waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1));

    // The server commits the change; the cache now reports it off.
    usePrefsMock.mockReturnValue({ data: offMatrix, isLoading: false, isError: false });
    act(() => callbacksOf().onSuccess?.());
    rerender(<AccountNotificationsPanel />);
    await waitFor(() => expect(toggle).not.toBeChecked());

    // Server truth flips back — another device, or any later refetch. The same
    // mounted panel must follow it. A leftover override cannot be overtaken.
    usePrefsMock.mockReturnValue({
      data: DEFAULT_NOTIFICATION_PREFERENCES,
      isLoading: false,
      isError: false,
    });
    rerender(<AccountNotificationsPanel />);
    await waitFor(() => expect(toggle).toBeChecked());
  });

  it('disables the grid while a save is in flight', async () => {
    updateStateRef.isPending = true;
    render(<AccountNotificationsPanel />);
    expect(screen.getByTestId('notify-member-email')).toBeDisabled();
    expect(screen.getByTestId('notify-billing-desktop')).toBeDisabled();
  });

  it('drops a second flick fired in the same frame as the first', async () => {
    // `isPending` only disables the switches after React re-renders. Both clicks
    // are dispatched inside one act() batch to reproduce that live frame: the
    // second would paint an override whose write never goes out, because
    // useAppMutation joins the in-flight request instead of sending the new
    // matrix.
    render(<AccountNotificationsPanel />);
    const first = screen.getByTestId('notify-member-email');
    const second = screen.getByTestId('notify-member-inApp');

    await act(async () => {
      first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      second.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(updateMutate).toHaveBeenCalledTimes(1);
    // The dropped flick left no phantom override behind either.
    expect(second).toBeChecked();
  });

  // ── the OS permission prompt is an await the save latch has to cover ─────

  it('refuses a flick fired while the desktop permission prompt is open', async () => {
    // Regression: the latch was CHECKED at entry but only SET after
    // `requestDesktopPermission()` resolved, so the grid stayed unguarded for as
    // long as the OS prompt was open. A flick landing in that window passed the
    // check and sent its own full-replace matrix, and the desktop continuation
    // then resumed on a pre-prompt snapshot — rebuilding the matrix WITHOUT that
    // edit and reverting it on the server, or (with the save still in flight)
    // racing it with a second full-replace the mutation layer may join and
    // discard rather than send, leaving its override painted on a switch the
    // server never heard about.
    const grantPermission = openPermissionPrompt();
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);
    const desktop = screen.getByTestId('notify-member-desktop');
    const email = screen.getByTestId('notify-member-email');

    // The prompt is open and this toggle is parked on it.
    await user.click(desktop);
    expect(requestPermissionMock).toHaveBeenCalledTimes(1);

    // The flick in between. No write may leave while the prompt is open …
    await user.click(email);
    expect(updateMutate).not.toHaveBeenCalled();
    // … and nothing may be claimed locally for a write that never left.
    expect(email).toBeChecked();

    await act(async () => {
      grantPermission('granted');
    });

    // Exactly one save — the desktop one — and it carries the edit the user
    // actually made rather than being swallowed by the latch.
    expect(updateMutate).toHaveBeenCalledTimes(1);
    // The email preference nobody touched stays the default it was.
    expect(savedChoices()).toEqual(memberChoices('WEB_PUSH', true));
    expect(email).toBeChecked();
  });

  it('builds the resumed desktop save from server truth as it stands after the prompt', async () => {
    // The prompt outlives a refetch: another device — or the next poll — can
    // land a new matrix while the user is still deciding. The API is a FULL
    // REPLACE, so a payload assembled from the pre-prompt snapshot pushes every
    // one of those preferences back to how it looked before the prompt opened,
    // and the email switch that was just turned off flips back on when the
    // seeded cache comes through.
    const grantPermission = openPermissionPrompt();
    const emailOff = preferencesWith(
      { is_enabled: false, is_saved: true },
      isMember('EMAIL'),
    );
    const user = userEvent.setup();
    const { rerender } = render(<AccountNotificationsPanel />);

    await user.click(screen.getByTestId('notify-member-desktop'));
    expect(requestPermissionMock).toHaveBeenCalledTimes(1);

    // Server truth moves while the prompt is still open.
    usePrefsMock.mockReturnValue({ data: emailOff, isLoading: false, isError: false });
    rerender(<AccountNotificationsPanel />);

    await act(async () => {
      grantPermission('granted');
    });

    expect(updateMutate).toHaveBeenCalledTimes(1);
    // Email is carried through as the server now holds it — not reverted to the value it had
    // when the prompt opened.
    expect(savedChoices()).toEqual([
      ...memberChoices('EMAIL', false),
      ...memberChoices('WEB_PUSH', true),
    ]);
  });

  it('releases the save latch when the permission prompt is refused', async () => {
    // The latch is now claimed BEFORE the prompt, so every way out of the prompt
    // has to drop it. One that only unwinds on the paths that happen to be
    // exercised leaves the whole grid dead — every later flick returns at the
    // guard and the panel silently stops saving until it remounts.
    permissionRef.current = 'denied';
    requestPermissionMock.mockResolvedValue('denied');
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);

    await user.click(screen.getByTestId('notify-member-desktop'));
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
    expect(updateMutate).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('notify-member-email'));
    expect(updateMutate).toHaveBeenCalledTimes(1);
  });

  it('releases the save latch when the permission request rejects', async () => {
    // Same latch, the path that throws. `requestDesktopPermission` swallows its
    // own failures today, so only an unwind that covers the throw keeps this
    // panel alive if that ever stops being true.
    requestPermissionMock.mockRejectedValue(new Error('permission prompt failed'));
    const user = userEvent.setup();
    render(<AccountNotificationsPanel />);

    await user.click(screen.getByTestId('notify-member-desktop'));
    await waitFor(() => expect(requestPermissionMock).toHaveBeenCalledTimes(1));
    expect(updateMutate).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('notify-member-email'));
    expect(updateMutate).toHaveBeenCalledTimes(1);
  });

  // ── SET-20: the same failure surface as every other panel ────────────────

  it('offers a retry when the preferences fetch fails', async () => {
    const refetch = vi.fn();
    const user = userEvent.setup();
    usePrefsMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch,
    });
    render(<AccountNotificationsPanel />);

    expect(screen.getByTestId('notification-prefs-error')).toBeInTheDocument();
    await user.click(screen.getByTestId('retry-button'));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  // ── SET-22: one skeleton block per real category ─────────────────────────

  it('draws one skeleton with no visible copy, not a block per category', () => {
    // Superseded SET-22: the loading block used to mirror the real rows so the
    // card would not grow when preferences landed. It now draws the SAME single
    // skeleton every other settings wait draws — the reflow when content lands
    // is the accepted cost of a click producing one loading state instead of a
    // shell skeleton, then a category-shaped one, then content.
    usePrefsMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const { container } = render(<AccountNotificationsPanel />);

    const loading = container.querySelector(
      '[data-testid="notifications-prefs-loading"]',
    );
    expect(loading).not.toBeNull();
    const clone = loading?.cloneNode(true) as HTMLElement;
    for (const srOnly of clone.querySelectorAll('.sr-only')) srOnly.remove();
    expect(clone.textContent?.trim()).toBe('');
  });
});
