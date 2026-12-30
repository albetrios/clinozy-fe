import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { FirstPayment } from '@/shared/hooks/useSubscription/index.ts';

import { BillingFirstPayment } from './BillingFirstPayment.tsx';

function renderState(state: FirstPayment['state']) {
  const onRetry = vi.fn();
  const view = render(
    <BillingFirstPayment state={state} planName="Growth" onRetry={onRetry} />,
  );
  return { ...view, onRetry };
}

describe('BillingFirstPayment', () => {
  it.each([
    ['none', "Your first payment hasn't gone through yet."],
    ['form', "Your first payment hasn't gone through yet."],
    ['checking', 'Checking your payment…'],
    ['gone', 'This payment can no longer be completed. Choose a plan again.'],
    ['unavailable', "We couldn't open the payment step."],
  ] as const)('%s reads as a line', (state, words) => {
    renderState(state);
    expect(screen.getByTestId('billing-notice')).toHaveTextContent(words);
    expect(screen.queryByTestId('billing-payment-status')).not.toBeInTheDocument();
  });

  it('offers "Try again" when the payment step did not open', async () => {
    const { onRetry } = renderState('unavailable');
    await userEvent.setup().click(screen.getByTestId('billing-payment-retry'));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('never calls a payment received that is still being processed', () => {
    renderState('processing');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your payment is being processed',
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(/received/i);
  });

  it.each(['received', 'unavailable'] as const)(
    'has no axe violations (%s)',
    async (state) => {
      const { container } = renderState(state);
      expect(await axe(container)).toHaveNoViolations();
    },
  );
});
