import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as NotifyModule from '@/shared/notify/index.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi, lri } from '@/tests/utils/bidi-marks.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { type ContactEditorValue, emptyContactValue } from './contact-editor-value.ts';
import { ContactEditor, type ContactEditorProps } from './ContactEditor.tsx';

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: { info: vi.fn(), success: vi.fn(), error: vi.fn(), undo: vi.fn() },
}));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof NotifyModule>()),
  notify: notifyMock,
}));

const RHEA: ContactEditorValue = {
  firstName: 'Rhea',
  lastName: 'Shah',
  phones: [
    { digits: '9825011241', whatsapp: true },
    { digits: '9099055120', whatsapp: true },
  ],
  instagram: [{ handle: '@rhea' }],
  defaultChannel: 'whatsapp',
  preferences: ['no_calls', 'prefers_saturdays'],
};

/** A page that opens the editor and keeps what "Done" hands back. */
function Harness(props: Partial<ContactEditorProps>) {
  const [open, setOpen] = useState(true);
  const [kept, setKept] = useState<ContactEditorValue | null>(null);
  return (
    <>
      <output data-testid="kept">{kept ? JSON.stringify(kept) : 'none'}</output>
      <ContactEditor
        value={RHEA}
        record={{ kind: 'lead', displayId: '#2365' }}
        {...props}
        open={open}
        onDone={(value) => {
          setKept(value);
          setOpen(false);
          props.onDone?.(value);
        }}
        onClose={() => {
          setOpen(false);
          props.onClose?.();
        }}
      />
    </>
  );
}

/** An open editor whose props a test changes as its caller would. */
function renderLive(initial: Partial<ContactEditorProps>) {
  let change = (_props: Partial<ContactEditorProps>) => {};
  function Live() {
    const [props, setProps] = useState(initial);
    useEffect(() => {
      change = setProps;
    }, []);
    return (
      <ContactEditor open value={RHEA} onDone={vi.fn()} onClose={vi.fn()} {...props} />
    );
  }
  renderWithProviders(<Live />);
  return (props: Partial<ContactEditorProps>) =>
    act(() => change({ ...initial, ...props }));
}

const kept = (): ContactEditorValue | null => {
  const text = screen.getByTestId('kept').textContent ?? 'none';
  return text === 'none' ? null : (JSON.parse(text) as ContactEditorValue);
};

beforeEach(() => {
  for (const mock of Object.values(notifyMock)) mock.mockReset();
});

