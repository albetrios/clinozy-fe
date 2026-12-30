import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type {
  BillingPaymentRetry,
  BillingSubscription,
} from '@/shared/api/billing-contracts.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';

const { resume, retry, refreshPlan, stripe, toast } = vi.hoisted(() => ({
  resume: { mutate: vi.fn(), isPending: false },
  retry: { mutate: vi.fn(), isPending: false },
  refreshPlan: vi.fn(),
  stripe: { enabled: true },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/shared/hooks/useSubscription/index.ts', () => ({
  useResumeSubscription: () => resume,
  useRefreshPlan: () => refreshPlan,
  useRetryOverduePayment: () => retry,
}));
vi.mock('@/shared/billing/stripe-config.ts', () => ({
  isStripeEnabled: () => stripe.enabled,
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: toast }));

import { HttpError } from '@/shared/errors/HttpError.ts';

import { subscriptionFixture } from './billing-plan.fixtures.ts';
import { BillingSubscriptionNotice } from './BillingSubscriptionNotice.tsx';

function renderNotice(
  subscription: BillingSubscription | null,
  canManage = true,
): ReturnType<typeof render> {
  return render(
    <BillingSubscriptionNotice
      subscription={subscription}
      planName="Starter"
      canManage={canManage}
    />,
  );
}

const notice = () => screen.getByTestId('billing-notice');

beforeEach(() => {
  resume.mutate.mockReset();
  resume.isPending = false;
  retry.mutate.mockReset();
  stripe.enabled = true;
  vi.resetAllMocks();
});

