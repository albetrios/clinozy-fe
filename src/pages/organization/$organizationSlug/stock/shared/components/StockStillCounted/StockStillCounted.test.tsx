import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { stockItemRow } from '@/tests/utils/stock-doubles.ts';

import { StockStillCounted } from './StockStillCounted.tsx';

it('says what the stock was, and counts against the stock now only when pressed', async () => {
  const onConfirm = vi.fn();
  render(
    <StockStillCounted
      item={stockItemRow()}
      seenMilli={3000}
      counted="2.5 tube"
      onConfirm={onConfirm}
      testId="still"
    />,
  );
  expect(screen.getByText('Was 3 tube when you counted')).toBeInTheDocument();
  expect(onConfirm).not.toHaveBeenCalled();
  // Read out in a list of many rows, the button names its item
  await userEvent.click(
    screen.getByRole('button', { name: 'Still 2.5 tube · Soframycin 30 gm' }),
  );
  expect(onConfirm).toHaveBeenCalledOnce();
});
