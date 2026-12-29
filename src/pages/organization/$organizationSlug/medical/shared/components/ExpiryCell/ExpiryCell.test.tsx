import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm, useWatch } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/shared/components/ui/tooltip.tsx';

import { ExpiryCell } from './ExpiryCell.tsx';

/** One cell of a form that reports its value. */
function Harness({ onValue }: { onValue: (value: string) => void }) {
  const form = useForm({ defaultValues: { expiry: '' } });
  onValue(useWatch({ control: form.control, name: 'expiry' }));
  return (
    <TooltipProvider>
      <ExpiryCell control={form.control} name="expiry" label="Expiry" testId="expiry" />
    </TooltipProvider>
  );
}

describe('ExpiryCell (bug 87)', () => {
  it('keeps the full year while it is typed, and shows the month as "06/28" once left', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    const cell = screen.getByRole('textbox', { name: 'Expiry' });
    await user.type(cell, '6/2028');
    expect(cell).toHaveValue('6/2028');
    await user.tab();
    expect(cell).toHaveValue('06/28');
    expect(onValue).toHaveBeenLastCalledWith('06/28');
  });

  it('leaves what is no month as typed, never cut to one', async () => {
    const user = userEvent.setup();
    render(<Harness onValue={vi.fn()} />);
    const cell = screen.getByTestId('expiry');
    await user.click(cell);
    await user.paste('30/06/2028 lot 9');
    await user.tab();
    expect(cell).toHaveValue('30/06/2028 l');
  });
});