describe('BillingSubscriptionNotice', () => {
  it('says nothing on Free', () => {
    renderNotice(null);
    expect(screen.queryByTestId('billing-notice')).not.toBeInTheDocument();
  });

  it('says when a running plan renews, as a day', () => {
    renderNotice(subscriptionFixture());
    expect(notice()).toHaveTextContent(`Your plan renews on ${fsi('1 Nov 2026')}.`);
    expect(screen.queryByTestId('billing-resubscribe')).not.toBeInTheDocument();
  });

  it('says when a plan set to end is canceled, with Resubscribe beside it', async () => {
    const user = userEvent.setup();
    renderNotice(subscriptionFixture({ cancelAtPeriodEnd: true }));
    expect(notice()).toHaveAttribute('data-kind', 'ends');
    expect(notice()).toHaveTextContent(
      `Your subscription will be canceled on ${fsi('1 Nov 2026')}.`,
    );
    await user.click(screen.getByTestId('billing-resubscribe'));
    expect(resume.mutate).toHaveBeenCalledWith('sub_test');
  });

  it('spins Resubscribe while it runs', () => {
    resume.isPending = true;
    renderNotice(subscriptionFixture({ cancelAtPeriodEnd: true }));
    expect(screen.getByTestId('billing-resubscribe')).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('leaves Resubscribe to a member who may manage billing', () => {
    renderNotice(subscriptionFixture({ cancelAtPeriodEnd: true }), false);
    expect(notice()).toHaveTextContent('will be canceled');
    expect(screen.queryByTestId('billing-resubscribe')).not.toBeInTheDocument();
  });

  it('says when a trial ends', () => {
    renderNotice(
      subscriptionFixture({ status: 'trialing', trialEnd: '2026-10-20T00:00:00.000Z' }),
    );
    expect(notice()).toHaveTextContent(`Your trial ends on ${fsi('20 Oct 2026')}.`);
  });

  it('warns about a payment that failed', () => {
    renderNotice(subscriptionFixture({ status: 'past_due' }));
    expect(notice()).toHaveAttribute('data-kind', 'pastDue');
    expect(notice()).toHaveTextContent(
      "Your last payment didn't go through. Update your payment method to keep Starter.",
    );
  });

  it('has no axe violations', async () => {
    const { container } = renderNotice(subscriptionFixture({ cancelAtPeriodEnd: true }));
    expect(await axe(container)).toHaveNoViolations();
  });

  describe('an overdue payment', () => {
    /** Presses "Pay now" and answers it as clinozy-be would. */
    async function pay(answer: BillingPaymentRetry) {
      retry.mutate.mockImplementation((_id, { onSuccess }) => onSuccess(answer));
      renderNotice(subscriptionFixture({ status: 'past_due' }));
      await userEvent.setup().click(screen.getByTestId('billing-pay-now'));
    }

    it.each(['past_due', 'unpaid'] as const)(
      'is paid from the notice of a %s plan',
      async (status) => {
        renderNotice(subscriptionFixture({ status }));
        await userEvent.setup().click(screen.getByTestId('billing-pay-now'));
        expect(retry.mutate).toHaveBeenCalledWith('sub_test', expect.anything());
      },
    );

    it('says when it went through', async () => {
      await pay({
        status: 'paid',
        nextActionUrl: null,
        failureMessage: null,
        card: null,
      });
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringContaining('Payment received'),
        expect.anything(),
      );
    });

    it('names the card that was refused, and why', async () => {
      await pay({
        status: 'failed',
        nextActionUrl: null,
        failureMessage: 'Your card has insufficient funds. Try another card.',
        card: { brand: 'visa', last4: '0341' },
      });
      expect(toast.error).toHaveBeenCalledWith(
        'Visa ending 0341 was declined.',
        expect.objectContaining({
          description: 'Your card has insufficient funds. Try another card.',
        }),
      );
    });

    it('says which card is tried next, and holds Pay now while that changes', () => {
      render(
        <BillingSubscriptionNotice
          subscription={subscriptionFixture({ status: 'past_due' })}
          planName="Starter"
          canManage
          payingCard={{ brand: 'amex', last4: '0005' }}
          payHeld
        />,
      );
      expect(screen.getByTestId('billing-paying-card')).toHaveTextContent(
        'American Express ending 0005 will be tried next. To pay with another card, make it the default below.',
      );
      expect(screen.getByTestId('billing-pay-now')).toBeDisabled();
    });

    /** Presses "Pay now" and refuses it, the plan then standing at `status`. */
    async function payTooLate(reason: string, status: BillingSubscription['status']) {
      refreshPlan.mockResolvedValue(subscriptionFixture({ status }));
      const error = new HttpError('Conflict', 409, '/x', 'POST', { error: { reason } });
      retry.mutate.mockImplementation((_id, { onError }) => onError(error));
      renderNotice(subscriptionFixture({ status: 'past_due' }));
      await userEvent.setup().click(screen.getByTestId('billing-pay-now'));
      expect(refreshPlan).toHaveBeenCalledOnce();
    }

    it('says that the plan is paid when somebody else just paid it', async () => {
      await payTooLate('subscription_not_past_due', 'active');
      expect(toast.success).toHaveBeenCalledWith(
        'This plan is already paid.',
        expect.anything(),
      );
      expect(toast.error).not.toHaveBeenCalled();
    });

    it.each([
      ['subscription_not_past_due', 'canceled'],
      ['no_open_invoice', 'past_due'],
    ] as const)('never says paid for %s on a %s plan', async (reason, status) => {
      await payTooLate(reason, status);
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledOnce();
    });

    it('says why nothing was tried without a card', async () => {
      await pay({
        status: 'failed',
        nextActionUrl: null,
        failureMessage: 'Your card has expired.',
        card: null,
      });
      expect(toast.error).toHaveBeenCalledWith(
        'Your card has expired.',
        expect.anything(),
      );
    });

    it.each([
      ['in a new tab', { opener: window } as unknown as Window, 0],
      ['here when the new tab is blocked', null, 1],
    ])('opens the bank’s confirmation %s', async (_label, tab, assigned) => {
      const open = vi.spyOn(window, 'open').mockReturnValue(tab);
      const assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      await pay({
        status: 'requires_action',
        nextActionUrl: 'https://invoice.stripe.com/i/1',
        failureMessage: null,
        card: null,
      });
      expect(open).toHaveBeenCalledWith('https://invoice.stripe.com/i/1', '_blank');
      expect(assign).toHaveBeenCalledTimes(assigned);
      if (tab) expect(tab.opener).toBeNull();
      vi.unstubAllGlobals();
      open.mockRestore();
    });

    it.each([null, 'javascript:alert(1)', 'http://invoice.example/i/1'])(
      'opens nothing for %s',
      async (nextActionUrl) => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        await pay({
          status: 'requires_action',
          nextActionUrl,
          failureMessage: null,
          card: null,
        });
        expect(open).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledOnce();
        open.mockRestore();
      },
    );

    it('leaves paying to a billing manager, and to a build with payments on', () => {
      const { unmount } = renderNotice(
        subscriptionFixture({ status: 'past_due' }),
        false,
      );
      expect(screen.queryByTestId('billing-pay-now')).not.toBeInTheDocument();
      unmount();
      stripe.enabled = false;
      renderNotice(subscriptionFixture({ status: 'past_due' }));
      expect(screen.queryByTestId('billing-pay-now')).not.toBeInTheDocument();
    });
  });
});
