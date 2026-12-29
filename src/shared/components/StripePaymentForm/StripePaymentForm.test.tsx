import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

const confirmPayment = vi.fn();
const confirmSetup = vi.fn();
const retrievePaymentIntent = vi.fn();
const retrieveSetupIntent = vi.fn();
const useStripeMock = vi.fn();
const useElementsMock = vi.fn();

vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PaymentElement: () => <div data-testid="payment-element" />,
  useStripe: () => useStripeMock(),
  useElements: () => useElementsMock(),
}));

vi.mock('@/shared/billing/load-stripe.ts', () => ({
  getStripePromise: vi.fn(async () => ({})),
}));

import { StripePaymentForm } from './StripePaymentForm.tsx';

describe('StripePaymentForm', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useStripeMock.mockReturnValue({
      confirmPayment,
      confirmSetup,
      retrievePaymentIntent,
      retrieveSetupIntent,
    });
    useElementsMock.mockReturnValue({});
    confirmPayment.mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    confirmSetup.mockResolvedValue({
      setupIntent: { status: 'succeeded', payment_method: 'pm_new' },
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <StripePaymentForm
        clientSecret="pi_test_secret"
        onComplete={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('confirms payment and calls onComplete when Stripe succeeds', async () => {
    const onComplete = vi.fn();
    const user = userEvent.setup();
    render(
      <StripePaymentForm
        clientSecret="pi_test_secret"
        onComplete={onComplete}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('stripe-payment-submit'));
    expect(confirmPayment).toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('received');
  });

  it('shows an error when Stripe returns a failure', async () => {
    confirmPayment.mockResolvedValue({
      error: { type: 'card_error', message: 'Card declined' },
    });
    const user = userEvent.setup();
    render(
      <StripePaymentForm
        clientSecret="pi_test_secret"
        onComplete={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('stripe-payment-submit'));
    expect(screen.getByTestId('stripe-payment-error')).toHaveTextContent('Card declined');
  });

  it('confirms setup and calls onComplete for setup intent', async () => {
    const onComplete = vi.fn();
    const user = userEvent.setup();
    render(
      <StripePaymentForm
        clientSecret="seti_test_secret"
        intent="setup"
        onComplete={onComplete}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('stripe-payment-submit'));
    expect(confirmSetup).toHaveBeenCalled();
    // The card's own id: nobody has to guess which one was added.
    expect(onComplete).toHaveBeenCalledExactlyOnceWith('pm_new');
  });

  async function pay() {
    const onComplete = vi.fn();
    render(
      <StripePaymentForm
        clientSecret="pi_test_secret"
        onComplete={onComplete}
        onCancel={vi.fn()}
      />,
    );
    await userEvent.setup().click(screen.getByTestId('stripe-payment-submit'));
    return onComplete;
  }

  it('tells a payment that the bank still works on from one that is in', async () => {
    confirmPayment.mockResolvedValue({ paymentIntent: { status: 'processing' } });
    expect(await pay()).toHaveBeenCalledExactlyOnceWith('processing');
  });

  it.each([
    ['succeeded', 'received'],
    ['processing', 'processing'],
    ['canceled', 'gone'],
  ])(
    'a form left open on a %s payment ends as %s, not as an error',
    async (status, outcome) => {
      confirmPayment.mockResolvedValue({
        error: {
          type: 'invalid_request_error',
          code: 'payment_intent_unexpected_state',
          message: `This PaymentIntent's status is ${status}.`,
          payment_intent: { status },
        },
      });
      expect(await pay()).toHaveBeenCalledExactlyOnceWith(outcome);
      expect(screen.queryByTestId('stripe-payment-error')).not.toBeInTheDocument();
    },
  );

  it('reads the payment when the answer to paying got lost', async () => {
    confirmPayment.mockResolvedValue({ error: { type: 'api_connection_error' } });
    retrievePaymentIntent.mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
    expect(await pay()).toHaveBeenCalledExactlyOnceWith('received');
    expect(retrievePaymentIntent).toHaveBeenCalledWith('pi_test_secret');
  });

  it('keeps the form and claims nothing when Stripe throws and cannot be read', async () => {
    confirmPayment.mockRejectedValue(new Error('boom'));
    retrievePaymentIntent.mockRejectedValue(new Error('boom'));
    expect(await pay()).not.toHaveBeenCalled();
    expect(screen.getByTestId('stripe-payment-error')).toHaveTextContent(
      "The payment couldn't be completed. Try again.",
    );
    expect(screen.getByTestId('stripe-payment-submit')).toBeEnabled();
  });

  it('opens on the reason of a try that was refused', () => {
    render(
      <StripePaymentForm
        clientSecret="pi_test_secret"
        refusal="Your card was declined."
        onComplete={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Your card was declined.');
  });

  it('confirms once for a double press', async () => {
    let answer: ((value: unknown) => void) | undefined;
    confirmPayment.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(
      <StripePaymentForm
        clientSecret="pi_test_secret"
        onComplete={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const submit = screen.getByTestId('stripe-payment-submit');
    act(() => {
      submit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      submit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(confirmPayment).toHaveBeenCalledOnce();
    await act(async () => answer?.({ paymentIntent: { status: 'succeeded' } }));
  });
});
