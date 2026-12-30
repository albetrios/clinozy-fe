import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import {
  NOT_ASKED_ALLERGIES,
  type PatientAllergies,
} from '@/shared/api/app/patient-allergies.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';

import { type AllergiesEntry, AllergiesInput } from './AllergiesInput.tsx';

/** Every entry the input handed on; {@link latest} is the last one. */
const changes = vi.fn<(entry: AllergiesEntry) => void>();
const latest = () => changes.mock.lastCall?.[0];

beforeEach(() => {
  changes.mockReset();
});

function Controlled({
  allergies = NOT_ASKED_ALLERGIES,
  ...props
}: {
  allergies?: PatientAllergies;
  canMarkNone?: boolean;
}) {
  const [entry, setEntry] = useState<AllergiesEntry>({ allergies, draft: '' });
  return (
    <AllergiesInput
      id="allergies"
      inputLabel="Allergies"
      value={entry}
      onChange={(next) => {
        changes(next);
        setEntry(next);
      }}
      testId="allergies"
      {...props}
    />
  );
}

const listed = (...items: string[]): PatientAllergies => ({ state: 'listed', items });
const input = () => screen.getByTestId('allergies-input');
const none = () => screen.getByTestId('allergies-none-noneKnown');
const chips = () =>
  screen.queryAllByTestId('allergies-chip').map((chip) => chip.textContent);

describe('AllergiesInput (bug 69)', () => {
  it('adds on Enter, on a comma and on Add, back in the box each time', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    expect(screen.getByText('Not asked yet')).toBeVisible();
    await user.type(input(), 'penicillin{Enter}');
    await user.type(input(), 'Latex,');
    await user.type(input(), 'Iodine');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(latest()).toEqual({
      allergies: listed('Penicillin', 'Latex', 'Iodine'),
      draft: '',
    });
    expect(input()).toHaveFocus();
    expect(screen.queryByText('Not asked yet')).not.toBeInTheDocument();
  });

  it('adds once on a double Enter and a double click', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.type(input(), 'Latex{Enter}{Enter}');
    await user.type(input(), 'Iodine');
    await user.dblClick(screen.getByRole('button', { name: 'Add' }));
    expect(latest()?.allergies).toEqual(listed('Latex', 'Iodine'));
  });

  it('says a repeat is on the list already, and adds nothing', async () => {
    const user = userEvent.setup();
    render(<Controlled allergies={listed('Sulfa drugs')} />);
    await user.type(input(), 'sulfa  DRUGS{Enter}');
    expect(latest()).toEqual({ allergies: listed('Sulfa drugs'), draft: '' });
    expect(screen.getByRole('status')).toHaveTextContent('already on the list');
  });

  it('takes a pasted list, the last one waiting in the box', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(input());
    await user.paste('Latex, Iodine, Asp');
    expect(latest()).toEqual({ allergies: listed('Latex', 'Iodine'), draft: 'Asp' });
  });

  it.each(['Penicillin\nLatex\nIodine\n', 'Penicillin\r\nLatex\r\n\r\nIodine\r\n'])(
    'splits a list pasted with line breaks: %j',
    async (text) => {
      const user = userEvent.setup();
      render(<Controlled />);
      await user.click(input());
      await user.paste(text);
      expect(latest()).toEqual({
        allergies: listed('Penicillin', 'Latex', 'Iodine'),
        draft: '',
      });
    },
  );

  it('pastes lines into the typed text where the cursor is', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.type(input(), 'Peni');
    await user.paste('cillin\nLat');
    expect(latest()).toEqual({ allergies: listed('Penicillin'), draft: 'Lat' });
  });

  it('leaves an input method’s Enter and comma to its word', () => {
    render(<Controlled />);
    fireEvent.compositionStart(input());
    fireEvent.input(input(), { target: { value: 'ペニシリン、' }, isComposing: true });
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
    expect(chips()).toEqual([]);
    fireEvent.compositionEnd(input());
    expect(latest()).toEqual({ allergies: listed('ペニシリン'), draft: '' });
  });

  it('removes a chip by its name, the focus on the next one, then the box', async () => {
    const user = userEvent.setup();
    render(<Controlled allergies={listed('Latex', 'Iodine')} />);
    await user.click(screen.getByRole('button', { name: `Remove ${fsi('Latex')}` }));
    expect(screen.getByRole('button', { name: `Remove ${fsi('Iodine')}` })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(input()).toHaveFocus();
    expect(latest()?.allergies).toEqual(NOT_ASKED_ALLERGIES);
  });

  it('keeps "No known allergies" and the list apart', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(none());
    expect(none()).toHaveAttribute('aria-pressed', 'true');
    expect(latest()?.allergies).toEqual({ state: 'noneKnown' });
    // An allergy after all
    await user.type(input(), 'Latex{Enter}');
    expect(latest()?.allergies).toEqual(listed('Latex'));
    expect(none()).toBeDisabled();
    expect(screen.getByText('To choose this, remove the allergies first')).toBeVisible();
    await user.click(screen.getByRole('button', { name: `Remove ${fsi('Latex')}` }));
    await user.click(none());
    await user.click(none());
    expect(latest()?.allergies).toEqual(NOT_ASKED_ALLERGIES);
  });

  it('is off while an allergy is typed, and gone where the server cannot keep it', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Controlled />);
    await user.type(input(), 'Lat');
    expect(none()).toBeDisabled();
    rerender(<Controlled canMarkNone={false} />);
    expect(screen.queryByTestId('allergies-none-noneKnown')).not.toBeInTheDocument();
  });

  it('says the limits in words and keeps what was typed', async () => {
    const user = userEvent.setup();
    const items = Array.from({ length: 30 }, (_, index) => `Allergy ${index}`);
    render(<Controlled allergies={listed(...items)} />);
    await user.type(input(), 'Latex{Enter}');
    expect(latest()?.draft).toBe('Latex');
    expect(screen.getByRole('alert')).toHaveTextContent('Up to 30 allergies');
    expect(input()).toBeInvalid();
    await user.clear(input());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    act(() => fireEvent.change(input(), { target: { value: 'x'.repeat(121) } }) as never);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Keep each allergy to 120 characters or fewer',
    );
  });

  it('names its parts for a screen reader', async () => {
    const { container } = render(<Controlled allergies={listed('Latex', 'Latex')} />);
    const list = screen.getByRole('list', { name: 'Allergies' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect((await axe(container)).violations).toEqual([]);
  });
});
