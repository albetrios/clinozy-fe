import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type {
  BillingPaymentRetry,
  BillingSubscription,
} from '@/shared/api/billing-contracts.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';

const { resume, retry, stripe, toast } = vi.hoisted(() => ({
  resume: { mutate: vi.fn(), isPending: false },
  retry: { mutate: vi.fn(), isPending: false },
  stripe: { enabled: true },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/shared/hooks/useSubscription/index.ts', () => ({
  useResumeSubscription: () => resume,
  useRetryOverduePayment: () => retry,
}));
vi.mock('@/shared/billing/stripe-config.ts', () => ({
  isStripeEnabled: () => stripe.enabled,
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: toast }));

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

  it('warns about a payment that failed, or has not gone through yet', () => {
    const { unmount } = renderNotice(subscriptionFixture({ status: 'past_due' }));
    expect(notice()).toHaveAttribute('data-kind', 'pastDue');
    expect(notice()).toHaveTextContent(
      "Your last payment didn't go through. Update your payment method to keep Starter.",
    );
    unmount();
    renderNotice(subscriptionFixture({ status: 'incomplete' }));
    expect(notice()).toHaveTextContent("Your first payment hasn't gone through yet.");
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
      await pay({ status: 'paid', nextActionUrl: null, failureMessage: null });
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringContaining('Payment received'),
        expect.anything(),
      );
    });

    it('says why the card was refused', async () => {
      await pay({
        status: 'failed',
        nextActionUrl: null,
        failureMessage: 'Your card has expired.',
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
        await pay({ status: 'requires_action', nextActionUrl, failureMessage: null });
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
