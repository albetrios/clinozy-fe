import { screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

/**
 * A form drawer with something typed asks before it closes: `leave` (its Cancel, × or Esc) raises
 * "Discard changes?", and "Keep editing" puts the member back on the form.
 */
export async function expectAsksAndKeeps(user: UserEvent, leave: () => Promise<void>) {
  await leave();
  expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(
    'Discard changes?',
  );
  await user.click(screen.getByTestId('confirm-cancel'));
  await waitFor(() =>
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument(),
  );
}

/** The same way out, answered "Discard". */
export async function discardThrough(user: UserEvent, leave: () => Promise<void>) {
  await leave();
  await user.click(await screen.findByTestId('confirm-accept'));
}
