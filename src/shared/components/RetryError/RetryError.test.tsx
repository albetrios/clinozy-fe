import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { axe } from 'vitest-axe';

import { RetryError } from './RetryError.tsx';

describe('RetryError', () => {
  it('renders default "Something went wrong." message', () => {
    render(<RetryError onRetry={() => {}} />);
    expect(screen.getByText('Something went wrong.')).toBeInTheDocument();
  });

  it('renders custom message', () => {
    render(<RetryError message="Custom error message" onRetry={() => {}} />);
    expect(screen.getByText('Custom error message')).toBeInTheDocument();
  });

  it('calls onRetry when button is clicked', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<RetryError onRetry={onRetry} />);

    const button = screen.getByRole('button', { name: /try again/i });
    await user.click(button);

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows loading state when isRetrying=true', () => {
    render(<RetryError onRetry={() => {}} isRetrying />);
    const button = screen.getByRole('button', { name: /try again/i });
    expect(button).toHaveAttribute('aria-busy', 'true');
    // Never `disabled`: a disabled button drops the keyboard's focus.
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
  });

  it('keeps the focus on "Try again" while it reads, and presses once', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(<RetryError onRetry={onRetry} />);
    const button = screen.getByRole('button', { name: /try again/i });
    await user.click(button);
    rerender(<RetryError onRetry={onRetry} isRetrying />);
    await user.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(button).toHaveFocus();
  });

  it('leaves the focus in the box the content came into', async () => {
    const box = (content: ReactNode) => <section aria-label="Tasks">{content}</section>;
    const { rerender } = render(box(<RetryError onRetry={() => {}} />));
    screen.getByRole('button', { name: /try again/i }).focus();
    rerender(box(<p>Rebook Vikram</p>));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Tasks' })).toHaveFocus(),
    );
  });

  it('takes no focus it did not have', async () => {
    const box = (content: ReactNode) => (
      <section aria-label="Tasks">
        <input aria-label="Search" />
        {content}
      </section>
    );
    const { rerender } = render(box(<RetryError onRetry={() => {}} />));
    screen.getByRole('textbox').focus();
    rerender(box(<p>Rebook Vikram</p>));
    await Promise.resolve();
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('says a second failure again, though its words are the same', () => {
    const { rerender } = render(<RetryError message="Could not load data." />);
    const first = screen.getByText('Could not load data.');
    rerender(<RetryError message="Could not load data." isRetrying />);
    rerender(<RetryError message="Could not load data." />);
    expect(screen.getByText('Could not load data.')).not.toBe(first);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<RetryError onRetry={() => {}} />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("leads with the design's 40px tile in the blush tone of trouble", () => {
    const { container } = render(<RetryError onRetry={() => {}} />);
    const tile = container.querySelector('[aria-hidden="true"]');
    expect(tile).toHaveClass('size-10', 'rounded-xl', 'bg-tone-blush');
    expect(screen.getByText('Something went wrong.')).toHaveClass('text-detail');
  });
});