describe('ContactEditor', () => {
  it('is a dialog: "Edit contact", the sub line, the band and the ID chip', async () => {
    renderWithProviders(<Harness />);

    const dialog = await screen.findByRole('dialog', { name: 'Edit contact' });
    expect(dialog).toHaveAccessibleDescription(
      'Saved once · used by every lead, patient and chat',
    );
    await waitFor(() => expect(screen.getByText('Edit contact')).toHaveFocus());
    const band = screen.getByTestId('contact-editor-band');
    expect(band).toHaveClass('bg-tone-lav-tint');
    expect(within(band).getByText('Rhea Shah')).toBeInTheDocument();
    expect(within(band).getByText('Lead')).toBeInTheDocument();
    expect(screen.getByTestId('contact-editor-id')).toHaveTextContent('#2365');
    expect(
      screen.getByText('One contact · shared by leads, patients and chats'),
    ).toBeInTheDocument();
    // The first and last names in their own fields.
    expect(screen.getByTestId('contact-editor-first-name')).toHaveValue('Rhea');
    expect(screen.getByTestId('contact-editor-last-name')).toHaveValue('Shah');
    expect(screen.getByRole('textbox', { name: /First name/ })).toBeRequired();
    // The record drawer's 560px (six light fields), the form drawers' ×.
    expect(dialog).toHaveClass('md:w-[min(560px,calc(100vw-56px))]');
    expect(screen.getByTestId('contact-editor-dismiss')).toHaveTextContent('Back');
  });

  it('shows a new contact as "New contact" on the canvas band, without an ID', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness value={emptyContactValue()} record={null} />);

    const band = await screen.findByTestId('contact-editor-band');
    expect(band).toHaveClass('bg-canvas');
    expect(within(band).getByText('New contact')).toBeInTheDocument();
    expect(within(band).getByText('?')).toBeInTheDocument();
    expect(screen.queryByTestId('contact-editor-id')).toBeNull();

    const circle = () =>
      screen
        .getByTestId('contact-editor-step-identity-trigger')
        .querySelector('[data-slot="pill"]');
    expect(circle()).not.toHaveClass('bg-success');

    // A last name alone is no name: the step waits for the first.
    await user.type(screen.getByTestId('contact-editor-last-name'), 'mehta');
    expect(circle()).not.toHaveClass('bg-success');

    await user.type(screen.getByTestId('contact-editor-first-name'), 'priya');
    expect(within(band).getByText('Priya Mehta')).toBeInTheDocument();
    expect(within(band).getByText('Contact')).toBeInTheDocument();
    expect(within(band).getByText('PM')).toBeInTheDocument();
    // "Identity & reach" reads done once there is a first name and it is folded away.
    await user.click(screen.getByTestId('contact-editor-step-preferences-trigger'));
    expect(circle()).toHaveClass('bg-success');
  });

  it('edits the numbers: a pasted 91 dropped, primary, WhatsApp, remove, add', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);

    const second = await screen.findByRole('textbox', { name: 'Mobile 2' });
    expect(second).toHaveValue('90990 55120');
    await user.click(screen.getByTestId('contact-editor-primary-2'));
    expect(notifyMock.success).toHaveBeenCalledWith(
      `${lri('+91 90990 55120')} is now the primary number`,
    );
    expect(screen.getByRole('textbox', { name: 'Mobile 1' })).toHaveValue('90990 55120');
    expect(screen.getByTestId('contact-editor-primary-1')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const whatsApp = screen.getByTestId('contact-editor-whatsapp-2');
    expect(whatsApp).toHaveAttribute('aria-checked', 'true');
    await user.click(whatsApp);
    expect(whatsApp).toHaveAttribute('aria-checked', 'false');
    expect(whatsApp).toHaveAttribute('title', 'Not on WhatsApp · click to turn on');

    await user.click(screen.getByTestId('contact-editor-remove-number-1'));
    expect(screen.queryByRole('textbox', { name: 'Mobile 2' })).toBeNull();
    // One number left: no × to remove it.
    expect(screen.queryByTestId('contact-editor-remove-number-1')).toBeNull();

    await user.click(screen.getByTestId('contact-editor-add-number'));
    await user.click(screen.getByRole('textbox', { name: 'Mobile 2' }));
    await user.paste('+91 98765-43210');
    expect(screen.getByRole('textbox', { name: 'Mobile 2' })).toHaveValue('98765 43210');
  });

  it('adds and removes Instagram handles, and picks the default channel — no SMS', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness value={{ ...RHEA, instagram: [] }} />);

    await user.click(await screen.findByTestId('contact-editor-add-instagram'));
    await user.type(screen.getByRole('textbox', { name: 'Instagram 1' }), '@rhea.skin');
    expect(screen.queryByTestId('contact-editor-add-instagram')).toBeNull();
    await user.click(screen.getByTestId('contact-editor-add-handle'));
    await user.click(screen.getAllByRole('button', { name: 'Remove handle' })[0]!);
    expect(notifyMock.success).toHaveBeenCalledWith('Removed @rhea.skin');

    // WhatsApp · Call · Instagram — SMS is no channel on the API.
    const channels = within(screen.getByTestId('contact-editor-channel'))
      .getAllByRole('button')
      .map((chip) => chip.textContent);
    expect(channels).toEqual(['WhatsApp', 'Call', 'Instagram']);
    expect(screen.queryByTestId('contact-editor-channel-sms')).toBeNull();
    await user.click(screen.getByTestId('contact-editor-channel-call'));
    expect(screen.getByTestId('contact-editor-channel-call')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByTestId('contact-editor-done'));
    expect(kept()).toMatchObject({ instagram: [{ handle: '' }], defaultChannel: 'call' });
  });

  it('moves to Contact preferences, toggles presets by tag and adds a custom one', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);

    await user.click(await screen.findByTestId('contact-editor-step-identity-next'));
    const group = screen.getByRole('group', { name: 'Contact preferences' });
    // A preset reads its label; a custom tag reads its words.
    expect(screen.getByTestId('contact-editor-preferences-no_calls')).toHaveTextContent(
      'No calls',
    );
    expect(within(group).getByRole('button', { name: 'No calls' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(group).getByRole('button', { name: 'prefers saturdays' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: 'Hindi' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // Collapsed, Identity & reach shows the contact's name.
    const identity = screen.getByTestId('contact-editor-step-identity-peek');
    expect(within(identity).getByText('Rhea')).toBeInTheDocument();
    expect(within(identity).getByText('Shah')).toBeInTheDocument();

    await user.click(within(group).getByRole('button', { name: 'Hindi' }));
    await user.click(within(group).getByRole('button', { name: 'No calls' }));
    // Typed words already picked are not added twice.
    await user.click(screen.getByTestId('contact-editor-custom'));
    await user.type(screen.getByTestId('contact-editor-custom-input'), 'hindi{Enter}');
    await user.click(screen.getByTestId('contact-editor-custom'));
    await user.type(
      screen.getByTestId('contact-editor-custom-input'),
      'Call after lunch{Enter}',
    );
    expect(
      screen.getByTestId('contact-editor-preferences-call_after_lunch'),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByTestId('contact-editor-done'));
    expect(kept()?.preferences).toEqual([
      'hindi',
      'prefers_saturdays',
      'call_after_lunch',
    ]);
  });

  describe('a preference typed in the box (bug 15)', () => {
    const CHARACTERS = 'Use English letters, numbers and spaces only';
    /** The preferences step with `text` typed in the box. */
    async function typePreference(text: string, props: Partial<ContactEditorProps> = {}) {
      const user = userEvent.setup();
      renderWithProviders(<Harness {...props} />);
      await user.click(
        await screen.findByTestId('contact-editor-step-preferences-trigger'),
      );
      await user.click(screen.getByTestId('contact-editor-custom'));
      await user.click(box());
      await user.paste(text);
      return user;
    }
    const box = () => screen.getByTestId('contact-editor-custom-input');
    const press = (user: ReturnType<typeof userEvent.setup>, part: string) =>
      user.click(screen.getByTestId(`contact-editor-${part}`));

    it('keeps "10 to 11 am only" whole, added by Done itself', async () => {
      const user = await typePreference('10 to 11 am only');
      await user.keyboard('{Control>}{Enter}{/Control}');
      expect(kept()?.preferences).toEqual([...RHEA.preferences, '10_to_11_am_only']);
    });

    it.each([
      ['दोपहर के बाद', CHARACTERS],
      ['10:30 only', CHARACTERS],
      ['x', 'Use 2 to 40 characters'],
      ['x'.repeat(41), 'Use 2 to 40 characters'],
    ])('refuses "%s" with a message, whole in the box', async (text, message) => {
      const user = await typePreference(text);
      await user.keyboard('{Enter}');
      expect(box()).toHaveValue(text);
      expect(box()).toBeInvalid();
      expect(box()).toHaveAccessibleDescription(message);
      await user.type(box(), 'a');
      expect(box()).toBeValid();
    });

    it('stops Done on refused words, opening their step again; corrected, they are kept', async () => {
      const user = await typePreference('10:30');
      // Folded away, the words and what is wrong with them stay.
      await press(user, 'step-identity-trigger');
      expect(screen.queryByTestId('contact-editor-custom-input')).toBeNull();
      expect(screen.getByTestId('contact-editor-step-preferences')).toHaveTextContent(
        CHARACTERS,
      );
      await press(user, 'done');
      expect(kept()).toBeNull();
      await waitFor(() => expect(box()).toHaveFocus());
      expect(box()).toHaveValue('10:30');
      expect(box()).toHaveAccessibleDescription(CHARACTERS);

      await user.clear(box());
      await user.type(box(), '10 30 only');
      await press(user, 'done');
      expect(kept()?.preferences).toContain('10_30_only');
    });

    it('asks before words still in the box are thrown away', async () => {
      const onClose = vi.fn();
      const user = await typePreference('10:30', { onClose });
      await press(user, 'close');
      await screen.findByTestId('confirm-dialog');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('refuses a thirteenth preference, typed or picked, and drops none', async () => {
      const MAX = 'At most 12 preferences · remove one';
      const preferences = Array.from({ length: 12 }, (_, at) => `tag_${at}`);
      const user = await typePreference('one more', { value: { ...RHEA, preferences } });
      await user.keyboard('{Enter}');
      expect(box()).toHaveValue('one more');
      expect(box()).toHaveAccessibleDescription(MAX);
      await press(user, 'preferences-tag_0');
      expect(screen.queryByText(MAX)).toBeNull();
      // Its place is free again: Done adds the words.
      await press(user, 'done');
      expect(kept()?.preferences).toEqual([...preferences.slice(1), 'one_more']);
    });

    it('leaves the ready-made choice unpicked past the twelfth, and says why', async () => {
      const preferences = Array.from({ length: 12 }, (_, at) => `tag_${at}`);
      const user = await typePreference('', { value: { ...RHEA, preferences } });
      await press(user, 'preferences-hindi');
      expect(screen.getByTestId('contact-editor-preferences-hindi')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      expect(screen.getByText('At most 12 preferences · remove one')).toBeInTheDocument();
      await press(user, 'done');
      expect(kept()?.preferences).toEqual(preferences);
    });

    it('selects a ready-made choice typed in its own words', async () => {
      const user = await typePreference('after 6 pm');
      await user.keyboard('{Enter}');
      expect(
        screen.getByTestId('contact-editor-preferences-after_six_pm'),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByTestId('contact-editor-preferences-after_6_pm')).toBeNull();
    });

    it('leaves Enter and Esc to an input method still composing', async () => {
      await typePreference('call later');
      fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
      expect(box()).toHaveValue('call later');
      fireEvent.keyDown(box(), { key: 'Escape', isComposing: true });
      expect(box()).toHaveValue('call later');
      // Safari: the composition ends first, then the same press arrives unmarked.
      vi.stubGlobal('GestureEvent', class {});
      fireEvent.compositionEnd(box());
      fireEvent.keyDown(box(), { key: 'Enter' });
      vi.unstubAllGlobals();
      expect(box()).toHaveValue('call later');
      expect(screen.queryByTestId('confirm-dialog')).toBeNull();
      expect(screen.getByTestId('contact-editor')).toBeInTheDocument();
    });

    it('adds the words on the Enter after a composition elsewhere, as on Android', async () => {
      await typePreference('call later');
      fireEvent.compositionEnd(box());
      fireEvent.keyDown(box(), { key: 'Enter' });
      expect(screen.queryByTestId('contact-editor-custom-input')).toBeNull();
    });

    it('announces why the words are refused', async () => {
      const user = await typePreference('10:30');
      await user.keyboard('{Enter}');
      expect(screen.getByRole('alert')).toHaveTextContent(CHARACTERS);
    });

    it('Esc leaves only the box, words and message gone', async () => {
      const user = await typePreference('10:30');
      await user.keyboard('{Enter}{Escape}');
      expect(screen.queryByTestId('contact-editor-custom-input')).toBeNull();
      expect(screen.queryByText(CHARACTERS)).toBeNull();
      expect(screen.getByTestId('contact-editor')).toBeInTheDocument();
      await press(user, 'done');
      expect(kept()?.preferences).toEqual(RHEA.preferences);
    });
  });

  it('leaves the custom field on Esc and keeps the editor open', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);

    await user.click(
      await screen.findByTestId('contact-editor-step-preferences-trigger'),
    );
    await user.click(screen.getByTestId('contact-editor-custom'));
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('contact-editor-custom-input')).toBeNull();
    expect(screen.getByTestId('contact-editor')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('contact-editor')).toBeNull());
    expect(kept()).toBeNull();
  });

  it('keeps nothing from ×: it asks first once edited', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<Harness onClose={onClose} />);

    await user.type(await screen.findByTestId('contact-editor-last-name'), ' Mehta');
    await user.click(screen.getByTestId('contact-editor-close'));
    // An edited contact asks before discarding (Q-P1).
    await screen.findByTestId('confirm-dialog');
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('confirm-accept'));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(kept()).toBeNull();
  });

  it('closes at once from × when nothing was edited', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<Harness onClose={onClose} />);

    await user.click(await screen.findByTestId('contact-editor-close'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });

  it('hands the values back on Done, as edited', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    renderWithProviders(<Harness onDone={onDone} />);

    const first = await screen.findByTestId('contact-editor-first-name');
    await user.clear(first);
    await user.type(first, 'Riya');
    await user.clear(screen.getByTestId('contact-editor-last-name'));
    await user.click(screen.getByTestId('contact-editor-done'));

    expect(onDone).toHaveBeenCalledWith({ ...RHEA, firstName: 'Riya', lastName: '' });
    await waitFor(() => expect(screen.queryByTestId('contact-editor')).toBeNull());
  });

  it('refuses a number that is not a full mobile: marked, focused, the form open', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const first = await screen.findByRole('textbox', { name: 'Mobile 1' });
    const second = screen.getByRole('textbox', { name: 'Mobile 2' });
    await user.type(first, '{Backspace}');
    await user.clear(second);
    await user.type(second, '5555555555');
    // Folded away: Done opens the step again.
    await user.click(screen.getByTestId('contact-editor-step-preferences-trigger'));
    await user.click(screen.getByTestId('contact-editor-done'));

    expect(kept()).toBeNull();
    const main = await screen.findByRole('textbox', { name: 'Mobile 1' });
    await waitFor(() => expect(main).toHaveFocus());
    expect(main).toBeInvalid();
    expect(main).toHaveAccessibleDescription('Mobile needs 10 digits');
    const other = screen.getByRole('textbox', { name: 'Mobile 2' });
    expect(other).toBeInvalid();
    expect(other).toHaveAccessibleDescription(
      'Not a valid mobile number — Indian mobiles start with 6, 7, 8 or 9',
    );

    // Corrected, the error goes and Done keeps both, the main one still the main one.
    await user.type(main, '2');
    expect(main).toBeValid();
    expect(screen.queryByText('Mobile needs 10 digits')).toBeNull();
    await user.clear(other);
    await user.type(other, '9099055121');
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(kept()?.phones.map((entry) => entry.digits)).toEqual([
      '9825011242',
      '9099055121',
    ]);
  });

  it('asks for the main number when it was emptied, and ignores an empty extra row', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const main = await screen.findByRole('textbox', { name: 'Mobile 1' });
    await user.clear(main);
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(kept()).toBeNull();
    expect(main).toHaveAccessibleDescription('Add a 10-digit mobile');

    // Removed with the ×, the other number is the main one.
    await user.click(screen.getByTestId('contact-editor-remove-number-1'));
    await user.click(screen.getByTestId('contact-editor-add-number'));
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(kept()?.phones.map((entry) => entry.digits)).toEqual(['9099055120', '']);
  });

  it('asks for the first name first', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness value={emptyContactValue()} record={null} />);
    await user.click(await screen.findByTestId('contact-editor-done'));
    const name = screen.getByTestId('contact-editor-first-name');
    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAccessibleDescription('Add a name');
    expect(kept()).toBeNull();
  });

  it('says so past five numbers and drops none', async () => {
    const user = userEvent.setup();
    const phones = Array.from({ length: 6 }, (_, at) => ({
      digits: `982501124${at}`,
      whatsapp: true,
    }));
    renderWithProviders(<Harness value={{ ...RHEA, phones }} />);
    expect(await screen.findByText('At most 5 numbers · remove one')).toBeInTheDocument();
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(kept()).toBeNull();
    await user.click(screen.getByTestId('contact-editor-remove-number-6'));
    expect(screen.queryByText('At most 5 numbers · remove one')).toBeNull();
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(kept()?.phones).toHaveLength(5);
  });

  it('holds every way out while the save runs, the band’s too', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onDone = vi.fn();
    const onNewLead = vi.fn();
    const change = renderLive({
      record: { kind: 'lead', displayId: '#2365' },
      onDone,
      onClose,
      onNewLead,
    });
    await user.type(await screen.findByTestId('contact-editor-last-name'), 'a');
    change({ saveState: 'saving' });

    expect(screen.getByTestId('contact-editor-done')).toBeDisabled();
    await user.keyboard('{Control>}{Enter}{/Control}{Escape}');
    await user.click(screen.getByTestId('contact-editor-close'));
    await user.click(screen.getByTestId('contact-editor-new-lead'));
    // What is typed now would not be in the save: the fields keep what was sent.
    await user.type(screen.getByTestId('contact-editor-last-name'), 'b');
    expect(screen.getByTestId('contact-editor-last-name')).toHaveValue('Shaha');
    expect(onDone).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(onNewLead).not.toHaveBeenCalled();
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();

    // Not saving: leaving by the band asks first, like every other way out.
    change({ saveState: 'failed' });
    await user.click(screen.getByTestId('contact-editor-new-lead'));
    await screen.findByTestId('confirm-dialog');
    expect(onNewLead).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('confirm-accept'));
    await waitFor(() => expect(onNewLead).toHaveBeenCalledOnce());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('claims no edit while the save runs, whatever is pressed in either step', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const change = renderLive({ onDone, saveState: 'saving' });
    await screen.findByTestId('contact-editor');
    for (const part of [
      'primary-2',
      'whatsapp-1',
      'remove-number-2',
      'add-number',
      'channel-call',
      'add-handle',
    ]) {
      await user.click(screen.getByTestId(`contact-editor-${part}`));
    }
    await user.click(screen.getByRole('button', { name: 'Remove handle' }));
    await user.click(screen.getByTestId('contact-editor-step-preferences-trigger'));
    await user.click(screen.getByTestId('contact-editor-preferences-hindi'));
    await user.click(screen.getByTestId('contact-editor-custom'));
    expect(screen.queryByTestId('contact-editor-custom-input')).toBeNull();
    expect(notifyMock.success).not.toHaveBeenCalled();

    change({ saveState: 'failed' });
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(onDone).toHaveBeenCalledExactlyOnceWith(RHEA);
  });

  it('joins a newer value into what was typed, and is dirty against it', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const change = renderLive({ onDone });
    const first = await screen.findByTestId('contact-editor-first-name');
    await user.clear(first);
    await user.type(first, 'Riya');
    // The same contact again changes nothing.
    change({ value: structuredClone(RHEA) });
    expect(first).toHaveValue('Riya');

    change({
      value: {
        ...RHEA,
        lastName: 'Mehta',
        instagram: [{ handle: '@rhea' }, { handle: '@skin' }],
      },
    });
    expect(first).toHaveValue('Riya');
    expect(screen.getByTestId('contact-editor-last-name')).toHaveValue('Mehta');
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(onDone).toHaveBeenCalledWith({
      ...RHEA,
      firstName: 'Riya',
      lastName: 'Mehta',
      instagram: [{ handle: '@rhea' }, { handle: '@skin' }],
    });
  });

  describe('a field someone else changed too', () => {
    const SAVED: ContactEditorValue = {
      ...RHEA,
      firstName: 'Meera',
      lastName: '',
      defaultChannel: 'instagram',
      phones: [{ digits: '9712300001', whatsapp: true }, RHEA.phones[1]!],
    };
    const edited = async (user: ReturnType<typeof userEvent.setup>) => {
      const first = await screen.findByTestId('contact-editor-first-name');
      await user.type(first, '{Backspace}');
      await user.type(screen.getByTestId('contact-editor-last-name'), 'i');
      await user.click(screen.getByTestId('contact-editor-channel-call'));
      await user.click(screen.getByTestId('contact-editor-primary-2'));
    };
    const field = (id: string) => screen.getByTestId(`contact-editor-${id}`);

    it('says what they saved under each, opening the folded step, and stops nothing', async () => {
      const user = userEvent.setup();
      const onDone = vi.fn();
      const change = renderLive({ onDone });
      await edited(user);
      await user.click(field('step-preferences-trigger'));
      change({ value: SAVED });

      expect(field('step-identity')).toHaveAttribute('data-status', 'open');
      expect(field('first-name')).toHaveValue('Rhe');
      const said = (id: string, words: string) => {
        expect(field(id)).toHaveAccessibleDescription(words);
        expect(field(id)).toBeValid();
      };
      said('first-name', `Someone else saved: ${fsi('Meera')}`);
      said('last-name', 'Someone else removed the last name');
      said('mobile-1', `Someone else set as primary: ${lri('+91 97123 00001')}`);
      expect(field('channel')).toHaveAccessibleDescription(
        `Someone else saved: ${fsi('Instagram')}`,
      );
      expect(screen.getByText(/Meera/).closest('output')).not.toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();

      await user.click(field('done'));
      expect(onDone).toHaveBeenCalledOnce();
      expect(onDone.mock.lastCall?.[0]).toMatchObject({
        firstName: 'Rhe',
        lastName: 'Shahi',
        defaultChannel: 'call',
      });
    });

    it('goes once the field holds the same, and with a later save', async () => {
      const user = userEvent.setup();
      const change = renderLive({});
      await edited(user);
      change({ value: SAVED });
      await user.clear(field('last-name'));
      expect(field('last-name')).not.toHaveAccessibleDescription();
      await user.click(field('channel-instagram'));
      expect(field('channel')).not.toHaveAccessibleDescription();

      // Read again: another first name, the same main number.
      change({ value: { ...SAVED, firstName: 'Mira' } });
      expect(field('first-name')).toHaveAccessibleDescription(
        `Someone else saved: ${fsi('Mira')}`,
      );
      expect(field('mobile-1')).toHaveAccessibleDescription(/set as primary/);
    });

    it('never calls this form’s own landed save someone else’s', async () => {
      const user = userEvent.setup();
      const change = renderLive({});
      const first = await screen.findByTestId('contact-editor-first-name');
      await user.type(first, 'aa');
      const sent = { ...RHEA, firstName: 'Rheaa' };
      change({ value: sent, joinFrom: sent });
      expect(first).toHaveValue('Rheaaa');
      expect(first).not.toHaveAccessibleDescription();
      expect(screen.queryByText(/Someone else/)).toBeNull();
    });
  });

  it('shows the focus on a list’s own message', async () => {
    const user = userEvent.setup();
    const phones = Array.from({ length: 6 }, (_, at) => ({
      digits: `982501124${at}`,
      whatsapp: true,
    }));
    renderWithProviders(<Harness value={{ ...RHEA, phones }} />);
    await user.click(await screen.findByTestId('contact-editor-done'));
    const message = screen.getByText('At most 5 numbers · remove one');
    await waitFor(() => expect(message).toHaveFocus());
    expect(message).toHaveClass('focus:underline');
    expect(message).not.toHaveClass('outline-none');
  });

  it('copies the record’s ID from its chip', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderWithProviders(<Harness />);

    await user.click(await screen.findByTestId('contact-editor-id'));
    expect(writeText).toHaveBeenCalledWith('#2365');
    // The clipboard takes the bare id; the toast isolates it left to right.
    expect(notifyMock.success).toHaveBeenCalledWith(`Contact ID ${lri('#2365')} copied`);
    expect(screen.getByText('#2365')).toHaveAttribute('dir', 'ltr');
  });

  it('offers the band’s actions for a known contact, closing the editor first', async () => {
    const user = userEvent.setup();
    const onNewLead = vi.fn();
    const onOpenPatientFile = vi.fn();
    const { unmount } = renderWithProviders(
      <Harness onNewLead={onNewLead} onNewAppointment={vi.fn()} />,
    );

    expect(await screen.findByTestId('contact-editor-new-appointment')).toBeVisible();
    await user.click(screen.getByTestId('contact-editor-new-lead'));
    expect(onNewLead).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByTestId('contact-editor')).toBeNull());
    unmount();

    renderWithProviders(
      <Harness
        record={{ kind: 'patient', displayId: '#3508' }}
        onOpenPatientFile={onOpenPatientFile}
        onNewPatient={vi.fn()}
      />,
    );
    const band = await screen.findByTestId('contact-editor-band');
    expect(band).toHaveClass('bg-tone-sage-tint');
    // A patient is offered no "+ Patient"; the name opens the file.
    expect(screen.queryByTestId('contact-editor-new-patient')).toBeNull();
    await user.click(within(band).getByRole('button', { name: /Rhea Shah/ }));
    expect(onOpenPatientFile).toHaveBeenCalledOnce();
  });

  it('shows the linked notice with its Undo', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();
    renderWithProviders(
      <Harness
        linked={{
          text: 'Linked to Rhea Shah · Patient #3508 · channels and preferences reused',
          onUndo,
        }}
      />,
    );

    const notice = await screen.findByTestId('contact-editor-linked');
    await user.click(within(notice).getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledOnce();
  });

  it('has no accessibility violations, its errors shown or not', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const dialog = await screen.findByRole('dialog', { name: 'Edit contact' });
    expect(await axeForDialog(dialog)).toHaveNoViolations();
    await user.clear(screen.getByTestId('contact-editor-first-name'));
    await user.type(screen.getByRole('textbox', { name: 'Mobile 2' }), '{Backspace}');
    await user.click(screen.getByTestId('contact-editor-done'));
    expect(screen.getByRole('textbox', { name: 'Mobile 2' })).toBeInvalid();
    expect(await axeForDialog(dialog)).toHaveNoViolations();
  });
});
