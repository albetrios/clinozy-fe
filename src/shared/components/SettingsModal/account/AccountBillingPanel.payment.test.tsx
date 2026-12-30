import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  BillingPaymentMethod,
  BillingSubscription,
} from '@/shared/api/billing-contracts.ts';
import { billingQueryKeys } from '@/shared/api/billing-query-keys.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { meContextQueryKey } from '@/shared/tenancy/me-context.ts';

/**
 * The first payment and the unpaid plan through the real hooks and the real form: clinozy-be and
 * Stripe are the two mocks, each with a state the test moves.
 */
const { api, stripe, toast, navigateMock, elementsSecrets, paymentsOn } = vi.hoisted(
  () => ({
    api: {
      getActiveSubscription: vi.fn(),
      listBillingPlans: vi.fn(),
      listBillingInvoices: vi.fn(),
      listBillingPaymentMethods: vi.fn(),
      getSubscriptionPaymentSetup: vi.fn(),
      changeSubscriptionPlan: vi.fn(),
      createSubscription: vi.fn(),
      cancelSubscription: vi.fn(),
      retryOverduePayment: vi.fn(),
      makeDefaultPaymentMethod: vi.fn(),
      createPaymentMethodSetup: vi.fn(),
    },
    stripe: {
      confirmPayment: vi.fn(),
      confirmSetup: vi.fn(),
      retrievePaymentIntent: vi.fn(),
      retrieveSetupIntent: vi.fn(),
    },
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    navigateMock: vi.fn(),
    /** The client secrets a form was mounted with, in order. */
    elementsSecrets: [] as string[],
    paymentsOn: { current: true },
  }),
);

vi.mock('@/shared/api/billing-api.ts', () => api);
vi.mock('@/shared/notify/index.ts', () => ({ notify: toast }));
vi.mock('@/shared/billing/stripe-config.ts', () => ({
  isStripeEnabled: () => paymentsOn.current,
}));
vi.mock('@/shared/billing/load-stripe.ts', () => ({
  getStripePromise: async () => stripe,
}));
vi.mock('@stripe/react-stripe-js', async () => {
  const { useState } = await import('react');
  return {
    // As Stripe's own: a form keeps the secret it was made with.
    Elements: ({
      children,
      options,
    }: {
      children: ReactNode;
      options: { clientSecret: string };
    }) => {
      const [secret] = useState(() => {
        elementsSecrets.push(options.clientSecret);
        return options.clientSecret;
      });
      return <div data-testid={`elements-${secret}`}>{children}</div>;
    },
    PaymentElement: () => null,
    useStripe: () => stripe,
    useElements: () => ({}),
  };
});
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
  useBlocker: () => ({ proceed: vi.fn(), reset: vi.fn(), status: 'idle' }),
}));

import { AccountBillingPanel } from './AccountBillingPanel.tsx';
import {
  SEEDED_PLANS,
  subscriptionFixture,
} from './BillingPlanComparison/billing-plan.fixtures.ts';

/** What clinozy-be and Stripe hold. */
let server: {
  sub: BillingSubscription | null;
  setup: { clientSecret: string | null; paymentReceived: boolean };
  intent: { status: string; last_payment_error?: { message: string } | null };
  cards: BillingPaymentMethod[];
};

let client: QueryClient;

const unpaid = (overrides: Partial<BillingSubscription> = {}) =>
  subscriptionFixture({
    id: 'sub_old',
    planId: 'pln_growth',
    status: 'incomplete',
    ...overrides,
  });

const refusal = (status: number, reason: string) =>
  new HttpError('Refused', status, '/x', 'POST', { error: { reason, detail: reason } });

function mountPanel() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AccountBillingPanel />
    </QueryClientProvider>,
  );
}

/** Lets `ms` pass, with everything answered on the way. */
const pass = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));

async function openPanel() {
  const view = mountPanel();
  await pass(50);
  return view;
}

async function press(testId: string) {
  fireEvent.click(screen.getByTestId(testId));
  await pass(50);
}

