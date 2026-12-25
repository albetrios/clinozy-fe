import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import { RecordDrawer } from '@/shared/components/RecordDrawer/index.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/components/ui/dropdown-menu.tsx';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

/** A row's menu and a plain button, each opening the drawer and the confirm from state. */
function Harness() {
  const [open, setOpen] = useState<'drawer' | 'confirm' | null>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setOpen('drawer')}>Edit</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen('confirm')}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" onClick={() => setOpen('drawer')}>
        Open drawer
      </button>
      <RecordDrawer
        open={open === 'drawer'}
        onClose={() => setOpen(null)}
        title="Edit lead"
        hideFooter
      >
        <p>Body</p>
      </RecordDrawer>
      <ConfirmDialog
        open={open === 'confirm'}
        onOpenChange={() => setOpen(null)}
        title="Delete this lead?"
        onConfirm={() => undefined}
      />
    </>
  );
}

describe('useOpenerFocus', () => {
  it.each([
    ['a drawer', 'Edit', 'dialog'],
    ['a confirm', 'Delete', 'alertdialog'],
  ])(
    'gives focus back to the menu’s button after %s it opened',
    async (_case, item, role) => {
      // Regression: the menu row that opened it was remembered, and it is gone by then, so
      // focus fell to the page and a keyboard user started again from the top.
      const user = userEvent.setup();
      renderWithProviders(<Harness />);
      const trigger = await screen.findByRole('button', { name: 'Actions' });
      trigger.focus();
      await user.keyboard('{Enter}');
      await user.click(await screen.findByRole('menuitem', { name: item }));
      await screen.findByRole(role);

      await user.keyboard('{Escape}');

      await waitFor(() => expect(screen.queryByRole(role)).not.toBeInTheDocument());
      await waitFor(() => expect(trigger).toHaveFocus());
    },
  );

  it('gives focus back to a plain opener', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const opener = await screen.findByRole('button', { name: 'Open drawer' });
    await user.click(opener);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
