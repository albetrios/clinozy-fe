import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';

import { StockBarCell } from './StockBarCell.tsx';

describe('StockBarCell', () => {
  it('says the level and fills the bar to the stock in the level ink', async () => {
    const { container } = render(
      <StockBarCell label="2 in stock · Low" percent={20} tone="butter" />,
    );
    expect(screen.getByText('2 in stock · Low')).toBeVisible();
    const fill = screen.getByTestId('stock-bar-fill');
    expect(fill.style.getPropertyValue('--fill')).toBe('20%');
    expect(fill).toHaveClass('bg-tone-butter-foreground');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says what the line leaves out on its own line, only when there is something', () => {
    const { rerender } = render(
      <StockBarCell
        label="0 in stock · Out"
        note="10 expired"
        percent={0}
        tone="blush"
      />,
    );
    expect(screen.getByText('0 in stock · Out')).toBeVisible();
    expect(screen.getByText('10 expired')).toBeVisible();
    rerender(
      <StockBarCell label="4 in stock · OK" note={null} percent={40} tone="sage" />,
    );
    expect(screen.queryByText('10 expired')).not.toBeInTheDocument();
  });

  it('keeps the fill inside the bar', () => {
    render(<StockBarCell label="40 in stock · OK" percent={140} tone="sage" />);
    expect(screen.getByTestId('stock-bar-fill').style.getPropertyValue('--fill')).toBe(
      '100%',
    );
  });
});
