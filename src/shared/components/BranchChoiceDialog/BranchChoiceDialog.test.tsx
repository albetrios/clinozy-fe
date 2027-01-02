import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';

import { askBranchChoice } from './branch-choice-store.ts';
import { BranchChoiceDialog } from './BranchChoiceDialog.tsx';
import { BranchChoiceSlot } from './BranchChoiceSlot.tsx';

const MAIN = { id: 'brn_main0000000000000000', name: 'Main' };
const NORTH = { id: 'brn_north000000000000000', name: 'North' };

describe('BranchChoiceDialog', () => {
  it('lists the branches as radios, the home branch picked and marked', async () => {
    const { baseElement } = render(
      <BranchChoiceDialog
        request={{ branches: [MAIN, NORTH], homeBranchId: MAIN.id }}
        onChoose={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const group = screen.getByRole('radiogroup', { name: 'Branch of the visit' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Main/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'North' })).not.toBeChecked();
    expect(screen.getByText('Patient’s home branch')).toBeInTheDocument();
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
  });

  it('answers the branch picked, by keyboard', async () => {
    const onChoose = vi.fn();
    const user = userEvent.setup();
    render(
      <BranchChoiceDialog
        request={{ branches: [MAIN, NORTH], homeBranchId: null }}
        onChoose={onChoose}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId('branch-choice-confirm')).toBeDisabled();
    screen.getByTestId(`branch-choice-option-${MAIN.id}`).focus();
    await user.keyboard('[Space]{ArrowDown}[Space]');
    await user.click(screen.getByTestId('branch-choice-confirm'));
    expect(onChoose).toHaveBeenCalledWith(NORTH.id);
  });

  it('Esc is a cancel: nothing is picked', async () => {
    const onChoose = vi.fn();
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(
      <BranchChoiceDialog
        request={{ branches: [MAIN, NORTH], homeBranchId: MAIN.id }}
        onChoose={onChoose}
        onCancel={onCancel}
      />,
    );
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe('askBranchChoice in the BranchChoiceSlot', () => {
  it('answers the branch picked, then null on a cancel', async () => {
    const user = userEvent.setup();
    render(<BranchChoiceSlot />);
    let picked: Promise<string | null> = Promise.resolve(null);
    act(() => {
      picked = askBranchChoice({ branches: [MAIN, NORTH], homeBranchId: NORTH.id });
    });
    await user.click(await screen.findByTestId('branch-choice-confirm'));
    await expect(picked).resolves.toBe(NORTH.id);
    await waitFor(() => expect(screen.queryByTestId('branch-choice-dialog')).toBeNull());

    act(() => {
      picked = askBranchChoice({ branches: [MAIN, NORTH], homeBranchId: null });
    });
    await user.click(await screen.findByTestId('branch-choice-cancel'));
    await expect(picked).resolves.toBeNull();
  });

  it('a late close of an answered question never cancels the next one', async () => {
    const user = userEvent.setup();
    render(<BranchChoiceSlot />);
    let next: Promise<string | null> | null = null;
    act(() => {
      // As soon as the first is answered, the next question is asked.
      void askBranchChoice({ branches: [MAIN, NORTH], homeBranchId: MAIN.id }).then(
        () => {
          next = askBranchChoice({ branches: [MAIN, NORTH], homeBranchId: NORTH.id });
        },
      );
    });
    await user.click(await screen.findByTestId('branch-choice-confirm'));
    await waitFor(() => expect(next).not.toBeNull());
    // The first dialog's own close came after: the next question is still open.
    const settled = vi.fn();
    void next?.then(settled);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(settled).not.toHaveBeenCalled();
    expect(screen.getByTestId('branch-choice-dialog')).toBeInTheDocument();
    await user.click(screen.getByTestId('branch-choice-confirm'));
    await expect(next).resolves.toBe(NORTH.id);
  });

  it('answers null when the slot leaves, and refuses to ask without one — never a guess', async () => {
    const { unmount } = render(<BranchChoiceSlot />);
    let picked: Promise<string | null> = Promise.resolve(null);
    act(() => {
      picked = askBranchChoice({ branches: [MAIN, NORTH], homeBranchId: null });
    });
    await screen.findByTestId('branch-choice-dialog');
    unmount();
    await expect(picked).resolves.toBeNull();
    await expect(
      askBranchChoice({ branches: [MAIN, NORTH], homeBranchId: null }),
    ).rejects.toThrow('no BranchChoiceSlot');
  });
});