const status = () => screen.queryByTestId('billing-payment-status');
const form = () => screen.queryByTestId('stripe-payment-form');
const reads = () => api.getActiveSubscription.mock.calls.length;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  elementsSecrets.length = 0;
  paymentsOn.current = true;
  window.history.replaceState({}, '', '/');
  server = {
    sub: unpaid(),
    setup: { clientSecret: 'pi_old', paymentReceived: false },
    intent: { status: 'requires_payment_method' },
    cards: [],
  };
  api.getActiveSubscription.mockImplementation(async () => server.sub);
  api.listBillingPlans.mockImplementation(async () => [...SEEDED_PLANS]);
  api.listBillingInvoices.mockResolvedValue([]);
  api.listBillingPaymentMethods.mockImplementation(async () => server.cards);
  api.getSubscriptionPaymentSetup.mockImplementation(async () => server.setup);
  stripe.retrievePaymentIntent.mockImplementation(async () => ({
    paymentIntent: server.intent,
  }));
  stripe.confirmPayment.mockImplementation(async () => {
    server.intent = { status: 'succeeded' };
    return { paymentIntent: server.intent };
  });
  useAuthStore.setState({
    user: { id: 'u', email: 'a@b.test', role: 'user' },
    isAuthenticated: true,
  });
  useOrganizationStore.setState({
    organizationId: `org_${'a'.repeat(21)}`,
    organizationType: 'TEAM',
    permissions: ['subscription:read', 'subscription:manage'],
    permissionsResolved: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Billing — after paying (bug 37)', () => {
  it('says "Payment received", drops the form, and turns active when Stripe’s message is 20 s late', async () => {
    const { container } = await openPanel();
    client.setQueryData(meContextQueryKey, {});
    await press('stripe-payment-submit');

    expect(status()).toHaveTextContent('Payment received');
    expect(form()).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent("hasn't gone through");
    expect(container).not.toHaveTextContent('incomplete');
    expect(screen.queryByTestId('billing-payment-slow')).not.toBeInTheDocument();

    await pass(20_000);
    expect(status()).toHaveTextContent('This can take a few minutes');
    expect(toast.success).not.toHaveBeenCalled();
    expect(client.getQueryState(meContextQueryKey)?.isInvalidated).toBe(false);

    server.sub = unpaid({ status: 'active' });
    await pass(3_100);
    expect(status()).not.toBeInTheDocument();
    expect(screen.getByTestId('billing-notice')).toHaveTextContent('Your plan renews on');
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      'Your Growth plan is active',
      expect.anything(),
    );
    // The read-only hold lives in me/context.
    expect(client.getQueryState(meContextQueryKey)?.isInvalidated).toBe(true);

    const seen = reads();
    await pass(60_000);
    expect(reads()).toBe(seen);
  });

  it('looks every 3 s for two minutes, then every 15 s, one look at a time', async () => {
    server.setup = { clientSecret: null, paymentReceived: true };
    await openPanel();
    let before = reads();
    await pass(60_000);
    expect(reads() - before).toBeGreaterThanOrEqual(19);
    expect(reads() - before).toBeLessThanOrEqual(20);
    await pass(75_000);
    before = reads();
    await pass(60_000);
    expect(reads() - before).toBe(4);

    // A look that is not answered yet is not followed by another.
    api.getActiveSubscription.mockReturnValue(new Promise(() => {}));
    before = reads();
    await pass(120_000);
    expect(reads() - before).toBe(1);
  });

  it('stops with the page, waits while the tab is hidden, and survives a look that fails', async () => {
    server.setup = { clientSecret: null, paymentReceived: true };
    const { unmount } = await openPanel();
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    let before = reads();
    await pass(30_000);
    expect(reads()).toBe(before);

    visibility.mockReturnValue('visible');
    api.getActiveSubscription.mockRejectedValueOnce(new Error('offline'));
    await pass(3_100);
    expect(reads()).toBeGreaterThan(before);
    expect(status()).toHaveTextContent('Payment received');

    unmount();
    before = reads();
    await pass(60_000);
    expect(reads()).toBe(before);
    visibility.mockRestore();
  });

  it('after a reload, or for a second person, shows the received payment, never an empty form', async () => {
    server.setup = { clientSecret: null, paymentReceived: true };
    await openPanel();
    expect(status()).toHaveTextContent('Payment received');
    expect(elementsSecrets).toEqual([]);
  });

  it('back from the bank’s page, clears the address and shows what Stripe has', async () => {
    window.history.replaceState(
      {},
      '',
      '/x?payment_intent_client_secret=pi_old&redirect_status=succeeded#settings/account/billing',
    );
    // clinozy-be still sees the bill as open; Stripe already has the money.
    server.intent = { status: 'succeeded' };
    await openPanel();
    expect(status()).toHaveTextContent('Payment received');
    expect(form()).not.toBeInTheDocument();
    expect(navigateMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: '.', replace: true, hash: true }),
    );

    server.sub = unpaid({ status: 'active' });
    await pass(3_100);
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it('never says received on the word of the address alone', async () => {
    window.history.replaceState(
      {},
      '',
      '/x?payment_intent_client_secret=pi_old&redirect_status=succeeded',
    );
    await openPanel();
    expect(status()).not.toBeInTheDocument();
    expect(form()).toBeInTheDocument();
  });

  it('back from a bank that refused, keeps the reason and the form', async () => {
    window.history.replaceState(
      {},
      '',
      '/x?payment_intent_client_secret=pi_old&redirect_status=failed',
    );
    server.intent = {
      status: 'requires_payment_method',
      last_payment_error: { message: 'Your bank refused the payment.' },
    };
    await openPanel();
    expect(screen.getByTestId('stripe-payment-error')).toHaveTextContent(
      'Your bank refused the payment.',
    );
  });

  it('a form left open on a paid bill ends as received, not as an error', async () => {
    await openPanel();
    // Paid in another tab since.
    server.intent = { status: 'succeeded' };
    stripe.confirmPayment.mockResolvedValue({
      error: {
        type: 'invalid_request_error',
        code: 'payment_intent_unexpected_state',
        message: 'unexpected state',
        payment_intent: server.intent,
      },
    });
    await press('stripe-payment-submit');
    expect(status()).toHaveTextContent('Payment received');
    expect(form()).not.toBeInTheDocument();
  });

  it('a refused card keeps its reason and the form', async () => {
    stripe.confirmPayment.mockResolvedValue({
      error: { type: 'card_error', message: 'Your card was declined.' },
    });
    await openPanel();
    await press('stripe-payment-submit');
    expect(screen.getByTestId('stripe-payment-error')).toHaveTextContent(
      'Your card was declined.',
    );
    expect(status()).not.toBeInTheDocument();
  });

  it('a payment being processed is not called received; it turns when Stripe’s does', async () => {
    stripe.confirmPayment.mockImplementation(async () => {
      server.intent = { status: 'processing' };
      return { paymentIntent: server.intent };
    });
    await openPanel();
    await press('stripe-payment-submit');
    expect(status()).toHaveAttribute('data-state', 'processing');
    expect(status()).not.toHaveTextContent('received');

    server.intent = {
      status: 'requires_payment_method',
      last_payment_error: { message: 'Insufficient funds.' },
    };
    await pass(3_200);
    expect(status()).not.toBeInTheDocument();
    expect(screen.getByTestId('stripe-payment-error')).toHaveTextContent(
      'Insufficient funds.',
    );
  });

  it('says in place that the payment step did not open, and opens it on "Try again"', async () => {
    api.getSubscriptionPaymentSetup.mockRejectedValueOnce(new Error('down'));
    await openPanel();
    expect(screen.getByTestId('billing-notice')).toHaveTextContent(
      "We couldn't open the payment step.",
    );
    await press('billing-payment-retry');
    expect(form()).toBeInTheDocument();
  });
});

