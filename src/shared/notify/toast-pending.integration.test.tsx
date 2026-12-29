import { act, render, screen } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/shared/components/ui/sheet.tsx';

// A slow or lost connection: the renderer (and its layer branch) never comes.
vi.mock('./notify-runtime.tsx', () => new Promise(() => undefined));

import { AppToaster } from './AppToaster.tsx';
import { notify } from './notify.ts';

afterEach(() => {
  act(() => {
    notify.dismiss();
  });
});

it('a press on a toast shown before the renderer came leaves the open drawer alone', async () => {
  // jsdom applies no Tailwind: see `toast-layer.integration.test.tsx`.
  const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
  const onOpenChange = vi.fn();
  const reload = vi.fn();
  render(<AppToaster />);
  render(
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetTitle>Receive goods</SheetTitle>
        <SheetDescription>Tick what arrived</SheetDescription>
      </SheetContent>
    </Sheet>,
  );
  act(() => {
    notify.error('Someone else saved this meanwhile.', {
      id: 'stale',
      action: { label: 'Reload', onClick: reload },
    });
  });
  const text = screen.getByText('Someone else saved this meanwhile.');
  expect(text.closest('[data-sonner-toast]')).toBeNull();

  await user.click(text);
  expect(onOpenChange).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reload' }));
  expect(reload).toHaveBeenCalledOnce();
  expect(onOpenChange).not.toHaveBeenCalled();
});