describe('Billing — a plan that is not paid yet (bug 40)', () => {
  const replacement = unpaid({
    id: 'sub_new',
    planId: 'pln_starter',
    billingCycle: 'monthly',
  });

  beforeEach(() => {
    server.sub = unpaid({ planId: 'pln_pro', billingCycle: 'yearly' });
    api.changeSubscriptionPlan.mockImplementation(async () => {
      server.sub = replacement;
      server.setup = { clientSecret: 'pi_new', paymentReceived: false };
      return replacement;
    });
    api.cancelSubscription.mockImplementation(async () => {
      server.sub = null;
      return unpaid({ status: 'canceled' });
    });
  });

  async function choose(planId: string) {
    await press('billing-adjust-plan');
    await press('billing-cycle-monthly');
    await press(`plan-${planId}`);
  }

  it('pre-selects its cycle, and offers every plan and the other cycle of its own', async () => {
    await openPanel();
    await press('billing-adjust-plan');
    expect(screen.getByTestId('billing-cycle-yearly')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const own = screen.getByTestId('plan-card-pln_pro');
    expect(within(own).getByTestId('plan-chosen')).toBeDisabled();
    for (const id of ['pln_free', 'pln_starter', 'pln_growth']) {
      expect(screen.getByTestId(`plan-${id}`)).toBeEnabled();
    }
    await press('billing-cycle-monthly');
    expect(screen.getByTestId('plan-pln_pro')).toHaveTextContent('Switch to monthly');
    await press('plan-pln_pro');
    await press('plan-change-confirm-accept');
    expect(api.changeSubscriptionPlan).toHaveBeenCalledWith({
      subscriptionId: 'sub_old',
      planId: 'pln_pro',
      billingCycle: 'monthly',
      onlyIfUnpaid: true,
    });
  });

  it('opens the payment of the NEW subscription; a late answer about the old one is ignored', async () => {
    let answerOld: ((setup: typeof server.setup) => void) | undefined;
    await openPanel();
    api.getSubscriptionPaymentSetup.mockImplementation((id: string) =>
      id === 'sub_old'
        ? new Promise((resolve) => (answerOld = resolve))
        : Promise.resolve(server.setup),
    );
    void client.invalidateQueries({ queryKey: billingQueryKeys.all });
    await pass(10);

    await choose('pln_starter');
    await press('plan-change-confirm-accept');
    answerOld?.({ clientSecret: 'pi_old', paymentReceived: true });
    await pass(50);

    expect(api.changeSubscriptionPlan).toHaveBeenCalledExactlyOnceWith({
      subscriptionId: 'sub_old',
      planId: 'pln_starter',
      billingCycle: 'monthly',
      onlyIfUnpaid: true,
    });
    expect(elementsSecrets).toEqual(['pi_old', 'pi_new']);
    expect(screen.getByTestId('elements-pi_new')).toBeInTheDocument();
    expect(screen.queryByTestId('elements-pi_old')).not.toBeInTheDocument();
    expect(status()).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(
      'Starter chosen. Confirm the payment to start it.',
    );
  });

  it('Cancel drops it once for a double press, and the form does not come back', async () => {
    await openPanel();
    const cancel = screen.getByTestId('stripe-payment-cancel');
    act(() => {
      cancel.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      cancel.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await pass(5_000);
    expect(api.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_old', {
      onlyIfUnpaid: true,
    });
    expect(form()).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Free plan' })).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(
      'The unpaid Pro plan was dropped. Nothing was charged.',
      expect.anything(),
    );
  });

  it('Switch to Free drops it too, and promises no date', async () => {
    const { container } = await openPanel();
    expect(container).not.toHaveTextContent(/at period end|continues through/i);
    await choose('pln_free');
    expect(screen.getByTestId('plan-change-confirm')).not.toHaveTextContent(/until/);
    await press('plan-change-confirm-accept');
    expect(api.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_old', {
      onlyIfUnpaid: true,
    });
    expect(form()).not.toBeInTheDocument();
  });

  it.each([
    [
      'a change',
      async () => choose('pln_starter').then(() => press('plan-change-confirm-accept')),
    ],
    ['Cancel', async () => press('stripe-payment-cancel')],
  ])('%s refused because the bill got paid waits for the plan', async (_label, act_) => {
    api.changeSubscriptionPlan.mockRejectedValue(
      refusal(409, 'subscription_payment_received'),
    );
    api.cancelSubscription.mockRejectedValue(
      refusal(409, 'subscription_payment_received'),
    );
    await openPanel();
    await act_();
    expect(status()).toHaveTextContent('Payment received');
    expect(form()).not.toBeInTheDocument();
    expect(screen.queryByTestId('plan-change-confirm')).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledOnce();

    server.sub = unpaid({ planId: 'pln_pro', status: 'active' });
    await pass(3_100);
    expect(toast.success).toHaveBeenCalledWith(
      'Your Pro plan is active',
      expect.anything(),
    );
  });

  it('a replace that fails half-way shows Free with the plans to pick, and says the error', async () => {
    api.changeSubscriptionPlan.mockImplementation(async () => {
      server.sub = null;
      throw new HttpError('Unavailable', 503, '/x', 'POST', {
        error: { detail: 'The payment provider is temporarily unavailable.' },
      });
    });
    await openPanel();
    await choose('pln_starter');
    await press('plan-change-confirm-accept');
    expect(toast.error).toHaveBeenCalledOnce();
    expect(form()).not.toBeInTheDocument();
    // The confirm was read for the plan that is gone: chosen again, it is read again.
    expect(screen.queryByTestId('plan-change-confirm')).not.toBeInTheDocument();
    await press('billing-adjust-plan');
    expect(screen.getByTestId('plan-current')).toBeInTheDocument();
    expect(screen.getByTestId('plan-pln_pro')).toBeEnabled();
  });

  it('a bill closed by somebody else takes the page to the plan as it is', async () => {
    await openPanel();
    server.sub = replacement;
    server.setup = { clientSecret: 'pi_new', paymentReceived: false };
    stripe.confirmPayment.mockResolvedValue({
      error: { type: 'invalid_request_error', payment_intent: { status: 'canceled' } },
    });
    api.getSubscriptionPaymentSetup.mockImplementation(async (id: string) =>
      id === 'sub_old' ? { clientSecret: null, paymentReceived: false } : server.setup,
    );
    await press('stripe-payment-submit');
    expect(screen.getByTestId('elements-pi_new')).toBeInTheDocument();
    expect(screen.queryByTestId('stripe-payment-error')).not.toBeInTheDocument();
  });
});

describe('Billing — an overdue plan (bug 38)', () => {
  it('names the card that is tried next, and follows the default', async () => {
    const card = (id: string, last4: string, isDefault: boolean) => ({
      id,
      brand: 'visa',
      last4,
      expMonth: 1,
      expYear: 2031,
      isDefault,
    });
    server.sub = unpaid({ status: 'past_due' });
    server.cards = [card('pm_bad', '0341', true), card('pm_good', '4242', false)];
    api.makeDefaultPaymentMethod.mockImplementation(async () => {
      server.cards = [card('pm_bad', '0341', false), card('pm_good', '4242', true)];
    });
    await openPanel();
    expect(screen.getByTestId('billing-paying-card')).toHaveTextContent(
      'Visa ending 0341 will be tried next.',
    );
    await press('billing-make-default-pm_good');
    expect(screen.getByTestId('billing-paying-card')).toHaveTextContent(
      'Visa ending 4242 will be tried next.',
    );
    expect(api.retryOverduePayment).not.toHaveBeenCalled();
  });
});

describe('Billing — a paid plan', () => {
  beforeEach(() => {
    server.sub = unpaid({ planId: 'pln_growth', status: 'active' });
  });

  it('changes without the unpaid-only flag, and without a cycle', async () => {
    api.changeSubscriptionPlan.mockImplementation(async () => server.sub);
    await openPanel();
    await press('billing-adjust-plan');
    await press('plan-pln_pro');
    await press('plan-change-confirm-accept');
    expect(api.changeSubscriptionPlan).toHaveBeenCalledExactlyOnceWith({
      subscriptionId: 'sub_old',
      planId: 'pln_pro',
    });
  });

  it('ends at its period on the way to Free without the flag', async () => {
    api.cancelSubscription.mockImplementation(async () => server.sub);
    await openPanel();
    await press('billing-adjust-plan');
    await press('plan-pln_free');
    await press('plan-change-confirm-accept');
    expect(api.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_old');
  });
});

/** The tab is looked at again. */
async function focusTab() {
  await act(async () => {
    window.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(100);
  });
}

describe('Billing — when the plan moves under the reader', () => {
  async function openConfirm() {
    await openPanel();
    await press('billing-adjust-plan');
    await press('plan-pln_pro');
    expect(screen.getByTestId('plan-change-confirm')).toBeInTheDocument();
  }
  const closed = () => {
    expect(screen.queryByTestId('plan-change-confirm')).not.toBeInTheDocument();
    expect(screen.queryByTestId('billing-plan-picker')).not.toBeInTheDocument();
  };

  it('a confirm for an unpaid plan closes with the payment, and never returns for the paid one', async () => {
    await openConfirm();
    server.setup = { clientSecret: null, paymentReceived: true };
    await focusTab();
    expect(status()).toBeInTheDocument();
    closed();

    server.sub = unpaid({ status: 'active' });
    await pass(3_100);
    expect(status()).not.toBeInTheDocument();
    closed();
  });

  it('it closes as well when the plan is simply found paid', async () => {
    await openConfirm();
    server.sub = unpaid({ status: 'active' });
    void client.invalidateQueries({ queryKey: billingQueryKeys.all });
    await pass(100);
    closed();
    expect(api.changeSubscriptionPlan).not.toHaveBeenCalled();
  });

  it('a first plan is not sent as a change once somebody else has a plan paid', async () => {
    server.sub = null;
    await openConfirm();
    server.sub = unpaid({ status: 'active' });
    await press('plan-change-confirm-accept');
    expect(api.changeSubscriptionPlan).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledOnce();
    closed();
  });

  it.each([
    ['processing', { clientSecret: 'pi_old', paymentReceived: false }],
    ['received', { clientSecret: null, paymentReceived: true }],
  ])(
    'a payment known to be %s stays so while Stripe cannot say',
    async (state, setup) => {
      server.setup = setup;
      server.intent = { status: 'processing' };
      await openPanel();
      expect(status()).toHaveAttribute('data-state', state);

      // The bill reads as open again, and Stripe.js does not answer.
      server.setup = { clientSecret: 'pi_old', paymentReceived: false };
      stripe.retrievePaymentIntent.mockResolvedValue({
        error: { type: 'api_connection_error' },
      });
      await focusTab();
      await pass(3_200);
      expect(status()).toHaveAttribute('data-state', state);
      expect(form()).not.toBeInTheDocument();
      const before = reads();
      await pass(30_000);
      expect(reads() - before).toBeGreaterThanOrEqual(9);
    },
  );

  it('opens the form without Stripe’s word on a first read', async () => {
    stripe.retrievePaymentIntent.mockRejectedValue(new Error('blocked'));
    await openPanel();
    expect(form()).toBeInTheDocument();
  });

  it('does not check for ever when an older read lands in between', async () => {
    window.history.replaceState({}, '', '/x?redirect_status=succeeded');
    server.setup = { clientSecret: null, paymentReceived: false };
    let read = 0;
    api.getActiveSubscription.mockImplementation(async () => {
      read += 1;
      const answer = unpaid(read > 2 ? { status: 'active' } : {});
      if (read > 1) await new Promise((r) => setTimeout(r, read === 2 ? 300 : 500));
      return answer;
    });
    await openPanel();
    await pass(3_000);
    expect(screen.getByTestId('billing-notice')).toHaveTextContent('Your plan renews on');
  });
});

describe('Billing — an unpaid plan that cannot be paid as it stands', () => {
  const deadEnds: [string, () => void][] = [
    ['its bill is closed', () => (server.intent = { status: 'canceled' })],
    [
      'the payment step does not open',
      () => api.getSubscriptionPaymentSetup.mockRejectedValue(new Error('down')),
    ],
    ['payments are off', () => (paymentsOn.current = false)],
  ];

  it.each(deadEnds)('can be dropped when %s', async (_label, arrange) => {
    arrange();
    api.cancelSubscription.mockImplementation(async () => {
      server.sub = null;
      return unpaid({ status: 'canceled' });
    });
    await openPanel();
    await press('billing-drop-plan');
    expect(api.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_old', {
      onlyIfUnpaid: true,
    });
    expect(screen.getByRole('heading', { name: 'Free plan' })).toBeInTheDocument();
  });

  it.each(deadEnds)('can be chosen again when %s', async (_label, arrange) => {
    arrange();
    api.changeSubscriptionPlan.mockImplementation(async () => server.sub);
    await openPanel();
    await press('billing-adjust-plan');
    expect(screen.getByTestId('plan-pln_growth')).toHaveTextContent('Choose Growth');
    await press('plan-pln_growth');
    await press('plan-change-confirm-accept');
    expect(api.changeSubscriptionPlan).toHaveBeenCalledExactlyOnceWith({
      subscriptionId: 'sub_old',
      planId: 'pln_growth',
      billingCycle: 'monthly',
      onlyIfUnpaid: true,
    });
  });

  it('offers a reader who may not manage billing neither', async () => {
    server.intent = { status: 'canceled' };
    useOrganizationStore.setState({ permissions: ['subscription:read'] });
    await openPanel();
    expect(screen.queryByTestId('billing-drop-plan')).not.toBeInTheDocument();
  });

  it('offers no second way out beside the payment form', async () => {
    await openPanel();
    expect(form()).toBeInTheDocument();
    expect(screen.queryByTestId('billing-drop-plan')).not.toBeInTheDocument();
  });
});

describe('Billing — switching clinic while a plan is being replaced', () => {
  it('the answer lands in the clinic it was sent for', async () => {
    const other = `org_${'b'.repeat(21)}`;
    let answer: ((subscription: BillingSubscription) => void) | undefined;
    api.changeSubscriptionPlan.mockReturnValue(new Promise((r) => (answer = r)));
    await openPanel();
    await press('billing-adjust-plan');
    await press('plan-pln_pro');
    await press('plan-change-confirm-accept');

    const theirs = unpaid({ id: 'sub_theirs', status: 'active' });
    server.sub = theirs;
    client.setQueryData(billingQueryKeys.activeSubscription(other), theirs);
    api.getActiveSubscription.mockReturnValue(new Promise(() => {}));
    act(() => useOrganizationStore.setState({ organizationId: other }));
    answer?.(unpaid({ id: 'sub_new', planId: 'pln_pro' }));
    await pass(100);
    expect(client.getQueryData(billingQueryKeys.activeSubscription(other))).toBe(theirs);
  });
});
